import { Router } from 'express'
import { z } from 'zod'
import { ChatError } from './completion.mjs'

const field = max => z.string().trim().max(max).refine(s => s.isWellFormed() && !s.includes('\0'))
const name = field(80).refine(Boolean)
const create = z.strictObject({name, description:field(500)})
const version = {revision:z.uuid()}
const edit = z.discriminatedUnion('type', [
  z.strictObject({...version,type:z.literal('settings'),name,description:field(500),instructions:field(4000),memory:z.boolean()}),
  z.strictObject({...version,type:z.literal('archive'),value:z.boolean()}),
  z.strictObject({...version,type:z.literal('pin'),value:z.boolean()}),
  z.strictObject({...version,type:z.literal('attach'),file:z.uuid()}),
  z.strictObject({...version,type:z.literal('remove'),file:z.uuid()}),
])

export async function projectsFor(sql,user) {
  return sql`SELECT p.id,p.name,p.description,p.instructions,p.memory,p.pinned,p.archived,p.revision,
    (SELECT coalesce(jsonb_agg(jsonb_build_object('id',d.id,'name',d.name,'size',d.bytes,'type','application/octet-stream')
      ORDER BY d.created_at),'[]') FROM fathom_app.documents d WHERE d.user_id=p.user_id AND d.project_id=p.id) files
    FROM fathom_app.projects p WHERE p.user_id=${user} ORDER BY archived,pinned DESC,lower(name),id`
}

export async function activeProject(sql,user,id) {
  const [row] = await sql`SELECT id,instructions,memory,revision,archived FROM fathom_app.projects
    WHERE user_id=${user} AND id=${id}`
  if (!row) throw new ChatError('Project unavailable. Reload your conversations.',404)
  if (row.archived) throw new ChatError('Restore this project before continuing.',409)
  return row
}

export function projectRouter(sql) {
  const router = Router()
  router.use((req,res,next)=>req.accountId ? next() : res.sendStatus(401))
  router.param('id',(_req,_res,next,id)=>next(z.uuid().safeParse(id).success ? undefined : new ChatError('Invalid project.',400)))
  function parse(schema,input) {
    const result = schema.safeParse(input)
    if (!result.success) throw new ChatError('Check project fields and length limits.',400)
    return result.data
  }
  function respond(res,rows) {
    if (!rows.length) throw new ChatError('Project or file unavailable, changed or full. Reload before retrying.',409)
    res.json(rows[0])
  }
  router.post('/',async(req,res)=>{
    const {name,description} = parse(create,req.body)
    const rows = await sql`INSERT INTO fathom_app.projects(user_id,name,description)
      SELECT ${req.accountId},${name},${description} WHERE
      (SELECT count(*) FROM fathom_app.projects WHERE user_id=${req.accountId}) < 100 RETURNING id,revision`
    if (!rows.length) throw new ChatError('Limit of 100 projects reached.',409)
    respond(res,rows)
  })
  router.patch('/:id',async(req,res)=>{
    const user=req.accountId, id=req.params.id
    const change=parse(edit,req.body)
    const {revision,type,file}=change
    if (type==='attach' || type==='remove') {
      // Serialize file changes through the same optimistic revision as settings.
      const rows = type==='attach'
        ? await sql`WITH target AS (UPDATE fathom_app.projects SET revision=gen_random_uuid()
            WHERE user_id=${user} AND id=${id} AND revision=${revision} AND NOT archived
            AND (SELECT count(*) FROM fathom_app.documents WHERE user_id=${user} AND project_id=${id}) < 6
            AND EXISTS (SELECT FROM fathom_app.documents WHERE user_id=${user} AND id=${file} AND chat_id IS NULL AND project_id IS NULL)
            RETURNING revision)
          UPDATE fathom_app.documents SET project_id=${id} FROM target WHERE user_id=${user} AND id=${file}
          AND chat_id IS NULL AND project_id IS NULL RETURNING target.revision`
        : await sql`WITH target AS (UPDATE fathom_app.projects SET revision=gen_random_uuid()
            WHERE user_id=${user} AND id=${id} AND revision=${revision} AND NOT archived
            AND EXISTS (SELECT FROM fathom_app.documents WHERE user_id=${user} AND id=${file} AND project_id=${id})
            RETURNING revision)
          DELETE FROM fathom_app.documents USING target WHERE user_id=${user} AND project_id=${id} AND id=${file}
          RETURNING target.revision`
      return respond(res,rows)
    }
    const rows = await sql`UPDATE fathom_app.projects SET revision=gen_random_uuid(),
      name=coalesce(${change.name??null},name), description=coalesce(${change.description??null},description),
      instructions=coalesce(${change.instructions??null},instructions),memory=coalesce(${change.memory??null},memory),
      archived=coalesce(${type==='archive'?change.value:null},archived),pinned=coalesce(${type==='pin'?change.value:null},pinned)
      WHERE user_id=${user} AND id=${id} AND revision=${revision} AND (NOT archived OR ${type==='archive'}) RETURNING id,revision`
    respond(res,rows)
  })
  router.delete('/:id',async(req,res)=>{
    const {revision}=parse(z.strictObject(version),req.body)
    respond(res,await sql`DELETE FROM fathom_app.projects WHERE user_id=${req.accountId} AND id=${req.params.id}
      AND revision=${revision} RETURNING id`)
  })
  router.use((err,_req,res,_next)=>{
    if (err instanceof ChatError) return res.status(err.status).json({error:err.message})
    if (err.code==='P9001') return res.status(409).json({error:'Wait for active project chats to finish.'})
    res.status(503).json({error:'Could not update project. Reload and try again.'})
  })
  return router
}
