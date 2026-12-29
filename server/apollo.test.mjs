import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { Readable } from 'node:stream'
import { PGlite } from '@electric-sql/pglite'
import { readFile } from 'node:fs/promises'
import { apolloModel, apolloConfig, acquireApollo, apolloProtocol, moderateApollo } from './apollo.mjs'
import { complete, contextFor, routeModel } from './completion.mjs'
import { canChat, imageOperations, visionSupport } from '../shared/chat-models.mjs'

import { generalCatalog } from './general-models.mjs'
const sharedModels = registry => generalCatalog(randomUUID(), registry).sharedModels

const fake = 'wk-testFixture.ws-notARealCredential'
const ref = apolloModel.ref
beforeEach(() => {
  vi.stubEnv('APOLLO_ENABLED', undefined)
  vi.stubEnv('APOLLO_MODAL_KEY', fake)
  vi.stubEnv('APOLLO_MODERATION_KEY','sk-testFixtureNotARealCredential')
  vi.stubEnv('APOLLO_MONTHLY_REQUEST_LIMIT', '2')
})
afterEach(() => vi.unstubAllEnvs())

it('publishes a stable text-only reference without credentials or endpoint', () => {
  expect(sharedModels({})).toEqual([{...apolloModel,provider:'fathom_apollo'}])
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
  route.moderate=vi.fn(async()=>true)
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
  expect(route.moderate).toHaveBeenCalledTimes(2)
  expect(route.moderate.mock.calls[1][0]).toBe('Hello')
  route.moderate.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
  const blocked=[]
  await expect((async()=>{for await(const chunk of complete(route,ctx,new AbortController().signal,send)) blocked.push(chunk)})()).rejects.toThrow('could not complete')
  expect(blocked).toEqual([])
  route.moderate.mockRejectedValueOnce(new Error('offline'))
  const calls=send.mock.calls.length
  await expect((async()=>{for await(const _ of complete(route,ctx,new AbortController().signal,send)) {}})()).rejects.toThrow('safety check unavailable')
  expect(send.mock.calls.length).toBe(calls)
  await expect(routeModel(async()=>[{registry:{sharedKeysEnabled:false}}],user,ref)).rejects.toThrow('disabled')
  vi.stubEnv('APOLLO_ENABLED','false')
  await expect(routeModel(sql,user,ref)).rejects.toThrow('unavailable')
})

it('validates the independent moderation response and uses only its dedicated credential', async () => {
  const key='sk-testFixtureNotARealCredential'
  const request=vi.fn(async()=>({ok:true,json:async()=>({results:[{flagged:false}]})}))
  expect(await moderateApollo(key,'Explain photosynthesis.',undefined,request)).toBe(true)
  expect(request.mock.calls[0][0]).toBe('https://api.openai.com/v1/moderations')
  expect(request.mock.calls[0][1].headers.Authorization).toBe('Bearer '+key)
  expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({model:'omni-moderation-latest',input:'Explain photosynthesis.'})
  request.mockResolvedValueOnce({ok:true,json:async()=>({results:[{flagged:true}]})})
  expect(await moderateApollo(key,'Policy test fixture.',undefined,request)).toBe(false)
  request.mockResolvedValueOnce({ok:true,json:async()=>({results:[]})})
  await expect(moderateApollo(key,'Policy test fixture.',undefined,request)).rejects.toThrow('invalid')
})

it('reviews voice prefixes before speaking, withholding a rejected continuation',async()=>{
  const route=await routeModel(async()=>[{registry:null}],randomUUID(),ref)
  route.voice=true
  route.acquire=async()=>({status:'ok',release(){}})
  const reviews=[]
  route.moderate=async text=>{reviews.push(text);return !text.includes('Rejected')}
  const chunk=content=>Buffer.from('data: '+JSON.stringify({choices:[{delta:{content}}]})+'\n\n')
  const send=async()=>Object.assign(Readable.from([chunk('Hello. '),chunk('Rejected.'),Buffer.from('data: [DONE]\n\n')]),{statusCode:200})
  const output=[]
  const read=async()=>{
    for await(const piece of complete(route,contextFor(route,[{role:'user',text:'Hi'}]),new AbortController().signal,send))
      output.push(piece)
  }
  await expect(read()).rejects.toThrow('could not complete')
  expect(output.join('')).toBe('Hello. ')
  expect(reviews.slice(1)).toEqual(['Hello. ','Hello. Rejected.'])
})
