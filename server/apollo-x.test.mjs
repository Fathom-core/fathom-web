import { readFile } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { expect, it, vi } from 'vitest'
import { apolloXModel, createApolloXLoader } from './apollo-x.mjs'
import { generalCatalog } from './general-models.mjs'
import { complete, contextFor } from './completion.mjs'
import { visionSupport, toolSupport } from '../shared/chat-models.mjs'

const key = 'evomap-fixture-credential'
const env = { APOLLO_X_EVOMAP_KEY:'  ' + key + '\n' }

it('keeps the deployed route and validates any configured replacement against its own EvoMap catalog', async () => {
  const load = vi.fn(async () => [
    {id:'evomap-glm-5.4',capabilities:['Input: text','Input: image','Output: text'],context:'32768 context tokens'},
    {id:'image-only',capabilities:['Output: image'],context:''},
  ])
  const get = createApolloXLoader(load)
  const original = await get(env)
  expect(original.model).toEqual(apolloXModel)
  expect(original.key).toBe(key)
  expect(load).not.toHaveBeenCalled()

  const selected = { ...env, APOLLO_X_EVOMAP_MODEL:'evomap-glm-5.4', APOLLO_X_NATIVE_TOOLS_VERIFIED:'true' }
  const [next, again] = await Promise.all([get(selected),get(selected)])
  expect(next).toEqual(again)
  expect(load).toHaveBeenCalledExactlyOnceWith('evomap_gateway','',key)
  expect(next.model).toMatchObject({id:'evomap-glm-5.4',name:'Apollo X',ref:apolloXModel.ref,context:'8192'})
  expect(visionSupport(next.model,next.provider)).toBe('yes')
  expect(toolSupport(next.model,next.provider)).toBe('no')
  const catalog = generalCatalog('user',{},new Set(),next.model)
  expect(catalog.sharedModels).toContainEqual({...next.model,provider:'fathom_apollo_x'})
  expect(JSON.stringify(catalog)).not.toContain(key)
  expect(await get({...selected,APOLLO_X_EVOMAP_MODEL:'image-only'})).toBeNull()
  expect(await get({...selected,APOLLO_X_EVOMAP_MODEL:'not-on-the-key'})).toBeNull()
  expect(await get({...selected,APOLLO_X_EVOMAP_PROVIDER:'custom'})).toBeNull()
})

it('does not infer image support from a model name and rechecks an unavailable catalog after a cooldown', async () => {
  const load = vi.fn()
    .mockRejectedValueOnce(new Error('temporary catalog outage'))
    .mockResolvedValue([{id:'evomap-glm-5.4',capabilities:[],context:''}])
  let now=0
  const get=createApolloXLoader(load,()=>now)
  const selected={...env,APOLLO_X_EVOMAP_MODEL:'evomap-glm-5.4'}
  expect(await get(selected)).toBeNull()
  expect(await get(selected)).toBeNull()
  expect(load).toHaveBeenCalledTimes(1)
  now=31000
  const config=await get(selected)
  expect(visionSupport(config.model,config.provider)).toBe('no')
  expect(load).toHaveBeenCalledTimes(2)
})

it('sends an uploaded image in the same Apollo X inference call and honors the image-analysis setting', async () => {
  const selected={...env,APOLLO_X_EVOMAP_MODEL:'evomap-glm-5.4'}
  const load=createApolloXLoader(async()=>[{id:selected.APOLLO_X_EVOMAP_MODEL,capabilities:['Input: text','Input: image','Output: text'],context:''}])
  const {model,provider}=await load(selected)
  const route={apollo:true,model,provider,base:'https://api.evomap.ai/v1',credential:()=>key,resources:{imageAnalysis:true}}
  // Base64 transport may exceed the text budget even though one image fits.
  const image='data:image/jpeg;base64,'+'AAAA'.repeat(3000)
  const messages=[{role:'user',text:'What is in this screenshot?',attachments:[{url:image}]}]
  const send=vi.fn(async()=>Object.assign(Readable.from([
    'data: {"choices":[{"delta":{"content":"An image."},"finish_reason":"stop"}]}\n\n',
    'data: [DONE]\n\n',
  ].map(chunk=>Buffer.from(chunk))),{statusCode:200}))
  let text=''
  for await(const part of complete(route,contextFor(route,messages),new AbortController().signal,send)) text+=part
  expect(text).toBe('An image.')
  expect(send).toHaveBeenCalledTimes(1)
  expect(send.mock.calls[0][2].messages.at(-1).content).toContainEqual({type:'image_url',image_url:{url:image}})
  expect(send.mock.calls[0][2].messages[0]).toEqual({ role:'system', content:await readFile('server/system_protocol.txt','utf8') })
  expect(()=>contextFor({...route,resources:{imageAnalysis:false}},messages)).toThrow('Image analysis is disabled')
})
