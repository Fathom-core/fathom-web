import { createHash } from 'node:crypto'
import { canChat } from '../shared/chat-models.mjs'
import { discover } from './discovery.mjs'

export const apolloXModel = Object.freeze({
  id: 'evomap-glm-5.3',
  ref: createHash('sha256').update('fathom:platform:apollo:x').digest('base64url'),
  name: 'Apollo X',
  context: '8192',
  capabilities: Object.freeze(['Input: text', 'Output: text', 'Web search & page reading', 'No native tools']),
})

export function apolloXConfig(env = process.env) {
  const key = env.APOLLO_X_EVOMAP_KEY?.trim()
  const id = env.APOLLO_X_EVOMAP_MODEL?.trim() || apolloXModel.id
  const provider = env.APOLLO_X_EVOMAP_PROVIDER?.trim() || 'evomap_gateway'
  if (!/^[!-~]{8,2048}$/.test(key || '') || !['evomap', 'evomap_gateway'].includes(provider) ||
      !/^[\w@][\w@./:+-]{0,299}$/.test(id) || id.toLowerCase().includes(key.toLowerCase())) return null
  // A verification flag for one model must not carry over to a replacement.
  const legacy = provider === 'evomap_gateway' && id === apolloXModel.id
  const native = env.APOLLO_X_NATIVE_TOOLS_VERIFIED === 'true' &&
    (env.APOLLO_X_NATIVE_TOOLS_VERIFIED_MODEL || (legacy ? apolloXModel.id : '')) === id
  return { key, provider, id, legacy, native }
}

function projectModel(id, native, model) {
  const caps = new Set((model?.capabilities || []).map(item => item.toLowerCase()))
  const imageInput = !caps.has('no image input') && (caps.has('input: image') || caps.has('vision'))
  const context = Math.min(Number.parseInt(model?.context, 10) || 8192, 8192)
  return { ...apolloXModel, id, context:String(context), capabilities:[
    'Input: text', ...(imageInput ? ['Input: image'] : []), 'Output: text', 'Web search & page reading',
    native && !caps.has('no tools') ? 'Function calling' : 'No native tools',
  ] }
}

export function createApolloXLoader(load = discover, now = Date.now) {
  let cached
  return async (env = process.env) => {
    const config = apolloXConfig(env)
    if (!config) return null
    const { key, provider, id, legacy, native } = config
    // Preserve the existing production route without adding a discovery
    // dependency to its current text traffic. Switches require a catalog match.
    if (legacy) return { key, provider, model:projectModel(id, native) }
    if (cached?.key === key && cached.provider === provider && cached.id === id &&
        (cached.pending || cached.expires > now())) {
      const found = await cached.result
      return found ? { key, provider, model:projectModel(id, native, found) } : null
    }
    const entry = { key, provider, id, pending:true, expires:0 }
    entry.result = (async () => {
      let found
      try {
        const models = await load(provider, '', key)
        found = models.find(model => model.id === id && canChat(model, provider))
        return found
      } catch { return undefined }
      finally {
        entry.pending = false
        entry.expires = now() + (found ? 300000 : 30000)
      }
    })()
    cached = entry
    const found = await entry.result
    return found ? { key, provider, model:projectModel(id, native, found) } : null
  }
}

export const loadApolloX = createApolloXLoader()
