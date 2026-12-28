import { flushSync } from 'react-dom'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUp, ChevronDown, Sparkles, Square, Paperclip, X } from 'lucide-react'
import { accountFetch, useAccount } from './account'
import type { CatalogModel } from './Providers'
import type { Preferences } from './domain'
import MarkdownAnswer from './MarkdownAnswer'
import MessageCopy from './MessageCopy'
import CodeBlock from './CodeBlock'
import PrivateChatIcon from './PrivateChatIcon'
import ModelCatalogDropdown from './ModelCatalogDropdown'
import { enterSends } from './compose-keys'
import { MAX_CHAT_IMAGES, prepareImage, type ChatImage } from './chat-images'
import { stageAttachments } from './voice-attachments'
import './temporary-chat.css'

type Pair = { id: string; at: number; prompt: string; images: ChatImage[]; reply: string; status: 'streaming' | 'complete' | 'error' | 'stopped'; error?: string; truncated?: boolean }
type Event = { started?: boolean; truncated?: boolean; delta?: string; done?: boolean; error?: string }
const date = (time: number) => new Date(time).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
const greeting = () => { const hour = new Date().getHours(); return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening' }
const requestBudget = 480000
const byteLength = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length
const interrupted = 'Connection interrupted. The provider may have charged for this request; retry manually if necessary.'
// History navigation can freeze the whole document without a React unmount.
// Drop the session before the snapshot, including pending image processing
// and any stream. Switching tabs alone does not discard a conversation.
export default function TemporaryChat(props: Parameters<typeof TemporarySession>[0]) {
  const [epoch, reset] = useState(0)
  useEffect(() => {
    const leave = () => flushSync(() => reset(n => n + 1))
    window.addEventListener('pagehide', leave)
    return () => window.removeEventListener('pagehide', leave)
  }, [])
  return <TemporarySession key={epoch} {...props} />
}

function TemporarySession({ models, defaultModel, busy, settings, mobile, onConnect, favorites }: {
  models: CatalogModel[]; defaultModel: string; busy: boolean; settings: Preferences; mobile: boolean; onConnect: () => void; favorites: string[]
}) {
  const account = useAccount()
  const [pairs, setPairs] = useState<Pair[]>([])
  const [draft, setDraft] = useState('')
  const [images, setImages] = useState<ChatImage[]>([])
  const [preparing, setPreparing] = useState(false)
  const prepareActive = useRef(false)
  const mounted = useRef(true)
  const picker = useRef<HTMLInputElement>(null)
  const imageAnalysis = (settings as Preferences & {imageAnalysis?: boolean}).imageAnalysis !== false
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
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; active.current?.abort(); active.current = null }
  }, [])
  useEffect(() => {
    if (following.current && view.current) view.current.scrollTop = view.current.scrollHeight
  }, [pairs])
  async function addImages(incoming: FileList | File[]) {
    if (active.current || prepareActive.current || !imageAnalysis) return
    const { accepted, errors } = stageAttachments(incoming, MAX_CHAT_IMAGES-images.length, true)
    if (!accepted.length) {
      setNotice(errors.join(' · ').replace('Maximum 10 attachments per message.', 'Attach up to three images.'))
      return
    }
    prepareActive.current = true; setPreparing(true)
    try {
      const results = await Promise.allSettled(accepted.map(prepareImage))
      if (!mounted.current) return
      const ready = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : [])
      const failures = results.flatMap(result => result.status === 'rejected' ? [result.reason instanceof Error ? result.reason.message : 'Could not process image.'] : [])
      setImages(previous => [...previous, ...ready].slice(0, MAX_CHAT_IMAGES))
      setNotice([...errors, ...failures].join(' · ').replace('Maximum 10 attachments per message.', 'Attach up to three images.'))
    } finally {
      accepted.forEach(file => { if(file.url) URL.revokeObjectURL(file.url) })
      prepareActive.current = false
      if(mounted.current) setPreparing(false)
    }
  }
  async function send() {
    const text = draft.trim()
    if ((!text && !images.length) || active.current || prepareActive.current) return
    if (!account.user || !account.client) return setNotice('Sign in to use your connected models.')
    if (!selected || busy) return setNotice('Choose an available text model first.')
    if (images.length && !imageAnalysis) return setNotice('Image analysis is disabled in Tools & resources.')
    if (images.length && selected.vision==='no') return setNotice('Choose a model that supports image input.')
    if (pairs.length >= 100) return setNotice('Start a new temporary chat to continue.')
    const attachments = images
    const requestId = crypto.randomUUID()
    // Previous images are sent again only as part of recent paired context.
    // The browser keeps all temporary content in this component's memory.
    const history: { role: 'user' | 'assistant'; text: string; attachments?: ChatImage[] }[] = []
    const body = { requestId, model, reasoning, text, history, ...(attachments.length ? { attachments } : {}) }
    if (byteLength(body)>requestBudget) return setNotice('Shorten the message or remove an image.')
    for (const pair of pairs.slice(-20).reverse()) {
      if (pair.status !== 'complete' || !pair.reply.trim()) continue
      if (pair.reply.length > 64000) break
      const messages: typeof history = [{ role: 'user', text: pair.prompt, ...(pair.images.length && imageAnalysis ? { attachments:pair.images } : {}) }, { role: 'assistant', text: pair.reply }]
      // An image-only earlier prompt must not be replayed without its images.
      if (!pair.prompt && !messages[0].attachments?.length) continue
      history.unshift(...messages)
      if (byteLength(body)>requestBudget) { history.splice(0,2); break }
    }
    const controller = new AbortController()
    active.current = controller
    const current = () => active.current === controller
    setRunning(true); setNotice(''); setDraft(''); setImages([]); following.current = true
    setPairs(items => [...items, { id: requestId, at: Date.now(), prompt: text, images:attachments, reply: '', status: 'streaming' }])
    const change = (update: (pair: Pair) => Pair) => { if (current()) setPairs(items => items.map(pair => pair.id === requestId ? update(pair) : pair)) }
    let started = false
    try {
      const response = await accountFetch(account.client, '/api/chats/temporary/turn', {
        method: 'POST', body: JSON.stringify(body),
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
          setDraft(text); setImages(attachments)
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
        <h1>{greeting()}, {settings.name.trim() || 'there'}.</h1>
        <p>Not saved to history or memory.</p>
        <p>Clears when you leave or refresh. Your provider’s data policies still apply.</p>
      </div> : <div className="fc-messages">{pairs.map(pair => <div key={pair.id}>
        <article className="fc-message user"><div className="fc-message-label">YOU <span>{date(pair.at)}</span></div><div className="fc-message-content">{pair.prompt && <p>{pair.prompt}</p>}{!!pair.images.length && <div className="fc-temporary-images">{pair.images.map(image => <img key={image.id} src={image.url} alt={image.name}/>)}</div>}</div></article>
        <article className="fc-message assistant"><div className="fc-message-label">FATHOM <span>{date(pair.at)}</span></div><div className="fc-message-content fc-prose">
          <MarkdownAnswer components={{pre: ({children}) => <CodeBlock>{children}</CodeBlock>, img: ({alt}) => <span>{alt || 'Image unavailable'}</span>}}>{pair.reply}</MarkdownAnswer>
          {pair.status === 'streaming' && !pair.reply && <span className="fc-response-loader" role="status" aria-label="Waiting for response"><i/><i/><i/></span>}
          {pair.truncated && <small>Older turns were omitted to fit the model context.</small>}
          {pair.error && <p role="alert">{pair.error}</p>}{pair.status === 'stopped' && <small>Stopped</small>}
          {pair.status !== 'streaming' && pair.reply && <div className="fc-message-actions"><MessageCopy text={pair.reply}/></div>}
        </div></article>
      </div>)}</div>}
    </div>
    <div className="fc-compose-wrap">
      <div className="fc-compose-meta">
        <button disabled={running} onClick={() => setReasoning(r=>r==='Fast'?'Balanced':r==='Balanced'?'Deep':'Fast')}>Reasoning: {reasoning}</button>
      </div>
      <div className="fc-composer" onDragOver={event => event.preventDefault()} onDrop={event => {event.preventDefault(); void addImages(event.dataTransfer.files)}}>
        {!!images.length && <div className="fc-attachments">{images.map(image => <div key={image.id} className="fc-attachment"><img src={image.url} alt=""/><span>{image.name}<small>{Math.ceil(image.size/1024)} KB</small></span><button aria-label={`Remove ${image.name}`} disabled={running || preparing} onClick={()=>setImages(previous=>previous.filter(item=>item.id!==image.id))}><X size={15}/></button></div>)}</div>}
        <textarea autoComplete="off" ref={input} aria-label="Message Fathom" rows={1} maxLength={32000} enterKeyHint={mobile ? 'enter' : 'send'} readOnly={running || preparing} placeholder="Where should we begin?" value={draft} onChange={event=>setDraft(event.target.value)} onPaste={event => {const files=event.clipboardData.files; if(files.length){event.preventDefault(); void addImages(files)}}} onKeyDown={event => {
          if (enterSends(event, 'enter', mobile)) { event.preventDefault(); void send() }
        }}/>
        <div className="fc-compose-bottom"><div>
          <input ref={picker} type="file" accept="image/*" multiple hidden onChange={event => { if(event.target.files) void addImages(Array.from(event.target.files)); event.target.value='' }}/>
          <button type="button" disabled={running || preparing || !imageAnalysis} title="Add images to chat" aria-label="Add to chat" onClick={()=>picker.current?.click()}><Paperclip size={18}/></button>
        </div><div>
          <div className="fc-model-anchor" ref={modelAnchor}>
            <button className="fc-model-picker" aria-label="Choose model" aria-expanded={modelOpen} disabled={running} onClick={()=>{setModelQuery('');setModelOpen(v=>!v)}}><Sparkles size={14}/><span>{selected?.name || (model ? 'Unavailable model' : 'Choose model')}</span><ChevronDown size={13}/></button>
            {modelOpen && <ModelCatalogDropdown models={models} query={modelQuery} setQuery={setModelQuery} activeModel={model} favorites={favorites} busy={busy} working={running} hasImages={!!images.length} onSelect={id=>{setChosen(id);setModelOpen(false);modelAnchor.current?.querySelector('button')?.focus()}} onConnect={onConnect}/>}
          </div>
          {running ? <button className="fc-send" title="Stop response" aria-label="Stop" onClick={() => active.current?.abort()}><Square size={16} fill="currentColor"/></button> : <button className="fc-send" title="Send" aria-label="Send" disabled={preparing || (!draft.trim() && !images.length)} onClick={() => void send()}><ArrowUp size={18}/></button>}
        </div></div>
      </div>
      <p className="fc-footnote">{preparing ? 'Preparing images…' : images.length ? 'Images go directly to your selected model. Not saved in Fathom.' : 'Temporary chat · Not saved to history or memory.'} Shift+Enter for a new line.</p>
      {notice && <p className="fc-notice" role="status">{notice}<button aria-label="Dismiss notice" onClick={()=>setNotice('')}><X size={13}/></button></p>}
    </div>
  </div>
}
