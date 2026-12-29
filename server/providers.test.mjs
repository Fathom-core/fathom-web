import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import express from 'express'
import { randomBytes, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { providerRouter } from './providers.mjs'
import { baseFor, discover, resolvePublic } from './discovery.mjs'
import { identify } from '../shared/providers.mjs'
import { canChat, imageOperations, toolSupport, visionSupport } from '../shared/chat-models.mjs'

const alice = randomUUID(), bob = randomUUID()
const first = randomUUID(), second = randomUUID()
const db = new PGlite()
const upstream = vi.fn(async (_url, headers) =>
  [first, second].includes(headers.Authorization?.slice(7))
    ? { status: 200, body: { data: [{ id: 'shared' }, { id: 'off', active: false }] } }
    : { status: 401, body: { error: headers.Authorization } })
let server
beforeAll(async () => {
  vi.stubEnv('PROVIDER_ENCRYPTION_KEY', randomBytes(32).toString('base64'))
  await db.exec('create schema neon_auth; create table neon_auth."user" (id uuid primary key)')
  await db.query('insert into neon_auth."user" values ($1), ($2)', [alice, bob])
  for (const file of ['001-account-preferences', '002-provider-engine', '012-provider-usage','017-model-activity','016-flux-pilot','015-apollo-shared'])
    await db.exec(await readFile('migrations/' + file + '.sql', 'utf8'))
  const sql = async (strings, ...args) => (await db.query(
    strings.reduce((s, v, i) => s + '$' + i + v), args)).rows
  const app = express()
  app.use(express.json(), (req, _res, next) => { req.accountId = req.headers.user; next() })
  app.use(providerRouter(sql, (p, url, key) => discover(p, url, key, upstream)))
  await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve) })
}, 30000)
afterAll(async () => { server?.close(); await db.close(); vi.unstubAllEnvs() })

async function api(user, command, status = 200) {
  const response = await fetch('http://127.0.0.1:' + server.address().port, {
    headers: { user, 'Content-Type': 'application/json' },
    method: command ? 'POST' : 'GET', body: JSON.stringify(command),
  })
  const text = await response.text()
  expect(text).not.toContain(first)
  expect(text).not.toContain(second)
  expect(text).not.toContain('"secret"')
  expect(response.status, text).toBe(status)
  return status === 401 ? null : JSON.parse(text)
}

it('requires an account and explicit routing for ambiguous keys, without probing', async () => {
  await api('', undefined, 401)
  expect(identify('sk-' + first)).toBe('')
  expect(identify('AIza' + first)).toBe('')
  expect(identify('sk-or-v1-' + first)).toBe('openrouter')
  expect(identify('sk-evomap-' + second)).toBe('evomap')
  expect(identify('gsk_' + 'a'.repeat(52))).toBe('groq')
  await api(alice, { action: 'connect', key: first }, 422)
  await api(alice, { action: 'connect', provider: 'groq', key: 'sk-or-v1-' + first }, 422)
  expect(upstream).not.toHaveBeenCalled()
})

it('authenticates, encrypts, reloads and isolates catalogs, preferences and key changes', async () => {
  const connect = { action: 'connect', provider: 'groq', key: first }
  const invalid = randomUUID()
  expect(JSON.stringify(await api(alice, { ...connect, key: invalid }, 422))).not.toContain(invalid)
  expect((await api(alice)).connections).toEqual([])
  const { connections: [c] } = await api(alice, connect)
  expect(c.mask).toBe('••••' + first.slice(-4))
  expect(c.models).toHaveLength(1)
  const { connections: [, other] } = await api(alice, { ...connect, provider: 'openrouter', key: second })
  const model = c.models[0].ref
  expect(other.models[0].ref).not.toBe(model)
  const stored = async () => JSON.stringify((await db.query('select registry from fathom_app.provider_accounts')).rows)
  expect(await stored()).not.toContain(first)
  expect(await stored()).not.toContain(second)
  const favorite = { action: 'favorite', model, enabled: true }
  const select = { action: 'default', model }
  await api(alice, favorite)
  await api(alice, select)
  expect(await api(alice)).toMatchObject({ defaultModel: model, favoriteModels: [model] })
  const replace = { action: 'replace', id: c.id, key: second }
  const reconnect = { action: 'reconnect', id: c.id }
  const remove = { action: 'remove', id: c.id }
  const calls = upstream.mock.calls.length
  for (const cmd of [favorite, select, replace, reconnect, remove]) await api(bob, cmd, 422)
  expect(upstream).toHaveBeenCalledTimes(calls)
  expect(await api(bob)).toEqual({ generalModels:expect.any(Array), connections: [], favoriteModels: [], defaultModel: '' })
  await api(alice, { ...replace, key: invalid }, 422)
  await api(alice, reconnect)
  expect(upstream.mock.lastCall[1].Authorization).toBe('Bearer ' + first)
  await api(alice, replace)
  await api(alice, reconnect)
  expect(upstream.mock.lastCall[1].Authorization).toBe('Bearer ' + second)
  expect((await api(alice)).defaultModel).toBe(model)
  expect(await api(alice, remove)).toEqual({ generalModels:expect.any(Array), connections: [other], defaultModel: '', favoriteModels: [] })
  await api(alice, reconnect, 422)
  expect(await stored()).not.toContain(c.id)
})

