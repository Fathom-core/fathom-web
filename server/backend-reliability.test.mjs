import { expect, it, vi } from 'vitest'
import { resolvePublicWithSignal } from './discovery.mjs'
import { sweepDocuments } from './documents.mjs'

it('honours cancellation while DNS is waiting and still rejects private resolved addresses', async () => {
  const controller = new AbortController()
  const dns = vi.fn(() => new Promise(() => {}))
  const waiting = resolvePublicWithSignal('slow.example.com', controller.signal, dns)
  controller.abort()
  await expect(waiting).rejects.toMatchObject({name:'AbortError'})
  await expect(resolvePublicWithSignal('slow.example.com', controller.signal, dns)).rejects.toMatchObject({name:'AbortError'})
  expect(dns).toHaveBeenCalledTimes(1)
  await expect(resolvePublicWithSignal('test.example.com', new AbortController().signal,
    async () => [{address:'10.0.0.1',family:4}])).rejects.toThrow('public HTTPS')
})

it('retains failed document deletions for retry and continues deleting other objects', async () => {
  let rows = [{user_id:'alice',id:'failed'},{user_id:'bob',id:'good'}]
  const sql = vi.fn(async (query,...args) => {
    if (query[0].includes('SELECT')) return rows
    if (query[0].includes('WHERE user_id=')) rows = rows.filter(r=>r.user_id!==args[0] || r.id!==args[1])
    return []
  })
  const store = vi.fn(async (_method, key) => {
    if (key.endsWith('/failed')) throw new Error('temporary error')
  })
  await expect(sweepDocuments(sql,()=>store)).rejects.toThrow('cleanup pending')
  expect(rows).toEqual([{user_id:'alice',id:'failed'}])
  expect(store).toHaveBeenCalledTimes(2)
  store.mockResolvedValue(undefined)
  await sweepDocuments(sql,()=>store)
  expect(rows).toEqual([])
})
