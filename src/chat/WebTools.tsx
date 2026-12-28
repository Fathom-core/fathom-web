import { Children, useEffect, useId, useRef, useState } from 'react'
import { Globe2, Search, BookOpen, ArrowUpRight, X } from 'lucide-react'
import type { Citation, Message } from './domain'
import { accountFetch, useAccount } from './account'
import './web-tools.css'

type Permissions = {
  privateFiles?: boolean; available: boolean; model?: string; support: 'yes' | 'no' | 'unknown'
  enabled: boolean; busy: boolean; toggle: (checked: boolean) => void
  unavailable: readonly (readonly [string, string])[]
}

export function WebPermissions({ privateFiles, available, model, support, enabled, busy, toggle, unavailable }: Permissions) {
  const reason = privateFiles ? 'Web is off for chats with private files. Start a separate chat to search.' : !model ? 'Select a connected model first.' : support === 'no'
    ? model + ' does not support native tools. Explicit public lookups still use Fathom search.' : !available ? 'Web search is not configured on this server.'
    : support === 'unknown' ? model + ' has unverified tool support. The provider may reject this request.'
    : 'Let ' + model + ' decide when to search and read public pages.'
  return <>
    <label className="fc-option fc-web-permission">
      <Globe2 size={17} />
      <span><strong>Web search &amp; reading</strong><small>{reason}</small></span>
      <input type="checkbox" aria-label="Web search and reading" checked={!privateFiles && enabled}
        disabled={!!privateFiles || busy || !available || !model || support === 'no' && !enabled} onChange={e => { if (!privateFiles) toggle(e.target.checked) }} />
    </label>
    <p>For the next message only. Explicit public lookup requests can also enable search automatically; you can turn it off. Search terms go to the configured search service. Up to four model requests may use your provider credits.</p>
    <small>Other tools · Unavailable</small>
    {unavailable.map(([name, description]) => <label className="fc-option fc-web-permission" key={name}>
      <span><strong>{name}</strong><small>{description}</small></span><input type="checkbox" disabled />
    </label>)}
  </>
}

export function WebActivity({ message }: { message: Message }) {
  if (!message.activity?.length) return null
  return <div className="fc-tool-activity" aria-live="polite">
    {message.activity.map((step, i) => {
      const reading = step.name === 'read_page'
      const status = step.status === 'running' && message.state !== 'streaming' ? 'stopped' : step.status
      const label = status === 'running' ? (reading ? 'Reading' : 'Searching') : reading ? 'Read' : 'Search'
      return <div key={i} className="fc-web-step" data-status={status}>
        {reading ? <BookOpen size={14} /> : <Search size={14} />}
        <span title={step.target}>{label} · {reading && URL.canParse(step.target)
          ? new URL(step.target).hostname + new URL(step.target).pathname
          : step.target || 'Blocked request'}</span>
        <small>{status === 'empty' ? 'No results' : status === 'running' ? '…' : status}</small>
      </div>
    })}
  </div>
}

function sourceHost(url: string) {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password ? parsed.hostname : ''
  } catch { return '' }
}

function shortHost(host: string) { return host.replace(/^www\./, '') }
const isIcon = (value: unknown): value is string => typeof value === 'string' &&
  value.length < 45000 && /^data:image\/(?:png|x-icon|vnd\.microsoft\.icon|webp|jpeg|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)

function SourceIcon({ host, icon }: { host: string; icon?: string }) {
  const [broken, setBroken] = useState(false)
  return <span className="fc-source-icon" aria-hidden="true">
    {isIcon(icon) && !broken ? <img src={icon} alt="" onError={() => setBroken(true)} /> : <span className="fc-source-initial">{shortHost(host).charAt(0).toUpperCase()}</span>}
  </span>
}