it('uses documented catalogs, preserves IDs and only reports returned capabilities', async () => {
  const endpoints = {
    evomap: 'tokenhub.evomap.ai/v1/models', evomap_gateway: 'api.evomap.ai/v1/models', groq: 'api.groq.com/openai/v1/models',
    openai: 'api.openai.com/v1/models', openrouter: 'openrouter.ai/api/v1/models/user',
    freeai: 'www.freeai.com/api/v1/models', agentrouter: 'agentrouter.org/v1/models',
  }
  for (const [provider, endpoint] of Object.entries(endpoints)) {
    const models = await discover(provider, '', first, upstream)
    expect(upstream.mock.lastCall[0].href).toBe('https://' + endpoint + (provider === 'openrouter' ? '?output_modalities=all' : ''))
    expect(models[0].capabilities).toEqual([])
  }
  const models = await discover('gemini', '', first, async (url, headers) => {
    expect(url.origin + url.pathname).toBe('https://generativelanguage.googleapis.com/v1beta/models')
    expect(headers['x-goog-api-key']).toBe(first)
    return { status: 200, body: url.search ? { models: [{ name: 'models/two' }] } : {
      models: [{ name: 'models/one', displayName: 'One', supportedGenerationMethods: ['embedContent'] }],
      nextPageToken: 'more',
    } }
  })
  expect(models).toMatchObject([{ id: 'one', name: 'One', capabilities: ['embedContent'] }, { id: 'two' }])
  const data = [{ id: 'a/b', architecture: { input_modalities: ['image'] }, supported_parameters: ['tools'] }]
  expect((await discover('openrouter', '', first, async () => ({ status: 200, body: { data } })))[0]
    .capabilities).toEqual(['Input: image', 'tools'])
})

it('rejects unsafe destinations, public catalogs, redirects and reflected keys', async () => {
  for (const url of ['http://example.com', 'https://localhost', 'https://127.1', 'https://[::1]',
    'https://host.test:8080', 'https://a@host.test', 'https://a.test/?secret', 'https://a.test/../v1'])
    expect(() => baseFor('custom', url)).toThrow()
  for (const address of ['10.1.0.1', '169.254.169.254', '::ffff:127.0.0.1', 'fc00::1', '::1'])
    await expect(resolvePublic('a.test', async () => [{ address: '8.8.8.8' }, { address }])).rejects.toThrow()
  const base = 'https://example.com/api/v1/'
  expect(await discover('custom', base, first, upstream)).toHaveLength(1)
  expect(upstream.mock.lastCall[0].href).toBe(base + 'models')
  for (const status of [200, 302]) {
    const send = vi.fn(async () => ({ status }))
    await expect(discover('custom', base, first, send)).rejects.toThrow()
    expect(send).toHaveBeenCalledTimes(1)
    expect(send.mock.calls[0][1].Authorization).not.toContain(first)
  }
  await expect(discover('groq', '', first, async () => ({
    status: 200, body: { data: [{ id: first }] },
  }))).rejects.toThrow('Invalid provider metadata')
})

