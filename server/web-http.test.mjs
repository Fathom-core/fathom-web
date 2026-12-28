import { Readable } from 'node:stream'
import { EventEmitter } from 'node:events'
import { expect, it, vi } from 'vitest'
import { get, request } from 'node:https'
import { readPublic, searchTavily, tavilySearchBody } from './web.mjs'

vi.mock('node:https', async original => ({ ...await original(), get: vi.fn(), request: vi.fn() }))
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


it('posts basic search to the fixed Tavily host without redirects or exposing credentials', async () => {
  const key = 'tvly-test-fake-key'
  const end = vi.fn()
  request.mockImplementationOnce((_url, _opts, callback) => {
    const req = new EventEmitter()
    req.end = body => {
      end(body)
      callback(Object.assign(Readable.from([Buffer.from('{"results":[]}')]), {
        statusCode: 200, headers: { 'content-type': 'application/json' },
      }))
    }
    return req
  })
  await expect(searchTavily('public query', new AbortController().signal, key, address))
    .resolves.toMatchObject({ body: '{"results":[]}' })
  const [target, options] = request.mock.lastCall
  expect(target.href).toBe('https://api.tavily.com/search')
  expect(options.method).toBe('POST')
  expect(options.headers.Authorization).toBe('Bearer ' + key)
  expect(JSON.parse(end.mock.lastCall[0])).toEqual({ query: 'public query', search_depth: 'basic',
    auto_parameters: false, max_results: 4, include_answer: false, include_raw_content: false })
  expect(end.mock.lastCall[0]).not.toContain(key)
  const lookup = vi.fn()
  options.lookup('api.tavily.com', {}, lookup)
  expect(lookup).toHaveBeenCalledWith(null, '8.8.8.8', 4)
})

it('does not retry or redirect a failed Tavily search', async () => {
  for (const statusCode of [302, 429, 401]) {
    request.mockImplementationOnce((_url, _opts, callback) => {
      const req = new EventEmitter()
      req.end = () => callback(Object.assign(Readable.from(['{}']), {
        statusCode, headers: { 'content-type': 'application/json', location: 'https://evil.example.org/' },
      }))
      return req
    })
    const before = request.mock.calls.length
    await expect(searchTavily('public query', new AbortController().signal, 'tvly-fake', address)).rejects.toThrow()
    expect(request.mock.calls.length).toBe(before + 1)
  }
})

it('targets dated news articles instead of search guides while preserving other queries', () => {
  expect(tavilySearchBody('current news with sources')).toMatchObject({
    query: 'top world news headlines today', topic: 'news', time_range: 'week',
    include_published_date: true, filter_by_published_date: true, search_depth: 'basic', auto_parameters: false
  })
  expect(tavilySearchBody('latest AI news with sources')).toMatchObject({ query: 'latest AI news', topic: 'news' })
  expect(tavilySearchBody('how to read current news')).not.toHaveProperty('topic')
  expect(tavilySearchBody('current exchange rates')).not.toHaveProperty('time_range')
})

it('rejects JSON-escaped Tavily credentials at the HTTP response boundary', async()=>{
  const key='tvly-escaped-http-fixture'
  const body=JSON.stringify({results:[{title:key}]}).replace(key,'\\u0074'+key.slice(1))
  expect(body).not.toContain(key)
  request.mockImplementationOnce((_url,_opts,callback)=>{
    const req=new EventEmitter()
    req.end=()=>callback(Object.assign(Readable.from([Buffer.from(body)]),{
      statusCode:200,headers:{'content-type':'application/json'},
    }))
    return req
  })
  await expect(searchTavily('test',new AbortController().signal,key,address)).rejects.toThrow('Invalid search response')
})
