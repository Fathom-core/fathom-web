// Server-owned, allowlisted image pilot. No user-supplied endpoints or keys.
// Public access requires a separate verified rollout. No implicit widening.
import { createHash } from 'node:crypto'

export const fluxProvider = 'fathom_image_pilot'
export const fluxModelId = '@cf/black-forest-labs/flux-1-schnell'
export const fluxRef = createHash('sha256').update('fathom-private-flux-v1').digest('base64url')
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function fluxConfig(user, env = process.env) {
  const published = env.APOLLO_VISION_PUBLIC === 'true' && env.APOLLO_VISION_PUBLIC_VERIFIED === 'true'
    && /^sk-[A-Za-z0-9_-]{10,2048}$/.test(env.APOLLO_MODERATION_KEY || '')
  if (!published && env.FATHOM_IMAGE_PILOT_ENABLED !== 'true') return null
  const allowed = (env.FATHOM_IMAGE_PILOT_USER_IDS || '').split(',').map(x=>x.trim()).filter(Boolean)
  const account = env.CF_WORKERS_AI_ACCOUNT_ID || ''
  const token = env.CF_WORKERS_AI_TOKEN || ''
  const rawLimit = env.FATHOM_IMAGE_PILOT_DAILY_LIMIT || '1'
  // 10,000 free neurons / (4 * 4.8 tiles + 4 * 9.6 steps) ~= 173.6.
  // The provider is authoritative; keep the separate public release ceiling.
  const maxLimit = published ? 10 : 173
  if ((!published && (!allowed.length || allowed.length>5 || allowed.some(id=>!uuid.test(id)) || !allowed.includes(user)))
      || !/^[0-9a-f]{32}$/i.test(account) || !/^[!-~]{20,200}$/.test(token)
      || !/^\d{1,3}$/.test(rawLimit) || Number(rawLimit)<1 || Number(rawLimit)>maxLimit) return null
  return {account,token,dailyLimit:Number(rawLimit), moderationKey:published ? env.APOLLO_MODERATION_KEY : null}
}
export const fluxModel = () => ({id:fluxModelId,ref:fluxRef,name:'Apollo Vision',capabilities:['Input: text','Output: image'],context:'',billing:'free_allowance'})
// Reserve before inference, including timed-out attempts. Global across all
// eligible private accounts and instances, and survives service restarts.
export async function claimFlux(sql, config) {
  const rows = await sql`INSERT INTO fathom_app.flux_pilot_daily(day,reserved)
    VALUES ((now() AT TIME ZONE 'UTC')::date,1)
    ON CONFLICT(day) DO UPDATE SET reserved=fathom_app.flux_pilot_daily.reserved+1
      WHERE fathom_app.flux_pilot_daily.reserved < ${config.dailyLimit}
    RETURNING reserved`
  return rows.length===1
}
