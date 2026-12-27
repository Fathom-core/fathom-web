import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { describeModel, chooseDefault } from '../../shared/chat-models.mjs'
import { identify, providers } from '../../shared/providers.mjs'
import { accountRequest, useAccount } from './account'
import './providers.css'

type Model = { id: string; ref: string; name: string; capabilities: string[]; context: string; focus?: string[]; group?: { members: string[] }; legacy?: boolean; billing?: 'free_allowance' | 'metered' | 'unknown' }
type Connection = { id: string; provider: string; mask: string; endpoint: string; models: Model[]; checkedAt: string }
type Catalog = { legacyModels?: {provider: string; model: Model; mask: string}[]; connections: Connection[]; favoriteModels: string[]; defaultModel: string }
const empty: Catalog = { connections: [], favoriteModels: [], defaultModel: '' }

export function useProviders() {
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
      id: m.ref, name: m.name, provider: (providers[providerId] || providerId) + ' ' + mask,
      providerLabel: ({gemini:'Google',evomap:'EvoMap',evomap_gateway:'EvoMap',freeai:'FreeAI',custom:'Custom API'} as Record<string,string>)[providerId] || providers[providerId] || providerId,
      category: m.id, group: m.group, legacy: m.legacy, billing: m.billing, providerId, capabilities: m.capabilities, context: m.context,
      ...describeModel(m, providerId),
    })
    return {
      catalogModels: catalog.connections.flatMap(c => c.models.filter(m => !m.group && !m.legacy && !m.id.startsWith('fathom-group/')).map(m => option(m, c.provider, c.mask))),
      legacyModels: (catalog.legacyModels || []).map(c => option(c.model, c.provider, c.mask)),
    }
  }, [catalog])
  const models = useMemo(() => catalogModels.filter(m => m.available), [catalogModels])
  // A retired or unavailable saved model stays selected until an explicit
  // replacement. Do not silently switch a user's provider or incur charges.
  return { ...catalog, defaultModel: catalog.defaultModel || chooseDefault(models.filter(m => m.providerId !== 'clod' || m.billing === 'free_allowance'), '', catalog.favoriteModels), models, catalogModels, legacyModels, run, error, busy, signedIn: !!user }
}

type Engine = ReturnType<typeof useProviders>
export type CatalogModel = Engine['catalogModels'][number]
export type ModelOption = Pick<CatalogModel, 'id' | 'name' | 'provider' | 'providerId' | 'category' | 'capabilities' | 'context' | 'available'>

export function ProviderSettings({ engine }: { engine: Engine }) {
  const { connections, run, busy, error, signedIn } = engine
  const input = useRef<HTMLInputElement>(null)
  const [chosen, choose] = useState('')
  const [detected, detect] = useState('')
  const [hasKey, setHasKey] = useState(false)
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
    <h2>Providers &amp; connections</h2>
    {!signedIn ? <p>Sign in to connect a provider and discover models.</p> : <>
      <p>Paste your API key to discover models. Keys are encrypted on the server.</p>
      <form autoComplete="off" onSubmit={async event => {
        event.preventDefault()
        const key = input.current?.value.trim()
        if (!provider || !key || busy) return
        const endpoint = new FormData(event.currentTarget).get('endpoint')
        clearKey()
        setNotice('')
        setKeyClearedAfterFailure(false)
        const ok = await run(replace ? { action: 'replace', id: replace.id, key }
          : { action: 'connect', provider, key, ...(endpoint ? { endpoint: String(endpoint).trim() } : {}) })
        if (ok) {
          setNotice(provider === 'kitani' ? 'Catalog loaded. Kitani validates the key on your first chat request.' : replace ? 'Key replaced and models refreshed.' : 'Provider connected.')
          setReplace(undefined)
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
    <button disabled>Manage connected apps / MCP · coming later</button>
  </div>
}
