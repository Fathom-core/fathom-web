import { createHash } from 'node:crypto'

// Legacy personal aliases from the initial rollout are retained only as
// identifiers. They are never offered as new choices or sent for inference.
// Keep their exact stable reference so stored chats/defaults stay intact and
// the user can explicitly choose an individual model from their own provider.
const retired = { kitani: 'Kitani AI', malibu: 'Malibu AI' }
export function legacyModelGroup(connection) {
  if (!Object.hasOwn(retired, connection.provider)) return null
  return {
    id: 'fathom-group/' + connection.provider,
    ref: createHash('sha256').update(connection.id + ':fathom-group:' + connection.provider).digest('base64url'),
    name: retired[connection.provider] + ' (retired personal group)',
    capabilities: ['Input: text', 'Output: text', 'No inference access'],
    context: '', legacy: true,
  }
}
