import { useEffect, useMemo, useRef, useState } from 'react'
import { Activity, Copy, Info, Pencil, Pin, PinOff, Puzzle, ArrowLeft, ArrowRight, BookOpen, Check, ChevronDown, ChevronRight, Clock3, Cloud, Code2, Crosshair, ExternalLink, FileCode2, FilePlus2, Files, Folder, GitBranch, GitCommit, Github, Globe2, LayoutGrid, Menu, MoreHorizontal, Settings, PanelLeftClose, Play, Plus, RefreshCw, Search, Terminal, Trash2, X } from 'lucide-react'
import Mark from '../Mark'
import SurfaceSwitcher from '../SurfaceSwitcher'
import WorkspaceDivider from './WorkspaceDivider'
import CloudPlugins from './CloudPlugins'
import ProjectImport, { type ImportedProject } from './ProjectImport'
import { CloudActivityCalendar, readCloudActivity, recordCloudActivity, saveCloudActivity, type CloudActivityCounts } from './CloudActivityCalendar'
import CloudSettings, { readCloudPreferences, saveCloudPreferences, type CloudPreferences } from './CloudSettings'
import type { CSSProperties } from 'react'
import { AccountBoundary } from '../chat/account'
import CloudComposer, { type CloudAttachment, type AttachmentSummary } from './CloudComposer'

