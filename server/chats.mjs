import { planApolloWeb } from './apollo-web.mjs'
import { artifactRequest, planArtifact, publish } from './artifacts.mjs'
import { decode } from './artifact-formats.mjs'
import { invokedSkill } from '../shared/skill-command.mjs'
import { temporaryChatHandler } from './temporary-chat.mjs'
import { removeChatFile } from '../shared/remove-chat-file.mjs'
import { resolveSkill } from './skills.mjs'
import { automaticPublicSearch, automaticPublicRead, automaticWebAllowed } from '../shared/explicit-search.mjs'
import { projectsFor, activeProject } from './projects.mjs'
import { recall } from './memory.mjs'
import { ground } from './documents.mjs'
import { imageStore, prepareImageJob, requestImage, saveImage, readImage, objectKey } from './images.mjs'
import { createWeb, searchEndpoint, webAllowance } from './web.mjs'
import { citationIcons } from './source-icons.mjs'
import { toolSupport } from '../shared/chat-models.mjs'
import { Router } from 'express'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { ChatError, complete, contextFor, routeModel } from './completion.mjs'

const uuid = z.uuid()
const ref = z.string().regex(/^[\w-]{43}$/)
const text = z.string().trim().max(32000).refine(v => !v.includes('\0') && v.isWellFormed())
const image = z.strictObject({
  id: uuid, name: z.string().min(1).max(180).refine(v => !v.includes('\0') && v.isWellFormed()),
  type: z.literal('image/jpeg'), size: z.number().int().min(4).max(108000),
  url: z.string().max(144000).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/),
}).refine(v => {
  const encoded = v.url.slice('data:image/jpeg;base64,'.length)
  const bytes = Buffer.from(encoded, 'base64')
  return bytes.length === v.size && bytes.toString('base64') === encoded &&
    bytes[0] === 255 && bytes[1] === 216 && bytes.at(-2) === 255 && bytes.at(-1) === 217
}, 'Invalid JPEG image')
const images = z.array(image).max(3).optional()
const reasoning = z.enum(['Fast', 'Balanced', 'Deep'])
const documents = z.array(uuid).max(6).optional()
const turn = z.strictObject({
  voice: z.boolean().optional(),
  artifact: artifactRequest.optional(),
  reasoning: reasoning.optional(), web: z.boolean().optional(), webAuto:z.boolean().optional(), requestId: uuid, revision: uuid.nullable(), model: ref, projectId: uuid.optional(),
  action: z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('image'), text: text.refine(Boolean), reference: image.optional(), referenceId: uuid.optional() }),
    z.strictObject({ type: z.literal('send'), text, images, documents }),
    z.strictObject({ type: z.literal('edit'), messageId: uuid, text, images, documents }),
    z.strictObject({ type: z.literal('regenerate'), messageId: uuid }),
  ]),
})
const patch = z.strictObject({
  revision: uuid, title: z.string().trim().min(1).max(160).regex(/^[^\x00]+$/).refine(v => v.isWellFormed()).optional(),
  pinned: z.boolean().optional(), archived: z.boolean().optional(),
  projectId: uuid.nullable().optional(), model: ref.optional(), reasoning: reasoning.optional(), clear: z.literal(true).optional(), removeFile: z.strictObject({kind:z.enum(['document','attachment']),id:uuid}).optional(),
})
const conflict = () => new ChatError('Conversation changed or generation already submitted. Reload before retrying.', 409)
const expired = 'The stream was interrupted. Retry manually to request a new reply.'
function read(input, schema) {
  const result = schema.safeParse(input)
  if (!result.success) throw new ChatError('Invalid chat request. Check the message length, attachments and model.', 400)
  return result.data
}
function serialize(chat) {
  const data = JSON.stringify(chat)
  if (Buffer.byteLength(data) > 900000) throw new ChatError('Conversation storage limit reached. Start a new chat.')
  return data
}
function prepare(chat, input) {
  const { action, requestId, model } = input
  if (action.type === 'regenerate') {
    const last = chat.messages.at(-1)
    if (last?.imageOperation || last?.role !== 'assistant' || last.id !== action.messageId) throw conflict()
    chat.messages.pop()
  } else {
    let retained = []
    let branch, attachments = action.images
    if (action.type === 'edit') {
      const index = chat.messages.findIndex(m => m.id === action.messageId && m.role === 'user')
      if (index < 0 || chat.messages[index].imageOperation) throw conflict()
      branch = (chat.messages[index].branch || 1) + 1
      retained = chat.messages[index].documents || []
      attachments ??= chat.messages[index].attachments
      chat.messages.splice(index)
    }
    if (!action.text && !attachments?.length) throw new ChatError('Enter a message or attach an image.', 400)
    chat.messages.push({ id: randomUUID(), role: 'user', text: action.text, ...(retained.length ? {documents:retained} : {}), ...(attachments?.length ? { attachments } : {}), branch, at: Date.now() })
  }
  chat.updated = Date.now()
  chat.model = model
  if (input.operation) chat.messages.at(-1).imageOperation = input.operation
  chat.revision = randomUUID()
  const reply = { id: requestId, role: 'assistant', model, text: '', at: chat.updated, state: 'streaming' }
  if (input.operation) reply.imageOperation = input.operation
  chat.messages.push(reply)
  return reply
}

