import { once } from 'node:events'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import express from 'express'
import { expect, it } from 'vitest'
import { accountMiddleware } from './auth.mjs'
import { browserSecurityHeaders, httpSecurityHeaders, apiNoStore } from './http-headers.mjs'

it('matches static hosting headers without changing outbound frame, connection, microphone or OAuth policies', () => {
  const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'))
  const global = config.headers.find(rule => rule.source === '/(.*)')
  expect(Object.fromEntries(global.headers.map(({ key, value }) => [key, value]))).toEqual(browserSecurityHeaders)
  expect(browserSecurityHeaders['Content-Security-Policy']).toBe("frame-ancestors 'self'")
  expect(browserSecurityHeaders['X-Frame-Options']).toBe('SAMEORIGIN')
  expect(browserSecurityHeaders['X-Content-Type-Options']).toBe('nosniff')
  expect(browserSecurityHeaders['Referrer-Policy']).toBe('strict-origin-when-cross-origin')
})

it('serves HTML, JavaScript, CSS, protected API and preflight with compatible headers and cache isolation', async () => {
  const dist = await mkdtemp(join(tmpdir(), 'fathom-http-'))
  let server
  try {
    await writeFile(join(dist, 'index.html'), '<!doctype html><div id="root"></div>')
    await writeFile(join(dist, 'main.js'), 'export const ok = true')
    await writeFile(join(dist, 'main.css'), 'body { color: black; }')
    const app = express()
    app.disable('x-powered-by')
    app.use(httpSecurityHeaders)
    app.use('/api', apiNoStore)
    app.get('/api/account', accountMiddleware(new URL('https://auth.example.test'), undefined), (_req, res) => res.json({ shouldNotBePublic: true }))
    app.get('/api/config', (_req, res) => res.json({ authEnabled: true }))
    app.use('/api', (_req, res) => res.status(404).json({ error: 'API route not found.' }))
    app.use(express.static(dist, { index: false }))
    app.get(/^(?:\/|\/login\/?|\/signup\/?|\/app(?:\/.*)?)$/, (_req, res) => res.sendFile(join(dist, 'index.html')))
    server = app.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const origin = 'http://127.0.0.1:' + server.address().port
    const req = (path, options) => fetch(origin + path, { redirect: 'error', ...options })
    const headers = response => {
      for (const [name, value] of Object.entries(browserSecurityHeaders)) expect(response.headers.get(name)).toBe(value)
      expect(response.headers.get('x-powered-by')).toBeNull()
    }
    for (const path of ['/', '/login', '/signup', '/app/chat/example']) {
      const response = await req(path)
      expect(response.status).toBe(200)
      expect(response.headers.get('content-type')).toMatch(/^text\/html/)
      expect(await response.text()).toContain('id="root"')
      headers(response)
    }
    for (const [path, type] of [['/main.js', /javascript/], ['/main.css', /^text\/css/]]) {
      const response = await req(path)
      expect(response.status).toBe(200)
      expect(response.headers.get('content-type')).toMatch(type)
      headers(response)
    }
    const foreign = { Origin: 'https://foreign.example.test' }
    for (const [path, status, options] of [
      ['/api/account', 401, { headers: foreign }],
      ['/api/account', 404, { method: 'OPTIONS', headers: { ...foreign, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization' } }],
      ['/api/config', 200, { headers: foreign }],
      ['/api/unknown', 404, { headers: foreign }],
    ]) {
      const response = await req(path, options)
      expect(response.status).toBe(status)
      expect(response.headers.get('content-type')).toMatch(/^application\/json/)
      expect(response.headers.get('cache-control')).toBe('no-store')
      expect(response.headers.get('access-control-allow-origin')).toBeNull()
      expect(response.headers.get('access-control-allow-credentials')).toBeNull()
      if (status === 401) expect(Object.keys(await response.json())).toEqual(['error'])
      headers(response)
    }
  } finally {
    if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)) }
    await rm(dist, { recursive: true, force: true })
  }
})
