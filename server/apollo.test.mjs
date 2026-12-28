import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { Readable } from 'node:stream'
import { PGlite } from '@electric-sql/pglite'
import { readFile } from 'node:fs/promises'
import { apolloModel, apolloConfig, sharedModels, acquireApollo, apolloProtocol } from './apollo.mjs'
import { complete, contextFor, routeModel } from './completion.mjs'
import { canChat, imageOperations, visionSupport } from '../shared/chat-models.mjs'

const fake = 'wk-testFixture.ws-notARealCredential'
const ref = apolloModel.ref
beforeEach(() => {
  vi.stubEnv('APOLLO_ENABLED', 'true')
  vi.stubEnv('APOLLO_MODAL_KEY', fake)
  vi.stubEnv('APOLLO_MONTHLY_REQUEST_LIMIT', '2')
})
afterEach(() => vi.unstubAllEnvs())

it('publishes a stable text-only reference without credentials or endpoint', () => {
  expect(sharedModels({})).toEqual([apolloModel])
  expect(sharedModels({sharedKeysEnabled:false})).toEqual([])
  expect(JSON.stringify(sharedModels({}))).not.toContain(fake)
  expect(JSON.stringify(sharedModels({}))).not.toContain('modal.run')
  expect(ref).toMatch(/^[\w-]{43}$/)
  expect(canChat(apolloModel,'fathom')).toBe(true)
  expect(visionSupport(apolloModel,'fathom')).toBe('no')
  expect(imageOperations(apolloModel,'fathom')).toEqual({generate:false,edit:false})
  expect(apolloConfig({APOLLO_ENABLED:'true',APOLLO_MODAL_KEY:fake})).toBeNull()
  vi.stubEnv('APOLLO_ENABLED','false')
  expect(sharedModels({})).toEqual([])
})

it('enforces a durable shared quota and rejects overlapping requests', async () => {
  const db = new PGlite()
  try {
    await db.exec('CREATE SCHEMA fathom_app')
    await db.exec(await readFile('migrations/015-apollo-shared.sql','utf8'))
    const sql = async (strings,...values) => (await db.query(strings.reduce((s,v,i)=>s+'$'+i+v),values)).rows
    const first = await acquireApollo(sql,2)
    expect(first.status).toBe('ok')
    try { expect(await acquireApollo(sql,2)).toEqual({status:'busy'}) }
    finally { first.release() }
    const second = await acquireApollo(sql,2)
    expect(second.status).toBe('ok')
    second.release()
    expect(await acquireApollo(sql,2)).toEqual({status:'quota'})
    expect((await db.query('SELECT requests FROM fathom_app.apollo_monthly_usage')).rows).toEqual([{requests:2}])
  } finally { await db.close() }
}, 30000)

it('routes signed-in general users with independent public instructions and no image or key exposure', async () => {
  const user=randomUUID()
  const sql=vi.fn(async()=>[{registry:null}])
  const route=await routeModel(sql,user,ref)
  expect(route.apollo).toBe(true)
  await expect(routeModel(sql,user,ref,'generate')).rejects.toThrow('text chat only')
  expect(()=>contextFor(route,[{role:'user',text:'Describe',attachments:[{url:'image'}]}])).toThrow('does not accept images')
  const lease={status:'ok',release:vi.fn()}
  route.acquire=vi.fn(async()=>lease)
  const send=vi.fn(async()=>Object.assign(Readable.from([
    Buffer.from('data: {"choices":[{"delta":{"content":"Hello"}}]}\n\ndata: [DONE]\n\n')
  ]),{statusCode:200}))
  const ctx=contextFor(route,[{role:'user',text:'Say hello'}])
  expect(ctx.output).toBe(1024)
  const chunks=[]
  for await (const piece of complete(route,ctx,new AbortController().signal,send)) chunks.push(piece)
  expect(chunks.join('')).toBe('Hello')
  expect(send.mock.calls[0][0].hostname).toContain('fathom-dolphin-api')
  expect(send.mock.calls[0][1].Authorization).toBe('Bearer '+fake)
  expect(send.mock.calls[0][2].messages[0]).toEqual({role:'system',content:apolloProtocol})
  expect(lease.release).toHaveBeenCalledOnce()
  await expect(routeModel(async()=>[{registry:{sharedKeysEnabled:false}}],user,ref)).rejects.toThrow('disabled')
  vi.stubEnv('APOLLO_ENABLED','false')
  await expect(routeModel(sql,user,ref)).rejects.toThrow('unavailable')
})
