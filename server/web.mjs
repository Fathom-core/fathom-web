import { publicToolQuery } from '../shared/explicit-search.mjs'
import { get, request } from 'node:https'
import { isIP } from 'node:net'
import { parse } from 'parse5'
import { z } from 'zod'
import { resolvePublic } from './discovery.mjs'

export function publicUrl(raw) {
  if (typeof raw !== 'string' || raw.length > 768 || !/^https:\/\//i.test(raw) || /[\s\\\x00-\x1f]/.test(raw)) throw new Error('Invalid URL')
  const url = new URL(raw)
  if (url.protocol !== 'https:' || url.username || url.password || url.port || isIP(url.hostname) ||
      !/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,63}$/.test(url.hostname) ||
      /\.(localhost|local|internal|home|lan|arpa|onion)$/.test(url.hostname) ||
      [...url.searchParams.keys()].some(k => /(?:token|password|secret|auth|api[_-]?key|signature|credential)/i.test(k)))
    throw new Error('Public HTTPS domain required')
  url.hash = ''
  if (url.href.length > 768) throw new Error('URL too long')
  return url
}

// Search responses and URLs are untrusted, including encoded credentials.
function containsCredential(value, ...credentials) {
  if (typeof value !== 'string') return false
  const keys = credentials.filter(key => typeof key === 'string' && key.length > 0)
  for (let pass = 0; pass < 3; pass++) {
    if (keys.some(key => value.includes(key))) return true
    // The credentials accepted by the server are ASCII. Decode individual
    // percent bytes so one unrelated malformed escape cannot hide a key.
    const decoded = value.replace(/%([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    if (decoded === value) break
    value = decoded
  }
  return false
}

const tavilyEndpoint = 'https://api.tavily.com/search'
const tavilyKey = () => {
  const key = process.env.TAVILY_API_KEY?.trim()
  return key && /^tvly-[A-Za-z0-9_-]+$/.test(key) ? key : null
}

export function searchEndpoint() {
  if (tavilyKey()) return new URL(tavilyEndpoint)
  try {
    const url = publicUrl(process.env.SEARXNG_URL)
    if (!url.search && url.pathname.endsWith('/search')) return url
  } catch { /* No configured provider. */ }
  return null
}

export async function webAllowance(sql, user) {
  const rows = await sql`INSERT INTO fathom_app.web_usage AS usage(user_id,window_start,turns)
    VALUES (${user},date_trunc('hour',now()),1)
    ON CONFLICT (user_id) DO UPDATE SET window_start=excluded.window_start,
      turns=CASE WHEN usage.window_start < excluded.window_start THEN 1 ELSE usage.turns+1 END
    WHERE usage.window_start < excluded.window_start OR usage.turns < 20 RETURNING turns`
  return rows.length > 0
}

// DNS resolution itself may outlive an abort. No socket opens after cancellation.
async function checkedAddress(url, signal, resolve) {
  signal.throwIfAborted()
  let cancel
  const aborted = new Promise((_, reject) => {
    cancel = () => reject(signal.reason)
    signal.addEventListener('abort', cancel, { once: true })
  })
  try { return await Promise.race([resolve(url.hostname), aborted]) }
  finally { signal.removeEventListener('abort', cancel) }
}

export async function readPublic(url, signal, accept, resolve = resolvePublic, options = {}) {
  const { address, family } = await checkedAddress(publicUrl(url.href), signal, resolve)
  signal.throwIfAborted()
  const response = await new Promise((ok, fail) => {
    // No redirect following, browser cookies, authorization, or pooled sockets.
    get(url, { agent: false, signal, family, autoSelectFamily: false,
      headers: { Accept: accept, 'Accept-Encoding': 'identity', 'User-Agent': 'Fathom-Web/1.0' },
      lookup: (_host, _options, done) => done(null, address, family),
    }, ok).on('error', fail)
  })
  if (options.redirectAllowed && [301, 302, 303, 307, 308].includes(response.statusCode)) {
    response.destroy()
    const next = publicUrl(new URL(response.headers.location, url).href)
    if (!options.redirectAllowed(next)) throw new Error('Unapproved redirect')
    return readPublic(next, signal, accept, resolve, { ...options, redirectAllowed: undefined })
  }
  return boundedBody(response, accept, options)
}

async function boundedBody(response, accept, { maxBytes = 512000, raw = false } = {}) {
  const type = response.headers['content-type']?.split(';')[0].trim().toLowerCase()
  if (response.statusCode !== 200 || !accept.split(', ').includes(type) ||
      Number(response.headers['content-length']) > maxBytes || !['identity', undefined].includes(response.headers['content-encoding'])) {
    response.destroy()
    throw new Error('Unsupported response')
  }
  const parts = []
  let bytes = 0
  for await (const chunk of response) {
    bytes += chunk.length
    if (bytes > maxBytes) { response.destroy(); throw new Error('Page too large') }
    parts.push(chunk)
  }
  return { type, body: raw ? Buffer.concat(parts) : Buffer.concat(parts).toString('utf8') }
}

// Distinguish requests for recent news articles from queries about the
// concept of news, where general search is more appropriate.
export function tavilySearchBody(query) {
  const news = /\b(?:news|headlines|breaking news)\b/i.test(query) &&
    /\b(?:current|latest|today|recent|breaking|this week|this month|headlines)\b/i.test(query) &&
    !/\b(?:how to|where to|what is|definition|meaning|sources of|how do)\b/i.test(query)
  let cleaned = query
  if (news) {
    cleaned = query.replace(/\s+(?:with|and)\s+(?:reliable |credible )?(?:sources|citations)\s*[?.!]*$/i, '').trim()
    if (/^(?:current|latest|today(?:'s)?|recent|breaking)\s+(?:world )?(?:news|headlines)\s*[?.!]*$/i.test(cleaned))
      cleaned = 'top world news headlines today'
  }
  return { query: cleaned, search_depth: 'basic', auto_parameters: false,
    max_results: 4, include_answer: false, include_raw_content: false,
    ...(news ? { topic: 'news', time_range: /\bthis month\b/i.test(query) ? 'month' : 'week',
      include_published_date: true, filter_by_published_date: true } : {}) }
}

// The API credential is only sent to Tavily's fixed HTTPS origin. It is
// never included in ordinary page reads, model prompts or persisted activity.
export async function searchTavily(query, signal, key, resolve = resolvePublic) {
  const url = new URL(tavilyEndpoint)
  const { address, family } = await checkedAddress(url, signal, resolve)
  signal.throwIfAborted()
  const body = JSON.stringify(tavilySearchBody(query))
  const response = await new Promise((ok, fail) => {
    const req = request(url, { method: 'POST', agent: false, signal, family, autoSelectFamily: false,
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body), Accept: 'application/json', 'Accept-Encoding': 'identity' },
      lookup: (_host, _options, done) => done(null, address, family),
    }, ok)
    req.on('error', fail)
    req.end(body)
  })
  const result = await boundedBody(response, 'application/json')
  // JSON escaping can hide an otherwise literal key in the raw response.
  if (containsCredential(result.body, key) || containsCredential(JSON.stringify(JSON.parse(result.body)), key))
    throw new Error('Invalid search response')
  return result
}

const clean = (s, n) => typeof s === 'string'
  ? s.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069\s]+/gu, ' ').trim().slice(0, n).toWellFormed() : ''

function extract({ type, body }) {
  if (type === 'text/plain') return { text: clean(body, 5000) }
  const root = parse(body)
  const skip = new Set(['script','style','iframe','noscript','svg','template','form','nav','footer','canvas','object'])
  const stack = [root], pieces = []
  let title = ''
  while (stack.length) {
    const node = stack.pop()
    if (skip.has(node.tagName) || node.attrs?.some(a => a.name === 'hidden' || (a.name === 'aria-hidden' && a.value === 'true'))) continue
    if (node.tagName === 'title') title = clean(node.childNodes[0]?.value, 100)
    else if (node.nodeName === '#text') pieces.push(node.value)
    else if (node.childNodes) for (let i = node.childNodes.length - 1; i >= 0; i--) stack.push(node.childNodes[i])
  }
  return { title, text: clean(pieces.join(' '), 5000) }
}

const schemas = {
  web_search: z.strictObject({ query: z.string().trim().min(1).max(200).regex(/^[^\x00-\x1f]+$/) }),
  read_page: z.strictObject({ url: z.string().max(768) }),
}

// One instance per authorized turn. No shared cache, inherited permissions or
// URLs from model text, page content, other conversations or previous accounts.
export function createWeb(prompt, { endpoint = searchEndpoint(), read = readPublic, resolve = resolvePublic, tavily = searchTavily } = {}) {
  const searchKey = endpoint?.href === tavilyEndpoint ? tavilyKey() : null
  const allowed = new Set()
  const sources = [], activity = [], seen = new Set()
  for (const match of prompt.matchAll(/https:\/\/[^\s<>"'`]+/gi)) {
    try { allowed.add(publicUrl(match[0].replace(/[.,;!?)\]]+$/, '')).href) } catch { /* skip invalid links */ }
  }
  const snapshot = () => ({ activity: activity.map(a => ({ ...a })), citations: sources.map(s => ({ ...s })) })
  function cite(url, title) {
    const index = sources.findIndex(s => s.url === url.href)
    if (index >= 0) return index + 1
    if (sources.length >= 12) throw new Error('Source limit')
    allowed.add(url.href)
    return sources.push({ url: url.href, title: clean(title, 100) || url.hostname })
  }

  async function search(query, signal, secret) {
    if (!endpoint) throw new Error('Not configured')
    const url = new URL(endpoint)
    let response
    if (url.href === tavilyEndpoint) {
      if (!searchKey) throw new Error('Not configured')
      response = await tavily(query, signal, searchKey, resolve)
      if (containsCredential(response.body, searchKey)) throw new Error('Invalid search response')
    } else {
      url.searchParams.set('format', 'json')
      url.searchParams.set('q', query)
      response = await read(url, signal, 'application/json', resolve)
    }
    const { body } = response
    const parsed = JSON.parse(body)
    if (searchKey && containsCredential(JSON.stringify(parsed), searchKey)) throw new Error('Invalid search response')
    const rows = parsed.results
    if (!Array.isArray(rows)) throw new Error('Invalid catalog')
    const results = []
    for (const row of rows.slice(0, 6)) {
      if (results.length === 4) break
      try {
        const link = publicUrl(row.url)
        if ([link.href, row.title, row.content, row.published_date].some(value => containsCredential(value, secret, searchKey))) continue
        if (results.some(r => r.url === link.href)) continue
        await checkedAddress(link, signal, resolve)
        const source = cite(link, row.title)
        results.push({ source, ...sources[source - 1], snippet: clean(row.content, 320),
          ...(typeof row.published_date === 'string' ? { publishedDate: clean(row.published_date, 80) } : {}) })
      } catch { signal.throwIfAborted() }
    }
    return { results }
  }

  async function* execute(call, parent, secret) {
    parent.throwIfAborted()
    if (!Object.hasOwn(schemas, call.name) || activity.length >= 4) throw new Error('Invalid tool call')
    const entry = { name: call.name, status: 'running', target: '' }
    activity.push(entry)
    let data
    try {
      const params = schemas[call.name].parse(JSON.parse(call.arguments))
      const target = params.query || publicUrl(params.url).href
      if ((params.query && !publicToolQuery(params.query)) || containsCredential(target, secret, searchKey) || /(?:tvly-[\w-]{10,}|sk-[\w-]{14,}|gsk_\w+|AIza[\w-]{20,}|Bearer\s|https?:\/\/.*@)/i.test(target) ||
          (params.url && !allowed.has(target)) || seen.has(target)) throw new Error('Rejected target')
      seen.add(target)
      entry.target = target
      yield snapshot()
      const signal = AbortSignal.any([parent, AbortSignal.timeout(8000)])
      if (params.query) data = await search(params.query, signal, secret)
      else {
        const url = publicUrl(target)
        const { title, text } = extract(await read(url, signal, 'text/html, text/plain', resolve))
        if (!text || [title, text].some(value => containsCredential(value, secret, searchKey))) throw new Error('No readable text')
        data = { source: cite(url, title), url: target, text }
      }
      signal.throwIfAborted()
      entry.status = data.results?.length === 0 ? 'empty' : 'done'
    } catch {
      parent.throwIfAborted()
      entry.status = 'failed'
      data = { error: 'Unavailable, duplicate or disallowed request. Do not assume any facts from this failure.' }
    }
    yield snapshot()
    return { untrusted_web_data: data }
  }
  return { execute }
}
