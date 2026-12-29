import { createHash } from 'node:crypto'

export const apolloXModel = Object.freeze({
  id: 'evomap-glm-5.3',
  ref: createHash('sha256').update('fathom:platform:apollo:x').digest('base64url'),
  name: 'Apollo X',
  context: '8192',
  capabilities: Object.freeze(['Input: text', 'Output: text', 'Web search & page reading', 'No native tools']),
})

export function apolloXConfig(env = process.env) {
  const key = env.APOLLO_X_EVOMAP_KEY
  const id = env.APOLLO_X_EVOMAP_MODEL || apolloXModel.id
  const provider = env.APOLLO_X_EVOMAP_PROVIDER || 'evomap_gateway'
  if (!/^[!-~]{8,2048}$/.test(key || '') || !['evomap', 'evomap_gateway'].includes(provider) ||
      !/^(?:evomap-|z-ai\/|zai\/)?glm-5\.3$/i.test(id)) return null
  const capabilities = env.APOLLO_X_NATIVE_TOOLS_VERIFIED === 'true'
    ? [...apolloXModel.capabilities.filter(item => item !== 'No native tools'), 'Function calling']
    : apolloXModel.capabilities
  return { key, provider, model: { ...apolloXModel, id, capabilities } }
}
