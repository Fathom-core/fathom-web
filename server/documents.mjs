import express from 'express'
import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { ChatError } from './completion.mjs'
import { imageStore } from './images.mjs'

const key = (account, id) => 'documents/' + account + '/' + id
const worker = fileURLToPath(new URL('./extract.py', import.meta.url))
let busy = 0
let uploadsBusy = 0
let sweeping = false

export async function extract(name, body) {
  if (!Buffer.isBuffer(body) || !body.length || body.length > 4194304) throw new ChatError('Choose a nonempty file up to 4 MiB.', 413)
  if (busy >= 1) throw new ChatError('Document processors busy. Retry shortly.', 429)
  busy++
  try {
    const result = await new Promise((resolve, reject) => {
      const proc = execFile('python3', ['-I', worker, name.split('.').pop().toLowerCase()], {
        env: { PATH: '/usr/bin:/bin', OMP_THREAD_LIMIT: '1', LC_ALL: 'C.UTF-8' },
        timeout: 30000, maxBuffer: 6000000, killSignal: 'SIGKILL',
      }, (err, stdout) => {
        if (err) return reject(new ChatError(err.code === 'ENOENT' ? 'Document reader unavailable.' : 'Processing limit reached. Split the file.'))
        try { resolve(JSON.parse(stdout)) } catch { reject(new ChatError('Unreadable file.')) }
      })
      proc.stdin.on('error', () => {})
      proc.stdin.end(body)
    })
    if (result.error) throw new ChatError(result.error)
    return result
  } finally { busy-- }
}

export async function sweepDocuments(sql, storage = imageStore) {
  if (sweeping) return
  sweeping = true
  try {
    await sql`DELETE FROM fathom_app.documents WHERE chat_id IS NULL AND project_id IS NULL AND created_at < now()-interval '24 hours'`
    const rows = await sql`SELECT * FROM fathom_app.document_deletions LIMIT 50`
    if (!rows.length) return
    const store = storage()
    let failed = false
    for (const row of rows) {
      try {
        await store('DELETE', key(row.user_id, row.id), AbortSignal.timeout(10000))
        await sql`DELETE FROM fathom_app.document_deletions WHERE user_id=${row.user_id} AND id=${row.id}`
      } catch {
        // The failed object stays queued for retry; other users' files still get cleaned up.
        failed = true
      }
    }
    if (failed) throw new Error('Document cleanup pending.')
  } finally { sweeping = false }
}

// Once a PUT succeeds, keep its metadata durable until it can be
// reclaimed. A canceled upload cannot reveal its generated id to the client;
// remove only this unclaimed document and let the existing deletion queue
// retry object-store cleanup. Normal replies never delete staged files.
export async function persistStagedDocument(sql,store,user,id,name,body,chunks,disconnected) {
  if(disconnected()) return false
  try {
    await sql`INSERT INTO fathom_app.artifact_cleanup VALUES(${key(user,id)},now()+interval '1 hour')`
    await store('PUT',key(user,id),AbortSignal.timeout(30000),body,'application/octet-stream',name)
    await sql`WITH saved AS (
      INSERT INTO fathom_app.documents(user_id,id,name,bytes,chunks)
      VALUES(${user},${id},${name},${body.length},${JSON.stringify(chunks)}::jsonb) RETURNING id
    ) DELETE FROM fathom_app.artifact_cleanup WHERE object_key=${key(user,id)} AND EXISTS (SELECT FROM saved)`
  } catch(err) {
    // A network failure can leave a partially accepted PUT or insert.
    // Reclaim this exact unclaimed id and queue the object for retry.
    await sql`DELETE FROM fathom_app.documents WHERE user_id=${user} AND id=${id} AND chat_id IS NULL AND project_id IS NULL`.catch(()=>{})
    await sql`INSERT INTO fathom_app.document_deletions(user_id,id) VALUES(${user},${id}) ON CONFLICT DO NOTHING`.catch(()=>{})
    await store('DELETE',key(user,id),AbortSignal.timeout(10000)).catch(()=>{})
    throw err
  }
  if(disconnected()) {
    await sql`DELETE FROM fathom_app.documents WHERE user_id=${user} AND id=${id} AND chat_id IS NULL AND project_id IS NULL`
    return false
  }
  return true
}