it('gives safe, specific EvoMap failures without trying another endpoint or leaking keys', async () => {
  const token = 'sk-evomap-' + randomUUID()
  const cases = [
    [403, { cloudflare_error: true, error_code: 1010 }, 'blocked the server request'],
    [401, { error: { type: 'token_not_found_in_db' } }, 'rejected this API key'],
    [400, { error: { type: 'budget_exceeded' } }, 'budget limit reached'],
    [403, { error: { type: 'key_model_access_denied' } }, 'Enable Model requests'],
    [403, { error: { type: 'model_delisted' } }, 'delisted model'],
    [403, {}, 'denied server model access'],
  ]
  for (const [status, body, message] of cases) {
    const send = vi.fn(async () => ({ status, body: { ...body, message: token } }))
    await expect(discover('evomap', '', token, send)).rejects.toThrow(message)
    expect(send).toHaveBeenCalledTimes(1)
    expect(send.mock.lastCall[0].href).toBe('https://tokenhub.evomap.ai/v1/models')
  }
})

it('routes EvoMap gateway keys only to the explicitly chosen issuer', async () => {
  const key = 'sk-evomap-' + randomUUID()
  const send = vi.fn(async () => ({ status: 200, body: { data: [{ id: 'example-model' }] } }))
  await expect(discover('evomap_gateway', '', key, send)).resolves.toHaveLength(1)
  expect(send).toHaveBeenCalledTimes(1)
  expect(send.mock.lastCall[0].href).toBe('https://api.evomap.ai/v1/models')
  expect(send.mock.lastCall[1].Authorization).toBe('Bearer ' + key)
  await expect(discover('evomap', '', key, send)).resolves.toHaveLength(1)
  expect(send).toHaveBeenCalledTimes(2)
  expect(send.mock.lastCall[0].href).toBe('https://tokenhub.evomap.ai/v1/models')
  await expect(discover('openai', '', key, send)).rejects.toThrow('signature')
  expect(send).toHaveBeenCalledTimes(2)
})

it('normalizes typed modalities and derives useful focus labels from arbitrary provider metadata', async () => {
  const models = await discover('agentrouter', '', first, async () => ({status:200,body:{data:[
    {id:'new-coder',name:'New Coder',input_modalities:[{type:'text'},{type:'image'}],output_modalities:[{type:'text'}],description:'Optimized for programming and writing. Low latency.',capabilities:{reasoning:{supported:true}}},
    {id:'new-generator',architecture:{modality:'text->image'},description:'Image generation'},
    {id:'new-unknown',description:'Private model'}
  ]}}))
  expect(models[0]).toMatchObject({capabilities:expect.arrayContaining(['Input: text','Input: image','Output: text','Reasoning']),focus:expect.arrayContaining(['Coding','Writing','Fast responses','Reasoning'])})
  expect(models[1]).toMatchObject({capabilities:['Input: text','Output: image'],focus:['Image creation']})
  expect(models[2].focus).toBeUndefined()
  const raw=JSON.stringify(models)
  expect(raw).not.toContain('Optimized for programming')
})

it('normalizes negative tool capability flags without inferring support for unknown catalogs', async () => {
  const list = async () => ({ status: 200, body: { data: [
    { id: 'unsupported', supports_function_calling: false },
    { id: 'explicit', capabilities: { tools: true } },
    { id: 'unknown' },
  ] } })
  const models = await discover('groq', '', first, list)
  expect(models.map(m => m.capabilities)).toEqual([['No tools'],['Tool use'],[]])
})

it('verifies Venice keys separately from the public catalog without inference or charges', async () => {
  const fixture = { id: 'demo-text-model', type: 'text', model_spec: {
    name: 'Demo model', availableContextTokens: 1000000,
    capabilities: { supportsFunctionCalling: true, supportsVision: true, supportsReasoning: true, optimizedForCode: true },
  } }
  const send = vi.fn(async (url, headers) => {
    expect(url.origin).toBe('https://api.venice.ai')
    expect(headers.Authorization).toBe('Bearer ' + first)
    if (url.pathname.endsWith('/rate_limits')) return { status: 200, body: { data: { accessPermitted: true } } }
    expect(url.pathname + url.search).toBe('/api/v1/models?type=text')
    return { status: 200, body: { data: [fixture, { ...fixture, id: 'offline', model_spec: { offline:true } }, { ...fixture, id: 'video', type: 'video' }] } }
  })
  const [m] = await discover('venice', '', first, send)
  expect(m).toMatchObject({ id: fixture.id, name: 'Demo model', context: '1000000 context tokens' })
  expect(m.capabilities).toEqual(expect.arrayContaining(['Tool use', 'Vision', 'Reasoning', 'Coding', 'Output: text']))
  expect(send).toHaveBeenCalledTimes(2)
  const denied = vi.fn(async () => ({ status: 401 }))
  await expect(discover('venice', '', first, denied)).rejects.toThrow('Venice rejected')
  expect(denied).toHaveBeenCalledTimes(1)
  const unfunded = await discover('venice', '', first, async url => url.pathname.endsWith('/rate_limits')
    ? { status: 200, body: { data: { accessPermitted: false } } }
    : { status: 200, body: { data: [fixture] } })
  expect(unfunded[0].capabilities).toContain('No inference access')
})

