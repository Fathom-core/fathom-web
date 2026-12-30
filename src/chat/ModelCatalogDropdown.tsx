import { useMemo, useState } from 'react'
import { toolSupport } from '../../shared/chat-models.mjs'
import { Check } from 'lucide-react'
import type { CatalogModel } from './Providers'
import './model-catalog.css'

const supportText = (value: CatalogModel['vision']) => value === 'yes' ? 'Yes' : value === 'no' ? 'No' : 'Unknown'
type Props = {
  models: CatalogModel[]; query: string; setQuery: (value: string) => void; activeModel: string;
  favorites: string[]; busy: boolean; working: boolean; hasImages: boolean; allowImages?: boolean; imageEnabled?: boolean;
  onSelect: (id: string) => void; onFavorite?: (id: string, enabled: boolean) => void; onConnect: () => void
}

export default function ModelCatalogDropdown({models,query,setQuery,activeModel,favorites,busy,working,hasImages,allowImages=false,imageEnabled=true,onSelect,onFavorite,onConnect}: Props) {
  const [limit,setLimit] = useState(60)
  const imageSelectable = (m:CatalogModel) => allowImages && imageEnabled && (hasImages ? m.operations.edit : m.operations.generate || m.operations.edit)
  const selectable = (m:CatalogModel) => (m.available && (!hasImages || m.vision!=='no')) || imageSelectable(m)
  const results = useMemo(() => {
    const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean)
    return models.filter(m => {
      const haystack = [m.name,m.providerLabel,m.provider,m.category,...m.focus,...(m.group?.members || []), m.billing === 'free_allowance' ? 'free allowance' : m.billing === 'metered' ? 'paid metered' : '',
        m.vision === 'yes' ? 'vision image input supports images' : '',
        m.imageGeneration === 'yes' ? 'image generation creation text to image' : ''].join(' ').toLowerCase()
      return terms.every(term => haystack.includes(term))
    }).sort((a,b) =>
      (hasImages ? Number(selectable(b)) - Number(selectable(a)) : 0)
      || Number(favorites.includes(b.id)) - Number(favorites.includes(a.id))
      || Number(selectable(b)) - Number(selectable(a))
      || Number(b.billing==='free_allowance') - Number(a.billing==='free_allowance')
      || Number(!!b.group) - Number(!!a.group))
  }, [models,query,favorites,hasImages,allowImages,imageEnabled])
  return <div className="fc-model-dropdown" aria-label="Available models">
    <input autoFocus placeholder="Search models or providers" aria-label="Search models or skills" value={query} onChange={e=>{setLimit(60);setQuery(e.target.value)}} />
    {results.slice(0,limit).map(m => <div className="fc-model-row" key={m.id}>
      <button type="button" className="fc-option" aria-label={m.name+', '+m.provider} aria-pressed={m.id===activeModel}
        disabled={working || busy || !selectable(m)} onClick={()=>onSelect(m.id)}>
        <span>
          <strong>{m.name}</strong>
          <small title={m.provider+' · '+m.category}>{m.providerLabel}</small>
          {m.group && <small>Automatic selection · {m.group.members.length} connected {m.group.members.length === 1 ? 'model' : 'models'}</small>}
          {m.providerId === 'fathom_image_pilot' && <small>Shared daily limit · generation only</small>}
          {['fathom_apollo','fathom_apollo_x'].includes(m.providerId) && <small>{m.vision==='yes' ? 'Image analysis · ' : 'Text only · '}Fathom web search & page reading</small>}
          {m.providerId === 'clod' && <small>{m.billing === 'free_allowance' ? 'Free allowance · limits apply; excess may bill' : m.billing === 'metered' ? 'Metered · charges may apply' : 'Pricing unknown · check CLōD'}</small>}
          <small>{m.focus.length ? m.focus.join(' · ') : 'Use cases not reported'}{m.focus.length>0 && !m.specialtiesReported && ' · Specialties not reported'}</small>
          <small>Image input: {supportText(m.vision)} · Image generation: {supportText(m.imageGeneration)}</small>
          {m.available && <small>Native tools · {['fathom_apollo','fathom_apollo_x'].includes(m.providerId) && toolSupport(m,m.providerId)!=='yes' ? 'Unverified' : supportText(toolSupport(m, m.providerId))}</small>}
          {!m.available && <small>{m.capabilities.includes('No inference access') ? 'Check Venice balance or key limit; refresh models' : m.operations.generate || m.operations.edit ? !allowImages ? 'Image generation requires a saved chat' : !imageEnabled ? 'Disabled in Tools & resources' : hasImages && !m.operations.edit ? 'Does not support image editing' : 'Creates images directly in chat' : m.imageGeneration === 'yes' ? 'Image endpoint unverified' : m.providerId === 'clod' && m.capabilities.some(c => /Output: (video|speech|music|transcription)/.test(c)) ? 'Future media support' : 'Not available in Fathom chat'}</small>}
          {m.available && (m.operations.generate || m.operations.edit) && <small>{imageEnabled ? 'Creates images directly in chat' : 'Image generation disabled in Settings'}</small>}
          {hasImages && m.available && m.vision==='no' && <small>Text only</small>}
        </span>
        {m.id===activeModel && <Check size={16}/>}
      </button>
      {onFavorite && <button type="button" title={favorites.includes(m.id) ? 'Remove favorite' : 'Favorite model'} aria-label={(favorites.includes(m.id)?'Remove favorite: ':'Favorite model: ')+m.name} aria-pressed={favorites.includes(m.id)} disabled={busy} onClick={()=>onFavorite(m.id,!favorites.includes(m.id))}>{favorites.includes(m.id)?'★':'☆'}</button>}
    </div>)}
    {results.length>limit && <button className="fc-option" type="button" onClick={()=>setLimit(value=>value+60)}>Show more models</button>}
    {!models.length && (busy ? <p>Loading models…</p> : <button className="fc-option" onClick={onConnect}>Connect a provider in Settings</button>)}
    {!!models.length && !results.length && <p>No matching models.</p>}
  </div>
}
