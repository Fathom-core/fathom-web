import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { get } from 'node:https'
import { randomUUID } from 'node:crypto'
import ipaddr from 'ipaddr.js'
import { identify } from '../shared/providers.mjs'

const bases = {
  gemini: 'https://generativelanguage.googleapis.com/v1beta',
  openai: 'https://api.openai.com/v1',
  groq: 'https://api.groq.com/openai/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  evomap: 'https://tokenhub.evomap.ai/v1',
  agentrouter: 'https://agentrouter.org/v1',
  freeai: 'https://www.freeai.com/api/v1',
}

export class ProviderError extends Error {}
const invalidUrl = 'Use a public HTTPS API base URL without credentials, query, fragment or custom port.'
export function baseFor(provider, endpoint = '') {
  if (provider !== 'custom') {
    if (endpoint || !Object.hasOwn(bases, provider)) throw new ProviderError('Select a provider.')
    return bases[provider]
  }
  if (!/^https:\/\/[a-z0-9.-]+(?::443)?(?:\/[a-z0-9._~-]+)*\/?$/i.test(endpoint) ||
      /\/\.{1,2}(?:\/|$)/.test(endpoint)) throw new ProviderError(invalidUrl)
  let url
  try { url = new URL(endpoint) } catch { throw new ProviderError(invalidUrl) }
  if (isIP(url.hostname) || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,63}$/.test(url.hostname) ||
      /\.(localhost|local|internal|home|lan|arpa)$/.test(url.hostname)) throw new ProviderError(invalidUrl)
  return url.href.replace(/\/$/, '')
}

export async function resolvePublic(host, resolve = lookup) {
  const addresses = await resolve(host, { all: true })
  if (!addresses.length || addresses.some(({ address }) => {
    const ip = ipaddr.parse(address)
    return address === '168.63.129.16' || ip.range() !== 'unicast' || (ip.kind() === 'ipv6' && !ip.match(ipaddr.parse('2000::'), 3))
  })) throw new ProviderError(invalidUrl)
  return addresses.find(a => a.family === 4) || addresses[0]
}

// Pin the checked address for this socket. TLS verification and Host still use
// the original hostname. No pooling, redirects, proxy forwarding or error bodies.
async function request(url, headers, signal) {
  const { address, family } = await resolvePublic(url.hostname)
  return new Promise((resolve, reject) => {
    const req = get(url, {
      headers, agent: false, signal, family, autoSelectFamily: false,
      lookup: (_host, _options, callback) => callback(null, address, family),
    }, res => {
      res.on('error', reject)
      if (res.statusCode !== 200) {
        resolve({ status: res.statusCode })
        res.destroy()
        return
      }
      const chunks = []
      let size = 0
      res.on('data', chunk => {
        size += chunk.length
        if (size > 6_000_000) res.destroy(new Error('Catalog too large'))
        else chunks.push(chunk)
      })
      res.on('end', () => {
        try { resolve({ status: 200, body: JSON.parse(Buffer.concat(chunks).toString()) }) }
        catch { reject(new Error('Invalid catalog')) }
      })
    })
    req.on('error', reject)
  })
}

function normalize(item, gemini, key) {
  const id = gemini ? item.name?.replace(/^models\//, '') : item.id
  const name = (gemini ? item.displayName : item.name) || id
  const limit = gemini ? item.inputTokenLimit : item.context_length ?? item.context_window
  const caps = new Set()
  const add = (values, prefix = '') => {
    if (Array.isArray(values)) for (const value of values) {
      if (typeof value === 'string' && value.length <= 64 && caps.size < 32) caps.add(prefix + value)
    }
  }
  if (gemini) {
    add(item.supportedGenerationMethods)
    if (item.thinking === true) caps.add('Thinking')
  } else {
    add(item.architecture?.input_modalities ?? item.input_modalities, 'Input: ')
    add(item.architecture?.output_modalities ?? item.output_modalities, 'Output: ')
    add(item.supported_parameters)
    add(item.capabilities)
  }
  if ([id, name, ...caps].some(s => typeof s !== 'string' || !s.trim() || s.length > 300 ||
      /[\x00-\x1f\x7f]/.test(s) || s.includes(key))) throw new ProviderError('Invalid provider metadata.')
  return { id, name, capabilities: [...caps], context: Number.isSafeInteger(limit) && limit > 0
    ? limit + (gemini ? ' input tokens' : ' context tokens') : '' }
}

export async function discover(provider, endpoint, key, send = request) {
  const signature = identify(key)
  if (signature && signature !== provider) throw new ProviderError('The key signature does not match this provider.')
  const base = baseFor(provider, endpoint)
  if (base.includes(key)) throw new ProviderError(invalidUrl)
  const gemini = provider === 'gemini'
  const url = new URL(base + (provider === 'openrouter' ? '/models/user' : '/models'))
  const signal = AbortSignal.timeout(15000)
  const call = token => send(url, gemini ? { 'x-goog-api-key': token } : { Authorization: 'Bearer ' + token }, signal)
  try {
    // Public catalogs cannot prove a custom key is valid.
    if (provider === 'custom' && ![401, 403].includes((await call(randomUUID())).status))
      throw new ProviderError('Custom /models must reject invalid bearer tokens with 401 or 403.')
    const models = new Map()
    for (let page = 0; page < 20; page++) {
      const { status, body } = await call(key)
      if ([400, 401, 403].includes(status)) throw new ProviderError('Access denied. Check the key, provider and model-list permissions.')
      if (status === 429) throw new ProviderError('Provider rate limit reached. Retry later.')
      const items = gemini ? body?.models : body?.data
      if (status !== 200 || !Array.isArray(items) || body.error) throw new ProviderError('Could not retrieve an authenticated model list.')
      for (const item of items) {
        if (item.active === false) continue
        const model = normalize(item, gemini, key)
        models.set(model.id, model)
        if (models.size > 5000) throw new ProviderError('Catalog exceeds the model limit.')
      }
      if (!gemini || !body.nextPageToken) {
        if (!models.size) throw new ProviderError('No accessible models returned.')
        return [...models.values()]
      }
      url.searchParams.set('pageToken', body.nextPageToken)
    }
    throw new ProviderError('Too many model pages.')
  } catch (error) {
    if (error instanceof ProviderError) throw error
    throw new ProviderError('Provider unavailable or returned invalid data. Retry later.')
  }
}