it('discovers Malibu authenticated text routes and excludes media and offline models', async () => {
  const send = vi.fn(async (url, headers) => {
    expect(url.href).toBe('https://api.malibu.tech/v1/models')
    if (headers.Authorization !== 'Bearer ' + first) return { status: 401 }
    return { status: 200, body: { data: [
      { id: 'demo-chat', max_context_tokens: 200000, provider_count: 1, capabilities: { tool_calling: true } },
      { id: 'demo-video', modality: 'video' },
      { id: 'demo-offline', provider_count: 0 },
    ] } }
  })
  const models = await discover('malibu', '', first, send)
  expect(models).toHaveLength(1)
  expect(models[0]).toMatchObject({ id: 'demo-chat', context: '200000 context tokens' })
  expect(models[0].capabilities).toContain('Tool use')
  expect(send).toHaveBeenCalledTimes(2)
  await expect(discover('malibu', '', first, async () => ({ status: 200 }))).rejects.toThrow('must reject invalid')
})
it('labels Kitani public catalog as unverified and never calls metered inference on connect', async () => {
  const send = vi.fn(async (url, headers) => {
    expect(url.href).toBe('https://api.kitani.ai/v1/models')
    expect(headers.Authorization).toBe('Bearer ' + first)
    return { status: 200, body: { data: [{ id: 'demo-chat', capabilities: ['reasoning','tool_calling'] }, { id: 'demo-image', modality: 'image' }] } }
  })
  const models = await discover('kitani', '', first, send)
  expect(models).toHaveLength(1)
  expect(models[0].capabilities).toContain('Catalog only; key not verified')
  expect(send).toHaveBeenCalledTimes(1)
  await expect(discover('kitani', '', first, async () => ({ status: 401 }))).rejects.toThrow('Access denied')
})

it('authenticates CLōD on its canonical endpoint and enriches the exact live IDs without forwarding the secret', async () => {
  const key = 'clod_' + randomUUID()
  const apiModels = [
    {id:'clod/gemma',modality:'chat',context_length:256000,max_output_tokens:-1,supports_vision:true,supports_tools:true},
    {id:'clod/paid',modality:'chat',context_length:8192,max_output_tokens:512,supports_vision:false,supports_tools:false},
    {id:'clod/paint',modality:'image',capabilities:['image_edit']},
    {id:'clod/vid',modality:'video'},
    {id:'clod/unknown',modality:'chat'},
  ]
  const metadata = [
    {id:'clod/gemma',display_name:'Gemma',free:true,types:[{key:'text-text'},{key:'image-text'}]},
    {id:'clod/paid',display_name:'Paid chat',free:false,types:[{key:'text-text'}]},
    {id:'clod/paint',display_name:'Painter',free:false,types:[{key:'text-image'},{key:'image-image'}]},
    {id:'clod/vid',display_name:'Video',free:false,types:[{key:'text-video'}]},
    {id:'clod/public-only',display_name:'Not authenticated catalog',free:true},
  ]
  const send = vi.fn(async (url, headers) => {
    if (url.href === 'https://app.clod.io/models.json') {
      expect(headers.Authorization).toBeUndefined()
      return {status:200,body:{models:metadata}}
    }
    expect(url.href).toBe('https://api.clod.io/v1/models')
    expect(headers['x-clod-api-version']).toBe('2')
    return headers.Authorization === 'Bearer ' + key ? {status:200,body:{data:apiModels}} : {status:401}
  })
  expect(identify(key)).toBe('clod')
  expect(baseFor('clod')).toBe('https://api.clod.io/v1')
  expect(() => baseFor('clod','https://example.org')).toThrow()
  const models = await discover('clod','',key,send)
  const [free,paid,paint,video,unknown] = models
  expect(models).toHaveLength(5)
  expect(free).toMatchObject({id:'clod/gemma',name:'Gemma',billing:'free_allowance',context:'256000 context tokens'})
  expect(visionSupport(free,'clod')).toBe('yes')
  expect(toolSupport(free,'clod')).toBe('yes')
  expect(paid).toMatchObject({billing:'metered',maxOutput:512})
  expect(visionSupport(paid,'clod')).toBe('no')
  expect(toolSupport(paid,'clod')).toBe('no')
  expect(imageOperations(paint,'clod')).toEqual({generate:true,edit:true})
  expect(canChat(video,'clod')).toBe(false)
  expect(canChat(paint,'clod')).toBe(false)
  expect(unknown.billing).toBe('unknown')
  expect(JSON.stringify(models)).not.toContain(key)
  expect(send).toHaveBeenCalledTimes(3)
  await expect(discover('custom','https://example.org',key,send)).rejects.toThrow('signature')
  const publicCatalog = vi.fn(async()=>({status:200,body:{data:apiModels}}))
  await expect(discover('clod','',key,publicCatalog)).rejects.toThrow('reject invalid bearer')
  expect(publicCatalog).toHaveBeenCalledTimes(1)
  const offline = vi.fn(async (url,headers) => url.hostname==='app.clod.io' ? {status:503}
    : headers.Authorization==='Bearer '+key ? {status:200,body:{data:apiModels}} : {status:401})
  const fallback = await discover('clod','',key,offline)
  expect(fallback.every(m=>m.billing==='unknown')).toBe(true)
  expect(imageOperations(fallback[2],'clod').generate).toBe(false)
  expect(imageOperations(fallback[2],'clod').edit).toBe(true)
})

