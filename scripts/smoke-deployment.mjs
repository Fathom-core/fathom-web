#!/usr/bin/env node
// Low-volume deployment smoke check. No credentials, mutations or model inference.
import assert from 'node:assert/strict'

const hosts = ['https://fathom-core.vercel.app', 'https://fathom-web-f4o9.onrender.com']
const baselineFlags = ['chatImages', 'imageOnlyTurns', 'sourceIcons', 'kitaniProvider', 'malibuProvider', 'clodProvider', 'explicitWebSearch']
const privateRoutes = [
  '/api/account', '/api/providers', '/api/chats', '/api/documents',
  '/api/speech', '/api/chats/00000000-0000-4000-8000-000000000000/images/00000000-0000-4000-8000-000000000000',
]
// Only these public paths are ever requested. No bearer or cookie headers.
const get = (host, path, timeout = 15000) => fetch(host + path, {
  method: 'GET', redirect: 'error', signal: AbortSignal.timeout(timeout),
  cache: 'no-store', headers: { Accept: '*/*' },
})

async function json(response, status, label) {
  assert.equal(response.status, status, label + ' HTTP status')
  assert.match(response.headers.get('content-type') || '', /^application\/json(?:\s*;|$)/i, label + ' content type')
  return response.json()
}

async function check(host, minPhase) {
  // Render's free instance may be cold. One longer health request, no retry.
  const health = await json(await get(host, '/api/health', 90000), 200, 'health')
  assert.equal(health.status, 'ok', 'health status')
  assert.equal(health.database, true, 'database readiness')
  assert.equal(health.documentsReady, true, 'document runtime readiness')
  assert.ok(Number.isInteger(health.phase) && health.phase >= minPhase, 'minimum backend phase')
  for (const flag of baselineFlags) assert.equal(health[flag], true, 'health: ' + flag)

  const configResponse = await get(host, '/api/config')
  const config = await json(configResponse, 200, 'config')
  assert.equal(config.authEnabled, true, 'authentication enabled')
  assert.equal(config.phase, health.phase, 'config/health phase mismatch')
  for (const flag of baselineFlags) assert.equal(config[flag], health[flag], 'config/health: ' + flag)
  // Do not expose configuration values in QA logs (including auth URLs).
  assert.ok(typeof config.authUrl === 'string' && config.authUrl.startsWith('https://'), 'HTTPS auth URL')

  const routes = [...privateRoutes, ...(health.phase >= 8 ? ['/api/memory'] : []), ...(health.skills ? ['/api/skills'] : [])]
  for (const path of routes) {
    const response = await get(host, path)
    const body = await json(response, 401, path)
    assert.equal(typeof body.error, 'string', path + ' error envelope')
    assert.match(response.headers.get('cache-control') || '', /(?:^|,\s*)no-store(?:\s*,|$)/i, path + ' must not be cached')
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff', path + ' content sniffer disabled')
    // Strict shape guards prevent accidental public account/provider/chat data in a 401.
    assert.deepEqual(Object.keys(body).sort(), ['error'], path + ' private response leaked fields')
  }

  // Verify an authenticated SPA deep link loads the application shell, not a 404.
  const page = await get(host, '/app/chat/00000000-0000-4000-8000-000000000000')
  assert.equal(page.status, 200, 'SPA deep link HTTP status')
  assert.match(page.headers.get('content-type') || '', /^text\/html(?:\s*;|$)/i, 'SPA content type')
  const html = await page.text()
  assert.match(html, /id=["']root["']/, 'SPA root missing')
  console.log('PASS ' + host + ' (phase ' + health.phase + ', ' + routes.length + ' private routes, deep-link shell)')
  return health.phase
}

async function main() {
  // Optional minimum phase gate lets release owners verify a newly deployed backend.
  const arg = process.argv.slice(2)
  if (arg.length > 1 || (arg.length === 1 && !/^\d+$/.test(arg[0]))) {
    throw new Error('Usage: node scripts/smoke-deployment.mjs [minimum-phase]')
  }
  const minPhase = arg.length ? Number(arg[0]) : 7
  if (!Number.isSafeInteger(minPhase) || minPhase < 7) throw new Error('Minimum phase must be an integer >= 7')
  const phases = []
  let failed = false
  // Backend first; this warms the same Render instance before checking Vercel rewrites.
  for (const host of [...hosts].reverse()) {
    try { phases.push(await check(host, minPhase)) }
    catch (error) {
      // Avoid printing response bodies or raw URLs that could contain sensitive values.
      const message = error instanceof assert.AssertionError ? error.message.split('\n')[0] : error.name
      console.error('FAIL ' + host + ': ' + message)
      failed = true
    }
  }
  if (!failed && phases[0] !== phases[1]) {
    console.error('FAIL backend/frontend proxy reported different phases')
    failed = true
  }
  if (failed) process.exitCode = 1
  else console.log('Deployment smoke passed. No writes or model calls made.')
}

await main().catch(error => { console.error(error.message); process.exitCode = 1 })
