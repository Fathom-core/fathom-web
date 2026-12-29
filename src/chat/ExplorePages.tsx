import { accountFetch, useAccount } from './account'
import { useMemories, MemoryStatus, ImportMemories } from './Memory'
import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Brain, Image as ImageIcon, Plus, Trash2 } from 'lucide-react'
import type { State } from './domain'

import ImageResult from './ImageResult'
import ImageTemplates, { type StartImageChat } from './ImageTemplates'

type GalleryImage = { id: string; chat: string; prompt: string; created: number }
type GalleryPage = { images: GalleryImage[]; before: string | null }

function SavedImages({ chats, startChat, openChat }: { chats: State['conversations']; startChat: StartImageChat; openChat?: (id: string) => void }) {
  const { client, user } = useAccount()
  const [page, setPage] = useState<GalleryPage>()
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)
  const [request, setRequest] = useState<{ before?: string; attempt: number }>({ attempt: 0 })
  const [count, setCount] = useState(12)
  const signedIn = !!user
  // Refresh if a generation completes while this view is open, or history
  // sync reports that a source conversation was removed.
  const imageVersion = signedIn ? chats.filter(c => !c.temporary).flatMap(c => c.messages.flatMap(m => m.imageId ? [c.id + ':' + m.imageId] : [])).sort().join('|') : ''
  const previousVersion = useRef(imageVersion)
  useEffect(() => {
    if (!signedIn || previousVersion.current === imageVersion) return
    previousVersion.current = imageVersion
    setRequest(r => ({ attempt:r.attempt+1 }))
  }, [signedIn, imageVersion])
  useEffect(() => {
    if (!client || !signedIn) return
    const controller = new AbortController()
    setBusy(true); setError(false)
    const suffix = request.before ? '?before=' + encodeURIComponent(request.before) : ''
    void (async () => {
      try {
        const response = await accountFetch(client, '/api/chats/images' + suffix, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]),
        })
        if (!response.ok) throw Error()
        const result: GalleryPage = await response.json()
        if (!Array.isArray(result.images) || (result.before !== null && typeof result.before !== 'string')) throw Error()
        if (controller.signal.aborted) return
        setPage(previous => ({
          before: result.before,
          images: request.before && previous ? [...new Map([...previous.images, ...result.images].map(image => [image.chat + ':' + image.id, image])).values()] : result.images,
        }))
      } catch { if (!controller.signal.aborted) setError(true) }
      finally { if (!controller.signal.aborted) setBusy(false) }
    })()
    return () => controller.abort()
  }, [client, signedIn, request])
  const local = signedIn ? [] : chats.filter(chat => !chat.temporary).flatMap(chat => chat.messages.flatMap((m, index) => m.imageId ?
    [{ id: m.imageId, chat: chat.id, prompt: chat.messages[index-1]?.text || '', created: m.at }] : []))
    .sort((a,b) => b.created - a.created)
  const images = signedIn ? page?.images ?? [] : local.slice(0,count)
  if (signedIn && !page && !error) return <div className="fc-explore-empty" role="status">Loading your images…</div>
  return <>
    {images.length > 0 && <div className="fc-image-grid">{images.map(image => <figure key={image.chat + ':' + image.id}>
      <ImageResult {...image}/><figcaption><strong>{image.prompt || 'Generated image'}</strong><small>{new Date(image.created).toLocaleDateString()}</small>
        {openChat && <button className="fc-image-open-chat" onClick={() => openChat(image.chat)}>Open chat <ArrowRight size={13}/></button>}
      </figcaption>
    </figure>)}</div>}
    {error ? <div role="alert" className="fc-banner">Could not load your images. <button disabled={busy} onClick={() => setRequest(r => ({...r, attempt:r.attempt+1}))}>Retry</button></div> :
      signedIn ? page?.before && <button className="fc-button" disabled={busy} onClick={() => setRequest(r => ({before:page.before!, attempt:r.attempt+1}))}>{busy ? 'Loading…' : 'Show more'}</button> :
      count < local.length && <button className="fc-button" onClick={() => setCount(count+12)}>Show more</button>}
    {!error && !busy && !images.length && <div className="fc-explore-empty"><ImageIcon size={30} /><h2>No generated images yet</h2><p>Images from your saved chats appear here.</p><button className="fc-button" onClick={() => startChat('')}>Open chat <ArrowRight size={16} /></button></div>}
  </>
}

export function ImagesPage({ chats, startChat, openChat }: { chats: State['conversations']; startChat: StartImageChat; openChat?: (id: string) => void }) {
  const { user } = useAccount()
  const [tab, setTab] = useState<'templates' | 'saved'>('templates')
  return <section className="fc-section fc-explore-page fc-image-explore"><span className="fc-overline">FATHOM / EXPLORE</span><h1>Images</h1>
    <p className="fc-image-explore-subtitle">Find a style you love, or describe something entirely new.</p>
    <div className="fc-image-explore-tabs" aria-label="Image views">
      <button type="button" aria-pressed={tab === 'templates'} onClick={() => setTab('templates')}>Templates</button>
      <button type="button" aria-pressed={tab === 'saved'} onClick={() => setTab('saved')}>Your images</button>
    </div>
    {tab === 'templates' ? <ImageTemplates startChat={startChat} /> : <SavedImages key={user?.id ?? 'guest'} chats={chats} startChat={startChat} openChat={openChat}/>}
  </section>
}