type Workspace = { id: string; name: string; description: string; source: 'blank' | 'github' | 'local'; repository?: string; branch: string; created: number; pinned?: boolean; files: Record<string, string>; savedFiles: Record<string, string> }
export type GitHubRepository = { id: number; fullName: string; defaultBranch: string; private: boolean }
export type GitHubConnection = { status: 'unavailable' | 'disconnected' | 'loading' | 'connected' | 'error'; login?: string; repositories: GitHubRepository[]; connect?: () => void; refresh?: () => void; error?: string }
const unavailableGitHub: GitHubConnection = { status: 'unavailable', repositories: [] }
type View = 'files' | 'search' | 'changes'
type Panel = 'code' | 'browser' | 'terminal' | 'activity'
type Annotation = { id: string; x: number; y: number; note: string }
type Entry = { role: 'user' | 'assistant'; text: string; attachments?: AttachmentSummary[]; model?: string }
const key = 'fathom-cloud-preview-v1'
const threadKey = 'fathom-cloud-threads-v1'
const annotationKey = 'fathom-cloud-annotations-v1'
const greeting: Entry = { role: 'assistant', text: 'What would you like to build? Save a task here and explore your files and local preview. Agent execution will be available when a runtime is connected.' }
function readMap<T>(storageKey: string): Record<string, T> { try { const value = JSON.parse(localStorage.getItem(storageKey) || '{}'); return value && typeof value === 'object' && !Array.isArray(value) ? value : {} } catch { return {} } }
const starter = (name: string): Record<string, string> => ({
  'index.html': `<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8" />\n  <meta name="viewport" content="width=device-width, initial-scale=1" />\n  <title>${name.replace(/[<>&"']/g, '')}</title>\n  <link rel="stylesheet" href="style.css" />\n</head>\n<body>\n  <main class="shell">\n    <span class="eyebrow">FATHOM / CLOUD</span>\n    <h1>Make room for what comes next.</h1>\n    <p>Your ideas have a place to grow. Start editing the files to shape this workspace.</p>\n    <a href="#work">Explore the workspace <span>↗</span></a>\n  </main>\n</body>\n</html>`,
  'style.css': `:root { color-scheme: dark; font-family: system-ui, sans-serif; }\n* { box-sizing: border-box; }\nbody { margin: 0; background: #0c0a11; color: #f1ebf8; }\n.shell { min-height: 100vh; display: flex; flex-direction: column; justify-content: center; align-items: flex-start; padding: clamp(32px, 9vw, 130px); background: radial-gradient(circle at 75% 20%, #6f428048, transparent 45%); }\n.eyebrow { color: #c9a9eb; font-size: 11px; letter-spacing: .28em; }\nh1 { font-size: clamp(44px, 7vw, 96px); line-height: 1.05; font-weight: 500; max-width: 850px; letter-spacing: -.06em; margin: 22px 0; }\np { color: #aba2b6; max-width: 520px; line-height: 1.8; }\na { margin-top: 25px; color: #d4b2ef; text-decoration: none; border-bottom: 1px solid #9b76b8; padding-bottom: 9px; }\na span { padding-left: 15px; }`,
  'README.md': `# ${name}\n\nA Fathom Cloud workspace. Edit index.html and style.css to change the browser preview.\n\nThis workspace does not create a cloud container, connect GitHub, run commands, or deploy a site.`,
})
const seeded: Workspace = { id: 'welcome', name: 'First light', description: 'A space to make something new', source: 'blank', branch: 'main', created: Date.now(), files: starter('First light'), savedFiles: starter('First light') }
function read(): Workspace[] { try { const value = JSON.parse(localStorage.getItem(key) || 'null'); return Array.isArray(value) ? value.filter(w => w?.id && w?.files && w?.savedFiles) : [seeded] } catch { return [seeded] } }
function makeId() { return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}` }
function navigate(url: string) { history.pushState({}, '', url); dispatchEvent(new PopStateEvent('popstate')) }
function preview(files: Record<string, string>) { const html = files['index.html'] || '<h1>index.html is missing</h1>'; const css = (files['style.css'] || '').replace(/<\/style/gi, '<\\/style'); const style = `<style>${css}</style>`; return /<link\s+rel=["']stylesheet["']\s+href=["']style\.css["']\s*\/?\s*>/i.test(html) ? html.replace(/<link\s+rel=["']stylesheet["']\s+href=["']style\.css["']\s*\/?\s*>/i, style) : html.replace(/<\/head>/i, `${style}</head>`) }

function sandboxedPreview(files:Record<string,string>) {
  const html=preview(files).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
  return `<!doctype html><meta name="viewport" content="width=device-width"><title>Local workspace preview</title><style>body{margin:0}iframe{display:block;width:100%;height:100dvh;border:0}</style><iframe title="Local project preview" sandbox="allow-scripts" srcdoc="${html}"></iframe>`
}

export default function CloudApp({ github = unavailableGitHub }: { github?: GitHubConnection } = {}) {
  const [route, setRoute] = useState(location.pathname)
  const [cloudPreferences,setCloudPreferences]=useState<CloudPreferences>(readCloudPreferences)
  const cloudSettings = route.replace(/\/$/,'') === '/cloud/settings'
  const cloudPlugins = route.replace(/\/$/,'') === '/cloud/plugins'
  const changeCloudPreferences=(next:CloudPreferences)=>{saveCloudPreferences(next);setCloudPreferences(next)}
  const [workspaces, setWorkspaces] = useState<Workspace[]>(read)
  const [createOpen, setCreateOpen] = useState(false)
  const [cardMenu, setCardMenu] = useState<string | null>(null)
  const [workspaceDialog, setWorkspaceDialog] = useState<{ id: string; action: 'rename' | 'details' | 'delete' } | null>(null)
  const [workspaceName, setWorkspaceName] = useState('')
  const menuTrigger = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const [form, setForm] = useState({ name: '', repository: '', source: 'blank' as Workspace['source'] })
  const [importProject,setImportProject]=useState<ImportedProject|null>(null)
  const [importBusy,setImportBusy]=useState(false)
  const [activityCounts,setActivityCounts]=useState<CloudActivityCounts>(readCloudActivity)
  const recordWork=()=>setActivityCounts(previous=>recordCloudActivity(previous))
  useEffect(()=>saveCloudActivity(activityCounts),[activityCounts])
  useEffect(()=>{if(!createOpen){setImportProject(null);setImportBusy(false)}},[createOpen])
  const [repositoryQuery, setRepositoryQuery] = useState('')
  const [activeFile, setActiveFile] = useState('index.html')
  const [view, setView] = useState<View>('files')
  const [panel, setPanel] = useState<Panel | null>(null)
  const [annotations, setAnnotations] = useState<Record<string, Annotation[]>>(() => readMap<Annotation[]>(annotationKey))
  const [annotating, setAnnotating] = useState(false)
  const [marker, setMarker] = useState<{ x: number; y: number } | null>(null)
  const [annotationDraft, setAnnotationDraft] = useState('')
  const [query, setQuery] = useState('')
  const [workspaceQuery, setWorkspaceQuery] = useState('')
  const [sourceFilter, setSourceFilter] = useState<'all' | Workspace['source']>('all')
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [draftAttachments, setDraftAttachments] = useState<Record<string, CloudAttachment[]>>({})
  const [sessionAttachments, setSessionAttachments] = useState<Record<string, CloudAttachment[]>>({})
  const [widePanel, setWidePanel] = useState(false)
  const [inspectorWidth, setInspectorWidth] = useState<number|null>(null)
  const workspaceBody = useRef<HTMLDivElement>(null)
  const workspaceChat = useRef<HTMLElement>(null)
  const [terminalDraft, setTerminalDraft] = useState('')
  const [log, setLog] = useState<string[]>(['Workspace ready. Terminal execution is not connected.'])
  const [threads, setThreads] = useState<Record<string, Entry[]>>(() => readMap<Entry[]>(threadKey))
  const [paneOpen, setPaneOpen] = useState(true)
  const [mobileNav, setMobileNav] = useState(false)
  const [notice, setNotice] = useState('')
  const [newFile, setNewFile] = useState(false)
  const [filename, setFilename] = useState('')
  const [refresh, setRefresh] = useState(0)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const id = route.match(/^\/cloud\/workspaces\/([^/]+)$/)?.[1]
  const selectedRepository = github.status === 'connected' ? github.repositories.find(repo => String(repo.id) === form.repository) : undefined
  const matchingRepositories = github.status === 'connected' ? github.repositories.filter(repo => repo.fullName.toLowerCase().includes(repositoryQuery.trim().toLowerCase())) : []
  const workspace = workspaces.find(w => w.id === id)
  const selectedWorkspace = workspaceDialog ? workspaces.find(w => w.id === workspaceDialog.id) : undefined
  const orderedWorkspaces = useMemo(() => [...workspaces].sort((a,b) => Number(!!b.pinned) - Number(!!a.pinned) || b.created - a.created), [workspaces])
  useEffect(() => {
    if (!cardMenu) return
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target) && !menuTrigger.current?.contains(event.target)) setCardMenu(null)
    }
    document.addEventListener('pointerdown', outside)
    menuRef.current?.querySelector<HTMLButtonElement>('button')?.focus()
    return () => document.removeEventListener('pointerdown', outside)
  }, [cardMenu])
  function closeCardMenu(restoreFocus = true) { setCardMenu(null); if (restoreFocus) menuTrigger.current?.focus() }
  function openWorkspaceDialog(w: Workspace, action: 'rename' | 'details' | 'delete') { closeCardMenu(false); setWorkspaceName(w.name); setWorkspaceDialog({ id: w.id, action }) }
  function closeWorkspaceDialog() { setWorkspaceDialog(null); menuTrigger.current?.focus() }
  function togglePin(w: Workspace) { setWorkspaces(current => current.map(item => item.id === w.id ? {...item, pinned: !item.pinned} : item)); closeCardMenu() }
  function duplicateWorkspace(w: Workspace) {
    const copy: Workspace = {...w, id: makeId(), name: `${w.name.slice(0,63)} copy`, created: Date.now(), pinned: false, files: {...w.files}, savedFiles: {...w.savedFiles}}
    setWorkspaces(current => [copy, ...current]); recordWork(); closeCardMenu()
  }
  function renameWorkspace() {
    if (!selectedWorkspace || !workspaceName.trim()) return
    if(workspaceName.trim().slice(0,70)!==selectedWorkspace.name){setWorkspaces(current => current.map(item => item.id === selectedWorkspace.id ? {...item, name:workspaceName.trim().slice(0,70)} : item));recordWork()} closeWorkspaceDialog()
  }
  function deleteWorkspace() {
    if (!selectedWorkspace) return
    const target = selectedWorkspace.id
    setWorkspaces(current => current.filter(item => item.id !== target))
    recordWork()
    setThreads(current => { const next = {...current}; delete next[target]; return next })
    setAnnotations(current => { const next = {...current}; delete next[target]; return next })
    setDrafts(current => { const next = {...current}; delete next[target]; return next })
    setDraftAttachments(current=>{const next={...current};delete next[target];return next})
    setSessionAttachments(current=>{const next={...current};delete next[target];return next})
    setWorkspaceDialog(null); setCardMenu(null)
    if (id === target) navigate('/cloud')
  }
  const prompt = id ? drafts[id] || '' : ''
  const setPrompt = (text: string) => { if (id) setDrafts(current => ({ ...current, [id]: text })) }
  const visibleWorkspaces = useMemo(() => {
    const term = workspaceQuery.trim().toLowerCase()
    return orderedWorkspaces.filter(w => (sourceFilter === 'all' || w.source === sourceFilter) &&
      (!term || [w.name, w.repository, w.description].some(value => value?.toLowerCase().includes(term))))
  }, [orderedWorkspaces, workspaceQuery, sourceFilter])
  const entries = id && Array.isArray(threads[id]) ? threads[id] : [greeting]
  const changed = useMemo(() => workspace ? Object.keys(workspace.files).filter(f => workspace.files[f] !== workspace.savedFiles[f]) : [], [workspace])
  const removed = useMemo(() => workspace ? Object.keys(workspace.savedFiles).filter(f => !(f in workspace.files)) : [], [workspace])
  useEffect(() => { const onPop = () => setRoute(location.pathname); addEventListener('popstate', onPop); return () => removeEventListener('popstate', onPop) }, [])
  useEffect(() => { localStorage.setItem(key, JSON.stringify(workspaces)) }, [workspaces])
  useEffect(() => { localStorage.setItem(threadKey, JSON.stringify(threads)) }, [threads])
  useEffect(() => { localStorage.setItem(annotationKey, JSON.stringify(annotations)) }, [annotations])
  useEffect(() => { setActiveFile(workspace&&Object.hasOwn(workspace.files,'index.html')?'index.html':workspace?Object.keys(workspace.files).sort()[0]||'':'index.html'); setView('files'); setQuery(''); setPanel(id&&cloudPreferences.initialPanel!=='chat'?(workspace?.source==='local'&&cloudPreferences.initialPanel==='browser'?'code':cloudPreferences.initialPanel):null); setPaneOpen(cloudPreferences.showFileExplorer); setWidePanel(false); setInspectorWidth(null); setTerminalDraft(''); setAnnotationDraft(''); setMobileNav(false); setCardMenu(null); setWorkspaceDialog(null); setMarker(null); setAnnotating(false); setNotice(''); setLog(['Workspace ready. Terminal execution is not connected.']) }, [id])
  useEffect(() => { const onKey = (event: KeyboardEvent) => { if ((event.ctrlKey || event.metaKey) && event.key === 's' && workspace) { event.preventDefault(); saveFile() } if (event.key === 'Escape') { if (cardMenu) closeCardMenu(); if (workspaceDialog) closeWorkspaceDialog(); setCreateOpen(false); setNewFile(false); setMobileNav(false) } }; addEventListener('keydown', onKey); return () => removeEventListener('keydown', onKey) })
  function update(fn: (w: Workspace) => Workspace) { if (id) setWorkspaces(current => current.map(w => w.id === id ? fn(w) : w)) }
  function setEntries(fn: (items: Entry[]) => Entry[]) { if (id) setThreads(current => ({ ...current, [id]: fn(Array.isArray(current[id]) ? current[id] : [greeting]) })) }
  function saveFile() { if (!workspace || !activeFile || workspace.files[activeFile]===workspace.savedFiles[activeFile]) return; update(w => ({ ...w, savedFiles: { ...w.savedFiles, [activeFile]: w.files[activeFile] } })); setNotice(`${activeFile} saved in this browser`); setRefresh(n => n + 1); recordWork() }
  function create() {
    const name = form.name.trim().slice(0, 70); if (!name || importBusy) return
    if (form.source === 'github') { setNotice('Repository import requires the cloud backend. No GitHub repository has been copied.'); return }
    if(form.source==='local'&&(!importProject||!Object.keys(importProject.files).length))return
    const files = form.source==='local'&&importProject ? {...importProject.files} : starter(name)
    const w: Workspace = { id: makeId(), name, description: form.source==='local'?'Imported local project':'Blank workspace', source: form.source, branch: 'main', created: Date.now(), files, savedFiles: { ...files } }
    const next=[w,...workspaces]
    // Save only a complete workspace. A storage quota failure must not produce a
    // workspace that appears imported but vanishes after refresh.
    try{localStorage.setItem(key,JSON.stringify(next))}catch{setNotice('Not enough browser storage to save this workspace. Choose a smaller project or remove an unused local workspace.');return}
    setWorkspaces(next);recordWork();setCreateOpen(false);setForm({ name: '', repository: '', source: 'blank' });setNotice('');navigate(`/cloud/workspaces/${w.id}`)
  }
  function selectImportedProject(project:ImportedProject|null){
    setImportProject(project)
    setNotice('')
    setForm(current=>({...current,source:project?'local':'blank',repository:'',name:project?project.name:''}))
  }
  function submitTask(value: string, files: CloudAttachment[], model: string) {
    const text = value.trim(); if (!id || (!text && !files.length)) return
    const attachments = files.map(a=>({id:a.id,name:a.file.name,size:a.file.size}))
    if (files.length) setSessionAttachments(current=>({...current,[id]:[...(current[id]||[]),...files]}))
    setEntries(items=>[...items,{role:'user',text,attachments,model: model || undefined},{role:'assistant',text:'Request saved locally. Agent execution is not connected yet.'}])
    setPrompt('');setDraftAttachments(current=>({...current,[id]:[]}));recordWork()
  }
  function retrieveAttachment(file: CloudAttachment) { const url=URL.createObjectURL(file.file); const link=document.createElement('a');link.href=url;link.download=file.file.name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000) }
  function togglePanel(next: Panel) { setPanel(current => current === next ? null : next); setWidePanel(false); setMarker(null); setAnnotating(false) }
  function addAnnotation() { if (!marker || !workspace || !annotationDraft.trim()) return; const note = annotationDraft.trim(); setAnnotations(current => ({ ...current, [workspace.id]: [...(current[workspace.id] || []), { id: makeId(), ...marker, note }] })); setEntries(items => [...items, { role: 'user', text: `Browser annotation at ${Math.round(marker.x * 100)}% across, ${Math.round(marker.y * 100)}% down: ${note}` }, { role: 'assistant', text: 'Annotation saved. A connected browser agent can inspect the marked element and its page state before making changes.' }]); setAnnotationDraft(''); setMarker(null); setAnnotating(false); recordWork() }
  function terminal() { const text = terminalDraft.trim(); if (!text) return; setLog(lines => [...lines, `$ ${text}`, 'Command not executed. Connect an isolated cloud runtime to run terminal commands.']); setTerminalDraft('') }
  function addFile() { const name = filename.trim().replace(/^\/+/, ''); if (!name || name.includes('..') || /[\\<>:"|?*]/.test(name) || workspace?.files[name] !== undefined) { setNotice('Choose a unique relative file path without .. or special characters.'); return }; update(w => ({ ...w, files: { ...w.files, [name]: '' } })); setActiveFile(name); setNewFile(false); setFilename(''); setNotice(''); recordWork() }
  function renderWorkspaceMenu(w: Workspace, location: 'card'|'sidebar'|'workbar') {
    return cardMenu === location+':'+w.id ? <div ref={menuRef} className="cw-card-menu" role="menu" aria-label={`Workspace actions for ${w.name}`} onKeyDown={e => {
              if (e.key === 'Tab') { closeCardMenu(false); return }
              if (!['ArrowDown','ArrowUp','Home','End'].includes(e.key)) return
              e.preventDefault(); const items = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button')); const index = items.findIndex(item => item === document.activeElement)
              items[e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (index + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus()
            }}>
              <button role="menuitem" onClick={() => { closeCardMenu(false); navigate(`/cloud/workspaces/${w.id}`) }}><ArrowRight size={16} /> Open workspace</button>
              <button role="menuitem" onClick={() => togglePin(w)}>{w.pinned ? <PinOff size={16} /> : <Pin size={16} />} {w.pinned ? 'Unpin workspace' : 'Pin workspace'}</button>
              <button role="menuitem" onClick={() => openWorkspaceDialog(w, 'rename')}><Pencil size={16} /> Rename</button>
              <button role="menuitem" onClick={() => openWorkspaceDialog(w, 'details')}><Info size={16} /> Workspace details</button>
              <button role="menuitem" onClick={() => duplicateWorkspace(w)}><Copy size={16} /> Duplicate workspace</button>
              <div className="cw-card-menu-divider" />
              <button role="menuitem" className="cw-menu-delete" onClick={() => openWorkspaceDialog(w, 'delete')}><Trash2 size={16} /> Delete workspace</button>
            </div> : null
  }
  return <div className="cw-app"><a className="cw-skip" href="#cw-main">Skip to content</a><header className="cw-top"><button className="cw-mobile-nav" aria-label="Open Cloud navigation" onClick={() => setMobileNav(true)}><Menu size={20} /></button><a className="cw-logo" href="/cloud"><Mark /><span>fathom</span><i>/</i><small>CLOUD</small></a><span className="cw-top-center">{workspace ? <><span className="cw-dot" /> {workspace.name} <span className="cw-top-path">/ {activeFile}</span></> : cloudSettings ? 'Cloud settings' : cloudPlugins ? 'Plugins' : 'Your workspaces'}</span><div className="cw-top-end"><SurfaceSwitcher surface="cloud"/></div></header>
    <div className="cw-frame"><aside className={'cw-global ' + (mobileNav ? 'cw-global-open' : '')}><div className="cw-mobile-close"><button onClick={() => setMobileNav(false)} aria-label="Close navigation"><X size={20} /></button></div><div className="cw-global-label">WORKSPACE</div><button className={!workspace&&!cloudSettings&&!cloudPlugins ? 'selected' : ''} onClick={() => {navigate('/cloud');setMobileNav(false)}}><LayoutGrid size={17} /> Overview</button><button onClick={() => { setForm({ name: '', repository: '', source: 'blank' }); setNotice(''); setCreateOpen(true); setMobileNav(false) }}><Plus size={17} /> New workspace</button><button className={cloudPlugins?'selected':''} aria-current={cloudPlugins?'page':undefined} onClick={()=>{navigate('/cloud/plugins');setMobileNav(false)}}><Puzzle size={17}/> Plugins</button><div className="cw-global-label">RECENT</div>{orderedWorkspaces.slice(0, 8).map(w => <div className={`cw-sidebar-workspace${id===w.id?' selected':''}${cardMenu==='sidebar:'+w.id?' menu-open':''}`} key={w.id}><button className="cw-sidebar-open" onClick={()=>navigate(`/cloud/workspaces/${w.id}`)}>{w.pinned?<Pin size={16}/>:<Folder size={17}/>}<span className="cw-ellipsis">{w.name}</span></button><button className="cw-sidebar-menu-trigger" aria-label={`Sidebar actions for ${w.name}`} aria-haspopup="menu" aria-expanded={cardMenu==='sidebar:'+w.id} onClick={e=>{menuTrigger.current=e.currentTarget;setCardMenu(current=>current==='sidebar:'+w.id?null:'sidebar:'+w.id)}}><MoreHorizontal size={18}/></button>{renderWorkspaceMenu(w,'sidebar')}</div>)}<div className="cw-global-bottom"><div className="cw-global-label">FATHOM ECOSYSTEM</div><a href="/app"><BookOpen size={16} /> Open Chat <ArrowRight size={14} /></a><a href="/"><Cloud size={16} /> About Fathom <ArrowRight size={14} /></a><button type="button" className={'cw-account'+(cloudSettings?' selected':'')} aria-label="Cloud settings" aria-current={cloudSettings?'page':undefined} onClick={()=>{navigate('/cloud/settings');setMobileNav(false)}}><span aria-hidden="true">F</span><span className="cw-account-copy"><strong>Fathom Cloud</strong><small>Profile &amp; settings</small></span><Settings size={17} className="cw-account-gear" aria-hidden="true"/></button></div></aside>
    <main id="cw-main" className="cw-main">{cloudSettings ? <CloudSettings github={github} workspaceCount={workspaces.length} workspaceFileCount={workspaces.reduce((total,w)=>total+Object.keys(w.files).length,0)} preferences={cloudPreferences} onPreferencesChange={changeCloudPreferences} onBack={()=>navigate('/cloud')} onConnectGithub={()=>{setForm({name:'',repository:'',source:'github'});setRepositoryQuery('');setNotice('');setCreateOpen(true)}}/> : cloudPlugins ? <CloudPlugins onSettings={()=>navigate('/cloud/settings')}/> : !workspace ? <div className="cw-overview">
      <header className="cw-overview-heading">
        <div><h1>Workspaces</h1><p>Build, inspect and iterate on your projects with Fathom.</p></div>
        <button className="cw-primary" onClick={() => { setForm({ name: '', repository: '', source: 'blank' }); setNotice(''); setCreateOpen(true) }}><Plus size={17} /> Create workspace</button>
      </header>
      <div className="cw-start-strip">
        <div className="cw-start-icon"><Github size={25} strokeWidth={1.6} /></div>
        <div className="cw-start-copy"><h2>GitHub repositories</h2><p>{github.status === 'connected' ? `Connected as ${github.login}. Select a repository when creating a workspace.` : 'Connect GitHub once, then choose a repository for each new workspace.'}</p></div>
        <button className="cw-source-action" onClick={() => { setForm({ name: '', repository: '', source: 'github' }); setRepositoryQuery(''); setNotice(''); setCreateOpen(true) }}><Github size={17} /> {github.status === 'connected' ? 'Select repository' : 'Connect GitHub'} <ArrowRight size={15} /></button>
      </div>
      <section className="cw-workspaces-section" aria-labelledby="cw-workspaces-heading">
        <div className="cw-list-toolbar">
          <div className="cw-list-title"><h2 id="cw-workspaces-heading">Your workspaces</h2><span>{workspaces.length}</span></div>
          <div className="cw-list-controls">
            <label className="cw-workspace-search"><Search size={16} /><input aria-label="Search workspaces" placeholder="Search workspaces" value={workspaceQuery} onChange={e => setWorkspaceQuery(e.target.value)} /></label>
            <select aria-label="Filter workspaces" value={sourceFilter} onChange={e => setSourceFilter(e.target.value as typeof sourceFilter)}><option value="all">All sources</option><option value="blank">Blank workspaces</option><option value="local">Imported projects</option><option value="github">GitHub</option></select>
          </div>
        </div>
        <div className="cw-workspace-grid">
          {visibleWorkspaces.map(w => <article className={`cw-workspace-card cw-managed-card${cardMenu === 'card:'+w.id ? ' cw-menu-open' : ''}`} key={w.id}>
            <button className="cw-card-open" onClick={() => navigate(`/cloud/workspaces/${w.id}`)}>
              <div className="cw-card-top"><span className="cw-card-icon">{w.source === 'github' ? <Github size={23} /> : <Folder size={23} />}</span>{w.pinned && <Pin size={16} className="cw-pin-indicator" aria-label="Pinned" />}</div>
              <strong>{w.name}</strong><span>{w.repository?.replace(/^https:\/\/github\.com\//, '') || w.description}</span>
              <div className="cw-card-bottom"><span><GitBranch size={13} /> {w.branch}</span><span><Clock3 size={13} /> {new Date(w.created).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</span></div>
            </button>
            <button type="button" className="cw-card-menu-trigger" aria-label={`Actions for ${w.name}`} aria-haspopup="menu" aria-expanded={cardMenu === 'card:'+w.id} onClick={e => { menuTrigger.current = e.currentTarget; setCardMenu(current => current === 'card:'+w.id ? null : 'card:'+w.id) }}><MoreHorizontal size={20} /></button>
            {renderWorkspaceMenu(w, "card")}
          </article>)}
          {!workspaceQuery && sourceFilter === 'all' && <button className="cw-workspace-card cw-new-card" onClick={() => { setForm({ name: '', repository: '', source: 'blank' }); setNotice(''); setCreateOpen(true) }}><Plus size={28} /><strong>New workspace</strong><span>Start from scratch, import a folder or select a repository.</span></button>}
          {!visibleWorkspaces.length && (workspaceQuery || sourceFilter !== 'all') && <div className="cw-no-workspaces"><Folder size={23} /><strong>No matching workspaces</strong><p>Try a different search or source.</p><button onClick={() => { setWorkspaceQuery(''); setSourceFilter('all') }}>Clear filters</button></div>}
        </div>
        <div className="cw-local-note"><Cloud size={15} /><span>Local preview · Projects are stored in this browser. Cloud execution and live GitHub import are not connected yet.</span></div>
      </section>
      <CloudActivityCalendar counts={activityCounts}/>
    </div> : <div className="cw-workbench"><div className="cw-workbar"><div className="cw-workbar-left"><button className="cw-icon" title="Back to workspaces" onClick={() => navigate('/cloud')}><ArrowLeft size={17} /></button><span className="cw-workbar-divider" /><span className="cw-crumb">WORKSPACES <ChevronRight size={13} /> <strong>{workspace.name}</strong></span><span className="cw-branch"><GitBranch size={14} /> {workspace.branch}</span></div><div className="cw-workbar-right"><button className={panel === 'code' ? 'cw-tool active' : 'cw-tool'} aria-label="Toggle Code panel" aria-pressed={panel === 'code'} onClick={() => togglePanel('code')}><Code2 size={16} /><span>Code</span></button><button className={panel === 'browser' ? 'cw-tool active' : 'cw-tool'} aria-label="Toggle Browser panel" aria-pressed={panel === 'browser'} onClick={() => togglePanel('browser')}><Globe2 size={16} /><span>Browser</span></button><button className={panel === 'terminal' ? 'cw-tool active' : 'cw-tool'} aria-label="Toggle Terminal panel" aria-pressed={panel === 'terminal'} onClick={() => togglePanel('terminal')}><Terminal size={16} /><span>Terminal</span></button><button className={panel === 'activity' ? 'cw-tool active' : 'cw-tool'} aria-label="Toggle Activity panel" aria-pressed={panel === 'activity'} onClick={() => togglePanel('activity')}><Activity size={16} /><span>Activity</span></button><div className="cw-workbar-menu-anchor"><button className="cw-icon cw-workbar-menu-trigger" title="Workspace actions" aria-label="Current workspace actions" aria-haspopup="menu" aria-expanded={cardMenu==='workbar:'+workspace.id} onClick={e=>{menuTrigger.current=e.currentTarget;setCardMenu(current=>current==='workbar:'+workspace.id?null:'workbar:'+workspace.id)}}><MoreHorizontal size={18}/></button>{renderWorkspaceMenu(workspace,'workbar')}</div></div></div><div className="cw-workspace-body" ref={workspaceBody}><section className="cw-chat-main" ref={workspaceChat} id="cw-workspace-conversation" aria-label="Workspace conversation"><header className="cw-chat-heading"><h1>{workspace.name}</h1><p>Describe a task, then inspect files or the local preview.</p><div className="cw-chat-chips"><span><GitBranch size={13} /> {workspace.branch}</span><span><Folder size={13} /> {Object.keys(workspace.files).length} files</span><span><span className="cw-dot" /> Stored locally</span></div></header><div className="cw-chat-thread">{entries.map((entry, i) => <article className={'cw-chat-turn ' + entry.role} key={i}><div className="cw-chat-avatar">{entry.role === 'user' ? 'Y' : <Mark />}</div><div><span className="cw-eyebrow">{entry.role === 'user' ? 'YOU' : 'FATHOM'}</span>{entry.attachments?.length ? <div className="cw-sent-attachments">{entry.attachments.map(a=>{const local=(sessionAttachments[workspace.id]||[]).find(item=>item.id===a.id);return <button key={a.id} title={local?'Download local attachment':'File only available in original browser session'} disabled={!local} onClick={()=>local&&retrieveAttachment(local)}><FileCode2 size={16}/><span>{a.name}</span>{local?<ExternalLink size={12}/>:<small>Session ended</small>}</button>})}</div>:null}{entry.text&&<p>{entry.text}</p>}{entry.model&&<small className="cw-entry-model">{entry.model}</small>}</div></article>)}</div><div className="cw-chat-bottom"><AccountBoundary background><CloudComposer key={workspace.id} prompt={prompt} setPrompt={setPrompt} attachments={draftAttachments[workspace.id]||[]} setAttachments={files=>setDraftAttachments(current=>({...current,[workspace.id]:files}))} onSend={submitTask}/></AccountBoundary></div></section>{panel && <><WorkspaceDivider body={workspaceBody} chat={workspaceChat} onResize={width=>{setInspectorWidth(width);setWidePanel(false)}}/><aside className={`cw-detail${widePanel ? " cw-detail-wide" : ""}${inspectorWidth!==null&&!widePanel?" cw-detail-custom":""}`} style={inspectorWidth!==null?{ "--cw-inspector-percent": String(inspectorWidth/100) } as CSSProperties:undefined} aria-label={`${panel} panel`}><div className="cw-detail-head"><div><strong>{panel === 'code' ? 'Code' : panel === 'browser' ? 'Browser' : panel === 'terminal' ? 'Terminal' : 'Activity'}</strong></div><div>{panel === 'browser' && <button className={annotating ? 'cw-annotate-button active' : 'cw-annotate-button'} aria-label="Annotate browser preview" aria-pressed={annotating} onClick={() => { setAnnotating(v => !v); setMarker(null) }}><Crosshair size={16} /> Annotate</button>}{panel === 'code' && <button className="cw-icon" aria-label={paneOpen ? 'Hide file explorer' : 'Show file explorer'} onClick={() => setPaneOpen(v => !v)}><PanelLeftClose size={17} /></button>}<button className="cw-icon cw-expand-inspector" aria-label={widePanel ? "Restore inspector width" : "Expand inspector"} aria-pressed={widePanel} onClick={() => setWidePanel(v => !v)}><LayoutGrid size={17} /></button><button className="cw-icon" aria-label="Close inspector panel" onClick={() => setPanel(null)}><X size={18} /></button></div></div>{panel === 'code' ? <div className="cw-code-inspector">{paneOpen && <aside className="cw-explorer"><div className="cw-explorer-tabs"><button title="Files" aria-label="Files" className={view === 'files' ? 'active' : ''} onClick={() => setView('files')}><Files size={18} /></button><button title="Search files" aria-label="Search files" className={view === 'search' ? 'active' : ''} onClick={() => setView('search')}><Search size={18} /></button><button title="Changes" aria-label="Changes" className={view === 'changes' ? 'active' : ''} onClick={() => setView('changes')}><GitCommit size={18} />{changed.length + removed.length > 0 && <i />}</button></div>{view === 'files' ? <><div className="cw-panel-heading"><span>EXPLORER</span><button title="New file" aria-label="New file" onClick={() => setNewFile(true)}><FilePlus2 size={15} /></button></div><div className="cw-tree-heading"><ChevronDown size={14} /><Folder size={15} /> {workspace.name.toUpperCase()}</div><div className="cw-file-list">{Object.keys(workspace.files).sort().map(file => <button key={file} className={activeFile === file ? 'active' : ''} onClick={() => setActiveFile(file)}><FileCode2 size={15} /><span>{file}</span>{changed.includes(file) && <i aria-label="Unsaved" />}</button>)}</div><div className="cw-explorer-tip">Files are saved to this browser. ⌘/Ctrl + S saves the active file.</div></> : view === 'search' ? <><div className="cw-panel-heading">SEARCH IN WORKSPACE</div><div className="cw-panel-input"><Search size={15} /><input aria-label="Search workspace files" placeholder="Find text in files" value={query} onChange={e => setQuery(e.target.value)} /></div><div className="cw-search-results">{query.trim() && Object.entries(workspace.files).flatMap(([file, content]) => content.toLowerCase().includes(query.toLowerCase()) || file.toLowerCase().includes(query.toLowerCase()) ? [file] : []).map(file => <button key={file} onClick={() => { setActiveFile(file); setView('files') }}><FileCode2 size={15} />{file}</button>)}{query && !Object.entries(workspace.files).some(([file, content]) => (file + content).toLowerCase().includes(query.toLowerCase())) && <p>No matches in local files.</p>}</div></> : <><div className="cw-panel-heading">LOCAL CHANGES · {changed.length + removed.length}</div>{[...changed, ...removed].map(file => <button className="cw-change-row" key={file} onClick={() => { if (file in workspace.files) { setActiveFile(file); setView('files') } }}><FileCode2 size={15} /><span>{file}</span><b>{file in workspace.files ? 'M' : 'D'}</b></button>)}{!changed.length && !removed.length && <div className="cw-explorer-tip">All changes are saved on this device. Git is not connected.</div>}<div className="cw-explorer-tip">Saving a file only updates this browser. Git status, commits, pull requests, and pushes need the cloud backend.</div></>}</aside>}<section className="cw-editor-area"><div className="cw-editor-tab"><span><FileCode2 size={15} /> {activeFile}</span>{changed.includes(activeFile) && <i title="Unsaved changes" />}<button onClick={saveFile} disabled={!changed.includes(activeFile)}>Save file</button></div><div className="cw-editor"><div className="cw-line-numbers" aria-hidden="true">{(workspace.files[activeFile] || '').split('\n').map((_, i) => <span key={i}>{i + 1}</span>)}</div><textarea ref={inputRef} spellCheck={false} aria-label={`Edit ${activeFile}`} value={workspace.files[activeFile] ?? ''} onChange={e => update(w => ({ ...w, files: { ...w.files, [activeFile]: e.target.value } }))} onKeyDown={e => { if (e.key === 'Tab') { e.preventDefault(); const el = e.currentTarget; const start = el.selectionStart; const end = el.selectionEnd; const value = workspace.files[activeFile] || ''; update(w => ({ ...w, files: { ...w.files, [activeFile]: value.slice(0, start) + '  ' + value.slice(end) } })); requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = start + 2 }) } }} /></div><div className="cw-editor-footer"><span><span className="cw-dot" /> LOCAL FILE</span><span>{activeFile.split('.').pop()?.toUpperCase()} · {(workspace.files[activeFile] || '').split('\n').length} lines · UTF-8</span><button onClick={() => { if (!confirm(`Delete ${activeFile} from this local workspace?`)) return; update(w => { const files = { ...w.files }; delete files[activeFile]; return { ...w, files } }); setActiveFile(Object.keys(workspace.files).find(f => f !== activeFile) || ''); recordWork() }} disabled={Object.keys(workspace.files).length < 2}><Trash2 size={13} /> Delete</button></div></section></div> : <section className="cw-surface cw-detail-surface">{panel === 'browser' ? <><div className="cw-browser-bar"><button aria-label="Refresh preview" title="Refresh local preview" onClick={() => setRefresh(n => n + 1)}><RefreshCw size={14} /></button><div><Globe2 size={13} /> workspace.local/{workspace.name.toLowerCase().replace(/\s+/g, '-')}</div><button title="Open preview in new tab" aria-label="Open preview in new tab" onClick={() => { const blob = new Blob([sandboxedPreview(workspace.savedFiles)], { type: 'text/html' }); const url = URL.createObjectURL(blob); window.open(url, '_blank', 'noopener,noreferrer'); setTimeout(() => URL.revokeObjectURL(url), 60000) }}><ExternalLink size={14} /></button></div><div className="cw-browser-stage"><iframe key={refresh + '-' + workspace.id} title="Local site preview" className="cw-browser" sandbox="allow-scripts" srcDoc={preview(workspace.savedFiles)} />{annotating && <div className="cw-annotation-layer" role="button" tabIndex={0} aria-label="Choose a point on preview" onClick={e => { const rect = e.currentTarget.getBoundingClientRect(); setMarker({ x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height }); setAnnotating(false) }} onKeyDown={e => { if (e.key === 'Escape') setAnnotating(false) }}><Crosshair size={25} /><span>Tap the part you want to annotate</span></div>}{(annotations[workspace.id] || []).map((a, i) => <button className="cw-annotation-pin" key={a.id} style={{ left: `${a.x * 100}%`, top: `${a.y * 100}%` }} title={a.note} aria-label={`Annotation ${i + 1}: ${a.note}`} onClick={() => { setMarker({ x: a.x, y: a.y }); setAnnotationDraft(a.note) }}>{i + 1}</button>)}</div>{marker && <div className="cw-annotation-form"><label htmlFor="cw-annotation-note">Describe the issue at this point</label><textarea id="cw-annotation-note" value={annotationDraft} onChange={e => setAnnotationDraft(e.target.value)} placeholder="The button overlaps the heading on mobile…" /><div><button onClick={() => setMarker(null)}>Cancel</button><button onClick={addAnnotation} disabled={!annotationDraft.trim()}>Add to chat</button></div></div>}<div className="cw-browser-activity"><span><span className="cw-dot" /> AGENT BROWSER · NOT CONNECTED</span><small>Browser actions and page observations will appear here during a real agent run. {(annotations[workspace.id] || []).length} local annotation{(annotations[workspace.id] || []).length === 1 ? '' : 's'}.</small></div><div className="cw-surface-footer"><span>Browser preview uses saved index.html and style.css</span><span>ON THIS DEVICE</span></div></> : panel === 'terminal' ? <div className="cw-terminal"><div className="cw-terminal-title"><Terminal size={15} /> TERMINAL / NOT CONNECTED</div><div className="cw-terminal-output" aria-live="polite">{log.map((line, i) => <div key={i}>{line}</div>)}</div><form onSubmit={e => { e.preventDefault(); terminal() }}><span>$</span><input aria-label="Terminal command preview" value={terminalDraft} onChange={e => setTerminalDraft(e.target.value)} placeholder="Type a command" /></form></div> : <div className="cw-activity"><span className="cw-eyebrow">ACTIVITY / THIS DEVICE</span><h3>Workspace timeline</h3><div><Check size={16} /> Workspace opened · stored locally</div><div><FileCode2 size={16} /> {Object.keys(workspace.files).length} local files · {changed.length} unsaved</div><div><GitBranch size={16} /> {workspace.source === 'github' ? 'Repository URL recorded; connection pending' : workspace.source==='local' ? 'Local project imported' : 'Blank workspace created'}</div><p>Cloud jobs, logs, build results, and deployments will appear here once execution is connected.</p></div>}</section>}</aside></>}</div>{notice && <div role="status" className="cw-notice">{notice}<button onClick={() => setNotice('')} aria-label="Dismiss notice"><X size={15} /></button></div>}<div className="cw-status"><span><span className="cw-local-indicator" /> Local preview</span><span>{workspace.repository ? <><Github size={13} /> {workspace.repository.replace(/^https:\/\//, '')} · pending</> : <><GitBranch size={13} /> {workspace.branch} · local</>}</span><span><Play size={12} /> Runtime not connected</span></div></div>}</main></div>
    {workspaceDialog && selectedWorkspace && <div className="cw-overlay" onMouseDown={e => { if (e.target === e.currentTarget) closeWorkspaceDialog() }}>
      <div role="dialog" aria-modal="true" aria-labelledby="cw-workspace-action-title" className="cw-dialog cw-small-dialog cw-workspace-action-dialog">
        <div className="cw-dialog-head"><h2 id="cw-workspace-action-title">{workspaceDialog.action === 'rename' ? 'Rename workspace' : workspaceDialog.action === 'delete' ? 'Delete workspace?' : 'Workspace details'}</h2><button aria-label="Close" onClick={closeWorkspaceDialog}><X size={19} /></button></div>
        {workspaceDialog.action === 'rename' ? <form onSubmit={e => { e.preventDefault(); renameWorkspace() }}><label>Workspace name<input autoFocus maxLength={70} value={workspaceName} onChange={e => setWorkspaceName(e.target.value)} /></label><div className="cw-dialog-actions"><button type="button" onClick={closeWorkspaceDialog}>Cancel</button><button className="cw-primary" type="submit" disabled={!workspaceName.trim()}>Save name</button></div></form>
        : workspaceDialog.action === 'delete' ? <><p>Delete <strong>{selectedWorkspace.name}</strong> and its local files, conversation and annotations? This cannot be undone. No GitHub repository will be deleted.</p><div className="cw-dialog-actions"><button autoFocus onClick={closeWorkspaceDialog}>Cancel</button><button className="cw-danger-button" onClick={deleteWorkspace}>Delete workspace</button></div></>
        : <><dl className="cw-workspace-details">
          <dt>Name</dt><dd>{selectedWorkspace.name}</dd><dt>Source</dt><dd>{selectedWorkspace.repository || (selectedWorkspace.source==='local'?'Imported local project':'Blank workspace')}</dd><dt>Branch</dt><dd>{selectedWorkspace.branch}</dd><dt>Created</dt><dd>{new Date(selectedWorkspace.created).toLocaleString()}</dd><dt>Files</dt><dd>{Object.keys(selectedWorkspace.files).length}</dd><dt>Storage</dt><dd>This browser</dd><dt>Runtime</dt><dd>Not connected</dd>
        </dl><div className="cw-dialog-actions"><button autoFocus className="cw-primary" onClick={closeWorkspaceDialog}>Done</button></div></>}
      </div>
    </div>}
    {createOpen && <div className="cw-overlay" onMouseDown={e => { if (e.target === e.currentTarget) setCreateOpen(false) }}>
      <div role="dialog" aria-modal="true" aria-labelledby="cw-create-title" className="cw-dialog">
        <div className="cw-dialog-head"><h2 id="cw-create-title">Create workspace</h2><button aria-label="Close" onClick={() => setCreateOpen(false)}><X size={19} /></button></div>
        <p>Choose where your workspace starts.</p>
        <div className="cw-source-pick">
          <button disabled={importBusy} className={form.source === 'blank' ? 'active' : ''} aria-pressed={form.source === 'blank'} onClick={() => { setImportProject(null);setForm({ ...form, source: 'blank', repository: '' }); setNotice('') }}><FilePlus2 size={22} /><strong>Start from scratch</strong><small>Open an editable starter site</small></button>
          <button disabled={importBusy} className={form.source === 'github' ? 'active' : ''} aria-pressed={form.source === 'github'} onClick={() => { setImportProject(null);setForm({ ...form, source: 'github', repository: '' }); setRepositoryQuery(''); setNotice('') }}><Github size={22} /><strong>GitHub repository</strong><small>Select from your connected account</small></button>
        </div>
        <ProjectImport project={importProject} onChange={selectImportedProject} onBusyChange={setImportBusy}/>
        {form.source === 'github' && <section className="cw-github-picker" aria-label="GitHub repository picker">
          {github.status === 'connected' ? <>
            <div className="cw-github-state"><Github size={19} /><div><strong>{github.login}</strong><small>GitHub connected</small></div>{github.refresh && <button aria-label="Refresh repositories" onClick={github.refresh}><RefreshCw size={16} /></button>}</div>
            <label className="cw-repo-search"><Search size={16} /><input aria-label="Search repositories" placeholder="Search your repositories" value={repositoryQuery} onChange={e => setRepositoryQuery(e.target.value)} /></label>
            <div className="cw-repo-list" aria-label="Available repositories">
              {matchingRepositories.map(repo => <button key={repo.id} className={selectedRepository?.id === repo.id ? 'selected' : ''} aria-pressed={selectedRepository?.id === repo.id} onClick={() => setForm({ ...form, repository: String(repo.id), name: repo.fullName.split('/').pop()?.slice(0, 70) || '' })}><Github size={17} /><span><strong>{repo.fullName}</strong><small>{repo.private ? 'Private' : 'Public'} · {repo.defaultBranch}</small></span>{selectedRepository?.id === repo.id && <Check size={16} />}</button>)}
              {!matchingRepositories.length && <p>{repositoryQuery ? 'No repositories match your search.' : 'No repositories have been authorized for Fathom.'}</p>}
            </div>
            {selectedRepository && <p className="cw-repo-note">Selected {selectedRepository.fullName}. Import will be available after the cloud runtime is connected.</p>}
          </> : <div className="cw-github-connect">
            <Github size={28} /><strong>{github.status === 'loading' ? 'Checking GitHub…' : 'Connect your GitHub account'}</strong>
            <p>{github.status === 'unavailable' ? 'GitHub authorization is not configured for this Cloud preview yet. Once connected, your authorized repositories will appear here automatically.' : github.status === 'error' ? github.error || 'Could not load your GitHub connection.' : 'Authorize Fathom once, then select repositories without pasting links.'}</p>
            <button className="cw-primary" disabled={!github.connect || github.status === 'loading' || github.status === 'unavailable'} onClick={github.connect}><Github size={16} /> Connect GitHub</button>
            {github.status === 'error' && github.refresh && <button onClick={github.refresh}>Try again</button>}
          </div>}
        </section>}
        {form.source !== 'github' && <label>WORKSPACE NAME<input autoFocus maxLength={70} placeholder="My next idea" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} onKeyDown={e => { if (e.key === 'Enter') create() }} /></label>}
        <div className="cw-dialog-actions"><button onClick={() => setCreateOpen(false)}>Cancel</button><button className="cw-primary" onClick={create} disabled={!form.name.trim() || importBusy || form.source === 'github' || (form.source==='local'&&!importProject)}>{form.source === 'github' ? 'Import repository' : form.source==='local'?'Import workspace':'Create workspace'} <ArrowRight size={16} /></button></div>
        {notice && <p role="alert" className="cw-form-error">{notice}</p>}
      </div>
    </div>}
    {newFile && <div className="cw-overlay" onMouseDown={e => { if (e.target === e.currentTarget) setNewFile(false) }}><div role="dialog" aria-modal="true" aria-labelledby="cw-file-title" className="cw-dialog cw-small-dialog"><div className="cw-dialog-head"><span className="cw-eyebrow">WORKSPACE / FILES</span><button onClick={() => setNewFile(false)} aria-label="Close"><X size={18} /></button></div><h2 id="cw-file-title">New file<span>.</span></h2><label>RELATIVE PATH<input autoFocus value={filename} placeholder="src/hello.ts" onChange={e => setFilename(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') addFile() }} /></label><div className="cw-dialog-actions"><button onClick={() => setNewFile(false)}>Cancel</button><button className="cw-primary" onClick={addFile}>Add file</button></div>{notice && <p role="alert" className="cw-form-error">{notice}</p>}</div></div>}
  </div>
}
