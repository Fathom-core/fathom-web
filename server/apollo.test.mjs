import { readFile } from 'node:fs/promises'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { Readable } from 'node:stream'
import { apolloModel, apolloConfig, acquireApollo, moderateApollo } from './apollo.mjs'
import { complete, contextFor, routeModel } from './completion.mjs'
import { canChat, imageOperations, visionSupport } from '../shared/chat-models.mjs'

import { generalCatalog } from './general-models.mjs'
const sharedModels = registry => generalCatalog(randomUUID(), registry).sharedModels

const fake = 'wk-testFixture.ws-notARealCredential'
const ref = apolloModel.ref
beforeEach(() => {
  vi.stubEnv('APOLLO_ENABLED', undefined)
  vi.stubEnv('APOLLO_MODAL_KEY', fake)
  vi.stubEnv('APOLLO_MODERATION_KEY', undefined)
  vi.stubEnv('APOLLO_MONTHLY_REQUEST_LIMIT', undefined)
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
  expect(apolloConfig({APOLLO_ENABLED:'true',APOLLO_MODAL_KEY:fake})).toMatchObject({key:fake})
  expect(apolloConfig({APOLLO_ENABLED:'true'})).toBeNull()
  vi.stubEnv('APOLLO_ENABLED','false')
  expect(sharedModels({})).toEqual([])
})

it('allows successive requests without a shared usage ceiling while protecting the single GPU', () => {
  const release = acquireApollo()
  try {
    expect(typeof release).toBe('function')
    expect(acquireApollo()).toBeNull()
  } finally { release?.() }
  for(let request=0;request<3;request++) acquireApollo()()
})

it('routes signed-in general users with the shared system protocol and no image or key exposure', async () => {
  const user=randomUUID()
  const sql=vi.fn(async()=>[{registry:null}])
  const route=await routeModel(sql,user,ref)
  expect(route.apollo).toBe(true)
  await expect(routeModel(sql,user,ref,'generate')).rejects.toThrow('text chat only')
  expect(()=>contextFor(route,[{role:'user',text:'Describe',attachments:[{url:'image'}]}])).toThrow('does not accept images')
  expect(route.moderate).toBeUndefined()
  await expect(routeModel(sql,null,ref)).rejects.toThrow('Sign in required')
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
  expect(send.mock.calls[0][2].messages[0]).toEqual({role:'system',content:await readFile('server/system_protocol.txt','utf8')})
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

it('streams Apollo voice text without waiting for a final response',async()=>{
  const route=await routeModel(async()=>[{registry:null}],randomUUID(),ref)
  route.voice=true
  const chunk=content=>Buffer.from('data: '+JSON.stringify({choices:[{delta:{content}}]})+'\n\n')
  let firstConsumed=false
  async function* stream() {
    yield chunk('Hello. ')
    expect(firstConsumed).toBe(true)
    yield chunk('How are you?')
    yield Buffer.from('data: [DONE]\n\n')
  }
  const send=async()=>Object.assign(stream(),{statusCode:200})
  const output=[]
  for await(const piece of complete(route,contextFor(route,[{role:'user',text:'Hi'}]),new AbortController().signal,send)) {
    output.push(piece)
    firstConsumed=true
  }
  expect(output.join('')).toBe('Hello. How are you?')
})
