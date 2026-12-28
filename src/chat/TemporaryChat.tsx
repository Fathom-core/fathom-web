import { useEffect, useRef, useState } from 'react'
import { ArrowUp, EyeOff, Square, RotateCcw } from 'lucide-react'
import { accountFetch, useAccount } from './account'
import type { CatalogModel } from './Providers'
import type { Preferences } from './domain'
import MarkdownAnswer from './MarkdownAnswer'
import MessageCopy from './MessageCopy'
import CodeBlock from './CodeBlock'
import { enterSends } from './compose-keys'
import './temporary-chat.css'

type Pair = { id: string; prompt: string; reply: string; status: 'streaming' | 'complete' | 'error' | 'stopped'; error?: string; truncated?: boolean }
type Event = { started?: boolean; truncated?: boolean; delta?: string; done?: boolean; error?: string }
const interrupted = 'Connection interrupted. The provider may have charged for this request; retry manually if necessary.'
export default function TemporaryChat({ models, defaultModel, busy, settings, mobile, onConnect, onExit }: {
  models: CatalogModel[]; defaultModel: string; busy: boolean; settings: Preferences; mobile: boolean; onConnect: () => void; onExit: () => void
}) {
  const account = useAccount()
  const [pairs, setPairs] = useState<Pair[]>([])
  const [draft, setDraft] = useState('')
  const [chosen, setChosen] = useState('')
  const [notice, setNotice] = useState('')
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
    setPairs([]); setDraft(''); setNotice(''); setRunning(false); following.current = true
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
        method: 'POST', body: JSON.stringify({ requestId, model, reasoning: settings.reasoning, text, history }),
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
    <div className="fc-temporary-banner">
      <EyeOff size={19} aria-hidden="true" /><div><strong>Temporary chat</strong><small>Not saved to history or memory.</small></div>
      <button className="fc-button" onClick={onExit}>Exit</button>
    </div>
    <div className="fc-chat-scroll" ref={view} onScroll={event => { const node = event.currentTarget; following.current = node.scrollHeight - node.scrollTop - node.clientHeight < 100 }}>
      {!pairs.length ? <div className="fc-welcome fc-temporary-welcome">
        <span className="fc-temporary-mark"><EyeOff size={34} aria-hidden="true" /></span>
        <h1>What’s on your mind?</h1>
        <p>This chat disappears when you leave or refresh. It does not use saved memories, account instructions, projects or other chats.</p>
        <p>Text only for now. Your selected AI provider still receives your messages and may retain them according to its own policies.</p>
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
      <div className="fc-temporary-tools">
        <label>Model <select aria-label="Temporary chat model" value={selected?.id || ''} disabled={running || busy} onChange={event => setChosen(event.target.value)}>
          <option value="" disabled>{models.length ? 'Choose a model' : 'No connected models'}</option>
          {models.map(item => <option key={item.id} value={item.id}>{item.name} · {item.provider}</option>)}
        </select></label>
        <button onClick={reset} title="Start fresh"><RotateCcw size={15}/> Start fresh</button>
        {!models.length && !busy && <button onClick={onConnect}>Connect provider</button>}
      </div>
      <div className="fc-composer">
        <textarea aria-label="Message Fathom" rows={2} maxLength={32000} enterKeyHint={mobile ? 'enter' : settings.sendKey === 'enter' ? 'send' : 'enter'} readOnly={running} placeholder="Message privately…" value={draft} onChange={event=>setDraft(event.target.value)} onKeyDown={event => {
          if (enterSends(event, settings.sendKey, mobile)) { event.preventDefault(); void send() }
        }}/>
        <div className="fc-compose-bottom"><span>{notice && <span role="status">{notice}</span>}</span><div>{running ? <button className="fc-send" title="Stop" aria-label="Stop" onClick={() => active.current?.abort()}><Square size={16}/></button> : <button className="fc-send" title="Send" aria-label="Send" disabled={!draft.trim()} onClick={() => void send()}><ArrowUp size={18}/></button>}</div></div>
      </div>
      <p className="fc-footnote">Temporary conversation · Provider processing still applies.</p>
    </div>
  </div>
}