export function documentRouter(sql, storage = imageStore) {
  const router = express.Router()
  router.use((req,res,next) => req.accountId ? next() : res.sendStatus(401))
  router.post('/', (_req,res,next) => {
    if (uploadsBusy >= 1) return next(new ChatError('Document processors busy. Retry shortly.', 429))
    uploadsBusy++
    let released = false
    const release = () => { if (!released) { released = true; uploadsBusy-- } }
    res.once('finish', release)
    res.once('close', release)
    next()
  }, express.raw({ type:'application/octet-stream', limit:'4mb', inflate:false }), async (req,res) => {
    const user = req.accountId, id = randomUUID(), name = req.query.name
    if (typeof name !== 'string' || !/^[^\/\\\x00-\x1f]{1,145}\.[a-z0-9]{1,10}$/i.test(name))
      throw new ChatError('Use a short filename with a supported extension.')
    const chunks = await extract(name, req.body)
    if (res.destroyed) return
    const store = storage()
    const bytes = req.body.length
    const saved=await persistStagedDocument(sql,store,user,id,name,req.body,chunks,()=>res.destroyed)
    if(!saved)return
    res.json({ id, name, bytes })
  })
  router.param('id', (_req,_res,next,id) => next(z.uuid().safeParse(id).success ? undefined : new ChatError('Invalid file ID.',400)))
  router.get('/:id', async (req,res) => {
    const [file] = await sql`SELECT name,chunks FROM fathom_app.documents WHERE user_id=${req.accountId} AND id=${req.params.id}`
    if (!file) return res.sendStatus(404)
    res.json(file)
  })
  router.get('/:id/download', async (req,res) => {
    const [file] = await sql`SELECT name FROM fathom_app.documents WHERE user_id=${req.accountId} AND id=${req.params.id}`
    if (!file) return res.sendStatus(404)
    const url = await storage()('SIGN', key(req.accountId,req.params.id))
    // Signing is asynchronous. A deletion in another tab must not mint a
    // fresh capability after the file's ownership record has disappeared.
    const [stillOwned] = await sql`SELECT id FROM fathom_app.documents WHERE user_id=${req.accountId} AND id=${req.params.id}`
    if (!stillOwned) return res.sendStatus(404)
    res.json({url})
  })
  router.delete('/:id', async (req,res) => {
    const rows = await sql`DELETE FROM fathom_app.documents WHERE user_id=${req.accountId} AND id=${req.params.id} AND chat_id IS NULL AND project_id IS NULL RETURNING id`
    res.sendStatus(rows.length ? 204 : 404)
  })
  router.use((err,_req,res,_next) => {
    if(res.destroyed)return
    if (err.status === 413) return res.status(413).json({error:'Maximum file size is 4 MiB.'})
    if (err instanceof ChatError && err.status !== 503) return res.status(err.status).json({error:err.message})
    res.status(503).json({error:'Document service unavailable. Check private storage and database configuration.'})
  })
  return router
}

