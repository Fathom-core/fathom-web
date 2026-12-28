import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { get } from 'node:https'
import { randomUUID } from 'node:crypto'
import ipaddr from 'ipaddr.js'
import { identify } from '../shared/providers.mjs'
import { focusFromMetadata } from '../shared/chat-models.mjs'

const bases = {
  gemini: 'https://generativelanguage.googleapis.com/v1beta',
  openai: 'https://api.openai.com/v1',
  venice: 'https://api.venice.ai/api/v1',
  malibu: 'https://api.malibu.tech/v1',
  kitani: 'https://api.kitani.ai/v1',
  clod: 'https://api.clod.io/v1',
  groq: 'https://api.groq.com/openai/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  evomap: 'https://tokenhub.evomap.ai/v1',
  evomap_gateway: 'https://api.evomap.ai/v1',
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

// DNS is part of the request deadline, including a resolver that never returns.
export async function resolvePublicWithSignal(host, signal, resolve = lookup) {
  if (!signal) return resolvePublic(host, resolve)
  signal.throwIfAborted()
  let onAbort
  const aborted = new Promise((_, reject) => {
    onAbort = () => reject(signal.reason)
    signal.addEventListener('abort', onAbort, { once: true })
  })
  try {
    const result = await Promise.race([resolvePublic(host, resolve), aborted])
    signal.throwIfAborted()
    return result
  } finally { signal.removeEventListener('abort', onAbort) }
}

// Pin the checked address for this socket. TLS verification and Host still use
// the original hostname. No pooling, redirects or proxy forwarding. Only
// EvoMap auth failures get a bounded, privately parsed error body.
async function request(url, headers, signal) {
  const { address, family } = await resolvePublicWithSignal(url.hostname, signal)
  return new Promise((resolve, reject) => {
    const req = get(url, {
      headers, agent: false, signal, family, autoSelectFamily: false,
      lookup: (_host, _options, callback) => callback(null, address, family),
    }, res => {
      res.on('error', reject)
      if (res.statusCode !== 200) {
        const status = res.statusCode
        if (!['tokenhub.evomap.ai', 'api.evomap.ai'].includes(url.hostname) || ![400, 401, 403].includes(status)) {
          resolve({ status })
          res.destroy()
          return
        }
        if (res.headers['cf-mitigated'] === 'challenge') {
          resolve({ status, body: { cloudflare_error: true } })
          res.destroy()
          return
        }
        // Read only a small denial response. Never log or return its raw text.
        const parts = []
        let bytes = 0
        res.on('data', chunk => {
          bytes += chunk.length
          if (bytes > 16384) { resolve({ status }); res.destroy() }
          else parts.push(chunk)
        })
        res.on('end', () => {
          try { resolve({ status, body: JSON.parse(Buffer.concat(parts).toString()) }) }
          catch { resolve({ status }) }
        })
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

function normalize(item, gemini, key, provider) {
  const id = gemini ? item.name?.replace(/^models\//, '') : item.id
  // Gemini interpolates its model ID into a URL path. Model metadata must
  // not change that endpoint's path, query or fragment.
  if (gemini && (typeof id !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,299}$/.test(id)))
    throw new ProviderError('Invalid provider metadata.')
  const name = (gemini ? item.displayName : item.name) || id
  const limit = gemini ? item.inputTokenLimit : item.context_length ?? item.context_window
  const caps = new Set()
  const add = (values, prefix = '') => {
    if (Array.isArray(values)) for (const value of values) {
      // Some catalogs publish typed modality objects rather than strings.
      const label = prefix && value && typeof value === 'object' ? value.type : value
      if (typeof label === 'string' && label.length <= 64 && caps.size < 32) caps.add(prefix + (prefix ? label.toLowerCase() : label))
    }
  }
  const inputs = item.architecture?.input_modalities ?? item.input_modalities
  const outputs = item.architecture?.output_modalities ?? item.output_modalities
  add(inputs, 'Input: ')
  add(outputs, 'Output: ')
  // Older OpenRouter-style schemas also publish modality as text+image->text.
  if (typeof item.architecture?.modality === 'string') {
    const [input, output] = item.architecture.modality.toLowerCase().split('->')
    if (!Array.isArray(inputs) && input && output) add(input.split('+').map(s => s.trim()), 'Input: ')
    if (!Array.isArray(outputs) && output) add(output.split('+').map(s => s.trim()), 'Output: ')
  }
  // Normalize common vendor feature flags without assuming every provider
  // follows one schema; published input/output modality lists remain primary.
  const feature = name => {
    const value = item.capabilities?.[name]
    return typeof value === 'boolean' ? value : typeof value?.supported === 'boolean' ? value.supported : undefined
  }
  if (feature('image_input') === true || feature('vision') === true || item.supports_image_input === true) caps.add('Vision')
  if (feature('image_input') === false || feature('vision') === false || item.supports_image_input === false) caps.add('No image input')
  if (feature('image_generation') === true || feature('image_output') === true) caps.add('Image generation')
  if (feature('image_generation') === false || feature('image_output') === false) caps.add('No image generation')
  if (feature('image_editing') === false || item.supports_image_editing === false) caps.add('No image editing')
  if (Array.isArray(item.supported_endpoints)) {
    for (const path of ['/images/generations', '/images/edits']) {
      if (item.supported_endpoints.includes(path) || item.supported_endpoints.includes('/v1' + path)) caps.add('Endpoint: ' + path)
    }
  }
  if (feature('reasoning') === true || feature('thinking') === true) caps.add('Reasoning')
  const tools = [feature('tool_calling'), feature('tools'), feature('function_calling'), item.supports_tools, item.supports_function_calling]
  if (tools.includes(false)) caps.add('No tools')
  else if (tools.includes(true)) caps.add('Tool use')
  else if (provider === 'openrouter' && Array.isArray(item.supported_parameters) && !item.supported_parameters.includes('tools')) caps.add('No tools')
  if (item.supports_vision === true) caps.add('Vision')
  if (item.supports_vision === false) caps.add('No image input')
  if (item.supports_image_generation === true) caps.add('Image generation')
  if (item.supports_image_generation === false) caps.add('No image generation')
  if (gemini) {
    add(item.supportedGenerationMethods)
    if (item.thinking === true) caps.add('Thinking')
  } else {
    add(item.supported_parameters)
    add(item.capabilities)
  }
  const reflected = value => value.toLowerCase().includes(key.toLowerCase())
  if ([id, name, ...caps].some(s => typeof s !== 'string' || !s.trim() || s.length > 300 ||
      !s.isWellFormed() || /[\x00-\x1f\x7f]/.test(s) || reflected(s))) throw new ProviderError('Invalid provider metadata.')
  const description = typeof item.description === 'string' && !reflected(item.description) ? item.description : ''
  const focus = focusFromMetadata(description, Array.isArray(item.tags) ? item.tags : [], [...caps])
  return { id, name, capabilities: [...caps], ...(focus.length ? { focus } : {}), context: Number.isSafeInteger(limit) && limit > 0
    ? limit + (gemini ? ' input tokens' : ' context tokens') : '' }
}

// The authenticated model list is authoritative for available IDs and native
// endpoint capabilities. Public metadata adds display names and free flags;
// never forward the user's credential to the public catalog host.
function clodEntry(item, metadata, key) {
  if (typeof item.id !== 'string' || !/^clod\/[A-Za-z0-9._-]+$/.test(item.id) ||
      item.active === false || metadata?.deprecated === true) return null
  const modality = item.modality
  const types = Array.isArray(metadata?.types) ? metadata.types.map(t => t?.key) : []
  const nativeEdit = Array.isArray(item.capabilities) && item.capabilities.includes('image_edit')
  const input = modality === 'tts' || modality === 'chat' || modality === 'embedding' || modality === 'music' ? ['text']
    : modality === 'stt' ? ['audio'] : modality === 'video_edit' ? ['video'] : []
  const output = ({chat:'text', image:'image', image_edit:'image', video:'video', video_edit:'video',
    stt:'transcription', tts:'speech', embedding:'embeddings', music:'music'})[modality]
  if (!output) return null
  if (modality === 'chat' && (item.supports_vision === true ||
      (item.supports_vision == null && metadata?.capabilities?.vision === true))) input.push('image')
  if (modality === 'image' || modality === 'image_edit') {
    // Enable generation for a reported text-to-image operation only.
    if (modality === 'image' && types.includes('text-image')) input.push('text')
    if (nativeEdit) input.push('image','text')
  }
  if (modality === 'video') {
    if (types.includes('text-video')) input.push('text')
    if (types.includes('image-video')) input.push('image')
  }
  const endpoints = []
  if (modality === 'image' && types.includes('text-image')) endpoints.push('/images/generations')
  if (['image','image_edit'].includes(modality) && nativeEdit) endpoints.push('/images/edits')
  const model = normalize({
    id: item.id, name: metadata?.display_name || item.id, description: metadata?.description,
    input_modalities: [...new Set(input)], output_modalities: [output],
    context_length: item.context_length ?? metadata?.context_size,
    supported_endpoints: endpoints, supports_vision: modality === 'chat' ? input.includes('image') : undefined,
    supports_tools: modality === 'chat' ? item.supports_tools ?? metadata?.capabilities?.tools : false,
    supports_reasoning: item.supports_reasoning,
    capabilities: item.supports_reasoning === true || metadata?.capabilities?.reasoning === true ? ['Reasoning'] : [],
  }, false, key, 'clod')
  const maximum = item.max_output_tokens ?? metadata?.max_output_tokens
  model.billing = metadata?.free === true ? 'free_allowance' : metadata?.free === false ? 'metered' : 'unknown'
  if (Number.isSafeInteger(maximum) && maximum > 0) model.maxOutput = maximum
  return model
}

export async function discover(provider, endpoint, key, send = request) {
  const signature = identify(key)
  if (signature && signature !== provider && !(signature === 'evomap' && provider === 'evomap_gateway')) throw new ProviderError('The key signature does not match this provider.')
  const base = baseFor(provider, endpoint)
  if (base.toLowerCase().includes(key.toLowerCase())) throw new ProviderError(invalidUrl)
  const gemini = provider === 'gemini'
  const url = new URL(base + (provider === 'openrouter' ? '/models/user' : '/models'))
  if (provider === 'openrouter') url.searchParams.set('output_modalities', 'all')
  if (provider === 'venice') url.searchParams.set('type', 'text')
  const signal = AbortSignal.timeout(15000)
  const call = token => send(url, gemini ? { 'x-goog-api-key': token } : {
    Authorization: 'Bearer ' + token, ...(provider === 'clod' ? {'x-clod-api-version':'2'} : {}),
  }, signal)
  try {
    // Public catalogs cannot prove a custom key is valid.
    if (['custom', 'malibu', 'clod'].includes(provider)) {
      const { status } = await call(randomUUID())
      if (status === 429) throw new ProviderError('Provider rate limit reached. Retry later.')
      if (status >= 500) throw new ProviderError('Provider model catalog temporarily unavailable. Retry later.')
      if (![401, 403].includes(status))
        throw new ProviderError('Model discovery must reject invalid bearer tokens with 401 or 403.')
    }
    let inferenceAccess = true
    if (provider === 'venice') {
      // Venice's public model list cannot authenticate an API key. Check the
      // documented authenticated, non-billable balance endpoint instead.
      const result = await send(new URL(base + '/api_keys/rate_limits'), { Authorization: 'Bearer ' + key }, signal)
      if ([401, 403].includes(result.status)) throw new ProviderError('Venice rejected the key or its permissions.')
      if (result.status !== 200 || typeof result.body?.data?.accessPermitted !== 'boolean' || result.body.error)
        throw new ProviderError('Could not verify the Venice API key. Retry later.')
      inferenceAccess = result.body.data.accessPermitted
    }
    const models = new Map()
    let clodMetadata = new Map()
    if (provider === 'clod') {
      // Missing/stale metadata must not imply a free price or disable ordinary
      // authenticated chat discovery. No key is sent to this public URL.
      try {
        const publicResult = await send(new URL('https://app.clod.io/models.json'), { Accept:'application/json' }, AbortSignal.timeout(8000))
        if (publicResult.status === 200 && Array.isArray(publicResult.body?.models))
          clodMetadata = new Map(publicResult.body.models.filter(m => m && typeof m.id === 'string').map(m => [m.id,m]))
      } catch { /* pricing unknown until next refresh */ }
    }
    for (let page = 0; page < 20; page++) {
      const { status, body } = await call(key)
      if ([400, 401, 403].includes(status)) {
        if (provider === 'evomap' || provider === 'evomap_gateway') {
          const type = body?.error?.type
          if (status === 403 && (body?.cloudflare_error === true || body?.error_code === 1010 || body?.error_name === 'browser_signature_banned'))
            throw new ProviderError('EvoMap blocked the server request (HTTP 403). Contact EvoMap support to allow server API access.')
          if (status === 401)
            throw new ProviderError('EvoMap rejected this API key (HTTP 401). Check whether the key is valid, active and unexpired in the issuing EvoMap account.')
          if (type === 'budget_exceeded')
            throw new ProviderError('EvoMap budget limit reached. Check your EvoMap wallet balance and key budget cap.')
          if (type === 'key_model_access_denied')
            throw new ProviderError('EvoMap denied model access. Enable Model requests and allow the intended models in the issuing EvoMap account.')
          if (type === 'model_delisted')
            throw new ProviderError('EvoMap reports a delisted model. Update the permitted models in the issuing EvoMap account.')
          if (status === 403)
            throw new ProviderError('EvoMap denied server model access (HTTP 403). Check the key permissions or contact EvoMap support.')
          throw new ProviderError('EvoMap rejected the model-list request (HTTP 400). Check the key permissions, balance and budget cap.')
        }
        throw new ProviderError('Access denied. Check the key, provider and model-list permissions.')
      }
      if (status === 429) throw new ProviderError('Provider rate limit reached. Retry later.')
      const items = gemini ? body?.models : body?.data
      if (status !== 200 || !Array.isArray(items) || body.error) throw new ProviderError('Could not retrieve an authenticated model list.')
      for (const item of items) {
        if (item.active === false) continue
        let entry = item
        if (provider === 'venice') {
          if (item.type !== 'text' || item.model_spec?.offline === true) continue
          const spec = item.model_spec ?? {}
          const c = spec.capabilities ?? {}
          entry = {
            id: item.id, name: spec.name || item.id, context_length: spec.availableContextTokens,
            description: spec.description, output_modalities: ['text'],
            supports_vision: c.supportsVision, supports_function_calling: c.supportsFunctionCalling,
            capabilities: [c.supportsReasoning === true && 'Reasoning', c.optimizedForCode === true && 'Coding',
              !inferenceAccess && 'No inference access'].filter(Boolean),
          }
        }
        if (provider === 'malibu' || provider === 'kitani') {
          if (item.available === false || item.routed === false || item.provider_count === 0 ||
              (item.modality && item.modality !== 'text') ||
              (Array.isArray(item.output_modalities) && !item.output_modalities.includes('text'))) continue
          entry = { ...item, context_length: item.max_context_tokens ?? item.context_length,
            output_modalities: ['text'] }
        }
        const model = provider === 'clod' ? clodEntry(entry, clodMetadata.get(entry.id), key) : normalize(entry, gemini, key, provider)
        if (!model) continue
        // Kitani's public catalog cannot authenticate an inference credential.
        if (provider === 'kitani') model.capabilities.push('Catalog only; key not verified')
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
