import { createHash } from 'node:crypto'
import { baseFor, discoverPlatformFreeModels } from './discovery.mjs'

// Platform credentials are not provider_accounts connections. Each provider
// gets a single, independent account-level pool, not a bank of rotating keys.
const pools = {
  kitani: {
    name: 'Kitani AI', ids: [
      'qwen/qwen4-35b-a3b-uncensored',
      'qwen/qwen4-35b-a3b-abliterated',
      'qwen/qwen3.8-27b-uncensored',
    ], daily: 190, minute: 10, perUser: 5,
  },
  malibu: { name: 'Malibu AI', ids: ['glm-5.3-flash-free'], daily: 20, minute: 2, perUser: 2 },
}
const refFor = provider => createHash('sha256').update('fathom/platform-free/v1/' + provider).digest('base64url')
const caps = ['Input: text', 'Output: text', 'No image input', 'No image generation', 'No tools']
const configFor = (env, provider) => {
  if (env.FATHOM_PLATFORM_MODELS !== 'on') return null
  const prefix = 'FATHOM_PLATFORM_' + provider.toUpperCase()
  // Explicit operator attestation after written provider authorization and
  // verified provider-enforced zero-spend access. Missing any gate = off.
  if (env[prefix + '_AUTHORIZATION'] !== 'approved-zero-spend') return null
  const key = env[prefix + '_API_KEY']
  if (typeof key !== 'string' || !/^[!-~]{8,2048}$/.test(key)) return null
  return key
}
export function createPlatformModels({ env = process.env, load = discoverPlatformFreeModels, now = Date.now } = {}) {
  const cache = new Map()
  async function active(provider) {
    const key = configFor(env, provider)
    if (!key) { cache.delete(provider); return null }
    const version = createHash('sha256').update(key).digest('hex')
    let entry = cache.get(provider)
    if (!entry || entry.version !== version || now() >= entry.until) {
      // Deduplicate catalog lookups across requests. Never serve a stale
      // positive eligibility verdict after a failed refresh or key change.
      entry = { version, until: now() + 30000, promise: Promise.resolve()
        .then(() => load(provider, key, pools[provider].ids))
        .then(rows => pools[provider].ids.filter(id => Array.isArray(rows) && rows.includes(id)))
        .catch(() => []) }
      cache.set(provider, entry)
    }
    const ids = await entry.promise
    if (configFor(env, provider) !== key || !ids.length) return null
    const pool = pools[provider]
    const group = { id: 'fathom-platform/' + provider, ref: refFor(provider), name: pool.name,
      capabilities: caps, context: '16384 context tokens', group: { members: ids },
      platform: { daily: pool.perUser, sharedDaily: pool.daily } }
    return { key, ids, group }
  }
  return {
    known: ref => Object.keys(pools).some(provider => refFor(provider) === ref),
    configured: () => Object.keys(pools).some(p => !!configFor(env, p)),
    async catalog() {
      const groups = await Promise.all(Object.keys(pools).map(async provider => {
        const ready = await active(provider)
        return ready ? { provider, model: ready.group } : null
      }))
      return groups.filter(Boolean)
    },
    async resolve(ref, user, options = {}) {
      const provider = Object.keys(pools).find(p => refFor(p) === ref)
      if (!provider) return null
      const ready = await active(provider)
      if (!ready || options.operation || options.images || options.web)
        return { unavailable: true }
      // Stable per account; repeating a rejected prompt cannot rotate models.
      // Choice is based on current free catalog only, never request text,
      // moderation outcomes, provider denials, or user-selected paid routes.
      const index = createHash('sha256').update(user + ':' + provider).digest().readUInt32BE(0) % ready.ids.length
      const id = ready.ids[index], pool = pools[provider]
      return { provider, base: baseFor(provider), group: ready.group, model: {
        id, name: id, capabilities: caps, context: ready.group.context,
      }, credential: () => {
        if (configFor(env, provider) !== ready.key) throw new Error('Platform model disabled')
        return ready.key
      }, platform: { provider, daily: pool.daily, minute: pool.minute, perUser: pool.perUser } }
    },
  }
}
export const platformModels = createPlatformModels()

// One PostgreSQL row per provider, shared by every Render worker and account.
// The upsert locks the row and checks/increments all counters in one statement.
// UTC days; fixed minute window half Kitani's documented rolling rate.
export async function reservePlatformUsage(sql, user, pool) {
  const rows = await sql`INSERT INTO fathom_app.platform_model_usage AS usage
    (provider, day_key, day_count, minute_key, minute_count, users)
    VALUES (${pool.provider}, (now() AT TIME ZONE 'UTC')::date, 1, date_trunc('minute', now()), 1,
      jsonb_build_object(${user}::text, 1))
    ON CONFLICT (provider) DO UPDATE SET
      day_key=EXCLUDED.day_key,
      minute_key=EXCLUDED.minute_key,
      day_count=CASE WHEN usage.day_key=EXCLUDED.day_key THEN usage.day_count+1 ELSE 1 END,
      minute_count=CASE WHEN usage.minute_key=EXCLUDED.minute_key THEN usage.minute_count+1 ELSE 1 END,
      users=CASE WHEN usage.day_key=EXCLUDED.day_key
        THEN jsonb_set(usage.users, ARRAY[${user}::text], to_jsonb(COALESCE((usage.users->>${user}::text)::integer,0)+1))
        ELSE EXCLUDED.users END
    WHERE (usage.day_key<>EXCLUDED.day_key OR (usage.day_count<${pool.daily}
      AND COALESCE((usage.users->>${user}::text)::integer,0)<${pool.perUser}))
      AND (usage.minute_key<>EXCLUDED.minute_key OR usage.minute_count<${pool.minute})
    RETURNING provider`
  return rows.length === 1
}