it('bounds concurrent catalog work without blocking read/remove and releases the slot after failure', async () => {
  const enter = Promise.withResolvers(), release = Promise.withResolvers()
  const before = upstream.mock.calls.length
  upstream.mockImplementationOnce(async () => {
    enter.resolve()
    await release.promise
    return {status:503}
  })
  const connect = {action:'connect',provider:'groq',key:first}
  const pending = api(bob,connect,422)
  await enter.promise
  try {
    expect((await api(bob,connect,429)).error).toContain('discovery is busy')
    expect((await api(bob)).connections).toEqual([])
    const catalog = await api(alice)
    expect(catalog.connections.length).toBeGreaterThan(0)
    await api(alice,{action:'remove',id:catalog.connections[0].id})
    expect(upstream.mock.calls.length).toBe(before+1)
  } finally { release.resolve() }
  await pending
  expect((await api(bob,connect)).connections).toHaveLength(1)
})

it('reports probe rate limits and rejects reflected credentials after normalization', async () => {
  const mixed = 'Secret-ABCD-123456'
  const echo = vi.fn(async()=>({ status:200, body:{data:[{id:'safe',input_modalities:[mixed]}]} }))
  await expect(discover('groq','',mixed,echo)).rejects.toThrow('Invalid provider metadata')
  const malformed = vi.fn(async()=>({status:200,body:{data:[{id:'bad\ud800'}]}}))
  await expect(discover('groq','',mixed,malformed)).rejects.toThrow('Invalid provider metadata')
  for(const [status,message] of [[429,'rate limit'],[503,'temporarily unavailable']]){
    const probe=vi.fn(async()=>({status}))
    await expect(discover('custom','https://example.org/v1',mixed,probe)).rejects.toThrow(message)
    expect(probe).toHaveBeenCalledTimes(1)
    expect(probe.mock.calls[0][1].Authorization).not.toContain(mixed)
  }
})

it('limits discovery globally to four active catalog calls across separate accounts',async()=>{
  const users=Array.from({length:5},()=>randomUUID())
  for(const user of users) await db.query('insert into neon_auth."user" values ($1)',[user])
  const entered=Promise.withResolvers(), release=Promise.withResolvers()
  let active=0
  for(let i=0;i<4;i++)upstream.mockImplementationOnce(async()=>{
    if(++active===4)entered.resolve()
    await release.promise
    return {status:200,body:{data:[{id:'demo'}]}}
  })
  const connect={action:'connect',provider:'groq',key:first}
  const started=users.slice(0,4).map(user=>api(user,connect))
  await entered.promise
  try {
    expect((await api(users[4],connect,429)).error).toContain('busy')
    expect(active).toBe(4)
  }finally{release.resolve()}
  await Promise.all(started)
  expect((await api(users[4],connect)).connections).toHaveLength(1)
})

