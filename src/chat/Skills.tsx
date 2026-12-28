import { useCallback, useEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { BookOpen, FileText, Pencil, Plus, Trash2 } from 'lucide-react'
import { accountFetch, useAccount } from './account'
import { skillCommand, invokedSkill, skillQuery } from '../../shared/skill-command.mjs'
import './skills.css'

type Skill = { id: string; version: string; name: string; command: string; content: string; created: number; updated: number }
type Snapshot = { revision: string | null; entries: Skill[] }
type Change = { type: 'add'; name: string; content: string } | { type: 'edit'; id: string; name: string; content: string } | { type: 'delete'; id: string }

export function useSkills(active: boolean) {
  const { client, user } = useAccount()
  const [data, setData] = useState<{ owner: string; value: Snapshot }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const writing = useRef(false)
  const seq = useRef(0)
  const snapshot = data?.owner === user?.id ? data?.value : undefined
  const request = useCallback(async (change?: Change, revision?: string | null) => {
    if (!client || !user || writing.current) return false
    const ticket = ++seq.current
    if (change) { writing.current = true; setBusy(true) }
    try {
      const response = await accountFetch(client, '/api/skills', {
        method: change ? 'POST' : 'GET', signal: AbortSignal.timeout(15000), redirect: 'error',
        body: change && JSON.stringify({ ...change, revision }),
      })
      if (ticket !== seq.current) return false
      if (!response.ok) {
        if (response.status === 409) {
          const fresh = await accountFetch(client, '/api/skills', { signal: AbortSignal.timeout(15000), redirect: 'error' })
          if (fresh.ok) {
            const value = await fresh.json()
            if (ticket === seq.current) setData({ owner: user.id, value })
          }
        }
        const problem = await response.json().catch(() => null)
        if (ticket === seq.current) setError(problem?.error || 'Skills unavailable. Sign in again or retry.')
        return false
      }
      const value = await response.json()
      if (ticket !== seq.current) return false
      setData({ owner: user.id, value }); setError('')
      return true
    } catch {
      if (ticket === seq.current) setError('Could not sync skills. Check your connection and retry.')
      return false
    } finally {
      if (change && ticket === seq.current) { writing.current = false; setBusy(false) }
    }
  }, [client, user?.id])
  useEffect(() => {
    setData(undefined); setError(''); setBusy(false); writing.current = false
    if (!active || !user) return
    const refresh = () => { if (!document.hidden) void request() }
    void request()
    const timer = window.setInterval(refresh, 30000)
    window.addEventListener('focus', refresh)
    window.addEventListener('online', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      seq.current++
      clearInterval(timer)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('online', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [active, request, user?.id])
  const change = (action: Change) => snapshot ? request(action, snapshot.revision) : Promise.resolve(false)
  return { data: active ? snapshot : undefined, busy, error, change, reload: () => request() }
}
type SkillsRemote = ReturnType<typeof useSkills>

export function SkillsPage({ remote, confirmDelete }: { remote: SkillsRemote; confirmDelete: (name: string, action: () => void) => void }) {
  const signedIn = !!useAccount().user
  const [name, setName] = useState('')
  const [content, setContent] = useState('')
  const [editing, setEditing] = useState<Skill>()
  const [problem, setProblem] = useState('')
  const [reading, setReading] = useState(false)
  const generation = useRef(0)
  useEffect(() => () => { generation.current++ }, [])
  const command = skillCommand(name)
  const entries = remote.data?.entries ?? []
  const blocked = !signedIn || !remote.data || remote.busy || reading
  const stale = !!editing && !!remote.data && !entries.some(item => item.id === editing.id && item.version === editing.version)
  const duplicate = !!command && entries.some(item => item.command === command && item.id !== editing?.id)
  const reset = () => { generation.current++; setEditing(undefined); setName(''); setContent(''); setProblem(''); setReading(false) }
  const importFile = async (file: File) => {
    const ticket = ++generation.current
    setProblem('')
    if (!/\.(txt|md|markdown)$/i.test(file.name) || file.size > 48000) {
      setProblem('Choose a plain text or Markdown file (.txt, .md, .markdown) of up to 48 KB.'); return
    }
    setReading(true)
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()).trim()
      if (!text || text.length > 12000 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text)) throw Error('Use valid UTF-8 plain text, up to 12,000 characters.')
      if (ticket !== generation.current) return
      setContent(text)
      if (!name.trim()) setName(file.name.replace(/\.[^.]+$/, '').slice(0, 80))
    } catch (e) {
      if (ticket === generation.current) setProblem(e instanceof Error ? e.message : 'Could not read the file.')
    } finally { if (ticket === generation.current) setReading(false) }
  }
  async function save() {
    if (blocked || stale || duplicate || !command || !content.trim()) return
    if (!await remote.change(editing ? { type: 'edit', id: editing.id, name, content } : { type: 'add', name, content })) return
    reset()
  }
  return <section className="fc-section fc-explore-page fc-skills-page">
    <span className="fc-overline">FATHOM / EXPLORE</span><h1>Skills</h1>
    <p className="fc-section-subtitle">Save reusable instructions for your work. Type <code>/</code> in a chat to choose a skill, then describe your task.</p>
    <div className="fc-memory-notice"><BookOpen size={20}/><p>Skills are private to your account and only sent to your selected chat model when invoked by slash command. They are text instructions, not executable code. Use a fresh chat for public web tools.</p></div>
    {!signedIn ? <div className="fc-explore-empty"><BookOpen size={28}/><h2>Sign in to manage skills</h2><a className="fc-button" href="/login">Log in</a></div> : <>
      {remote.error ? <p role="alert">{remote.error} <button onClick={remote.reload}>Retry</button></p> : !remote.data && <p role="status">Loading skills…</p>}
      <div className="fc-memory-group"><h2>{editing ? 'Edit skill' : 'Create a skill'}</h2>
        <div className="fc-memory-form fc-skills-form">
          <label>Skill name<input value={name} maxLength={80} disabled={blocked} onChange={e => setName(e.target.value)} placeholder="e.g. Code review"/></label>
          <small>Chat command: <code>/{command || 'skill-name'}</code></small>
          {duplicate && <p role="alert">This command is already in use.</p>}
          {name.trim() && !command && <p role="alert">Use a name with at least one Latin letter or number.</p>}
          <label className="fc-skill-upload"><FileText size={15}/> Import text or Markdown<input type="file" accept=".txt,.md,.markdown,text/plain,text/markdown" disabled={blocked} onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if(file) void importFile(file) }}/></label>
          <label>Skill instructions<textarea value={content} maxLength={12000} disabled={blocked} onChange={e => setContent(e.target.value)} placeholder="Describe what the assistant should do when you invoke this skill…"/></label>
          {problem && <p role="alert">{problem}</p>}{stale && <p role="alert">This skill changed on another device. Cancel and review the latest version.</p>}
          <div><small>{content.length.toLocaleString()}/12,000 characters · 30 skills per account</small>{editing && <button onClick={reset} disabled={remote.busy}>Cancel</button>}<button className="fc-button" disabled={blocked || stale || duplicate || !command || !content.trim()} onClick={save}><Plus size={15}/> {editing ? 'Save changes' : 'Save skill'}</button></div>
        </div>
      </div>
      <div className="fc-memory-group"><h2>My skills <small>{entries.length}/30</small></h2>
        {entries.length ? <div className="fc-memory-list fc-skill-list">{entries.map(item => <article key={item.id}>
          <h3>{item.name}</h3><code>/{item.command}</code><p>{item.content.slice(0, 180)}{item.content.length > 180 ? '…' : ''}</p>
          <div><button disabled={blocked} aria-label={'Edit '+item.name} onClick={() => {generation.current++; setEditing(item); setName(item.name); setContent(item.content); setProblem('')}}><Pencil size={15}/> Edit</button>
          <button disabled={blocked} aria-label={'Delete '+item.name} onClick={() => confirmDelete(item.name, async () => { if(await remote.change({type:'delete',id:item.id}) && editing?.id === item.id) reset() })}><Trash2 size={15}/> Delete</button></div>
        </article>)}</div> : remote.data && <p className="fc-memory-empty">No skills yet. Create one above to use it in chat.</p>}
      </div>
    </>}
  </section>
}

