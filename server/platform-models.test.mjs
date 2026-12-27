import { expect, it, vi } from 'vitest'
import { createPlatformModels } from './platform-models.mjs'
import { discoverPlatformFreeModels } from './discovery.mjs'

it('requires operator authorization, a dedicated key, and current free route eligibility', async () => {
  const env = {}, key = 'fake-test-secret'
  let clock = 0
  const load = vi.fn(async () => ['glm-5.3-flash-free', 'glm-5.3-flash-uncensored', 'arbitrary-paid-model'])
  const platform = createPlatformModels({ env, load, now: () => clock })
  expect(await platform.catalog()).toEqual([])
  env.FATHOM_PLATFORM_MODELS = 'on'
  env.FATHOM_PLATFORM_MALIBU_API_KEY = key
  expect(await platform.catalog()).toEqual([])
  expect(load).not.toHaveBeenCalled()
  env.FATHOM_PLATFORM_MALIBU_AUTHORIZATION = 'approved-zero-spend'
  const [first, second] = await Promise.all([platform.catalog(), platform.catalog()])
  expect(first).toEqual(second)
  expect(first[0].model.group.members).toEqual(['glm-5.3-flash-free'])
  expect(JSON.stringify(first)).not.toContain(key)
  expect(load).toHaveBeenCalledTimes(1)
  const ref = first[0].model.ref
  expect((await platform.resolve(ref,'user',{web:true})).unavailable).toBe(true)
  expect((await platform.resolve(ref,'user',{images:true})).unavailable).toBe(true)
  clock = 30001
  load.mockRejectedValueOnce(new Error('catalog down'))
  expect(await platform.catalog()).toEqual([])
  expect((await platform.resolve(ref,'user')).unavailable).toBe(true)
})

it('requires Malibu free_access metadata and exact approved route IDs', async () => {
  const key = 'mock-dedicated-key', id = 'glm-5.3-flash-free'
  const mock = vi.fn(async () => ({status:200,body:{data:[
    { id, free_access:{ min_tier:'test_drive', requires:'verified_account', paid_alternative:'glm-5.3-flash' }},
    { id:'other-free', free_access:{ min_tier:'test_drive', requires:'verified_account' } },
    { id:'glm-5.3-flash-uncensored' },
  ]}}))
  expect(await discoverPlatformFreeModels('malibu',key,[id],mock)).toEqual([id])
  expect(mock.mock.lastCall[0].href).toBe('https://api.malibu.tech/v1/models')
  expect(mock.mock.lastCall[1].Authorization).toBe('Bearer '+key)
  for (const data of [
    [{id}],
    [{id,free_access:{min_tier:'entry_paid',requires:'active_paid_subscription_or_deposit'}}],
    [{id,available:false,free_access:{min_tier:'test_drive',requires:'verified_account'}}],
  ]) expect(await discoverPlatformFreeModels('malibu',key,[id],async()=>({status:200,body:{data}}))).toEqual([])
  expect(await discoverPlatformFreeModels('malibu',key,[id],async()=>({status:403}))).toEqual([])
  expect(await discoverPlatformFreeModels('kitani',key,['qwen/qwen4-35b-a3b-uncensored'],async()=>({
    status:200,body:{data:[{id:'qwen/qwen4-35b-a3b-uncensored'},{id:'paid'}]},
  }))).toEqual(['qwen/qwen4-35b-a3b-uncensored'])
})
