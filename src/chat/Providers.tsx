import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { describeModel } from '../../shared/chat-models.mjs'
import { identify, providers } from '../../shared/providers.mjs'
import { accountRequest, useAccount } from './account'
import { UsageDashboard, type Activity } from './UsageDashboard'
import './providers.css'

type Model = { id: string; ref: string; name: string; capabilities: string[]; context: string; focus?: string[]; group?: { members: string[] }; legacy?: boolean; billing?: 'free_allowance' | 'metered' | 'unknown' }
type PromptMode = 'censored' | 'uncensored'
type Connection = { promptMode?: PromptMode; id: string; provider: string; mask: string; endpoint: string; models: Model[]; checkedAt: string }
type GeneralModel = {id:string; name:string; description:string; enabled:boolean; available:boolean}
type Catalog = { generalModels?: GeneralModel[]; sharedModels?: (Model & {provider?:string})[]; sharedKeysEnabled?: boolean; legacyModels?: {provider: string; model: Model; mask: string}[]; connections: Connection[]; favoriteModels: string[]; defaultModel: string }
const empty: Catalog = { connections: [], favoriteModels: [], defaultModel: '' }

export function useProviders(images=true) {
  const { client, user } = useAccount()
  const [catalog, setCatalog] = useState(empty)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const current = useRef(0)
  const run = useCallback(async (command?: Record<string, string | boolean>) => {
    if (!client || !user) return false
    const request = ++current.current
    setBusy(true)
    setError('')
    try {
      const result = await accountRequest(client, '/api/providers', {
        redirect: 'error', method: command ? 'POST' : 'GET', body: JSON.stringify(command),
      })
      if (request !== current.current) return false
      setCatalog(result)
      return true
    } catch (e) {
      if (request === current.current) setError(e instanceof Error ? e.message : 'Unable to load connections.')
      return false
    } finally {
      if (request === current.current) setBusy(false)
    }
  }, [client, user])
  useEffect(() => {
    setCatalog(empty)
    void run()
    return () => { current.current++ }
  }, [run])
  const { catalogModels, legacyModels } = useMemo(() => {
    const option = (m: Model, providerId: string, mask: string) => ({
      id: m.ref, name: m.name, provider: providerId.startsWith('fathom_') ? 'Fathom' : (providers[providerId] || providerId) + ' ' + mask,
      providerLabel: ({gemini:'Google',evomap:'EvoMap',evomap_gateway:'EvoMap',freeai:'FreeAI',custom:'Custom API',fathom_image_pilot:'Fathom · Cloudflare',fathom_apollo:'Fathom · Modal',fathom_apollo_x:'Fathom · EvoMap'} as Record<string,string>)[providerId] || providers[providerId] || providerId,
      category: m.id, group: m.group, legacy: m.legacy, billing: m.billing, providerId, capabilities: m.capabilities, context: m.context,
      ...describeModel(m, providerId),
    })
    return {
      catalogModels: [...(catalog.sharedModels || []).map(m=>option(m,m.provider||'fathom_image_pilot','')), ...catalog.connections.flatMap(c => c.models.filter(m => !m.group && !m.legacy && !m.id.startsWith('fathom-group/')).map(m => option(m, c.provider, c.mask)))],
      legacyModels: (catalog.legacyModels || []).map(c => option(c.model, c.provider, c.mask)),
    }
  }, [catalog])
  const models = useMemo(() => catalogModels.filter(m => m.available), [catalogModels])
  const eligible = useMemo(()=>catalogModels.filter(m=>m.available || (images && m.operations.generate)),[catalogModels,images])
  // Only a verified platform text route is a safe automatic choice. A BYOK
  // allowance can still bill overages. Never infer consent from a favorite.
  const automatic = models.find(m=>m.providerId==='fathom_apollo')?.id || ''
  const saved = eligible.find(m=>m.id===catalog.defaultModel)?.id || ''
  return { ...catalog, defaultModel:saved || automatic, savedDefaultModel:saved, automatic,
    eligible, models, catalogModels, legacyModels, run, error, busy, signedIn:!!user }
}

