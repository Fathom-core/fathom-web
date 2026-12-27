import { useState } from 'react'
import { ArrowRight, Brain, Image as ImageIcon, Plus, Trash2 } from 'lucide-react'
import type { State } from './domain'

import ImageResult from './ImageResult'

export function ImagesPage({ chats, startChat }: { chats: State['conversations']; startChat: () => void }) {
  const images = chats.flatMap(chat => chat.messages.flatMap((m, index) => m.imageId ?
    [{ id: m.imageId, chat: chat.id, prompt: chat.messages[index-1]?.text || '', created: m.at }] : []))
    .sort((a,b) => b.created - a.created)
  const [count, setCount] = useState(12)
  return <section className="fc-section fc-explore-page"><span className="fc-overline">FATHOM / EXPLORE</span><h1>Images</h1>
    {images.length ? <><div className="fc-image-grid">{images.slice(0,count).map(image => <figure key={image.id}>
      <ImageResult {...image}/><figcaption><strong>{image.prompt}</strong><small>{new Date(image.created).toLocaleDateString()}</small></figcaption>
    </figure>)}</div>{count < images.length && <button className="fc-button" onClick={() => setCount(count+12)}>Show more</button>}</> :
    <div className="fc-explore-empty"><ImageIcon size={30} /><h2>No generated images yet</h2><p>Images from your saved chats appear here.</p><button className="fc-button" onClick={startChat}>Open chat <ArrowRight size={16} /></button></div>}
  </section>
}

export function MemoryPage({ state, save, remove, clear, settings }: {
  state: State
  save: (content: string, editingId?: string) => void
  remove: (id: string) => void
  clear: () => void
  settings: () => void
}) {
  const [draft, setDraft] = useState('')
  const [editingId, setEditingId] = useState<string | undefined>()
  const submit = () => { if (!draft.trim()) return; save(draft.trim().slice(0, 500), editingId); setDraft(''); setEditingId(undefined) }
  return <section className="fc-section fc-explore-page"><span className="fc-overline">FATHOM / EXPLORE</span><h1>Memory</h1><p className="fc-section-subtitle">A clear view of information saved in this browser. You control what stays here.</p>
    <div className="fc-memory-notice"><Brain size={20} /><p>This is a local preview. No AI has learned from your chats, and these entries are not sent to a model or synced across devices.</p></div>
    <div className="fc-memory-group"><div className="fc-memory-heading"><div><h2>Saved memories</h2><p>Facts you add yourself for future use.</p></div>{state.memories.length > 0 && <button onClick={clear}>Clear all</button>}</div>
      <div className="fc-memory-form"><textarea aria-label="Add a memory" maxLength={500} value={draft} onChange={event => setDraft(event.target.value)} placeholder="Something you want Fathom to remember later…" /><div><span>{draft.length}/500</span>{editingId && <button onClick={() => { setEditingId(undefined); setDraft('') }}>Cancel</button>}<button className="fc-button" disabled={!draft.trim()} onClick={submit}><Plus size={15} /> {editingId ? 'Save edit' : 'Save memory'}</button></div></div>
      {state.memories.length ? <div className="fc-memory-list">{state.memories.map(memory => <article key={memory.id}><p>{memory.content}</p><small>Added by you · {new Date(memory.created).toLocaleDateString()}</small><div><button onClick={() => { setEditingId(memory.id); setDraft(memory.content) }}>Edit</button><button aria-label={`Delete memory: ${memory.content}`} onClick={() => { if (editingId === memory.id) { setEditingId(undefined); setDraft('') } remove(memory.id) }}><Trash2 size={16} /> Delete</button></div></article>)}</div> : <p className="fc-memory-empty">No saved memories yet.</p>}
    </div>
    <div className="fc-memory-group"><div className="fc-memory-heading"><div><h2>What is stored locally</h2><p>These are your own entries and activity on this device, not inferred facts.</p></div></div><div className="fc-memory-summary"><div><span>Display name</span><strong>{state.settings.name || 'Not set'}</strong></div><div><span>Custom instructions</span><strong>{state.settings.instructions || 'Not set'}</strong></div><div><span>Projects</span><strong>{state.projects.length} saved</strong></div><div><span>Conversations</span><strong>{state.conversations.filter(c => !c.temporary).length} saved</strong></div></div><button className="fc-memory-settings" onClick={settings}>Edit profile and instructions <ArrowRight size={15} /></button>{(state.projects.length > 0 || state.conversations.some(c => !c.temporary)) && <div className="fc-memory-activity">{state.projects.length > 0 && <div><h3>Your projects</h3><p>{state.projects.map(project => project.name).join(' · ')}</p></div>}{state.conversations.some(c => !c.temporary) && <div><h3>Recent conversation titles</h3><p>{state.conversations.filter(c => !c.temporary).sort((a, b) => b.updated - a.updated).slice(0, 5).map(c => c.title).join(' · ')}</p></div>}</div>}</div>
  </section>
}