it('rejects malformed Gemini model IDs which would alter the API path',async()=>{
  for(const name of ['models/../files','models/normal?alt=foo','models/normal#fragment','models/normal%2fsecret']){
    await expect(discover('gemini','',first,async()=>({status:200,body:{models:[{name}]}}))).rejects.toThrow('Invalid provider metadata')
  }
})

it('persists the free general-key preference account-locally without changing personal BYOK', async () => {
  const original=await api(alice)
  const other=await api(bob)
  const calls=upstream.mock.calls.length
  expect(await api(alice,{action:'shared-keys',enabled:false})).toEqual({...original,generalModels:original.generalModels.map(item=>({...item,enabled:false})),sharedKeysEnabled:false})
  expect(await api(alice)).toEqual({...original,generalModels:original.generalModels.map(item=>({...item,enabled:false})),sharedKeysEnabled:false})
  expect(await api(bob)).toEqual(other)
  await api(alice,{action:'shared-keys',enabled:'true'},422)
  expect(await api(alice,{action:'shared-keys',enabled:true})).toEqual({...original,sharedKeysEnabled:true})
  expect(upstream).toHaveBeenCalledTimes(calls)
})

it('isolates measured usage to current account-owned keys and resets on replacement only', async () => {
  const {recordProviderUsage,reportedTokens}=await import('./provider-usage.mjs')
  await api(alice,{action:'connect',provider:'groq',key:first})
  // Select the new Groq connection rather than assuming registry order.
  const [stored]= (await db.query('SELECT registry FROM fathom_app.provider_accounts WHERE user_id=$1',[alice])).rows
  const key=stored.registry.connections.at(-1)
  expect(key.usageId).toBeTruthy()
  const sql=async(strings,...args)=>(await db.query(strings.reduce((s,v,i)=>s+'$'+i+v),args)).rows
  await recordProviderUsage(sql,alice,key.usageId,'chat',reportedTokens({usage:{prompt_tokens:8,completion_tokens:4}}))
  await recordProviderUsage(sql,alice,key.usageId,'chat',undefined)
  await recordProviderUsage(sql,alice,key.usageId,'image',reportedTokens({usageMetadata:{totalTokenCount:3}}))
  await recordProviderUsage(sql,alice,key.usageId,'speech',undefined)
  const usage=async(user,status=200)=>{
    const response=await fetch('http://127.0.0.1:'+server.address().port+'/usage',{headers:{user}})
    expect(response.status).toBe(status)
    return status===200?response.json():null
  }
  await usage('',401)
  const bobUsage=(await usage(bob)).connections
  expect(bobUsage.some(c=>c.id===key.id)).toBe(false)
  expect(bobUsage.every(c=>c.chatRequests==='0'&&c.reportedTokens==='0')).toBe(true)
  const expected={id:key.id,chatRequests:'2',imageRequests:'1',speechRequests:'1',tokenReports:'2',reportedTokens:'15'}
  expect((await usage(alice)).connections).toContainEqual(expected)
  await api(alice,{action:'reconnect',id:key.id})
  expect((await usage(alice)).connections).toContainEqual(expected)
  await api(alice,{action:'replace',id:key.id,key:second})
  expect((await usage(alice)).connections).toContainEqual({id:key.id,chatRequests:'0',imageRequests:'0',speechRequests:'0',tokenReports:'0',reportedTokens:'0'})
  await api(alice,{action:'remove',id:key.id})
  expect((await usage(alice)).connections.some(c=>c.id===key.id)).toBe(false)
  expect(reportedTokens({usage:{total_tokens:-1}})).toBeUndefined()
  expect(reportedTokens({usage:{total_tokens:'42'}})).toBeUndefined()
  expect(reportedTokens({usage:{prompt_tokens:4}})).toBeUndefined()
})

