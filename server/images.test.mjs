import { it, expect, vi, afterEach } from 'vitest'
import { Readable } from 'node:stream'
import sharp from 'sharp'
import { requestImage, imageStore } from './images.mjs'
import { imageOperations } from '../shared/chat-models.mjs'
import { discover } from './discovery.mjs'

const bytes = await sharp({ create: { width: 4, height: 4, channels: 3, background: 'blue' } }).png().toBuffer()
const data = bytes.toString('base64')
const source = { bytes, mime: 'image/png' }
const signal = new AbortController().signal
const route = { model: { id: 'gpt-image-1' }, provider: 'openai', base: 'https://api.example.org/v1', credential: () => 'fake' }
const respond = (body, statusCode = 200) => Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), { statusCode })
afterEach(() => vi.unstubAllGlobals())

it('requires actual endpoints on gateways and separates output, input and edit permissions', async () => {
  expect(imageOperations(route.model, 'custom')).toEqual({ generate: false, edit: false })
  expect(imageOperations(route.model, 'openai')).toEqual({ generate: true, edit: true })
  expect(imageOperations({ id: 'gemini-2.5-flash', capabilities: ['generateContent','Input: image'] }, 'gemini').generate).toBe(false)
  expect(imageOperations({ id: 'gemini-2.5-flash-image', capabilities: ['generateContent'] }, 'gemini').edit).toBe(true)
  const [model] = await discover('custom', route.base, 'fake-key', async (_, headers) => headers.Authorization !== 'Bearer fake-key' ? { status: 401 } : ({ status: 200, body: { data: [
    { id: 'paint', output_modalities: ['image'], supported_endpoints: ['/v1/images/generations'] },
  ] } }))
  expect(imageOperations(model, 'custom')).toEqual({ generate: true, edit: false })
})

it('uses a documented chat route for EvoMap Gemini image models but requires explicit endpoints for other models', async () => {
  const catalog = vi.fn(async () => ({ status: 200, body: { data: [
    { id: 'gemini-2.5-flash-image', output_modalities: ['image'], input_modalities: ['text', 'image'] },
    { id: 'paint-example', output_modalities: ['image'], supported_endpoints: ['/v1/images/generations'] },
  ] } }))
  const [geminiImage, verified] = await discover('evomap_gateway', '', 'sk-evomap-fixture', catalog)
  expect(catalog).toHaveBeenCalledTimes(1)
  expect(catalog.mock.lastCall[0].href).toBe('https://api.evomap.ai/v1/models')
  expect(imageOperations(geminiImage, 'evomap_gateway')).toEqual({ generate: true, edit: false })
  expect(imageOperations(geminiImage, 'evomap')).toEqual({ generate: false, edit: false })
  expect(imageOperations(verified, 'evomap_gateway')).toEqual({ generate: true, edit: false })
  const send = vi.fn(async () => respond({ data: [{ b64_json: data }] }))
  expect(await requestImage({ ...route, provider: 'evomap_gateway', base: 'https://api.evomap.ai/v1', model: verified },
    'sky', null, signal, send)).toEqual(source)
  expect(send.mock.lastCall[0].href).toBe('https://api.evomap.ai/v1/images/generations')
  expect(JSON.parse(send.mock.lastCall[2]).model).toBe('paint-example')
})

it.each(['gemini-2.5-flash-image','gemini-3-pro-image','gemini-3.1-flash-image'])('sends EvoMap image requests through chat completions: %s', async id => {
  const evo = {...route, provider:'evomap_gateway', base:'https://api.evomap.ai/v1', model:{id}}
  const image = { type:'image_url', image_url:{url:'data:image/png;base64,' + data} }
  for (const message of [{images:[image]}, {content:[{type:'text',text:'Generated'},image]}, {content:'![Generated](' + image.image_url.url + ')'}]) {
    const send = vi.fn(async () => respond({choices:[{message}]}))
    expect(await requestImage(evo,'A golden apple',null,signal,send)).toEqual(source)
    const [url,headers,body] = send.mock.lastCall
    expect(url.href).toBe('https://api.evomap.ai/v1/chat/completions')
    expect(headers.Authorization).toBe('Bearer fake')
    expect(JSON.parse(body)).toEqual({model:id,messages:[{role:'system',content:'You are a precise, helpful assistant. Keep the answer concise.'},{role:'user',content:'A golden apple'}],temperature:0.7,max_tokens:2048})
    expect(send).toHaveBeenCalledTimes(1)
  }
  const send = vi.fn(async () => respond({choices:[{message:{images:[{type:'image_url',image_url:{url:'https://example.com/image.png'}}]}}]}))
  await expect(requestImage(evo,'sky',null,signal,send)).rejects.toThrow('No image returned')
  await expect(requestImage(evo,'edit',source,signal,send)).rejects.toThrow('not verified')
  expect(send).toHaveBeenCalledTimes(1)
})

