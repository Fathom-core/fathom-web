import { loadApolloX } from './apollo-x.mjs'
import { createCipheriv, createDecipheriv, randomBytes, randomUUID, createHash } from 'node:crypto'
import { Router } from 'express'
import { z } from 'zod'
import { providers } from '../shared/providers.mjs'
import { baseFor, discover, ProviderError } from './discovery.mjs'
import { legacyModelGroup } from './model-groups.mjs'
import { generalCatalog, generalModels, unavailableModels } from './general-models.mjs'
import { canChat, imageOperations } from '../shared/chat-models.mjs'
import { activityForAccount, usageForAccount } from './provider-usage.mjs'

class DiscoveryBusy extends Error {}
const key = z.string().trim().min(8).max(2048).regex(/^[!-~]+$/)
const connection = { id: z.uuid() }
const promptMode = z.enum(['censored', 'uncensored'])
export function connectionPromptMode(connection) {
  return connection.promptMode === 'censored' ? 'censored' : 'uncensored'
}
const model = z.string().regex(/^[\w-]{43}$/)
const command = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('connect'), provider: z.enum(Object.keys(providers)), key, endpoint: z.string().max(300).optional(), promptMode:promptMode.optional() }),
  z.strictObject({ action: z.literal('replace'), ...connection, key }),
  z.strictObject({ action: z.literal('reconnect'), ...connection }),
  z.strictObject({ action: z.literal('remove'), ...connection }),
  z.strictObject({ action: z.literal('prompt-mode'), ...connection, promptMode }),
  z.strictObject({ action: z.literal('favorite'), model, enabled: z.boolean() }),
  z.strictObject({ action: z.literal('default'), model: z.union([model, z.literal('')]) }),
  z.strictObject({ action:z.literal('general-model'), id:z.enum(generalModels.map(item=>item.id)), enabled:z.boolean() }),
  z.strictObject({ action: z.literal('shared-keys'), enabled: z.boolean() }),
])

function encryptionKey() {
  const encoded = process.env.PROVIDER_ENCRYPTION_KEY || ''
  const value = Buffer.from(encoded, 'base64')
  if (value.length !== 32 || value.toString('base64') !== encoded)
    throw new ProviderError('Provider encryption is not configured on the server.')
  return value
}

function binding(user, c) {
  return Buffer.from(JSON.stringify([user, c.id, c.provider, c.endpoint]))
}

function seal(user, c, token) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv)
  cipher.setAAD(binding(user, c))
  const data = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64')
}

export function unseal(user, c) {
  const data = Buffer.from(c.secret, 'base64')
  const cipher = createDecipheriv('aes-256-gcm', encryptionKey(), data.subarray(0, 12))
  cipher.setAAD(binding(user, c))
  cipher.setAuthTag(data.subarray(12, 28))
  return Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString()
}

// Explicit output projection. Never spread stored connection objects into a response.
function present(user, registry, blocked, apolloX) {
  const { connections, defaultModel, favoriteModels, sharedKeysEnabled } = registry
  const legacyModels = connections.flatMap(c => {
    const model = legacyModelGroup(c)
    return model ? [{provider: c.provider, model, mask: c.mask}] : []
  })
  const {sharedModels,settings} = generalCatalog(user,registry,blocked,apolloX)
  return {
    generalModels:settings,
    defaultModel:defaultModel || sharedModels.find(m=>m.provider==='fathom_apollo')?.ref || '',
    favoriteModels, ...(sharedModels.length ? {sharedModels} : {}),
    ...(sharedKeysEnabled === undefined ? {} : {sharedKeysEnabled}),
    ...(legacyModels.length ? { legacyModels } : {}),
    connections: connections.map(c => ({ id: c.id, provider: c.provider, endpoint: c.endpoint,
      mask: c.mask, models: c.models, checkedAt: c.checkedAt, promptMode:connectionPromptMode(c) })),
  }
}

