import { Children } from 'react'
import { Globe2, Search, BookOpen, ArrowUpRight } from 'lucide-react'
import type { Citation, Message } from './domain'
import './web-tools.css'

type Permissions = {
  available: boolean; model?: string; support: 'yes' | 'no' | 'unknown'
  enabled: boolean; busy: boolean; toggle: (checked: boolean) => void
  unavailable: readonly (readonly [string, string])[]
}

export function WebPermissions({ available, model, support, enabled, busy, toggle, unavailable }: Permissions) {
  const reason = !model ? 'Select a connected model first.' : support === 'no'
    ? model + ' does not support native tools.' : !available ? 'Web search is not configured on this server.'
    : support === 'unknown' ? model + ' has unverified tool support. The provider may reject this request.'
    : 'Let ' + model + ' decide when to search and read public pages.'
  return <>
    <label className="fc-option fc-web-permission">
      <Globe2 size={17} />
      <span><strong>Web search &amp; reading</strong><small>{reason}</small></span>
      <input type="checkbox" aria-label="Web search and reading" checked={enabled}
        disabled={busy || !available || !model || support === 'no'} onChange={e => toggle(e.target.checked)} />
    </label>
    <p>For the next message only. Search terms go to the configured search service. Up to four model requests may use your provider credits.</p>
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

export function WebSources({ citations }: { citations?: Citation[] }) {
  if (!citations?.length) return null
  return <div className="fc-citations" aria-label="Sources">
    {citations.map(({ title, url }, i) => {
      if (!URL.canParse(url) || !url.startsWith('https://')) return null
      return <a key={url} href={url} title={title} target="_blank" rel="noopener noreferrer">
        [{i + 1}] {new URL(url).hostname} · {title} <ArrowUpRight size={13} aria-hidden="true" />
      </a>
    })}
  </div>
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
      if (!source?.url.startsWith('https://')) return piece
      return <a key={index} href={source.url} className="fc-web-ref" target="_blank" rel="noopener noreferrer" title={source.title}>{piece}</a>
    })
  })
}