export function useSkillPicker({ draft, setDraft, active, route, remote, focus, manage }: {
  draft: string; setDraft: (draft: string) => void; active: boolean; route: string; remote: SkillsRemote; focus: () => void; manage: () => void
}) {
  const query = active ? skillQuery(draft) : undefined
  const match = active && invokedSkill(draft)
  const matched = remote.data?.entries.find(item => item.command === match)
  const [dismissed, dismiss] = useState('')
  const [index, setIndex] = useState(0)
  const options = query === undefined ? [] : (remote.data?.entries ?? []).filter(item => item.command.startsWith(query) || item.name.toLowerCase().includes(query)).slice(0, 8)
  const open = query !== undefined && dismissed !== draft
  useEffect(() => { dismiss(''); setIndex(0) }, [draft, route])
  const choose = (item: Skill) => {
    setDraft('/' + item.command + ' ')
    focus()
  }
  const handleKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!open || event.nativeEvent.isComposing) return false
    if (event.key === 'Escape') { event.preventDefault(); dismiss(draft); return true }
    if (!options.length) return false
    // Mobile Enter must retain the keyboard's newline behavior; tap a suggestion instead.
    if (event.key === 'Enter' && (matchMedia('(pointer: coarse)').matches || matchMedia('(max-width:800px)').matches)) return false
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault(); setIndex(value => (value + (event.key === 'ArrowDown' ? 1 : options.length-1)) % options.length); return true
    }
    if (['Enter', 'Tab'].includes(event.key) && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault(); choose(options[Math.min(index, options.length-1)]); return true
    }
    return false
  }
  const panel = open ? <div className="fc-skill-picker" role="group" aria-label="Choose a skill">
    <strong>Skills</strong>{remote.error ? <p role="alert">{remote.error} <button onClick={remote.reload}>Retry</button></p> : !remote.data ? <small role="status">Loading skills…</small> : options.length ? options.map((item, i) => <button type="button" key={item.id} className={'fc-skill-option'+(index===i?' active':'')} onClick={()=>choose(item)}><BookOpen size={16}/><span>{item.name}<small>/{item.command}</small></span></button>) : <small>No matching skills</small>}
    <button className="fc-skill-manage" type="button" onClick={manage}>Manage skills</button>
  </div> : matched ? <div className="fc-skill-selected"><BookOpen size={14}/><span>Using <strong>/{matched.command}</strong> for this turn</span></div> : null
  return { handleKey, panel }
}
