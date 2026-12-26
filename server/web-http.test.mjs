import { Readable } from 'node:stream'
import { EventEmitter } from 'node:events'
import { expect, it, vi } from 'vitest'
import { get } from 'node:https'
import { readPublic } from './web.mjs'

vi.mock('node:https', async original => ({ ...await original(), get: vi.fn() }))
const url = new URL('https://pages.example.org/news')
const address = async () => ({ address: '8.8.8.8', family: 4 })
const read = () => readPublic(url, new AbortController().signal, 'text/plain', address)
function reply(statusCode, type, body) {
  get.mockImplementationOnce((_url, _options, callback) => {
    callback(Object.assign(Readable.from([Buffer.from(body)]), {
      statusCode, headers: { 'content-type': type, location: 'https://localhost/' },
    }))
    return new EventEmitter()
  })
}

it('pins the validated address while preserving TLS host and omits credentials', async () => {
  reply(200, 'text/plain; charset=utf-8', 'public text')
  expect((await read()).body).toBe('public text')
  const [target, opts] = get.mock.lastCall
  expect(target.hostname).toBe('pages.example.org')
  expect(opts.agent).toBe(false)
  expect(Object.keys(opts.headers).map(k => k.toLowerCase()).sort()).toEqual(['accept','accept-encoding','user-agent'])
  const callback = vi.fn()
  opts.lookup('pages.example.org', {}, callback)
  expect(callback).toHaveBeenCalledWith(null, '8.8.8.8', 4)
})

it('never follows redirects or processes binaries or oversized streams', async () => {
  const before = get.mock.calls.length
  for (const [status, type, body] of [[302,'text/plain','moved'],[200,'application/pdf','document'],[200,'text/plain','a'.repeat(512001)]]) {
    reply(status, type, body)
    await expect(read()).rejects.toThrow()
  }
  expect(get.mock.calls.length - before).toBe(3)
})
