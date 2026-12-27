import { expect, it, vi } from 'vitest'
import { citationIcons, sourceIcon } from './source-icons.mjs'

it('loads a bounded public favicon only and caches it', async () => {
  const read = vi.fn(async () => ({ type:'image/png', body:Buffer.from([1,2,3]) }))
  const icon = await sourceIcon('icon.example.org',read)
  expect(icon).toBe('data:image/png;base64,AQID')
  expect(read.mock.calls[0][0].href).toBe('https://icon.example.org/favicon.ico')
  expect(read.mock.calls[0][4]).toMatchObject({ maxBytes:32768,raw:true })
  expect(read.mock.calls[0][4].redirectAllowed(new URL('https://icon.example.org/static/favicon.ico'))).toBe(true)
  expect(read.mock.calls[0][4].redirectAllowed(new URL('https://evil.example.net/static/favicon.ico'))).toBe(false)
  expect(await sourceIcon('icon.example.org',read)).toBe(icon)
  expect(read).toHaveBeenCalledOnce()
})

it('falls back to a declared same-site favicon and ignores unsafe/cross-site icons', async () => {
  const read = vi.fn(async url => {
    if (url.pathname === '/favicon.ico') throw new Error('missing')
    if (url.pathname === '/') return { type:'text/html',body:'<link rel="icon" href="https://evil.example.net/favicon.ico"><link rel="shortcut icon" href="https://www.example.org/static/brand.png">' }
    return { type:'image/png',body:Buffer.from([1,2,3]) }
  })
  expect(await sourceIcon('blog.example.org',read)).toBe('data:image/png;base64,AQID')
  expect(read.mock.calls.map(c=>c[0].href)).toEqual(['https://blog.example.org/favicon.ico','https://blog.example.org/','https://www.example.org/static/brand.png'])
})

it('deduplicates hosts from stored citation records and ignores invalid URLs', async () => {
  const load=vi.fn(async()=> 'data:image/png;base64,AQID')
  expect(await citationIcons([{url:'https://example.org/a'},{url:'https://example.org/b'},{url:'http://example.net'},{url:'https://127.0.0.1/'}],load)).toEqual({'example.org':'data:image/png;base64,AQID'})
  expect(load).toHaveBeenCalledOnce()
})