it.each([
  [{error:{message:'Upstream max_tokens unsupported: secret value'}}, 'output-token limit'],
  [{error:{code:'unsupported_parameter',message:'private request body'}}, 'request format'],
  [{error:{code:'no_available_channel',message:'secret value'}}, 'upstream channel'],
  [{error:{code:'insufficient_quota'}}, 'quota or credits'],
  [{error:{message:'unexpected: private request body sk-secret-value'}}, 'upstream server error'],
])('classifies a failed EvoMap image response safely', async (body, expected) => {
  const evo = {...route,provider:'evomap_gateway',base:'https://api.evomap.ai/v1',model:{id:'gemini-3.1-flash-image'}}
  const send = vi.fn(async()=>respond(body,500))
  const error = await requestImage(evo,'sky',null,signal,send).catch(e=>e)
  expect(error.message).toContain(expected)
  expect(error.message).not.toMatch(/secret|private request body/)
  expect(send).toHaveBeenCalledTimes(1)
})

it('sends JSON generations and multipart edits with one selected OpenAI model', async () => {
  const send = vi.fn(async () => respond({ data: [{ b64_json: data }] }))
  expect(await requestImage(route, 'sky', null, signal, send)).toEqual(source)
  expect(send.mock.lastCall[0].pathname).toBe('/v1/images/generations')
  expect(JSON.parse(send.mock.lastCall[2])).toEqual({ prompt: 'sky', n: 1, model: route.model.id })
  expect(await requestImage(route, 'red', source, signal, send)).toEqual(source)
  const [url, headers, body] = send.mock.lastCall
  expect(url.pathname).toBe('/v1/images/edits')
  const form = await new Response(body, { headers }).formData()
  expect(form.get('prompt')).toBe('red')
  expect(Buffer.from(await form.get('image').arrayBuffer())).toEqual(bytes)
})

it.each([undefined, source])('uses Google inline parts and skips thought images', async ref => {
  const send = vi.fn(async () => respond({ candidates: [{ content: { parts: [
    { thought: true, inlineData: { data: 'invalid' } }, { inlineData: { data } },
  ] } }] }))
  const google = { ...route, provider: 'gemini', model: { id: 'gemini-2.5-flash-image' } }
  expect(await requestImage(google, 'sky', ref, signal, send)).toEqual(source)
  const [url, headers, body] = send.mock.lastCall
  expect(url.pathname).toContain('/models/gemini-2.5-flash-image:generateContent')
  expect(headers['x-goog-api-key']).toBe('fake')
  expect(JSON.parse(body).contents[0].parts[1]?.inlineData?.data).toBe(ref ? data : undefined)
})

it.each([[404, {}], [200, { data: [{ url: 'https://example.org' }] }], [200, { data: [{ b64_json: 'bad' }] }]])('rejects unsupported responses without retries', async (status, body) => {
  const send = vi.fn(async () => respond(body, status))
  await expect(requestImage(route, 'sky', null, signal, send)).rejects.toThrow(/endpoint|No image|Invalid/)
  expect(send).toHaveBeenCalledTimes(1)
})

it('signs private S3 writes, refuses redirects and hides storage errors', async () => {
  const fetcher = vi.fn(async () => new Response(null))
  vi.stubGlobal('fetch', fetcher)
  const store = imageStore({ IMAGE_BUCKET_URL: 'https://bucket.example.org', IMAGE_REGION: 'auto',
    IMAGE_ACCESS_KEY_ID: 'abc', IMAGE_SECRET_ACCESS_KEY: 'private' })
  await store('PUT', 'images/key', signal, bytes, source.mime)
  const [req] = fetcher.mock.lastCall
  expect(req.headers.get('authorization')).toContain('AWS4-HMAC-SHA256')
  expect(req.redirect).toBe('error')
  expect(Buffer.from(await req.arrayBuffer())).toEqual(bytes)
  fetcher.mockResolvedValueOnce(new Response('private', { status: 403 }))
  await expect(store('GET', 'images/key', signal)).rejects.toThrow(/storage unavailable/)
})