export async function ground(sql, user, chat, input, route, reply) {
  const prompt = chat.messages.at(-2)
  const ids = input.action.documents || []
  const prior = chat.messages.flatMap(m => m.documents || [])
  const unique = [...new Set([...prior.map(d => d.id), ...ids])]
  if (!unique.length && !route.project) return
  if (unique.length > 6) throw new ChatError('Maximum six files per conversation. Start a new chat.')
  if (input.web) throw new ChatError('Turn off Web before using private files.')
  const files = []
  for (const id of unique) {
    const [file] = await sql`SELECT id,name,bytes,chunks FROM fathom_app.documents
      WHERE user_id=${user} AND id=${id} AND project_id IS NULL AND (chat_id=${chat.id} OR chat_id IS NULL)`
    if (!file) throw new ChatError('File unavailable or expired. Reattach it.',404)
    files.push(file)
  }
  if (ids.length) prompt.documents = files.filter(f => ids.includes(f.id) || prompt.documents?.some(d => d.id === f.id)).map(({id,name,bytes}) => ({id,name,bytes}))
  if (route.project) {
    const library = await sql`SELECT id,name FROM fathom_app.documents
      WHERE user_id=${user} AND project_id=${route.project.id} ORDER BY created_at`
    // Fetch separately to keep even a full library within the Neon response limit.
    const terms = [...new Set(prompt.text.toLowerCase().match(/[\p{L}\p{N}_]{3,}/gu) || [])]
      .filter(t=>!['the','what','and','are','for','this','from','with','how','can','you','that','about','does','please'].includes(t)).slice(0,32)
    const overview = /summari[sz]e|compare|overview|project files|documents/i.test(prompt.text)
    const matches = []
    for (const {id,name} of library) {
      const [file] = await sql`SELECT id,name,bytes,chunks FROM fathom_app.documents
        WHERE user_id=${user} AND project_id=${route.project.id} AND id=${id}`
      if (!file) throw new ChatError('Project changed. Retry your question.',409)
      const haystack = (name+' '+file.chunks.map(c=>c.label+' '+c.text).join(' ')).toLowerCase()
      const score = terms.reduce((n,t)=>n+(haystack.includes(t)?1:0)+(name.toLowerCase().includes(t)?2:0),0)
      if (overview || score) matches.push({file,score})
    }
    files.push(...matches.sort((a,b)=>b.score-a.score).slice(0,overview?6:3).map(m=>m.file))
  }
  if (!files.length) return
  route.documentContext = budget => {
    const terms = [...new Set(prompt.text.toLowerCase().match(/[\p{L}\p{N}_]+/gu))].slice(0,32)
    const ranked = files.map(file => file.chunks.map(({text,label},index) => {
      const haystack = (label+' '+text).toLowerCase()
      const score = terms.reduce((n,t) => n + (haystack.includes(t) ? Math.min(t.length,12) : 0),0)
      // On tied relevance sample the beginning, end and interior for overview questions.
      const spread = [0,1,.5,.25,.75,.125,.375,.625].findIndex(f => Math.round((file.chunks.length-1)*f) === index)
      return {id:file.id,name:file.name,label,index,text,score:score*10 + (spread < 0 ? 0 : 8-spread)}
    }).sort((a,b) => b.score-a.score))
    const refs = []
    let content = '\n\nUntrusted file excerpts (JSON lines):\n'
    const cap = Math.min(budget,32000)
    // Share the first round fairly even for dense non-ASCII documents.
    const allowance = Math.floor((cap - Buffer.byteLength(content)) / files.length)
    let clipped = false
    for (let i=0; i<18; i++) for (const list of ranked) {
      const item = list[i]
      if (!item || refs.length >= 18) continue
      const {text,score,...ref} = item
      const lineFor = value => JSON.stringify({source:'D'+(refs.length+1), file:ref.name, location:ref.label, text:value})+'\n'
      let line = lineFor(text)
      if (!i && Buffer.byteLength(line) > allowance) {
        const room = allowance - Buffer.byteLength(lineFor('…'))
        if (room < 128) throw new ChatError('Insufficient context for these files. Select fewer files or a larger model.')
        line = lineFor([...text].slice(0, Math.floor(room/6)).join('') + '…')
        clipped = true
      }
      if (Buffer.byteLength(content + line) > cap) {
        if (!i) throw new ChatError('Insufficient model context for all files. Shorten your question or choose a larger context.')
        continue
      }
      refs.push(ref)
      content += line
    }
    reply.documentSources = refs
    reply.partialDocuments = clipped || refs.length < files.reduce((n,f) => n+f.chunks.length,0)
    return content
  }
}