// A receipt and a revision-checked reservation precede any paid call.
// A losing concurrent attempt may consume its UUID, but cannot reach the provider.
async function reserve(sql, user, chat, input, project) {
  const data = serialize(chat)
  if (Buffer.byteLength(data) > 680000) throw new ChatError('Start a new chat to leave room for the next response.')
  const receipt = await sql`INSERT INTO fathom_app.generation_receipts(user_id, request_id)
    VALUES (${user}, ${input.requestId}) ON CONFLICT DO NOTHING RETURNING request_id`
  if (!receipt.length) throw conflict()
  const written = input.revision
    ? await sql`UPDATE fathom_app.conversations SET document=${data}::jsonb, revision=${chat.revision},
        active_request=${input.requestId}, lease_until=now()+interval '150 seconds'
        WHERE user_id=${user} AND id=${chat.id} AND revision=${input.revision} AND active_request IS NULL
        AND (project_id IS NULL OR EXISTS (SELECT FROM fathom_app.projects p WHERE p.user_id=${user} AND p.id=${chat.projectId??null} AND p.revision=${project?.revision??null} AND NOT archived)) RETURNING id`
    : await sql`INSERT INTO fathom_app.conversations(user_id,id,document,revision,active_request,lease_until,project_id)
        SELECT ${user},${chat.id},${data}::jsonb,${chat.revision},${input.requestId},now()+interval '150 seconds',${chat.projectId??null}
        WHERE ${!project} OR EXISTS (SELECT FROM fathom_app.projects p WHERE p.user_id=${user} AND p.id=${chat.projectId??null} AND p.revision=${project?.revision??null} AND NOT archived)
        ON CONFLICT DO NOTHING RETURNING id`
  if (!written.length) throw conflict()
}

// The provider has already finished. Retry only the idempotent database
// finalization, never inference. An ambiguous network response can mean the
// first UPDATE actually committed; verify the stored reply before discarding
// a privately uploaded image when the retry returns no rows.
async function persistReply(sql, user, chat, reply) {
  const document = serialize(chat)
  const write = () => sql`UPDATE fathom_app.conversations SET document=${document}::jsonb,
    active_request=NULL,lease_until=NULL WHERE user_id=${user} AND id=${chat.id} AND active_request=${reply.id} RETURNING id`
  try { return (await write()).length > 0 }
  catch {
    let retryError
    try { if ((await write()).length) return true }
    catch (error) { retryError = error }
    const [row] = await sql`SELECT active_request,document FROM fathom_app.conversations
      WHERE user_id=${user} AND id=${chat.id}`
    const persisted = row?.document?.messages?.find(m => m.id === reply.id && m.role === 'assistant')
    if (reply.imageId && persisted?.imageId === reply.imageId) return true
    if (persisted && persisted.text === reply.text && persisted.state === reply.state &&
        persisted.error === reply.error && persisted.imageId === reply.imageId && row.active_request !== reply.id) return true
    // If the database is still uncertain and owns this active request, leave
    // the existing lease recovery in charge rather than deleting its output.
    if (row?.active_request === reply.id) throw retryError ?? new ChatError('Reply storage unavailable. Reload history before retrying.', 503)
    return false
  }
}