it('sends CLōD one-image OpenAI-compatible generation and edit requests with strict inline format', async () => {
  const clod = {...route,provider:'clod',base:'https://api.clod.io/v1',model:{id:'clod/paint'}}
  const send = vi.fn(async()=>respond({data:[{b64_json:data}]}))
  expect(await requestImage(clod,'sky',null,signal,send)).toEqual(source)
  expect(send.mock.lastCall[0].href).toBe('https://api.clod.io/v1/images/generations')
  expect(send.mock.lastCall[1]['X-Clod-Strict']).toBe('true')
  expect(JSON.parse(send.mock.lastCall[2])).toMatchObject({model:'clod/paint',n:1,size:'1024x1024',response_format:'b64_json'})
  expect(await requestImage(clod,'edit',source,signal,send)).toEqual(source)
  const [url,headers,body] = send.mock.lastCall
  expect(url.pathname).toBe('/v1/images/edits')
  const form = await new Response(body,{headers}).formData()
  expect(form.get('response_format')).toBe('b64_json')
  expect(form.get('n')).toBe('1')
  expect(Buffer.from(await form.get('image').arrayBuffer())).toEqual(bytes)
  expect(send).toHaveBeenCalledTimes(2)
})


it('accepts verified CLōD image response model identity and rejects other or unverified fallbacks', async () => {
  const clod = {...route,provider:'clod',base:'https://api.clod.io/v1',model:{id:'clod/paint'}}
  for (const [header, model, allowed] of [
    ['clod/paint',undefined,true], ['false','clod/paint',true], ['0','clod/paint',true],
    ['false',undefined,false], ['clod/paid','clod/paint',false], ['unknown','clod/paint',false],
    ['clod/paint','clod/paid',false], [undefined,'clod/paid',false], [undefined,undefined,true],
  ]) {
    const send = vi.fn(async()=>Object.assign(respond({model,data:[{b64_json:data}]}),{headers:{'x-clod-fallback':header}}))
    const result = requestImage(clod,'sky',null,signal,send)
    if (allowed) expect(await result).toEqual(source)
    else await expect(result).rejects.toThrow('provider-side fallback')
    expect(send).toHaveBeenCalledTimes(1)
  }
})

it('uses a fixed Cloudflare FLUX route and validates the inline image, with no fallback or edits',async()=>{
  const flux={provider:'fathom_image_pilot',model:{id:'@cf/black-forest-labs/flux-1-schnell',capabilities:['Input: text','Output: image']},base:'https://api.cloudflare.com/client/v4/accounts/'+'a'.repeat(32)+'/ai/run',credential:()=> 'fake'}
  expect(imageOperations(flux.model,flux.provider)).toEqual({generate:true,edit:false})
  const jpeg=await sharp(bytes).jpeg().toBuffer()
  const send=vi.fn(async()=>respond({success:true,result:{image:jpeg.toString('base64')}}))
  expect(await requestImage(flux,'Golden apple',null,signal,send)).toEqual({bytes:jpeg,mime:'image/jpeg'})
  expect(send.mock.lastCall[0].href).toBe(flux.base+'/'+flux.model.id)
  expect(JSON.parse(send.mock.lastCall[2])).toEqual({prompt:'Golden apple',steps:4})
  expect(send.mock.lastCall[1].Authorization).toBe('Bearer fake')
  await expect(requestImage(flux,'Edit',source,signal,send)).rejects.toThrow(/only supports/)
  await expect(requestImage({...flux,base:'https://example.org'},'Sky',null,signal,send)).rejects.toThrow(/not configured/)
  expect(send).toHaveBeenCalledTimes(1)
  const bad=vi.fn(async()=>respond({success:false,errors:[{message:'private secret'}]}))
  await expect(requestImage(flux,'Sky',null,signal,bad)).rejects.toThrow(/no inline image/)
  expect(bad).toHaveBeenCalledTimes(1)
  const quota=vi.fn(async()=>respond({},429))
  await expect(requestImage(flux,'Sky',null,signal,quota)).rejects.toThrow(/free allowance/)
  expect(quota).toHaveBeenCalledTimes(1)
})
