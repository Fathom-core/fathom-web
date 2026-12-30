import { apolloXModel } from './apollo-x.mjs'
import { apolloModel, apolloCatalogModel, apolloConfig } from './apollo.mjs'
import { fluxModel, fluxConfig } from './flux-pilot.mjs'

// Preferences can be set before rollout. Only configured, authorized routes
// enter the model picker. A legacy account opt-out applies to new entries too.
export const generalModels = [
  { id:'apollo', provider:'fathom_apollo', model:apolloModel, description:'General-purpose text assistant.',
    configured: () => !!apolloConfig() },
  { id:'apollo-x', provider:'fathom_apollo_x', model:apolloXModel, description:'EvoMap model for chat and web research.',
    configured: (_user, model) => !!model, catalog: model => model },
  { id:'vision', provider:'fathom_image_pilot', model:fluxModel(), description:'AI image generation with FLUX.1 Schnell.',
    configured: user => !!fluxConfig(user),
    remaining: async (sql,user) => {
      const [row]=await sql`SELECT reserved FROM fathom_app.flux_pilot_daily WHERE day=(now() AT TIME ZONE 'UTC')::date`
      return (row?.reserved ?? 0) < fluxConfig(user).dailyLimit
    } },
]

export function generalEnabled(registry, id) {
  return registry?.generalPreferences?.[id] ?? (registry?.sharedKeysEnabled !== false)
}

// A catalog check does not reserve capacity. The atomic pre-inference
// reservation is authoritative if another account consumes the last slot.
export async function unavailableModels(sql,user,images) {
  const blocked = new Set()
  await Promise.all(generalModels.map(async item=>{
    if (!item.remaining || !item.configured(user)) return
    try {
      if ((item.id==='vision' && !images) || !await item.remaining(sql,user)) blocked.add(item.id)
    } catch { blocked.add(item.id) }
  }))
  return blocked
}

export function generalCatalog(user, registry, blocked = new Set(), apolloX) {
  const settings = [], sharedModels = []
  for (const {id, description, provider, model, configured, catalog} of generalModels) {
    const enabled = generalEnabled(registry, id)
    const available = !blocked.has(id) && configured(user, apolloX)
    settings.push({id, name:model.name, description, enabled, available})
    if (enabled && available) sharedModels.push({...(catalog?.(apolloX) ?? (id==='apollo' ? apolloCatalogModel() : model)), provider})
  }
  return {settings, sharedModels}
}
