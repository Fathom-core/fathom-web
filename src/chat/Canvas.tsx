import {useOverlayFocus} from './Media'
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { Check, Copy, Download, Expand, FileText, Minimize2, Pin, Trash2, X } from 'lucide-react'
import { accountFetch, useAccount } from './account'
import { download } from './domain'
import Markdown from './PlainMarkdown'
import './canvas.css'

const Prototype = lazy(() => import('./Prototype'))
const Code = lazy(() => import('./HighlightedCode'))
const languages: Record<string, string> = {
  html: 'markup',
  rs: 'rust',
  js: 'javascript',
  ts: 'typescript',
  py: 'python',
  sh: 'bash',
  css: 'css',
  json: 'json',
  chart: 'json',
  diagram: 'json',
}
export type Item = {
  id: string
  title: string
  format: string
  version: number
  pinned: boolean
  chatId: string
  projectId: string | null
  snippet: string
}
type Version = Item & { selected: number; content: string; preview?: unknown }
const endpoint = '/api/artifacts'
const url = (item: Item, v?: number, format?: string) => {
  const query = new URLSearchParams()
  if (item.projectId) query.set('project', item.projectId)
  if (format) query.set('download', format)
  return endpoint + '/' + item.id + (v ? '/' + v : '') + '?' + query
}
const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Unable to load artifact.')
export function useCanvas(route: string, active: boolean, chatId?: string) {
  const { client, user } = useAccount()
  const scope = JSON.stringify([user?.id, route, chatId])
  const [list, setList] = useState<{ scope: string; items: Item[] }>()
  const items = active && list?.scope === scope ? list.items : []
  const [opened, setOpened] = useState<{ id: string; route: string }>()
  const [error, setError] = useState('')
  const serial = useRef(0)
  const request = useCallback(
    async (path: string, method = 'GET', body?: object) => {
      if (!client) throw Error('Sign in to access artifacts.')
      const response = await accountFetch(client, path, {
        method,
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(45000),
      })
      if (!response.ok)
        throw Error((await response.json().catch(() => null))?.error || 'Artifact request failed.')
      return response
    },
    [client],
  )
  const refresh = useCallback(async () => {
    if (!user || !active) return
    const ticket = ++serial.current
    try {
      const result = await (
        await request(chatId ? endpoint + '?chat=' + encodeURIComponent(chatId) : endpoint)
      ).json()
      if (!Array.isArray(result.items)) throw Error('Invalid library response.')
      if (ticket === serial.current) {
        setList({ scope, items: result.items })
        setError('')
      }
    } catch (e) {
      if (ticket === serial.current) setError(errorText(e))
    }
  }, [request, user?.id, active, scope, chatId])
  useEffect(() => {
    setOpened(undefined)
    setError('')
    if (!active) {
      setList(undefined)
      return
    }
    void refresh()
    const sync = () => {
      if (!document.hidden) void refresh()
    }
    const timer = setInterval(sync, 30000)
    window.addEventListener('focus', sync)
    window.addEventListener('online', sync)
    document.addEventListener('visibilitychange', sync)
    return () => {
      serial.current++
      clearInterval(timer)
      window.removeEventListener('focus', sync)
      window.removeEventListener('online', sync)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [route, refresh, active])
  const saveFile = async (item: Item, v = item.version, format = item.format) => {
    try {
      const res = await request(url(item, v, format))
      const ext = ['chart', 'diagram'].includes(format) ? 'json' : format
      download(await res.blob(), item.title.replace(/[^\p{L}\p{N} ._-]/gu, '_') + '-v' + v + '.' + ext)
    } catch (e) {
      setError(errorText(e))
    }
  }
  const change = async (item: Item, patch: object | null) => {
    try {
      const res = await request(url(item), patch ? 'PATCH' : 'DELETE', { ...patch, version: item.version })
      const result = await res.json()
      await refresh()
      return result.version as number | undefined
    } catch (e) {
      setError(errorText(e))
      return undefined
    }
  }
  const card = (item: Item, library = false, projectName?: string) => (
    <article className="fc-canvas-card" key={item.id}>
      <button
        className="fc-canvas-open"
        aria-label={'Preview ' + item.title}
        onClick={() => setOpened({ id: item.id, route })}
      >
        <FileText size={21} />
        <span>
          <strong>{item.title}</strong>
          <small>
            {item.format.toUpperCase()} · v{item.version}
            {projectName ? ' · ' + projectName : ''}
          </small>
        </span>
      </button>
      <p>{item.snippet}</p>
      <div>
        <button onClick={() => setOpened({ id: item.id, route })}>Preview</button>
        <button onClick={() => void saveFile(item)}>
          <Download size={14} /> Download
        </button>
        {library && (
          <>
            <button
              onClick={() => {
                const title = window.prompt('Rename artifact', item.title)?.trim()
                if (title) void change(item, { title })
              }}
            >
              Rename
            </button>
            <button
              aria-label={item.pinned ? 'Unpin' : 'Pin'}
              aria-pressed={item.pinned}
              onClick={() => void change(item, { pinned: !item.pinned })}
            >
              <Pin size={15} />
            </button>
            <button
              aria-label={'Delete ' + item.title}
              onClick={() => {
                if (window.confirm('Delete this artifact and all its versions?')) void change(item, null)
              }}
            >
              <Trash2 size={15} />
            </button>
          </>
        )}
      </div>
    </article>
  )
  const current = opened?.route === route ? items.find((i) => i.id === opened.id) : undefined
  return {
    items,
    current,
    card,
    change,
    saveFile,
    close: () => setOpened(undefined),
    refresh,
    read: async (item: Item, v: number): Promise<Version> => (await request(url(item, v))).json(),
    alert: error && (
      <div role="alert" className="fc-banner">
        {error} <button onClick={() => void refresh()}>Refresh</button>
      </div>
    ),
  }
}

function Preview({ file }: { file: Version }) {
  const { format, content } = file
  if (format === 'html') return <Prototype content={content} />
  if (format === 'md')
    return (
      <div className="fc-prose">
        <Markdown
          components={{ img: ({ alt }) => <span>{alt}</span>, a: ({ children }) => <span>{children}</span> }}
        >
          {content}
        </Markdown>
      </div>
    )
  if (format === 'csv' || format === 'xlsx')
    return (
      <table>
        <tbody>
          {(file.preview as string[][]).map((row, i) => (
            <tr key={i}>
              <th>{i + 1}</th>
              {row.map((v, j) => (
                <td key={j}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    )
  if (format === 'chart') {
    const points = file.preview as { label: string; value: number }[]
    const max = Math.max(...points.map((p) => Math.abs(p.value))) || 1
    return (
      <div>
        {points.map(({ label, value }, i) => (
          <div className="fc-canvas-bar" key={i}>
            <span>{label}</span>
            <div>
              <i
                style={{
                  width: (Math.abs(value) * 100) / max + '%',
                  background: value < 0 ? '#ec9977' : 'var(--fc-accent)',
                }}
              />
            </div>
            <b>{value}</b>
          </div>
        ))}
      </div>
    )
  }
  if (format === 'diagram')
    return (
      <div>
        {(file.preview as string[][]).map(([a, b], i) => (
          <div className="fc-canvas-edge" key={i}>
            <span>{a}</span>→<span>{b}</span>
          </div>
        ))}
      </div>
    )
  if (['txt', 'docx', 'pdf'].includes(format)) return <div className="fc-canvas-paper">{content}</div>
  return <Code language={languages[format] || format} code={content} />
}
export function Canvas({
  api,
  item,
  revise,
  enabled,
  go,
  canRevise,
}: {
  api: ReturnType<typeof useCanvas>
  item: Item
  revise: (item: Item) => void
  enabled: boolean
  go: () => void
  canRevise: boolean
}) {
  const [file, setFile] = useState<Version>()
  const [selected, select] = useState(item.version)
  const [draft, edit] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [expanded, expand] = useState(false)
  const [width, resize] = useState(46)
  const [format, setFormat] = useState(item.format)
  const [notice, setNotice] = useState('')
  const [attempt, retry] = useState(0)
  const [source, showSource] = useState(false)
  const stale = file && file.version !== item.version
  useEffect(() => {
    let live = true
    setFile(undefined)
    setNotice('')
    api
      .read(item, selected)
      .then((v) => {
        if (live) setFile(v)
      })
      .catch((e) => {
        if (live) setNotice(errorText(e))
      })
    return () => {
      live = false
    }
  }, [selected, attempt])
  const close = () => {
    if (draft === undefined || window.confirm('Discard unsaved changes?')) api.close()
  }
  const [compact,setCompact]=useState(()=>matchMedia('(max-width: 900px)').matches)
  const modal=expanded||compact
  const panel=useOverlayFocus(close,modal)
  useEffect(()=>{
    const media=matchMedia('(max-width: 900px)')
    const sync=()=>setCompact(media.matches)
    media.addEventListener?.('change',sync)
    return ()=>media.removeEventListener?.('change',sync)
  },[])
  async function save() {
    setBusy(true)
    const version = await api.change(item, draft === undefined ? { restore: selected } : { content: draft })
    if (version) {
      edit(undefined)
      select(version)
    }
    setBusy(false)
  }
  const clamp = (value: number) => resize(Math.max(30, Math.min(66, value)))
  const latest = () => {
    edit(undefined)
    select(item.version)
    retry((n) => n + 1)
  }
  return (
    <aside
      ref={panel}
      tabIndex={-1}
      role={modal?'dialog':undefined}
      aria-modal={modal||undefined}
      aria-label="Artifact canvas"
      className={'fc-live-canvas' + (expanded ? ' fullscreen' : '')}
      style={{ width: width + 'vw' }}
    >
      <div
        role="separator"
        aria-label="Resize canvas"
        aria-orientation="vertical"
        aria-valuemin={30}
        aria-valuemax={66}
        aria-valuenow={width}
        tabIndex={0}
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) clamp(100 - (e.clientX * 100) / innerWidth)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') clamp(width + 3)
          if (e.key === 'ArrowRight') clamp(width - 3)
        }}
      />
      <header>
        <h2>{item.title}</h2>
        <button aria-label={expanded ? 'Shrink' : 'Expand'} onClick={() => expand(!expanded)}>
          {expanded ? <Minimize2 size={17} /> : <Expand size={17} />}
        </button>
        <button aria-label="Close canvas" onClick={close}>
          <X size={19} />
        </button>
      </header>
      <div className="fc-canvas-tools">
        <select
          aria-label="Version history"
          disabled={draft !== undefined || busy}
          value={selected}
          onChange={(e) => select(+e.target.value)}
        >
          {Array.from({ length: item.version }, (_, i) => item.version - i).map((v) => (
            <option key={v} value={v}>
              Version {v}
              {v === item.version ? ' · Current' : ''}
            </option>
          ))}
        </select>
        {file && (
          <>
            {draft === undefined ? (
              <>
                <button onClick={() => showSource(!source)}>{source ? 'Preview' : 'Source'}</button>
                {enabled && selected === item.version && (
                  <button disabled={!!stale} onClick={() => edit(file.content)}>
                    Edit
                  </button>
                )}
                {enabled && selected !== item.version && (
                  <button disabled={busy || !!stale} onClick={save}>
                    Restore
                  </button>
                )}
              </>
            ) : (
              <>
                <button onClick={() => edit(undefined)} disabled={busy}>
                  Cancel
                </button>
                <button onClick={save} disabled={!!stale || busy || !draft.trim()}>
                  <Check size={15} /> Save
                </button>
              </>
            )}
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(draft ?? file.content)
                  setNotice('Copied')
                } catch {
                  setNotice('Clipboard unavailable.')
                }
              }}
            >
              <Copy size={14} /> Copy
            </button>
          </>
        )}
      </div>
      {api.alert}
      {notice && (
        <p role="status">
          {notice} {!file && <button onClick={latest}>Retry</button>}
        </p>
      )}
      {stale && (
        <p role="alert">
          Updated elsewhere. <button onClick={latest}>Load current version and discard draft</button>
        </p>
      )}
      <div className="fc-canvas-body">
        {draft !== undefined ? (
          <textarea
            aria-label="Edit artifact source"
            maxLength={150000}
            value={draft}
            onChange={(e) => edit(e.target.value)}
            disabled={busy}
          />
        ) : file ? (
          <Suspense fallback="Loading preview…">
            {source ? (
              <Code language={languages[file.format] || file.format} code={file.content} />
            ) : (
              <Preview key={selected} file={file} />
            )}
          </Suspense>
        ) : (
          !notice && 'Loading artifact…'
        )}
      </div>
      <footer>
        {draft === undefined && file && (
          <>
            <select aria-label="Export format" value={format} onChange={(e) => setFormat(e.target.value)}>
              {[
                ...new Set([
                  item.format,
                  'txt',
                  'md',
                  'pdf',
                  'docx',
                  ...(['chart', 'diagram'].includes(item.format) ? ['svg'] : []),
                  ...(['xlsx', 'csv'].includes(item.format) ? ['xlsx', 'csv'] : []),
                ]),
              ].map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
            <button onClick={() => void api.saveFile(item, selected, format)}>
              <Download size={15} /> Download
            </button>
            <button onClick={go}>Open chat</button>
            {enabled && canRevise && selected === item.version && !stale && (
              <button className="fc-button" onClick={() => revise(item)}>
                Ask for changes
              </button>
            )}
          </>
        )}
      </footer>
    </aside>
  )
}