export function MemoryPage({ state, save, remove, clear, settings, confirmClear }: {
  state: State
  save: (content: string, editingId?: string) => void
  remove: (id: string) => void
  clear: () => void
  confirmClear: (action: () => void) => void
  settings: () => void
}) {
  const [draft, setDraft] = useState('')
  const [editingId, setEditingId] = useState<string | undefined>()
  const signedIn = !!useAccount().user
  const remote = useMemories(signedIn)
  const [editingVersion, setEditingVersion] = useState<string>()
  const memories = signedIn ? remote.data?.entries ?? [] : state.memories
  const blocked = signedIn && (!remote.data || remote.busy)
  const stale = signedIn && editingId && !remote.data?.entries.some(m => m.id === editingId && m.version === editingVersion)
  const reset = () => { setDraft(''); setEditingId(undefined); setEditingVersion(undefined) }
  const submit = async () => {
    const content = draft.trim()
    if (!content || blocked || stale) return
    if (!signedIn) save(content, editingId)
    else if (!await remote.change(editingId ? { type: 'edit', id: editingId, content } : { type: 'add', content })) return
    reset()
  }
  const clearList = () => {
    if (!signedIn) { clear(); return }
    confirmClear(async () => { if (await remote.change({ type: 'clear' })) reset() })
  }
  return <section className="fc-section fc-explore-page"><span className="fc-overline">FATHOM / EXPLORE</span><h1>Memory</h1>
    <p className="fc-section-subtitle">{signedIn ? 'Manage memories synced across your signed-in devices.' : 'A clear view of information saved in this browser. You control what stays here.'}</p>
    <div className="fc-memory-notice"><Brain size={20} />
      {signedIn ? <div>
        <p>When recall is on, relevant memories may be sent to your selected chat provider in text and voice chats. Web and image requests skip recall. Replies using memory can only be read aloud on-device.</p>
        <label className="fc-memory-option"><input type="checkbox" checked={remote.data?.enabled ?? false} disabled={blocked}
          onChange={e => void remote.change({ type: 'recall', enabled: e.target.checked })} />Use memory in chats</label>
        <MemoryStatus remote={remote} />
      </div> : <p>This is a local preview. No AI has learned from your chats, and these entries are not sent to a model or synced across devices.</p>}
    </div>
    <div className="fc-memory-group"><div className="fc-memory-heading"><div><h2>Saved memories</h2><p>Facts you add yourself for future use.</p></div>
      {memories.length > 0 && <button disabled={blocked} onClick={clearList}>Clear all</button>}</div>
      <div className="fc-memory-form">
        <textarea aria-label="Add a memory" maxLength={500} value={draft} disabled={remote.busy} onChange={event => setDraft(event.target.value)} placeholder="Something you want Fathom to remember later…" />
        {stale && <p role="alert">This entry changed on another device. Cancel and review the latest list.</p>}
        <div><span>{draft.length}/500</span>{editingId && <button disabled={remote.busy} onClick={reset}>Cancel</button>}
          <button className="fc-button" disabled={blocked || !!stale || !draft.trim()} onClick={submit}><Plus size={15} /> {editingId ? 'Save edit' : 'Save memory'}</button>
        </div>
      </div>
      {memories.length ? <div className="fc-memory-list">{memories.map(memory => <article key={memory.id}>
        <p>{memory.content}</p><small>Added by you · {new Date(memory.created).toLocaleDateString()}</small>
        <div><button disabled={blocked} onClick={() => {
          setEditingVersion(remote.data?.entries.find(m => m.id === memory.id)?.version)
          setEditingId(memory.id); setDraft(memory.content)
        }}>Edit</button>
        <button disabled={blocked} aria-label={`Delete memory: ${memory.content}`} onClick={async () => {
          if (!signedIn) remove(memory.id)
          else if (!await remote.change({ type: 'delete', id: memory.id })) return
          if (editingId === memory.id) reset()
        }}><Trash2 size={16} /> Delete</button></div>
      </article>)}</div> : !blocked && <p className="fc-memory-empty">No saved memories yet.</p>}
      {signedIn && <ImportMemories local={state.memories} remote={remote} />}
    </div>
    <div className="fc-memory-group"><div className="fc-memory-heading"><div><h2>What is stored locally</h2><p>These are your own entries and activity on this device, not inferred facts.</p></div></div><div className="fc-memory-summary"><div><span>Display name</span><strong>{state.settings.name || 'Not set'}</strong></div><div><span>Custom instructions</span><strong>{state.settings.instructions || 'Not set'}</strong></div><div><span>Projects</span><strong>{state.projects.length} saved</strong></div><div><span>Conversations</span><strong>{state.conversations.filter(c => !c.temporary).length} saved</strong></div></div><button className="fc-memory-settings" onClick={settings}>Edit profile and instructions <ArrowRight size={15} /></button>{(state.projects.length > 0 || state.conversations.some(c => !c.temporary)) && <div className="fc-memory-activity">{state.projects.length > 0 && <div><h3>Your projects</h3><p>{state.projects.map(project => project.name).join(' · ')}</p></div>}{state.conversations.some(c => !c.temporary) && <div><h3>Recent conversation titles</h3><p>{state.conversations.filter(c => !c.temporary).sort((a, b) => b.updated - a.updated).slice(0, 5).map(c => c.title).join(' · ')}</p></div>}</div>}</div>
  </section>
}