type Engine = ReturnType<typeof useProviders>
export type ConnectionUsage = { id: string; chatRequests: string; imageRequests: string; speechRequests: string; tokenReports: string; reportedTokens: string }
export type CatalogModel = Engine['catalogModels'][number]
export type ModelOption = Pick<CatalogModel, 'id' | 'name' | 'provider' | 'providerId' | 'category' | 'capabilities' | 'context' | 'available'>

export function ProviderSettings({ engine, usage }: { engine: Engine; usage?: ConnectionUsage[] }) {
  const { connections, run, busy, error, signedIn } = engine
  const input = useRef<HTMLInputElement>(null)
  const [chosen, choose] = useState('')
  const [detected, detect] = useState('')
  const [hasKey, setHasKey] = useState(false)
  const [promptMode, setPromptMode] = useState<PromptMode>('uncensored')
  const [replace, setReplace] = useState<Connection>()
  const [remove, setRemove] = useState('')
  const [notice, setNotice] = useState('')
  const [keyClearedAfterFailure, setKeyClearedAfterFailure] = useState(false)
  const evoChoice = !replace && detected === 'evomap'
  const provider = replace?.provider || (evoChoice ? chosen : detected || chosen)
  function clearKey() {
    if (input.current) input.current.value = ''
    detect('')
    setHasKey(false)
  }
  return <div className="fc-settings-group fc-providers" id="providers">
    <h2>Personal API keys</h2>
    {!signedIn ? <p>Sign in to connect a provider and discover models.</p> : <>
      <p>Paste a key to discover models. Keys are encrypted on the server.</p>
      <form autoComplete="off" onSubmit={async event => {
        event.preventDefault()
        const key = input.current?.value.trim()
        if (!provider || !key || busy) return
        const endpoint = new FormData(event.currentTarget).get('endpoint')
        clearKey()
        setNotice('')
        setKeyClearedAfterFailure(false)
        const ok = await run(replace ? { action: 'replace', id: replace.id, key }
          : { action: 'connect', provider, key, promptMode, ...(endpoint ? { endpoint: String(endpoint).trim() } : {}) })
        if (ok) {
          setNotice(provider === 'kitani' ? 'Catalog loaded. Kitani validates the key on your first chat request.' : replace ? 'Key replaced and models refreshed.' : 'Provider connected.')
          setReplace(undefined)
          setPromptMode('uncensored')
          choose('')
        } else {
          setKeyClearedAfterFailure(true)
        }
      }}>
        <label>{replace ? 'Replacement API key' : 'API key'}
          <input ref={input} type="password" autoComplete="off" spellCheck={false} autoCapitalize="none"
            placeholder="Paste API key" required minLength={8} maxLength={2048} disabled={busy}
            onChange={event => {
              const value = event.target.value.trim()
              detect(identify(value))
              setHasKey(!!value)
              setKeyClearedAfterFailure(false)
              choose('')
              setNotice('')
            }} />
        </label>
        {evoChoice ? <>
          <span>Detected · EvoMap</span>
          <label>Where did you create this key?
            <select required value={chosen} onChange={event => choose(event.target.value)}>
              <option value="">Choose EvoMap gateway</option>
              <option value="evomap_gateway">API Management · evomap.ai/account/api-manage</option>
              <option value="evomap">TokenHub · tokenhub.evomap.ai/keys</option>
            </select>
          </label>
        </> : replace || detected ? <span>{replace ? 'Replacing ' + replace.mask + ' · ' : 'Detected · '}{providers[provider]} {replace?.endpoint}</span>
          : hasKey && <label>Choose the provider for this key
            <select required value={chosen} onChange={event => choose(event.target.value)}>
              <option value="">Select provider</option>
              {Object.entries(providers).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>}
        {!replace && provider === 'custom' && <label>API base URL
          <input required type="url" name="endpoint" maxLength={300} placeholder="https://api.example.com/v1" />
          Only use a trusted service. It will receive this key.
        </label>}
        {provider === 'clod' && <small>Use a CLōD $0 sandbox API key for no-spend testing. Free text allowance is 50 requests and 200,000 tokens/day per team; excess, paid models and media may incur charges. Disable project fallback routing. Video and audio are not connected.</small>}
        {['malibu', 'kitani'].includes(provider) && <small>Free quotas have limits. Provider routes may be billed outside the free allowance and community operators may process prompts. Do not send confidential information. Check your provider's balance and limits.</small>}
        {!replace && <label className="fc-provider-prompt">
          <input type="checkbox" role="switch" aria-label="Censored prompt for new key"
            disabled={busy} checked={promptMode==='censored'}
            onChange={event => setPromptMode(event.target.checked ? 'censored' : 'uncensored')} />
          <span>{promptMode==='censored' ? 'Censored prompt' : 'Uncensored prompt'}</span>
        </label>}
        <div className="fc-inline-actions">
          <button className="fc-button" disabled={busy || !provider || !hasKey}>{busy ? 'Working…' : replace ? 'Save replacement' : 'Connect provider'}</button>
          {replace && <button type="button" disabled={busy} onClick={() => { clearKey(); setReplace(undefined) }}>Cancel</button>}
        </div>
      </form>
      {error ? <p role="alert">{error}{keyClearedAfterFailure && ' Your key was cleared for security. Paste it again, verify the selected provider, and retry.'} <button disabled={busy} onClick={() => { setNotice(''); setKeyClearedAfterFailure(false); void run() }}>Reload connections</button></p>
        : notice && <p role="status">{notice}</p>}
      {connections.map(c => <article key={c.id}>
        <strong>{providers[c.provider]} · {c.mask}</strong>
        {c.endpoint && <small>{c.endpoint}</small>}
        {c.provider === 'venice' && c.models.some(m => m.capabilities.includes('No inference access')) && <small>Key verified. Venice reports no inference access. Check balance or key limit, then reconnect.</small>}
        {c.provider === 'clod' && <small>CLōD catalog prices are indicative only; a sandbox key enforces no billed requests. Check quota and key permissions at CLōD.</small>}
        {c.provider === 'kitani' && <small>Public catalog loaded. The API key is checked only when you send a chat.</small>}
        {usage && <details className="fu-key"><summary>Lifetime usage for this key</summary>
          <ConnectionUsageDetails usage={usage.find(row=>row.id===c.id)} />
        </details>}
        <label className="fc-provider-prompt">
          <input type="checkbox" role="switch" aria-label={'Censored prompt for ' + providers[c.provider] + ' ' + c.mask}
            disabled={busy || !!replace || remove===c.id} checked={c.promptMode==='censored'}
            onChange={event => {
              setNotice('')
              void run({ action:'prompt-mode', id:c.id, promptMode:event.target.checked ? 'censored' : 'uncensored' })
            }} />
          <span>{c.promptMode==='censored' ? 'Censored prompt' : 'Uncensored prompt'}</span>
        </label>
        <small>{c.models.length} models · {c.provider === 'kitani' ? 'Catalog refreshed' : 'Last verified'} {new Date(c.checkedAt).toLocaleString()}</small>
        <div className="fc-inline-actions">
          {remove === c.id ? <>
            <button disabled={busy} onClick={async () => {
              setNotice('')
              if (await run({ action: 'remove', id: c.id })) {
                setRemove('')
                setNotice('Connection removed.')
              }
            }}>Confirm removal</button>
            <button disabled={busy} onClick={() => setRemove('')}>Cancel</button>
          </> : <>
            <button disabled={busy || !!replace} onClick={async () => {
              setNotice('')
              if (await run({ action: 'reconnect', id: c.id })) setNotice('Models refreshed.')
            }}>Reconnect</button>
            <button disabled={busy || !!replace} onClick={() => {
              clearKey(); setReplace(c); setRemove(''); setNotice(''); input.current?.focus()
            }}>Replace key</button>
            <button disabled={busy || !!replace} onClick={() => setRemove(c.id)}>Remove</button>
          </>}
        </div>
      </article>)}
    </>}
  </div>
}

function displayCount(value: string) {
  return /^\d+$/.test(value) ? new Intl.NumberFormat().format(BigInt(value)) : 'Unavailable'
}
function ConnectionUsageDetails({usage}: { usage?: ConnectionUsage }) {
  if (!usage) return <small>Usage not yet available for this key.</small>
  return <dl className="fc-key-usage">
    <div><dt>Chat requests</dt><dd>{displayCount(usage.chatRequests)}</dd></div>
    <div><dt>Image requests</dt><dd>{displayCount(usage.imageRequests)}</dd></div>
    <div><dt>Speech requests</dt><dd>{displayCount(usage.speechRequests)}</dd></div>
    <div><dt>Reported tokens</dt><dd>{usage.tokenReports === '0' ? 'Not reported' : displayCount(usage.reportedTokens)}</dd></div>
  </dl>
}

type Usage = {connections:ConnectionUsage[]; activity:Activity}
export function ApiKeysUsageSettings({engine}: {engine: Engine}) {
  const {client,user}=useAccount()
  const {eligible,signedIn,busy,run,generalModels,connections}=engine
  const [days,setDays]=useState(7)
  const [result,setResult]=useState<{owner:string;days:number;data?:Usage;error?:boolean}>()
  const [refresh,setRefresh]=useState(0)
  // A preference-only save must not collapse the dashboard or move focus.
  const usageRevision = connections.map(c=>c.id+':'+c.checkedAt).join(',')
  const current = result?.owner===user?.id && result?.days===days ? result : undefined
  useEffect(()=>{
    if (!client || !user) return
    const controller=new AbortController()
    const owner=user.id
    setResult(undefined)
    accountRequest(client,'/api/providers/usage?days='+days,{signal:controller.signal,cache:'no-store'}).then((data:Usage)=>{
      if (!Array.isArray(data.connections) || !Array.isArray(data.activity?.daily) || !Array.isArray(data.activity?.models))
        throw new Error('Missing activity')
      if (!controller.signal.aborted) setResult({owner,days,data})
    }).catch(()=>{if (!controller.signal.aborted) setResult({owner,days,error:true})})
    return ()=>controller.abort()
  },[client,user,days,usageRevision,refresh])
  const unavailable=generalModels?.filter(item=>item.enabled&&!item.available).map(item=>item.name) || []
  return <>
    <UsageDashboard activity={current?.data?.activity} days={days} onDays={setDays}
      signedIn={signedIn} error={!!current?.error} reload={()=>setRefresh(n=>n+1)}/>
    {signedIn && <section className="fc-settings-group fc-providers fu-models">
        <h2>General models</h2>
        {!generalModels && <p role="status">{busy?'Loading models…':'Model preferences unavailable.'}</p>}
        {generalModels?.map(item=><label key={item.id} className="fu-model">
          <span><strong>{item.name}</strong><small>{item.description}</small></span>
          <input type="checkbox" role="switch" aria-label={item.name} checked={item.enabled} disabled={busy}
            onChange={e=>void run({action:'general-model',id:item.id,enabled:e.target.checked})}/>
        </label>)}
        {unavailable.length>0 && <p className="fu-note">Currently unavailable · {unavailable.join(' and ')}. Your preferences remain saved.</p>}
        {engine.sharedModels?.some(model=>model.provider==='fathom_image_pilot') ? <p className="fu-note">Apollo Vision has a shared allowance. Public image requests and results are checked by OpenAI for safety.</p> : null}
        {engine.error && <p role="status">Could not update models. Check the connection details below.</p>}
      </section>}
      <section className="fc-settings-group fc-providers fu-default">
        <h2><label htmlFor="fc-default-model">Default model</label></h2>
        <select id="fc-default-model" disabled={busy || !eligible.length} value={engine.savedDefaultModel}
          onChange={e=>void run({action:'default',model:e.target.value})}>
          <option value="">{!signedIn ? 'Sign in to select a model' : !eligible.length ? (busy?'Loading models…':'No available models') :
            engine.automatic?'Use Fathom default':'Choose a model for new chats'}</option>
          {eligible.map(m=><option value={m.id} key={m.id}>{m.name} · {m.provider}{m.providerId.startsWith('fathom_')?'':' · '+m.category}</option>)}
        </select>
        {signedIn && <p className="fu-note">{eligible.length?'Applies to new chats. Personal providers may charge for requests.':'Enable an available general model or connect a personal key.'}</p>}
      </section>
    <ProviderSettings engine={engine} usage={current?.data?.connections}/>
  </>
}