it('keeps general preferences separate from release gates and enforces them on direct routes',async()=>{
  const {routeModel}=await import('./completion.mjs')
  const sql=async(s,...values)=>(await db.query(s.reduce((q,v,i)=>q+'$'+i+v),values)).rows
  const before=await api(alice)
  expect(before.generalModels.map(m=>[m.name,m.enabled,m.available])).toEqual([
    ['Apollo 1.0',true,false],['Apollo Vision',true,false]])
  const settings={APOLLO_ENABLED:'true', APOLLO_MODAL_KEY:'wk-test.ws-test', APOLLO_MONTHLY_REQUEST_LIMIT:'1',
    APOLLO_MODERATION_KEY:'sk-restricted-fixture',APOLLO_VISION_PUBLIC:'true',
    CF_WORKERS_AI_ACCOUNT_ID:'a'.repeat(32), CF_WORKERS_AI_TOKEN:randomUUID(), FATHOM_IMAGE_PILOT_DAILY_LIMIT:'1'}
  for (const [name,value] of Object.entries(settings)) vi.stubEnv(name,value)
  expect((await api(alice)).sharedModels.map(m=>m.name)).toEqual(['Apollo 1.0'])
  vi.stubEnv('APOLLO_VISION_PUBLIC_VERIFIED','true')
  const catalog=await api(alice)
  for(const credential of [settings.APOLLO_MODAL_KEY,settings.APOLLO_MODERATION_KEY,settings.CF_WORKERS_AI_TOKEN])
    expect(JSON.stringify(catalog)).not.toContain(credential)
  const [text,image]=catalog.sharedModels
  expect((await api(bob)).defaultModel).toBe(text.ref)
  await api(alice,{action:'default',model:image.ref})
  expect((await api(alice)).defaultModel).toBe(image.ref)
  const toggle=(id,enabled)=>api(alice,{action:'general-model',id,enabled})
  await toggle('vision',false)
  expect((await api(alice)).defaultModel).toBe(text.ref)
  expect((await api(alice)).sharedModels).toEqual([text])
  await api(alice,{action:'default',model:image.ref},422)
  await expect(routeModel(sql,alice,image.ref,'generate')).rejects.toThrow('disabled')
  expect((await api(bob)).sharedModels).toEqual([text,image])
  await api(alice,{action:'default',model:text.ref})
  await toggle('apollo',false)
  await expect(routeModel(sql,alice,text.ref)).rejects.toThrow('disabled')
  expect((await api(alice)).sharedModels).toBeUndefined()
  await toggle('vision',true)
  expect((await api(alice)).sharedModels).toEqual([image])
  expect((await api(alice)).connections).toEqual(before.connections)
  const a=await routeModel(sql,alice,image.ref,'generate'), b=await routeModel(sql,bob,image.ref,'generate')
  expect((await Promise.all([a.claimImage(),b.claimImage()])).sort()).toEqual([false,true])
  await toggle('apollo',true)
  const lease=await (await routeModel(sql,bob,text.ref)).acquire()
  expect(lease.status).toBe('ok')
  lease.release()
  expect((await (await routeModel(sql,alice,text.ref)).acquire()).status).toBe('quota')
  expect((await api(bob)).sharedModels).toBeUndefined()
  expect((await api(alice)).generalModels.every(m=>m.enabled&&!m.available)).toBe(true)
  await api(alice,{action:'default',model:text.ref},422)
  await api(alice,{action:'general-model',id:'unknown',enabled:true},422)
})

it('aggregates UTC days per account, model and source with partial, zero and missing reports',async()=>{
  const {recordProviderUsage,tokenParts}=await import('./provider-usage.mjs')
  const sql=async(s,...values)=>(await db.query(s.reduce((q,v,i)=>q+'$'+i+v),values)).rows
  const detail={source:'fathom',provider:'modal',model:'Apollo 1.0'}
  const parts=tokenParts({usageMetadata:{promptTokenCount:0,candidatesTokenCount:12}})
  await recordProviderUsage(sql,alice,null,'chat',12,{...detail,...parts})
  await recordProviderUsage(sql,alice,null,'chat',undefined,detail)
  await recordProviderUsage(sql,bob,null,'chat',999,{...detail,input:999})
  for(const age of [6,7,29,30,89,90]) await sql`INSERT INTO fathom_app.model_activity
    (user_id,day,source,provider,model,images) VALUES
    (${alice},(now() AT TIME ZONE 'UTC')::date - ${age}::int,'personal','openai','test-image',1)`
  const get=days=>fetch('http://127.0.0.1:'+server.address().port+'/usage?days='+days,{headers:{user:alice}})
  expect((await get('8')).status).toBe(400)
  for(const [days,images] of [[7,'1'],[30,'3'],[90,'5']]) {
    const res=await get(days)
    expect(res.headers.get('Cache-Control')).toContain('no-store')
    const {activity}=await res.json()
    expect(activity.totals).toMatchObject({chats:'2',images,input:'0',output:'12',inputReports:'1'})
    expect(activity.daily).toHaveLength(Number(images)+1)
    expect(activity.models).toMatchObject([{...detail,chats:'2'},{model:'test-image',images,input:null,output:null}])
  }
})