async function apply(user, registry, input, images, blocked, apolloX, load) {
  const { connections } = registry
  const { action } = input
  if (action === 'general-model' || action === 'shared-keys') {
    if (action === 'shared-keys') {
      registry.sharedKeysEnabled = input.enabled
      delete registry.generalPreferences
    } else {
      registry.generalPreferences = {...registry.generalPreferences, [input.id]:input.enabled}
    }
    if (!input.enabled && generalModels.some(item => item.model.ref === registry.defaultModel &&
        (action === 'shared-keys' || item.id === input.id))) registry.defaultModel = ''
    return
  }
  const { sharedModels } = generalCatalog(user,registry,blocked,apolloX)
  if (action === 'default' || action === 'favorite') {
    const removeOldFavorite = action === 'favorite' && !input.enabled && registry.favoriteModels.includes(input.model)
    const connected = connections.some(c => c.models.some(m => m.ref === input.model &&
      (action === 'favorite' || (!m.group && !m.legacy && !m.id.startsWith('fathom-group/') &&
        (canChat(m,c.provider) || (images && imageOperations(m,c.provider).generate))))))
    if (input.model && !removeOldFavorite && !sharedModels.some(m=>m.ref===input.model) && !connected)
      throw new ProviderError('Model unavailable. Reload your connections.')
    if (action === 'default') registry.defaultModel = input.model
    else {
      const favorites = new Set(registry.favoriteModels)
      if (input.enabled) favorites.add(input.model)
      else favorites.delete(input.model)
      if (favorites.size > 100) throw new ProviderError('You can favorite up to 100 models.')
      registry.favoriteModels = [...favorites]
    }
    return
  }

  let c
  if (action === 'connect') {
    if (connections.length >= 20) throw new ProviderError('You can save up to 20 connections.')
    const { provider, endpoint } = input
    baseFor(provider, endpoint)
    c = { id: randomUUID(), provider, endpoint: endpoint || '', promptMode:input.promptMode ?? 'uncensored' }
    connections.push(c)
  } else {
    c = connections.find(row => row.id === input.id)
    if (!c) throw new ProviderError('Connection unavailable.')
  }
  if (action === 'prompt-mode') {
    c.promptMode = input.promptMode
    return
  }
  if (action === 'remove') {
    connections.splice(connections.indexOf(c), 1)
  } else {
    const token = input.key ?? unseal(user, c)
    c.secret = seal(user, c, token)
    if (action === 'connect' || action === 'replace') c.usageId = randomUUID()
    c.mask = '••••' + token.slice(-4)
    const models = await load(c.provider, c.endpoint, token)
    c.models = models.map(m => ({
      ...m, ref: createHash('sha256').update(c.id + ':' + m.id).digest('base64url'),
    }))
    c.checkedAt = new Date().toISOString()
  }
  const refs = new Set(connections.flatMap(row => [...row.models.map(m => m.ref), legacyModelGroup(row)?.ref].filter(Boolean)))
  for (const item of generalModels) refs.add(item.model.ref)
  registry.favoriteModels = registry.favoriteModels.filter(ref => refs.has(ref))
  if (!refs.has(registry.defaultModel)) registry.defaultModel = ''
}

export function providerRouter(sql, load = discover) {
  const router = Router()
  router.use((_req,res,next)=>{res.set('Cache-Control','private, no-store');next()})
  const discovering = new Set()
  // Keep model discovery from monopolizing the small shared backend. Local
  // registry edits (including removing a key) must remain available.
  async function boundedLoad(user, ...args) {
    if (discovering.has(user) || discovering.size >= 4) throw new DiscoveryBusy()
    discovering.add(user)
    try { return await load(...args) }
    finally { discovering.delete(user) }
  }
  router.get('/usage', async (req,res) => {
    if (!req.accountId) return res.sendStatus(401)
    const days = req.query.days
    if (days !== undefined && !['7','30','90'].includes(days)) return res.sendStatus(400)
    try {
      const connections = await usageForAccount(sql, req.accountId)
      if (!days) return res.json({connections})
      const activity = await activityForAccount(sql,req.accountId,Number(days))
      res.json({connections,activity})
    }
    catch { res.status(503).json({error:'Provider usage is unavailable. Try again later.'}) }
  })
  router.route('/').get(handle).post(handle)
  async function handle(req, res) {
    const user = req.accountId
    if (!user) return res.sendStatus(401)
    try {
      const [row] = await sql`SELECT p.revision, p.registry, u.preferences->'imageGeneration' AS images
        FROM (SELECT ${user}::uuid AS id) a LEFT JOIN fathom_app.provider_accounts p ON p.user_id=a.id
        LEFT JOIN fathom_app.user_preferences u ON u.user_id=a.id`
      const images = row?.images !== false
      const [blocked, apolloX] = await Promise.all([unavailableModels(sql,user,images), loadApolloX()])
      const registry = row?.registry ?? { connections: [], favoriteModels: [], defaultModel: '' }
      if (req.method === 'POST') {
        const parsed = command.safeParse(req.body)
        if (!parsed.success) throw new ProviderError('Select a provider and check your input.')
        await apply(user, registry, parsed.data, images, blocked, apolloX?.model, (...args) => boundedLoad(user, ...args))
        const data = JSON.stringify(registry)
        if (Buffer.byteLength(data) > 3_000_000) throw new ProviderError('Combined catalog exceeds the account size limit.')
        // Compare-and-swap also prevents a slow reconnect from reviving a deleted key.
        const written = row?.revision
          ? await sql`UPDATE fathom_app.provider_accounts SET registry = ${data}::jsonb, revision = ${randomUUID()}, updated_at = now()
              WHERE user_id = ${user} AND revision = ${row.revision} RETURNING revision`
          : await sql`INSERT INTO fathom_app.provider_accounts(user_id, revision, registry)
              VALUES (${user}, ${randomUUID()}, ${data}::jsonb) ON CONFLICT DO NOTHING RETURNING revision`
        if (!written.length) return res.status(409).json({ error: 'Connections changed elsewhere. Reload and retry.' })
      }
      return res.json(present(user,registry,blocked,apolloX?.model))
    } catch (error) {
      if (error instanceof DiscoveryBusy) return res.status(429).json({ error: 'Model discovery is busy. Wait for the current check and try again.' })
      if (error instanceof ProviderError) return res.status(422).json({ error: error.message })
      return res.status(503).json({ error: 'Provider storage unavailable. Check server configuration.' })
    }
  }
  return router
}
