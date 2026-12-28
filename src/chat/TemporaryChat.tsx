import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUp, ChevronDown, Sparkles, Square, RotateCcw } from 'lucide-react'
import { accountFetch, useAccount } from './account'
import type { CatalogModel } from './Providers'
import type { Preferences } from './domain'
import MarkdownAnswer from './MarkdownAnswer'
import MessageCopy from './MessageCopy'
import CodeBlock from './CodeBlock'
import PrivateChatIcon from './PrivateChatIcon'
import ModelCatalogDropdown from './ModelCatalogDropdown'
import { enterSends } from './compose-keys'
import './temporary-chat.css'

type Pair = { id: string; prompt: string; reply: string; status: 'streaming' | 'complete' | 'error' | 'stopped'; error?: string; truncated?: boolean }
type Event = { started?: boolean; truncated?: boolean; delta?: string; done?: boolean; error?: string }
const interrupted = 'Connection interrupted. The provider may have charged for this request; retry manually if necessary.'
export default function TemporaryChat({ models, defaultModel, busy, settings, mobile, onConnect, favorites }: {
  models: CatalogModel[]; defaultModel: string; busy: boolean; settings: Preferences; mobile: boolean; onConnect: () => void; favorites: string[]
}) {
  const account = useAccount()
  const [pairs, setPairs] = useState<Pair[]>([])
  const [draft, setDraft] = useState('')
  const [chosen, setChosen] = useState('')
  const [notice, setNotice] = useState('')
  const [modelOpen, setModelOpen] = useState(false)
  const [modelQuery, setModelQuery] = useState('')
  const [reasoning, setReasoning] = useState(settings.reasoning)
  const modelAnchor = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (!modelOpen) return
    const outside = (event: PointerEvent) => { if (!modelAnchor.current?.contains(event.target as Node)) setModelOpen(false) }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { setModelOpen(false); modelAnchor.current?.querySelector('button')?.focus() } }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape) }
  }, [modelOpen])
  useLayoutEffect(() => {
    if (input.current) { input.current.style.height = 'auto'; input.current.style.height = Math.min(input.current.scrollHeight, 220) + 'px' }
  }, [draft])

  const [running, setRunning] = useState(false)
  const active = useRef<AbortController | null>(null)
  const view = useRef<HTMLDivElement>(null)
  const following = useRef(true)
  const model = chosen || defaultModel
  const selected = models.find(item => item.id === model)
  useEffect(() => () => { active.current?.abort(); active.current = null }, [])
  useEffect(() => {
    if (following.current && view.current) view.current.scrollTop = view.current.scrollHeight
  }, [pairs])
  function reset() {
    const current = active.current
    active.current = null
    current?.abort()
    setPairs([]); setDraft(''); setNotice(''); setRunning(false); following.current = true; input.current?.focus()
  }
  async function send() {
    const text = draft.trim()
    if (!text || active.current) return
    if (!account.user || !account.client) return setNotice('Sign in to use your connected models.')
    if (!selected || busy) return setNotice('Choose an available text model first.')
    if (pairs.length >= 100) return setNotice('Start a new temporary chat to continue.')
    const controller = new AbortController()
    active.current = controller
    const requestId = crypto.randomUUID()
    const current = () => active.current === controller
    setRunning(true); setNotice(''); setDraft(''); following.current = true
    setPairs(items => [...items, { id: requestId, prompt: text, reply: '', status: 'streaming' }])
    const change = (update: (pair: Pair) => Pair) => { if (current()) setPairs(items => items.map(pair => pair.id === requestId ? update(pair) : pair)) }
    // Send only recent completed pairs, bounded by the transient request budget.
    const history: { role: 'user' | 'assistant'; text: string }[] = []
    let bytes = new TextEncoder().encode(JSON.stringify(text)).length
    for (const pair of pairs.slice(-20).reverse()) {
      if (pair.status !== 'complete' || !pair.reply.trim()) continue
      if (pair.reply.length > 64000) break
      const messages = [{ role: 'user' as const, text: pair.prompt }, { role: 'assistant' as const, text: pair.reply }]
      bytes += new TextEncoder().encode(JSON.stringify(messages)).length
      if (bytes > 350000) break
      history.unshift(...messages)
    }
    let started = false
    try {
      const response = await accountFetch(account.client, '/api/chats/temporary/turn', {
        method: 'POST', body: JSON.stringify({ requestId, model, reasoning, text, history }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(155000)]),
      })
      if (!response.ok) {
        const body = await response.json().catch(() => null)
        throw Error(response.status === 401 ? 'Sign in again to continue.' : body?.error || 'Temporary chat unavailable.')
      }
      if (!response.body || !response.headers.get('content-type')?.includes('application/x-ndjson')) throw Error(interrupted)
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
      let buffer = '', finished = false
      try {
        while (current()) {
          const result = await reader.read()
          if (result.done) break
          buffer += result.value
          const lines = buffer.split('\n')
          buffer = lines.pop()!
          for (const line of lines) {
            if (!line.trim()) continue
            const event: Event = JSON.parse(line)
            if (event.started) { started = true; change(pair => ({ ...pair, truncated: event.truncated })) }
            if (started && event.delta) change(pair => ({ ...pair, reply: pair.reply + event.delta! }))
            if (event.error) throw Error(event.error)
            if (started && event.done) { finished = true; change(pair => ({ ...pair, status: 'complete' })); break }
          }
          if (finished) break
        }
      } finally { await reader.cancel().catch(() => {}) }
      if (!finished && current()) throw Error(interrupted)
    } catch (error) {
      if (!current()) return
      if (controller.signal.aborted) change(pair => ({ ...pair, status: 'stopped' }))
      else {
        const message = error instanceof Error ? error.message : interrupted
        if (!started) {
          setPairs(items => items.filter(pair => pair.id !== requestId))
          setDraft(text)
          setNotice(message)
        } else change(pair => ({ ...pair, status: 'error', error: message }))
      }
    } finally {
      if (current()) { active.current = null; setRunning(false) }
    }
  }
  return <div className="fc-chat-layout fc-temporary">
    <div className="fc-chat-scroll" ref={view} onScroll={event => { const node = event.currentTarget; following.current = node.scrollHeight - node.scrollTop - node.clientHeight < 100 }}>
      {!pairs.length ? <div className="fc-welcome fc-temporary-welcome">
        <span className="fc-private-badge"><PrivateChatIcon size={17}/> Temporary chat</span>
        <h1>What’s on your mind?</h1>
        <p>Not saved to history or memory.</p>
        <p>Clears when you leave or refresh. Your provider’s data policies still apply.</p>
      </div> : <div className="fc-messages">{pairs.map(pair => <div key={pair.id}>
        <article className="fc-message user"><div className="fc-message-label">YOU</div><div className="fc-message-content"><p>{pair.prompt}</p></div></article>
        <article className="fc-message assistant"><div className="fc-message-label">FATHOM</div><div className="fc-message-content fc-prose">
          <MarkdownAnswer components={{pre: ({children}) => <CodeBlock>{children}</CodeBlock>, img: ({alt}) => <span>{alt || 'Image unavailable'}</span>}}>{pair.reply}</MarkdownAnswer>
          {pair.status === 'streaming' && !pair.reply && <span className="fc-response-loader" role="status" aria-label="Waiting for response"><i/><i/><i/></span>}
          {pair.truncated && <small>Older turns were omitted to fit the model context.</small>}
          {pair.error && <p role="alert">{pair.error}</p>}{pair.status === 'stopped' && <small>Stopped</small>}
          {pair.status !== 'streaming' && pair.reply && <div className="fc-message-actions"><MessageCopy text={pair.reply}/></div>}
        </div></article>
      </div>)}</div>}
    </div>
    <div className="fc-compose-wrap">
      <div className="fc-compose-meta fc-private-controls">
        <span className="fc-private-label" title="Only text chat is available in private mode"><PrivateChatIcon size={15}/> Private mode</span>
        <button disabled={running} onClick={() => setReasoning(r=>r==='Fast'?'Balanced':r==='Balanced'?'Deep':'Fast')}>Reasoning: {reasoning}</button>
      </div>
      <div className="fc-composer">
        <textarea ref={input} aria-label="Message Fathom" rows={1} maxLength={32000} enterKeyHint={mobile ? 'enter' : settings.sendKey === 'enter' ? 'send' : 'enter'} readOnly={running} placeholder="Where should we begin?" value={draft} onChange={event=>setDraft(event.target.value)} onKeyDown={event => {
          if (enterSends(event, settings.sendKey, mobile)) { event.preventDefault(); void send() }
        }}/>
        <div className="fc-compose-bottom"><div>
          <button onClick={reset} title="Start fresh" aria-label="Start fresh"><RotateCcw size={17}/></button>
          {notice && <span className="fc-private-notice" role="status">{notice}</span>}
        </div><div>
          <div className="fc-model-anchor" ref={modelAnchor}>
            <button className="fc-model-picker" aria-label="Choose model" aria-expanded={modelOpen} disabled={running} onClick={()=>{setModelQuery('');setModelOpen(v=>!v)}}><Sparkles size={14}/><span>{selected?.name || (model ? 'Unavailable model' : 'Choose model')}</span><ChevronDown size={13}/></button>
            {modelOpen && <ModelCatalogDropdown models={models} query={modelQuery} setQuery={setModelQuery} activeModel={model} favorites={favorites} busy={busy} working={running} hasImages={false} onSelect={id=>{setChosen(id);setModelOpen(false);modelAnchor.current?.querySelector('button')?.focus()}} onConnect={onConnect}/>}
          </div>
          {running ? <button className="fc-send" title="Stop response" aria-label="Stop" onClick={() => active.current?.abort()}><Square size={16} fill="currentColor"/></button> : <button className="fc-send" title="Send" aria-label="Send" disabled={!draft.trim()} onClick={() => void send()}><ArrowUp size={18}/></button>}
        </div></div>
      </div>
      <p className="fc-footnote">Temporary chat · Text only · Not saved to history.</p>
    </div>
  </div>
}
