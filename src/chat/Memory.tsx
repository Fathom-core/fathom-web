import { useCallback, useEffect, useRef, useState } from 'react'
import { accountFetch, useAccount } from './account'
import { loadState, type MemoryEntry, type Message } from './domain'

type Snapshot = { revision: string | null; enabled: boolean; entries: (MemoryEntry & { version: string })[] }
type Change =
  | { type: 'add'; content: string }
  | { type: 'import'; confirmed: true; items: string[] }
  | { type: 'edit'; id: string; content: string }
  | { type: 'delete'; id: string }
  | { type: 'clear' }
  | { type: 'recall'; enabled: boolean }

export function useMemories(active: boolean) {
  const { client, user } = useAccount()
  const [data, setData] = useState<Snapshot>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const writing = useRef(false)
  const sequence = useRef(0)
  const request = useCallback(async (change?: Change, revision?: string | null) => {
    if (!client || !user || writing.current) return false
    const ticket = ++sequence.current
    if (change) { writing.current = true; setBusy(true) }
    try {
      const response = await accountFetch(client, '/api/memory', {
        method: change ? 'POST' : 'GET', signal: AbortSignal.timeout(15000), redirect: 'error',
        body: change && JSON.stringify({ ...change, revision }),
      })
      if (ticket !== sequence.current) return false
      if (!response.ok) {
        if (response.status === 409) {
          const fresh = await accountFetch(client, '/api/memory', { signal: AbortSignal.timeout(15000), redirect: 'error' })
          if (fresh.ok) {
            const snapshot = await fresh.json()
            if (ticket === sequence.current) setData(snapshot)
          }
        }
        const failure = await response.json().catch(() => null)
        if (ticket === sequence.current) setError(failure?.error || 'Memory unavailable. Sign in again or retry.')
        return false
      }
      const snapshot = await response.json()
      if (ticket !== sequence.current) return false
      setData(snapshot)
      setError('')
      return true
    } catch {
      if (ticket === sequence.current) setError('Could not sync memory. Check your connection and retry.')
      return false
    } finally {
      if (change && ticket === sequence.current) { writing.current = false; setBusy(false) }
    }
  }, [client, user?.id])
  useEffect(() => {
    setData(undefined)
    setError('')
    setBusy(false)
    writing.current = false
    if (!active || !user) return
    const refresh = () => { if (!document.hidden) void request() }
    void request()
    const timer = window.setInterval(refresh, 30000)
    window.addEventListener('focus', refresh)
    window.addEventListener('online', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      sequence.current++
      clearInterval(timer)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('online', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [request, active, user?.id])
  const change = (action: Change) => data ? request(action, data.revision) : Promise.resolve(false)
  return { data, busy, error, change, reload: () => request() }
}
type Remote = ReturnType<typeof useMemories>

export function MemoryStatus({ remote }: { remote: Remote }) {
  if (remote.error) return <p role="alert">{remote.error} <button onClick={remote.reload}>Retry</button></p>
  if (!remote.data || remote.busy) return <small role="status">Syncing memory…</small>
  return null
}

export function ImportMemories({ local, remote }: { local: MemoryEntry[]; remote: Remote }) {
  const [preview, setPreview] = useState<string[]>()
  const [items, setItems] = useState<string[]>([])
  const close = () => { setItems([]); setPreview(undefined) }
  if (!preview) return <button className="fc-memory-settings" onClick={() => {
    const entries = [...local, ...loadState().memories]
    setPreview([...new Set(entries.map(m => m.content.trim()).filter(Boolean))])
  }}>Preview browser memories</button>
  return <div className="fc-memory-list"><article>
    <p>{preview.length ? 'Choose up to 20 entries from this browser, including guest entries. Import copies them into your account and leaves the originals here.' : 'No browser memories found.'}</p>
    {preview.map(content => <label key={content} className="fc-memory-option">
      <input type="checkbox" checked={items.includes(content)} disabled={remote.busy || (!items.includes(content) && items.length >= 20)}
        onChange={e => setItems(e.target.checked ? [...items, content] : items.filter(s => s !== content))} />{content}
    </label>)}
    <div><button onClick={close}>Cancel</button>
      <button disabled={!items.length || remote.busy || !remote.data} onClick={async () => {
        if (await remote.change({ type: 'import', confirmed: true, items })) close()
      }}>Import selected</button></div>
  </article></div>
}

export function MessageMemory({ message }: { message: Message }) {
  const refs = message.memoryRefs
  const suggestion = message.role === 'user' && !message.imageOperation && /^(remember\s+|i prefer\s+|my (name|favorite|favourite)\b)/i.test(message.text)
    ? message.text.replace(/^remember\s+(that\s+)?/i, '').trim() : ''
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const [saved, setSaved] = useState(false)
  const remote = useMemories(open)
  if (!refs?.length && (!suggestion || suggestion.length > 500)) return null
  if (saved) return <small role="status">Saved to Memory</small>
  return <div className="fc-memory-inline">
    <button className="fc-memory-settings" aria-expanded={open} onClick={() => {
      setDraft(suggestion); setOpen(!open)
    }}>{refs?.length ? 'Memories used (' + refs.length + ')' : 'Review suggested memory'}</button>
    {open && <>
      <MemoryStatus remote={remote} />
      {refs?.length ? remote.data && <div className="fc-memory-list">{refs.map(ref =>
        <p key={ref.id}>{remote.data?.entries.find(m => m.id === ref.id && m.version === ref.version)?.content ?? 'Memory edited or removed'}</p>
      )}</div> : <div className="fc-memory-form">
        <small>With recall enabled, relevant memories may be sent to your selected chat provider.</small>
        <textarea aria-label="Suggested memory" maxLength={500} value={draft} onChange={e => setDraft(e.target.value)} />
        <div><button onClick={() => setOpen(false)}>Cancel</button>
          <button className="fc-button" disabled={!draft.trim() || !remote.data || remote.busy} onClick={async () => {
            if (await remote.change({ type: 'add', content: draft })) { setSaved(true); setOpen(false) }
          }}>Confirm save</button></div>
      </div>}
    </>}
  </div>
}
