import { useMemo, useState } from 'react'
import { Check, Image, ImagePlus, Star } from 'lucide-react'
import type { CatalogModel } from './Providers'

type Filter = 'all' | 'chat' | 'vision' | 'image'
const filters: [Filter, string][] = [['all','All'], ['chat','Chat'], ['vision','Vision'], ['image','Image creation']]
const supportText = (value: CatalogModel['vision']) => value === 'yes' ? 'Yes' : value === 'no' ? 'No' : 'Unknown'
type Props = {
  models: CatalogModel[]; query: string; setQuery: (value: string) => void; activeModel: string;
  favorites: string[]; busy: boolean; working: boolean; hasImages: boolean;
  onSelect: (id: string) => void; onFavorite: (id: string, enabled: boolean) => void; onConnect: () => void
}

export default function ModelCatalogDropdown({models,query,setQuery,activeModel,favorites,busy,working,hasImages,onSelect,onFavorite,onConnect}: Props) {
  const [filter,setFilter] = useState<Filter>('all')
  const [limit,setLimit] = useState(60)
  const results = useMemo(() => {
    const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean)
    return models.filter(m => {
      if (filter === 'chat' && !m.available) return false
      if (filter === 'vision' && m.vision !== 'yes') return false
      if (filter === 'image' && m.imageGeneration !== 'yes') return false
      const haystack = [m.name,m.providerLabel,m.provider,m.category,...m.focus,
        m.vision === 'yes' ? 'vision image input supports images' : '',
        m.imageGeneration === 'yes' ? 'image generation creation text to image' : ''].join(' ').toLowerCase()
      return terms.every(term => haystack.includes(term))
    }).sort((a,b) =>
      (hasImages ? Number(b.vision === 'yes' && b.available) - Number(a.vision === 'yes' && a.available) : 0)
      || Number(favorites.includes(b.id)) - Number(favorites.includes(a.id))
      || Number(b.available) - Number(a.available))
  }, [models,query,filter,favorites,hasImages])
  return <div className="fc-model-dropdown fc-model-catalog" aria-label="Available models">
    <div className="fc-model-catalog-head">
      <label className="fc-model-search"><span>Choose a model</span><input autoFocus placeholder="Search models, providers or skills" aria-label="Search models or skills" value={query} onChange={e=>{setLimit(60);setQuery(e.target.value)}} /></label>
      <div className="fc-model-filters" aria-label="Filter models">{filters.map(([key,label])=><button key={key} type="button" aria-pressed={filter===key} onClick={()=>{setLimit(60);setFilter(key)}}>{label}</button>)}</div>
      <p>{results.length} {results.length === 1 ? 'model' : 'models'} {hasImages ? '· Vision chat models first' : '· Select a model for chat'}</p>
    </div>
    <div className="fc-model-results">
      {results.slice(0,limit).map(m => <div className={'fc-model-row'+(m.id===activeModel?' is-current':'')} key={m.id}>
        <button type="button" className="fc-option fc-model-entry" aria-label={m.name+', '+m.provider} aria-pressed={m.id===activeModel}
          disabled={working || busy || !m.available || (hasImages && m.vision==='no')} onClick={()=>onSelect(m.id)}>
          <div className="fc-model-info">
            <strong>{m.name}</strong>
            <span className="fc-model-provider" title={m.provider+' · '+m.category}>{m.providerLabel}{m.context && <span className="fc-model-context">{m.context}</span>}</span>
            <span className="fc-model-strengths">{m.focus.length ? m.focus.join(' · ') : 'Use cases not reported'}{m.focus.length>0 && !m.specialtiesReported && <span> · Specialties not reported</span>}</span>
            <span className="fc-model-capabilities">
              <span className={'fc-model-capability '+m.vision} title="Whether the model accepts images as input"><Image size={12}/> Image input: {supportText(m.vision)}</span>
              <span className={'fc-model-capability '+m.imageGeneration} title="Native image output; separate from vision and tool-based image generation"><ImagePlus size={12}/> Image generation: {supportText(m.imageGeneration)}</span>
            </span>
            {!m.available && <small className="fc-model-unavailable">{m.imageGeneration === 'yes' ? 'Image creation not available in Fathom yet' : 'Not available in Fathom chat'}</small>}
            {m.available && m.imageGeneration==='yes' && <small className="fc-model-unavailable">Image creation integration pending</small>}
            {hasImages && m.available && m.vision==='no' && <small className="fc-model-unavailable">Text only</small>}
          </div>{m.id===activeModel && <Check className="fc-model-selected" size={16}/>}
        </button>
        <button type="button" className="fc-model-favorite" title={favorites.includes(m.id) ? 'Remove favorite' : 'Favorite model'} aria-label={(favorites.includes(m.id)?'Remove favorite: ':'Favorite model: ')+m.name} aria-pressed={favorites.includes(m.id)} disabled={busy} onClick={()=>onFavorite(m.id,!favorites.includes(m.id))}><Star size={17} fill={favorites.includes(m.id)?'currentColor':'none'}/></button>
      </div>)}
      {results.length>limit && <button className="fc-model-more" type="button" onClick={()=>setLimit(value=>value+60)}>Show more · {results.length-limit} remaining</button>}
      {!models.length && (busy ? <p>Loading models…</p> : <button className="fc-option" onClick={onConnect}>Connect a provider in Settings</button>)}
      {!!models.length && !results.length && <p>No matching models. Try a different search or filter.</p>}
    </div>
    <div className="fc-model-catalog-foot">Capabilities follow provider metadata and documented model families. Unknown means not verified.</div>
  </div>
}
