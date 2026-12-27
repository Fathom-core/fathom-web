import { createHash } from 'node:crypto'
import { canChat, toolSupport, visionSupport } from '../shared/chat-models.mjs'

// Explicit per-provider aliases. No cross-account credentials, paid alternatives,
// or retries after provider denials. Remove a definition or disable aliases via
// FATHOM_MODEL_GROUPS=off without modifying stored provider catalogs.
const definitions = {
  kitani: { name: 'Kitani AI', ids: [
    'qwen/qwen4-35b-a3b-uncensored',
    'qwen/qwen4-35b-a3b-abliterated',
    'qwen/qwen3.8-27b-uncensored',
  ] },
  malibu: { name: 'Malibu AI', ids: ['glm-5.3-flash-free'] },
}
function definition(connection) {
  if (process.env.FATHOM_MODEL_GROUPS === 'off') return null
  return Object.hasOwn(definitions, connection.provider) ? definitions[connection.provider] : null
}
function members(connection) {
  const config = definition(connection)
  return config ? config.ids.flatMap(id => connection.models.filter(m =>
    m.id === id && canChat(m, connection.provider))) : []
}
export function modelGroup(connection) {
  const config = definition(connection)
  const eligible = members(connection)
  if (!config || !eligible.length) return null
  const capabilities = ['Input: text', 'Output: text', 'No image generation']
  if (eligible.some(m => visionSupport(m, connection.provider) === 'yes')) capabilities.push('Input: image')
  if (eligible.every(m => toolSupport(m, connection.provider) === 'yes')) capabilities.push('Tool calling')
  if (eligible.every(m => toolSupport(m, connection.provider) === 'no')) capabilities.push('No tools')
  const ref = createHash('sha256').update(connection.id + ':fathom-group:' + connection.provider).digest('base64url')
  return { id: 'fathom-group/' + connection.provider, ref, name: config.name,
    capabilities, context: '', group: { members: eligible.map(m => m.id) } }
}
export function catalogModels(connection) {
  const group = modelGroup(connection)
  return group ? [group, ...connection.models] : connection.models
}
export function resolveGroup(connection, ref, { images = false, web = false, requestId = '' } = {}) {
  const group = modelGroup(connection)
  if (!group || group.ref !== ref) return null
  const eligible = members(connection).filter(model =>
    (!images || visionSupport(model, connection.provider) === 'yes') &&
    (!web || toolSupport(model, connection.provider) !== 'no'))
  if (!eligible.length) return { group }
  // Stable distribution among suitable catalog members; never inspect prompt
  // semantics, refusals or policy responses to decide which model to call.
  const index = requestId ? createHash('sha256').update(requestId).digest().readUInt32BE(0) % eligible.length : 0
  return { group, model: eligible[index] }
}
