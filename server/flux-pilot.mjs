// Server-owned, allowlisted image pilot. No user-supplied endpoints or keys.
// The switch is deliberately fail-closed and has no public rollout mode.
import { createHash } from 'node:crypto'

export const fluxProvider = 'fathom_image_pilot'
export const fluxModelId = '@cf/black-forest-labs/flux-1-schnell'
export const fluxRef = createHash('sha256').update('fathom-private-flux-v1').digest('base64url')
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function fluxConfig(user, registry, env = process.env) {
  if (env.FATHOM_IMAGE_PILOT_ENABLED !== 'true' || registry?.sharedKeysEnabled === false) return null
  const allowed = (env.FATHOM_IMAGE_PILOT_USER_IDS || '').split(',').map(x=>x.trim()).filter(Boolean)
  const account = env.CF_WORKERS_AI_ACCOUNT_ID || ''
  const token = env.CF_WORKERS_AI_TOKEN || ''
  const rawLimit = env.FATHOM_IMAGE_PILOT_DAILY_LIMIT || '1'
  if (!allowed.length || allowed.length>5 || allowed.some(id=>!uuid.test(id)) || !allowed.includes(user)
      || !/^[0-9a-f]{32}$/i.test(account) || !/^[!-~]{20,200}$/.test(token)
      || !/^(?:[1-9]|10)$/.test(rawLimit)) return null
  return {account,token,dailyLimit:Number(rawLimit)}
}
export const fluxModel = () => ({id:fluxModelId,ref:fluxRef,name:'Fathom Image (Pilot)',capabilities:['Input: text','Output: image'],context:'',billing:'free_allowance'})
export function fluxCatalog(user, registry) {
  return fluxConfig(user,registry) ? [fluxModel()] : []
}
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