export function WebSources({ citations, chatId, messageId, complete = true }: {
  citations?: Citation[]; chatId?: string; messageId?: string; complete?: boolean
}) {
  const { client, user } = useAccount()
  const [open, setOpen] = useState(false)
  const [visible, setVisible] = useState(false)
  const [icons, setIcons] = useState<Record<string, string>>({})
  const button = useRef<HTMLButtonElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const rows = (citations ?? []).map((c, index) => ({ ...c, host: sourceHost(c.url), index })).filter(c => c.host)
  const hosts = [...new Set(rows.map(c => c.host))]
  const hostKey = hosts.join('|')
  useEffect(() => {
    const element = button.current
    if (!element) return
    if (!('IntersectionObserver' in window)) { setVisible(true); return }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) { setVisible(true); observer.disconnect() }
    }, { rootMargin: '100px' })
    observer.observe(element)
    return () => observer.disconnect()
  }, [hostKey])
  useEffect(() => {
    if (!complete || !visible || !client || !user || !chatId || !messageId || !hostKey) return
    const controller = new AbortController()
    void accountFetch(client, '/api/chats/' + encodeURIComponent(chatId) + '/source-icons/' + encodeURIComponent(messageId),
      { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]), redirect: 'error' })
      .then(async response => {
        if (!response.ok) return
        const payload = await response.json()
        if (!controller.signal.aborted && payload?.icons && typeof payload.icons === 'object')
          setIcons(Object.fromEntries(Object.entries(payload.icons).filter(([host, icon]) => hostKey.split('|').includes(host) && isIcon(icon))) as Record<string,string>)
      }).catch(() => {})
    return () => controller.abort()
  }, [complete, visible, client, user, chatId, messageId, hostKey])
  useEffect(() => {
    if (!open) return
    const element = dialog.current
    element?.showModal()
    return () => { element?.close(); button.current?.focus() }
  }, [open])
  if (!rows.length) return null
  const close = () => setOpen(false)
  return <>
    <button ref={button} type="button" className="fc-sources-trigger" aria-haspopup="dialog" aria-expanded={open}
      onClick={() => setOpen(true)}>
      <span className="fc-source-stack" aria-hidden="true">{hosts.slice(0, 3).map(host => <SourceIcon key={host} host={host} icon={icons[host]} />)}</span>
      <span>{rows.length} {rows.length === 1 ? 'source' : 'sources'}</span>
    </button>
    {open && <dialog ref={dialog} className="fc-sources-dialog" aria-labelledby={heading}
      onCancel={close} onClick={e => { if (e.target === e.currentTarget) close() }}>
      <header>
        <span className="fc-sources-handle" aria-hidden="true" />
        <button type="button" aria-label="Close sources" onClick={close}><X size={22} /></button>
        <h2 id={heading}>Sources</h2>
      </header>
      <div className="fc-sources-list">
        <h3>Citations</h3>
        {rows.map(({title, url, host, index}) => <a className="fc-source-row" key={index + url} href={url} target="_blank" rel="noopener noreferrer" title={title}>
          <span className="fc-source-title">{title || shortHost(host)}</span>
          <span className="fc-source-domain"><SourceIcon host={host} icon={icons[host]} />{shortHost(host)}<ArrowUpRight aria-hidden="true" size={14}/></span>
        </a>)}
      </div>
    </dialog>}
  </>
}

// Only link plain citation markers backed by this turn's server-generated list.
// Leave code, existing Markdown links and unrecognized numbers untouched.
export function citedText(children: React.ReactNode, citations?: Citation[]) {
  if (!citations?.length) return children
  return Children.map(children, child => {
    if (typeof child !== 'string') return child
    return child.split(/(\[\d{1,2}\])/).map((piece, index) => {
      if (index % 2 === 0) return piece
      const source = citations[Number(piece.slice(1, -1)) - 1]
      const host = source && sourceHost(source.url)
      if (!host) return piece
      return <a key={index} href={source.url} className="fc-web-ref" target="_blank" rel="noopener noreferrer"
        aria-label={piece + ' ' + shortHost(host) + ' — ' + source.title} title={source.title}>{shortHost(host)}</a>
    })
  })
}