export function chatRouter(sql, generate = complete, webFactory = createWeb, iconsFor = citationIcons, storage = imageStore, render = requestImage) {
  const router = Router()
  const active = new Map()
  router.use((req, res, next) => req.accountId ? next() : res.sendStatus(401))
  router.get('/', async (req, res) => {
    const user = req.accountId
    const after = read(req.query.after, uuid.optional())
    // Repair abandoned requests after a backend restart without replaying them.
    if (!after) await sql`UPDATE fathom_app.conversations SET active_request=NULL, lease_until=NULL,
      document=jsonb_set(jsonb_set(document,'{messages,-1,state}','"error"'),'{messages,-1,error}',to_jsonb(${expired}::text))
      WHERE user_id=${user} AND lease_until < now()`
    // Bound both the number and uncompressed size of rows sent through Neon.
    const rows = await sql`WITH page AS (
        SELECT id, CASE WHEN project_id IS NULL THEN document-'projectId' ELSE document END AS document FROM fathom_app.conversations
        WHERE user_id=${user} AND (${after ?? null}::uuid IS NULL OR id > ${after ?? null}::uuid)
        ORDER BY id LIMIT 50
      ), sized AS (
        SELECT id, document, sum(octet_length(document::text)) OVER (ORDER BY id) AS bytes, count(*) OVER () AS total FROM page
      ) SELECT document, total FROM sized WHERE bytes <= 3000000 ORDER BY id`
    const chats = rows.map(row => row.document)
    res.json({ chats, projects: after ? undefined : await projectsFor(sql,user), webAvailable: !!searchEndpoint(), after: rows.length === 50 || Number(rows[0]?.total) > rows.length ? chats.at(-1).id : null })
  })
  // Gallery metadata is independent of transcript hydration. Include only
  // images still referenced by a saved reply, never pending/orphaned objects.
  router.get('/images', async (req, res) => {
    const cursor = read(req.query.before, z.string().max(110).optional())
    const [stamp, chatId, imageId, extra] = cursor?.split('|') ?? []
    if (cursor !== undefined && (!z.iso.datetime().safeParse(stamp).success ||
        !uuid.safeParse(chatId).success || !uuid.safeParse(imageId).success || extra !== undefined))
      throw new ChatError('Invalid image gallery cursor.', 400)
    const rows = await sql`SELECT i.id, i.chat_id AS chat, COALESCE(left(g.prompt, 1000), '') AS prompt,
        floor(extract(epoch FROM i.created_at)*1000)::float8 AS created,
        to_char(i.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS stamp
      FROM fathom_app.images i JOIN fathom_app.conversations c ON c.user_id=i.user_id AND c.id=i.chat_id
      JOIN LATERAL (
        SELECT c.document->'messages'->((m.pos-2)::int)->>'text' AS prompt
        FROM jsonb_array_elements(c.document->'messages') WITH ORDINALITY AS m(message,pos)
        WHERE m.message->>'imageId'=i.id::text AND m.message->>'role'='assistant'
        LIMIT 1
      ) g ON true
      WHERE i.user_id=${req.accountId}
        AND (c.document->>'temporary') IS DISTINCT FROM 'true'
        AND (${stamp ?? null}::timestamptz IS NULL OR
             (i.created_at,i.chat_id,i.id) < (${stamp ?? null}::timestamptz,${chatId ?? null}::uuid,${imageId ?? null}::uuid))
      ORDER BY i.created_at DESC,i.chat_id DESC,i.id DESC LIMIT 13`
    const page = rows.slice(0,12)
    const last = page.at(-1)
    res.set('Cache-Control','private, no-store').json({
      images: page.map(({stamp, ...image}) => image),
      before: rows.length > 12 ? [last.stamp,last.chat,last.id].join('|') : null,
    })
  })
  router.post('/temporary/turn', temporaryChatHandler(sql, generate))
  router.param('id', (_req, _res, next, value) => {
    next(uuid.safeParse(value).success ? undefined : new ChatError('Invalid chat ID.', 400))
  })
  router.get('/:id/images/:imageId', async (req, res) => {
    const imageId = read(req.params.imageId, uuid)
    const result = await readImage(sql, storage(), req.accountId, req.params.id, imageId, AbortSignal.timeout(30000))
    res.set({ 'Content-Type': result.mime, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }).send(result.bytes)
  })
  async function discard(user, id, messages) {
    const ids = messages.flatMap(m => m.imageId ? [m.imageId] : [])
    for (const imageId of ids) {
      try {
        await storage()('DELETE', objectKey(user, id, imageId), AbortSignal.timeout(10000))
        await sql`DELETE FROM fathom_app.images WHERE user_id=${user} AND chat_id=${id} AND id=${imageId}`
      } catch { console.warn('Image cleanup failed. Reconcile private storage.') }
    }
  }
  router.get('/:id/source-icons/:messageId', async (req, res) => {
    const messageId = read(req.params.messageId, uuid)
    // Scope to the signed-in account and a specific stored assistant reply.
    // Never accept arbitrary destinations from the browser.
    const [row] = await sql`SELECT m->'citations' AS citations FROM fathom_app.conversations c,
      jsonb_array_elements(c.document->'messages') AS m
      WHERE c.user_id=${req.accountId} AND c.id=${req.params.id}
      AND m->>'id'=${messageId} AND m->>'role'='assistant' LIMIT 1`
    if (!row) return res.sendStatus(404)
    res.json({ icons: await iconsFor(row.citations) })
  })
  router.delete('/:id', async (req, res) => {
    const revision = read(req.body, z.strictObject({ revision: uuid })).revision
    const rows = await sql`DELETE FROM fathom_app.conversations WHERE user_id=${req.accountId}
      AND id=${req.params.id} AND revision=${revision} AND active_request IS NULL RETURNING document`
    if (!rows.length) throw conflict()
    void discard(req.accountId, req.params.id, rows[0].document.messages)
    res.json({ deleted: true })
  })
  async function current(req, revision) {
    const [row] = await sql`SELECT project_id,document FROM fathom_app.conversations WHERE user_id=${req.accountId}
      AND id=${req.params.id} AND revision=${revision} AND active_request IS NULL`
    if (!row) throw conflict()
    if (!row.project_id) delete row.document.projectId
    return row.document
  }
  router.patch('/:id', async (req, res) => {
    const { revision, clear, removeFile: file, ...values } = read(req.body, patch)
    let chat = await current(req, revision)
    if (file) {
      if (clear || Object.keys(values).length) throw new ChatError('Delete one file at a time.',400)
      const next = removeChatFile(chat,file)
      if (!next) throw new ChatError('File unavailable in this conversation.',404)
      chat = next
    }
    if (values.model) await routeModel(sql, req.accountId, values.model, undefined, { selection: true })
    if (values.projectId) await activeProject(sql, req.accountId, values.projectId)
    Object.assign(chat, values, { revision: randomUUID() })
    const previous = chat.messages
    if (clear) chat.messages = []
    if (chat.projectId === null) delete chat.projectId
    const rows = await sql`UPDATE fathom_app.conversations SET project_id=${chat.projectId??null},document=${serialize(chat)}::jsonb,revision=${chat.revision}
      WHERE user_id=${req.accountId} AND id=${req.params.id} AND revision=${revision} AND active_request IS NULL RETURNING id`
    if (!rows.length) throw conflict()
    if (clear) void discard(req.accountId, req.params.id, previous)
    res.json(chat)
  })
  router.post('/:id/stop', async (req, res) => {
    const { requestId } = read(req.body, z.strictObject({ requestId: uuid }))
    const user = req.accountId, id = req.params.id
    const live = active.get([user, id, requestId].join(':'))
    if (live) live.abort()
    else await sql`UPDATE fathom_app.conversations SET active_request=NULL,lease_until=NULL,
      document=jsonb_set(document,'{messages,-1,state}','"stopped"')
      WHERE user_id=${user} AND id=${id} AND active_request=${requestId}`
    res.json({ stopped: true })
  })
  router.post('/:id/turn', async (req, res) => {
    const input = read(req.body, turn)
    const user = req.accountId, id = req.params.id
    const key = [user, id, input.requestId].join(':')
    if (active.has(key)) throw conflict()
    const controller = new AbortController()
    active.set(key, controller)
    const onClose = () => controller.abort()
    res.once('close', onClose)
    const ensureActive = () => {
      if (controller.signal.aborted) throw new ChatError('Request was stopped before generation.', 409)
    }
    try {
      ensureActive()
      const action = input.action
      if (action.type === 'image') {
        if (input.web || (action.reference && action.referenceId)) throw new ChatError('Use one reference and disable Web for images.')
        input.operation = action.reference || action.referenceId ? 'edit' : 'generate'
      }
      if (!input.revision && !input.operation && action.type !== 'send') throw conflict()
      const chat = input.revision ? await current(req, input.revision) : {
        id, title: [...input.action.text].slice(0, 55).join('') || 'Image attachment', messages: [], projectId: input.projectId,
        reasoning: input.reasoning ?? 'Balanced', tools: [], pinned: false, archived: false,
      }
      ensureActive()
      if (input.projectId && input.projectId !== chat.projectId) throw conflict()
      const project = chat.projectId && await activeProject(sql,user,chat.projectId)
      if (input.reasoning) chat.reasoning = input.reasoning
      const target = action.type === 'regenerate' ? chat.messages.at(-2)
        : action.type === 'edit' ? chat.messages.find(m => m.id === action.messageId && m.role === 'user') : null
      const route = await routeModel(sql, user, input.model, input.operation, {
        images: !!(action.images ?? target?.attachments)?.length, web: input.web, requestId: input.requestId,
      })
      route.reasoning = chat.reasoning
      route.voice = input.voice
      const last=chat.messages.at(-1)
      if(action.type==='regenerate' && last?.artifactRequest) {
        input.artifact=last.artifactId ? {id:last.artifactId,version:last.artifactVersion} : last.artifactRequest
      }
      if(input.artifact){
        if(input.operation || input.web)throw new ChatError('Use a regular text turn for artifacts.')
        if(route.resources?.artifactsEnabled===false)throw new ChatError('Artifacts are disabled in Tools & resources.',403)
        input.webAuto=false
        route.artifact=await planArtifact(sql,storage,user,chat,input.artifact)
      }
      const previous = action.type === 'edit' ? chat.messages.slice() : []
      ensureActive()
      if (res.destroyed) return
      const store = input.operation && storage()
      const source = store && await prepareImageJob(sql, store, user, id, action, AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]))
      const reply = prepare(chat, input)
      if (route.group) reply.resolvedModel = route.model.id
      if(input.artifact)reply.artifactRequest=input.artifact
      const prompt=chat.messages.at(-2)
      if (!input.operation && route.resources?.skillsEnabled === false && invokedSkill(prompt.text)) throw new ChatError('Skills are disabled in Tools & resources.')
      route.skill = !input.operation && route.resources?.skillsEnabled !== false && await resolveSkill(sql, user, prompt.text)
      if (route.skill) reply.skillRef = { id: route.skill.id, version: route.skill.version }
      const directSearch=automaticPublicSearch(prompt.text), directRead=automaticPublicRead(prompt.text)
      const permissions=route.webPermissions??{search:true,read:true}
      const hasPrivate=!!route.skill||chat.messages.some(m=>m.documents?.length||m.attachments?.length||m.skillRef)
      // A direct public request authorizes retrieval only on this turn. An
      // ordinary chat keeps project/files/recall; native tools are available
      // automatically only when no private context will be supplied.
      const explicit=!route.apollo && (!!input.web || !!(input.webAuto && !hasPrivate && !input.operation && ((permissions.search&&directSearch&&!!searchEndpoint())||(permissions.read&&directRead))))
      if(explicit){
        if(input.operation||hasPrivate)throw new ChatError('Use a separate text chat without private files or skills for public web search.')
        if((directSearch&&!permissions.search)||(directRead&&!permissions.read)||(!permissions.search&&!permissions.read))throw new ChatError('Web tools are disabled in Settings.')
        if(!directRead&&!searchEndpoint())throw new ChatError('Web search is not configured on this server.')
        if(toolSupport(route.model,route.provider)==='no'&&!directSearch&&!directRead)throw new ChatError('Ask for a specific public online lookup with this model.')
        input.web=true
      }
      if (project && route.resources?.projectResources !== false && !input.operation && !explicit) {
        route.project=project
        reply.projectRevision=project.revision
      }
      if(!input.operation && route.resources?.documentAnalysis === false && input.action.documents?.length) throw new ChatError('Document analysis is disabled in Tools & resources.')
      if(!input.operation && route.resources?.documentAnalysis !== false)await ground(sql,user,chat,input,route,reply)
      ensureActive()
      if(!input.operation&&!explicit&&route.resources?.memoryRecall!==false&&(!project||project.memory))route.memories=await recall(sql,user,prompt.text)
      const apolloLookup=route.apollo && !input.operation && !input.artifact && !hasPrivate &&
        !project && !route.documentContext && !route.memories?.length && planApolloWeb(prompt.text)
      const apolloToolEnabled = apolloLookup &&
        (apolloLookup.name === 'web_search' ? permissions.search : permissions.read)
      const apolloToolConfigured = apolloLookup && (apolloLookup.name === 'read_page' || !!searchEndpoint())
      const permittedApolloLookup = apolloToolEnabled && apolloToolConfigured &&
        (apolloLookup.explicit || input.webAuto !== false)
      const canAuto=!route.apollo && automaticWebAllowed(prompt.text)&&!input.operation&&input.webAuto&&!explicit&&!hasPrivate&&!project&&!route.documentContext&&!route.memories?.length&&toolSupport(route.model,route.provider)!=='no'
      if (apolloLookup?.explicit && !apolloToolEnabled)
        throw new ChatError(apolloLookup.name === 'read_page'
          ? 'Webpage reading is disabled in Tools & resources.'
          : 'Web search is disabled in Tools & resources.', 403)
      if (apolloLookup?.explicit && !apolloToolConfigured)
        throw new ChatError('Web search is not configured on this server.')
      if(explicit||canAuto||permittedApolloLookup){
        route.webPermissions={search:permissions.search&&!!searchEndpoint(),read:permissions.read}
        if(!route.webPermissions.search&&!route.webPermissions.read) {
          if(explicit)throw new ChatError('Web access is not configured on this server.')
        }else{
          route.webAuto=!!canAuto || !!(permittedApolloLookup && !apolloLookup.explicit)
          if (permittedApolloLookup) route.webLookup=apolloLookup
          const tools=webFactory(prompt.text)
          let claimed=false
          route.web={async *execute(call,signal,secret){
            const allowed=call.name==='web_search'?route.webPermissions.search:call.name==='read_page'&&route.webPermissions.read
            if(!allowed)return {untrusted_web_data:{error:'This tool is disabled in Settings.'}}
            signal.throwIfAborted()
            if(!claimed){
              if(!await webAllowance(sql,user))return {untrusted_web_data:{error:'Hourly web limit reached. Try again later.'}}
              claimed=true
            }
            signal.throwIfAborted()
            return yield* tools.execute(call,signal,secret)
          }}
        }
      }
      const context = !input.operation && contextFor(route, chat.messages.slice(0, -1))
      if (context.memoryRefs?.length) reply.memoryRefs = context.memoryRefs
      if (context.truncated) reply.truncated = true
      ensureActive()
      if (res.destroyed) return
      await reserve(sql, user, chat, input, project)
      if (action.type === 'edit') void discard(user, id, previous.slice(chat.messages.length - 2))
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(120000)])
      const emit = event => {
        if (!res.destroyed) res.write(JSON.stringify(event) + '\n')
      }
      res.set({ 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' })
      emit({ chat })
      let rawArtifact = '', progress = 0
      let checkpoint = Date.now(), outputBytes = 0
      const heartbeat = setInterval(() => emit({ ping: true }), 8000)
      try {
        signal.throwIfAborted()
        signal.throwIfAborted()
        if (input.operation) {
          if (route.claimImage && !await route.claimImage())
            throw new ChatError('Apollo Vision’s shared daily limit has been reached.')
          signal.throwIfAborted()
          if (route.moderate && !await route.moderate(action.text, signal))
            throw new ChatError('Apollo Vision could not accept this prompt.')
          const result = await render(route, action.text, source, signal)
          if (route.moderate && !await route.moderate(result, signal))
            throw new ChatError('Apollo Vision could not deliver this image.')
          if (route.claimImage) await route.recordUsage('image', undefined, {generated:true})
          signal.throwIfAborted()
          emit({ savingImage: true })
          await saveImage(sql, store, user, id, reply, result, signal)
        } else for await (const delta of generate(route, context, signal)) {
          signal.throwIfAborted()
          if (typeof delta === 'string') {
            outputBytes += Buffer.byteLength(JSON.stringify(delta)) - 2
            if (outputBytes > (route.web ? 160000 : 210000)) throw new ChatError('Response reached the text size limit.')
            if(input.artifact) {
              rawArtifact+=delta
              if(outputBytes-progress>=512 || !progress){progress=outputBytes;emit({artifactBytes:outputBytes})}
            } else {
              reply.text += delta
              emit({ delta })
            }
          } else {
            if (!route.web || Buffer.byteLength(JSON.stringify(delta)) > 48000) throw new ChatError('Web activity limit reached.')
            reply.activity = delta.activity
            reply.citations = delta.citations
            emit({ web: delta })
          }
          if (typeof delta !== 'string' || Date.now() - checkpoint > 2000) {
            const rows = await sql`UPDATE fathom_app.conversations SET document=${serialize(chat)}::jsonb
              WHERE user_id=${user} AND id=${id} AND active_request=${reply.id} RETURNING id`
            if (!rows.length) { controller.abort(); break }
            checkpoint = Date.now()
          }
        }
        signal.throwIfAborted()
        if(input.artifact){
          const item=decode(rawArtifact)
          emit({savingArtifact:true})
          await publish(sql,storage,user,route.artifact.previous,item,{reply,chat,serialize,signal})
          emit({done:true,reply})
          return res.end()
        }
        delete reply.state
      } catch (error) {
        if(input.artifact) {
          delete reply.artifactId
          delete reply.artifactVersion
          reply.text=''
          if(!(error instanceof ChatError))error=new ChatError('Artifact generation or storage failed. Reload the library before retrying.')
        }
        if (reply.imageId) { void discard(user, id, [reply]); delete reply.imageId }
        reply.state = controller.signal.aborted ? 'stopped' : 'error'
        for (const step of reply.activity ?? []) if (step.status === 'running') step.status = reply.state === 'stopped' ? 'stopped' : 'failed'
        if (reply.state === 'error') reply.error = signal.aborted ? (route.provider === 'malibu' ? 'Malibu did not finish within two minutes. Try Fast reasoning or a shorter request.' : 'The provider timed out. Retry manually.') : error instanceof ChatError ? error.message : input.operation ? 'Image service interrupted. Check provider usage before retrying.' : expired
      } finally {
        clearInterval(heartbeat)
      }
      const saved = await persistReply(sql, user, chat, reply)
      if (!saved && reply.imageId) void discard(user, id, [reply])
      if (saved) emit({ done: true, reply })
      res.end()
    } finally {
      active.delete(key)
      res.off('close', onClose)
    }
  })
  router.use((error, _req, res, _next) => {
    if (res.headersSent) return res.end()
    if (error instanceof ChatError) return res.status(error.status).json({ error: error.message })
    res.status(503).json({ error: 'Chat service unavailable. Reload history before retrying.' })
  })
  return router
}
