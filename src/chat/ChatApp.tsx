import { Canvas, useCanvas, type Item } from './Canvas'
import { removeChatFile } from '../../shared/remove-chat-file.mjs'
import { libraryFiles, type LibraryFile } from './library-files'
import { SkillsPage, useSkills, useSkillPicker } from './Skills'
import { invokedSkill } from '../../shared/skill-command.mjs'
import { useProjects, ProjectPanel } from './Projects'
import { MessageMemory } from './Memory'
import { ariesRef, effectiveVoice, useAries } from './aries'
import { Dictation, SpeechSettings, useReader } from './SpeechControls'
import { pipeline, recognitionAPI, type ConversationSpeech } from './speech'
import { useDocuments } from './Documents'
import ImageResult from './ImageResult'
import { createPortal } from 'react-dom'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent, DragEvent, KeyboardEvent, ReactNode } from 'react'
import { MoreHorizontal, Share2, Link2, LockKeyhole, Archive, ArrowDown, ArrowUp, AudioLines, BookOpen, Brain, Camera, Image as ImageIcon, Video, ChevronDown, Compass, Download, Edit3, File, FileText, Folder, Globe2, History, Menu, Mic, Paperclip, Pin, Plus, RotateCcw, Search, Settings, Sparkles, Square, Trash2, X } from 'lucide-react'
import MarkdownAnswer from './MarkdownAnswer'
import { ArtifactPanel, FileView } from './Media'
import { ApiKeysUsageSettings, useProviders } from './Providers'
import ModelCatalogDropdown from './ModelCatalogDropdown'
import VoiceMode from './VoiceMode'
import { stageAttachments } from './voice-attachments'
import { defaults, download, exportState, id, initialState, loadState, saveState } from './domain'
import type { Artifact, Attachment, Conversation, Message, State } from './domain'
import { useChatHistory } from './useChatHistory'
import { useChatDraft } from './useChatDraft'
import { MAX_CHAT_IMAGES, prepareImage } from './chat-images'
import type { ChatImage } from './chat-images'
import { citedText, WebActivity, WebSources } from './WebTools'
import { visionSupport } from '../../shared/chat-models.mjs'
import { automaticPublicSearch, automaticPublicRead } from '../../shared/explicit-search.mjs'
import Mark from '../Mark'
import SurfaceSwitcher from '../SurfaceSwitcher'
import CodeBlock from './CodeBlock'
import MessageCopy, { copyToClipboard } from './MessageCopy'
import ChatActionsMenu from './ChatActionsMenu'
import Dialog from './WorkspaceDialog'
import { ImagesPage, MemoryPage } from './ExplorePages'
import { saveAccountAppearance, saveAccountPreferences, saveWebSettings, saveResourceSettings, useAccount } from './account'
import SettingsLayout, { getSettingsSection } from './SettingsLayout'
import ProfileSettings, { ProfileAvatar } from './ProfileSettings'
import ResourceSettings from './ResourceSettings'
import type { ResourceKey } from '../../shared/tool-permissions.mjs'
import TemporaryChat from './TemporaryChat'
import PrivateChatIcon from './PrivateChatIcon'
import { enterSends, phoneKeyboard } from './compose-keys'

type Modal = 'models' | 'tools' | 'share' | 'project' | 'confirm' | 'palette' | 'search' | 'attach' | 'outline' | 'project-picker' | 'chat-files' | 'find-chat' | 'rename' | null
const path = () => location.pathname.replace(/\/$/, '') || '/app'
function navigate(next: string) { history.pushState(null, '', next); window.dispatchEvent(new PopStateEvent('popstate')) }
const date = (time: number) => new Date(time).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
const human = (size: number) => size < 1024 * 1024 ? `${Math.ceil(size / 1024)} KB` : `${(size / 1024 / 1024).toFixed(1)} MB`
const greeting = () => { const hour = new Date().getHours(); return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening' }

export default function ChatApp() {
  const [route, setRoute] = useState(path)
  const settingsSection = getSettingsSection(route)
  const isSettings = route === '/app/settings' || route === '/app/settings/notifications' || !!settingsSection
  const account = useAccount()
  const scope = account.user ? 'fathom-chat-v1:account:' + account.user.id : 'fathom-chat-v1'
  const [accountNotice, setAccountNotice] = useState('')
  const [savingAccount, setSavingAccount] = useState(false)
  const [themeSyncFailed, setThemeSyncFailed] = useState(false)
  const [themeRetry, setThemeRetry] = useState(0)
  const themeWrites = useRef(Promise.resolve())
  const [savingWeb,setSavingWeb] = useState(false)
  const [webNotice,setWebNotice] = useState('')
  const [state, setState] = useState<State>(() => {
    const persisted = loadState(scope)
    if (!account.user) return persisted
    const settings = { ...defaults, name: account.user.name, ...account.preferences }
    settings.appearance = persisted.pendingAppearance ?? settings.appearance
    return { ...persisted, projects: [], conversations: [], settings }
  })
  const engine = useProviders(state.settings.imageGeneration !== false)
  const { models, catalogModels, legacyModels, defaultModel, favoriteModels } = engine
  const [sidebar, setSidebar] = useState(false)
  const [mobileNavigation, setMobileNavigation] = useState(() => matchMedia('(max-width:800px)').matches)
  const mobileKeyboard = phoneKeyboard(mobileNavigation)
  const navigation = useRef<HTMLElement>(null)
  const navigationToggle = useRef<HTMLButtonElement>(null)
  const navigationCollapse = useRef<HTMLButtonElement>(null)
  const navigationClose = useRef<HTMLButtonElement>(null)
  const drawerWasOpen = useRef(false)
  useEffect(() => {
    const query = matchMedia('(max-width:800px)')
    const resize = () => {
      if (query.matches && navigation.current?.contains(document.activeElement)) drawerWasOpen.current = true
      setMobileNavigation(query.matches)
      if (!query.matches) setSidebar(false)
    }
    if (query.addEventListener) {
      query.addEventListener('change', resize)
      return () => query.removeEventListener('change', resize)
    }
    query.addListener?.(resize)
    return () => query.removeListener?.(resize)
  }, [])
  useLayoutEffect(() => {
    if (!mobileNavigation) {
      if (drawerWasOpen.current && (document.activeElement === navigationClose.current || document.activeElement === document.body)) navigationCollapse.current?.focus()
      drawerWasOpen.current = false
      return
    }
    if (sidebar) { drawerWasOpen.current = true; navigationClose.current?.focus() }
    else if (drawerWasOpen.current) { drawerWasOpen.current = false; navigationToggle.current?.focus() }
  }, [sidebar, mobileNavigation])
  const [collapsed, setCollapsed] = useState(false)
  const [exploreOpen, setExploreOpen] = useState(path().startsWith('/app/explore'))
  const [modal, setModal] = useState<Modal>(null)
  const [sideMenu, setSideMenu] = useState<{id:string; x:number; y:number} | null>(null)
  const [actionTarget, setActionTarget] = useState<string | null>(null)
  useEffect(() => { if (!sideMenu) return; const close = (e: Event) => { if (e.type === 'keydown' && (e as globalThis.KeyboardEvent).key !== 'Escape') return; if (e.type === 'pointerdown' && (e.target as Element)?.closest('.fc-side-context,.fc-side-more')) return; setSideMenu(null) }; document.addEventListener('pointerdown',close); document.addEventListener('keydown',close); window.addEventListener('resize',close);  return () => { document.removeEventListener('pointerdown',close); document.removeEventListener('keydown',close); window.removeEventListener('resize',close);  } }, [sideMenu])
  useEffect(() => {
    setSideMenu(null); setActionTarget(null)
    setModal(value => value === 'rename' || value === 'share' || value === 'project-picker' ? null : value)
  }, [route])
  const [voice, setVoice] = useState(false)
  const [dictating, setDictating] = useState(false)
  const [selectedFile, setSelectedFile] = useState<Attachment | null>(null)
  const [artifactId, setArtifactId] = useState<string | null>(null)
  const [draft, setDraft, clearDrafts] = useChatDraft(scope, route)
  const docs = useDocuments(scope + ':' + route)
  const preparing = useRef(false)
  const [processingImages, setProcessingImages] = useState(false)
  const [files, setFiles] = useState<Attachment[]>([])
  const [notice, setNotice] = useState('')
  const [query, setQuery] = useState('')
  const [modelQuery, setModelQuery] = useState('')
  const [modelOpen, setModelOpen] = useState(false)
  const modelAnchor = useRef<HTMLDivElement>(null)
  useEffect(() => { if (!modelOpen) return; const outside = (e: PointerEvent) => { if (!modelAnchor.current?.contains(e.target as Node)) setModelOpen(false) }; const escape = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { setModelOpen(false); modelAnchor.current?.querySelector('button')?.focus() } }; document.addEventListener('pointerdown', outside); document.addEventListener('keydown', escape); return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape) } }, [modelOpen])
  useEffect(() => { setModelOpen(false) }, [route, modal])
  const [libraryQuery, setLibraryQuery] = useState('')
  const [libraryFilter, setLibraryFilter] = useState('all')
  const libraryRemoving = useRef(false)
  const [libraryBusy,setLibraryBusy] = useState(false)
  const [libraryView, setLibraryView] = useState<'grid' | 'list'>('grid')
  const [projectDraft, setProjectDraft] = useState({ name: '', description: '' })
  const [projectName, setProjectName] = useState('')
  const [renameDraft, setRenameDraft] = useState('')
  const [confirmAction, setConfirmAction] = useState<(() => void) | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [pendingView, setPendingView] = useState<{ route: string; chat: Conversation } | null>(null)
  const historyApi = useChatHistory(setState)
  const projects = useProjects(historyApi.reload)
  const { working, stop } = historyApi
  const [online, setOnline] = useState(navigator.onLine)
  const [bottom, setBottom] = useState(true)
  const following = useRef(true)
  const [messageWindow, setMessageWindow] = useState({ route, count: 40 })
  const scrollView = useRef('')
  const prepend = useRef<{ height: number; top: number } | null>(null)
  const jumpTarget = useRef<string | null>(null)
  const setFollowing = (value: boolean) => { following.current = value; setBottom(value) }
  const input = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const photoPicker = useRef<HTMLInputElement>(null)
  const cameraPicker = useRef<HTMLInputElement>(null)
  const videoPicker = useRef<HTMLInputElement>(null)
  const voiceChat = useRef<string | undefined>(undefined)
  const ariesAvailable=useAries(account,engine.sharedKeysEnabled!==false)
  const voiceSettings=effectiveVoice(state.settings,ariesAvailable)
  const speechConfig = {client:account.client, settings:voiceSettings}
  const reader = useReader(speechConfig, route, setNotice)
  const session = useRef<ConversationSpeech|null>(null)
  const transport = useMemo(()=>pipeline(()=>session.current!),[])
  const scroller = useRef<HTMLDivElement>(null)
  const stateRef = useRef(state)
  stateRef.current = state
  const conversationId = route.match(/^\/app\/chat\/([^/]+)$/)?.[1]
  const projectId = route.match(/^\/app\/projects\/([^/]+)$/)?.[1]
  const newProjectId = route.match(/^\/app\/new\/([^/]+)$/)?.[1]
  const conversation = state.conversations.find(c => c.id === conversationId)
  const optimistic = pendingView?.route === route
  const displayedChat = optimistic ? pendingView.chat : conversation
  const allMessages = displayedChat?.messages || []
  const visibleCount = messageWindow.route === route ? messageWindow.count : 40
  const visibleMessages = allMessages.slice(-visibleCount)
  const revealEarlier = () => {
    if (scroller.current) prepend.current = { height: scroller.current.scrollHeight, top: scroller.current.scrollTop }
    setFollowing(false)
    setMessageWindow({ route, count: visibleCount + 40 })
  }
  // An explicit target can disappear during cross-device sync. Never fall
  // back to the open conversation, which could rename/move a different chat.
  const targetChat = actionTarget === null ? conversation : state.conversations.find(c => c.id === actionTarget)
  const menuChat = state.conversations.find(c => c.id === sideMenu?.id)
  const project = state.projects.find(p => p.id === projectId)
  const activeArtifact = state.artifacts.find(a => a.id === artifactId)
  const temporary = route === '/app/temporary'
  const chatSurface = route === '/app' || route === '/app/create-image' || !!newProjectId || !!conversation
  const [canvasMode,setCanvasMode]=useState<true|Item>()
  const enabled=state.settings.artifactsEnabled!==false
  const library=route==='/app/library'
  const canvas=useCanvas(route,!!account.user&&!temporary&&(library||!!conversation?.messages.some(m=>m.artifactId)),conversationId)
  const latestArtifact=conversation?.messages.at(-1)?.artifactVersion
  useEffect(()=>{if(latestArtifact)void canvas.refresh()},[latestArtifact,canvas.refresh])
  useEffect(()=>{setCanvasMode(undefined);setArtifactId(null)},[route])
  const [artifactProject,setArtifactProject]=useState('')
  const libraryItems=canvas.items.filter(a=>(libraryFilter!=='artifact'||!artifactProject||(a.projectId??'personal')===artifactProject)&&libraryFilter!=='file'&&a.title.toLowerCase().includes(libraryQuery.toLowerCase()))
  const inlineArtifact=(m:Message)=>{
    const item=canvas.items.find(a=>a.id===m.artifactId && a.chatId===conversationId && (a.projectId??undefined)===conversation?.projectId)
    return item ? canvas.card(item) : <small>Artifact unavailable in this chat.</small>
  }

  useEffect(() => { const onPop = () => { setRoute(path()); setSidebar(false); setModal(null) }; addEventListener('popstate', onPop); return () => removeEventListener('popstate', onPop) }, [])
  useEffect(() => {
    // Keep legacy device-only data separate. Never cache Neon transcripts in browser storage.
    saveState(account.user ? { ...state, projects: loadState(scope).projects, conversations: loadState(scope).conversations } : state, scope)
  }, [account.user, scope, state.settings, state.pendingAppearance, state.projects, state.artifacts, state.memories, state.generatedImages, account.user ? null : state.conversations])
  useEffect(() => { if (route.startsWith('/app/explore')) setExploreOpen(true) }, [route])
  useLayoutEffect(() => {
    const media = matchMedia('(prefers-color-scheme: light)')
    const apply = () => {
      const light = state.settings.appearance === 'light' || (state.settings.appearance === 'system' && media.matches)
      document.documentElement.dataset.chatTheme = light ? 'light' : 'dark'
    }
    apply()
    if (state.settings.appearance === 'system') media.addEventListener?.('change',apply)
    return () => { media.removeEventListener?.('change',apply); delete document.documentElement.dataset.chatTheme }
  }, [state.settings.appearance])
  const pendingAppearance = state.pendingAppearance
  const themeClient = account.user ? account.client : null
  useEffect(() => {
    if (!themeClient || !pendingAppearance) return
    let active = true
    setThemeSyncFailed(false)
    // Send one write at a time so a slower earlier request cannot restore an old theme.
    themeWrites.current = themeWrites.current.then(async () => {
      if (!active) return
      try {
        await saveAccountAppearance(themeClient, pendingAppearance)
        if (active) setState(current => current.pendingAppearance === pendingAppearance
          ? { ...current, pendingAppearance: undefined } : current)
      } catch {
        if (active) setThemeSyncFailed(true)
      }
    })
    return () => { active = false }
  }, [pendingAppearance, themeClient, themeRetry])
  useEffect(() => { const onNetwork = () => setOnline(navigator.onLine); addEventListener('online', onNetwork); addEventListener('offline', onNetwork); return () => { removeEventListener('online', onNetwork); removeEventListener('offline', onNetwork) } }, [])
  useEffect(() => { const onKey = (e: globalThis.KeyboardEvent) => { if (voice) return; if (e.key === 'Escape') { if (document.querySelector('dialog[open]')) return; setModal(null); setSidebar(false); setArtifactId(null) } if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setModal('palette') } if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'o') { e.preventDefault(); newChat() } }; addEventListener('keydown', onKey); return () => removeEventListener('keydown', onKey) }, [voice])
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) { scrollView.current = ''; return }
    const view = route + ':' + (displayedChat?.id || '')
    if (scrollView.current !== view) {
      scrollView.current = view
      prepend.current = null
      jumpTarget.current = null
      setFollowing(true)
      el.scrollTop = el.scrollHeight
      return
    }
    if (jumpTarget.current) {
      document.getElementById('message-' + jumpTarget.current)?.scrollIntoView({ block: 'center', behavior: 'instant' })
      jumpTarget.current = null
    } else if (prepend.current) {
      el.scrollTop = prepend.current.top + el.scrollHeight - prepend.current.height
      prepend.current = null
    } else if (following.current) el.scrollTop = el.scrollHeight
  }, [route, displayedChat?.id, displayedChat?.messages, visibleCount])
  useEffect(() => {
    const el = scroller.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => { if (following.current) el.scrollTop = el.scrollHeight })
    observer.observe(el)
    const list = el.querySelector('.fc-messages')
    if (list) observer.observe(list)
    return () => observer.disconnect()
  }, [route, displayedChat?.id, !!displayedChat?.messages.length])
  useLayoutEffect(() => {
    if (input.current) { input.current.style.height = 'auto'; input.current.style.height = Math.min(input.current.scrollHeight, 220) + 'px' }
  }, [route, draft])

  useLayoutEffect(() => { setVoice(false); setDictating(false); setFiles([]); setEditing(null); setNotice(''); setMessageWindow({ route, count: 40 }) }, [route])
  const update = (fn: (current: State) => State) => setState(current => fn(current))
  const updateChat = (chatId: string, fn: (c: Conversation) => Conversation) => {
    const chat = stateRef.current.conversations.find(c => c.id === chatId)
    if (!chat) return
    const next = fn(chat)
    const patch: Record<string, unknown> = {}
    for (const key of ['title', 'pinned', 'archived', 'model', 'projectId', 'reasoning'] as const) {
      if (next[key] !== chat[key]) patch[key] = next[key] ?? null
    }
    if (next.messages !== chat.messages && !next.messages.length) patch.clear = true
    if (account.user && Object.keys(patch).length) void historyApi.change(chat, patch)
    else update(s => ({ ...s, conversations: s.conversations.map(c => c.id === chatId ? next : c) }))
  }
  const newChat = (project?: string, isTemporary = false) => { stop(); setSelection(null); navigate(isTemporary ? '/app/temporary' : project ? `/app/new/${project}` : '/app'); setSidebar(false); setTimeout(() => input.current?.focus(), 20) }
  // The dropdown is the selection surface for both chat and image models.
  // A new conversation's choice is local until its first successful turn.
  const [selection,setSelection] = useState<{route:string;scope:string;model:string}|null>(null)
  const [reference,setReference] = useState('')
  const [referenceEdit,setReferenceEdit] = useState(false)
  const imageTemplateDraft = useRef<{ prompt: string; file?: Attachment } | null>(null)
  useLayoutEffect(() => {
    setSelection(null)
    setReference('')
    setReferenceEdit(false)
    if (route !== '/app/create-image') return
    const pending = imageTemplateDraft.current
    if (!pending) return
    imageTemplateDraft.current = null
    setSelection(null)
    setDraft(pending.prompt)
    setFiles(pending.file ? [pending.file] : [])
    setTimeout(() => input.current?.focus(), 20)
  }, [route])
  const startImageTemplate = (prompt: string, file?: File) => {
    if (state.settings.imageGeneration === false) return 'Image generation is disabled in Tools & resources.'
    if (working || preparing.current) return 'Wait for the current response to finish.'
    const staged = file ? stageAttachments([file], 1, true) : undefined
    if (staged?.errors.length || (file && !staged?.accepted.length)) return staged?.errors.join(' · ') || 'Could not prepare this photo.'
    imageTemplateDraft.current = { prompt, file: staged?.accepted[0] }
    go('/app/create-image')
  }
  const explicitSelection = selection?.route === route && selection.scope === scope ? selection.model : null
  const activeModel = explicitSelection ?? (conversation?.model || (route === '/app/create-image' && !catalogModels.find(m=>m.id===defaultModel)?.operations.generate ? '' : defaultModel))
  const activeOption = catalogModels.find(m => m.id === activeModel) || legacyModels.find(m => m.id === activeModel)
  const selectedImage = activeOption && (activeOption.operations.generate || activeOption.operations.edit) ? activeOption : undefined
  const imageOnly = !!selectedImage && !activeOption?.available
  // Explicit creation/editing commands on verified dual-capability models use
  // the image endpoint. General questions stay in text chat.
  const wantsImage = (text:string) => /^(?:(?:please|can you|could you|would you)\s+)*(?:generate|create|make|draw|render|design|produce|edit|modify|retouch)\b[^\n]{0,100}\b(?:image|images|picture|photo|illustration|artwork|portrait|wallpaper|logo|poster|drawing|sketch)\b/i.test(text.trim())
  const imageContext = route === '/app/create-image' || !!reference || referenceEdit || imageOnly
  const imageMode = imageContext || (!!selectedImage && wantsImage(draft))
  const operation = files.length || reference ? 'edit' : 'generate'
  const skillComposer = state.settings.skillsEnabled !== false && !!account.user && !temporary && !imageMode && !dictating && !working && /^\s*\//.test(draft)
  const skills = useSkills(route === '/app/explore/skills' || skillComposer)
  const skillPicker = useSkillPicker({ draft, setDraft, active: skillComposer, route, remote: skills, focus: () => input.current?.focus(), manage: () => go('/app/explore/skills') })
  const privateSkills = (!imageMode && !!invokedSkill(draft)) || !!conversation?.messages.some(m=>m.skillRef)
  const privateFiles = !!docs.drafts.length || !!conversation?.messages.some(m=>m.documents?.length||m.attachments?.length)
  const webSearchEnabled=state.settings.webSearch!==false, webReadEnabled=state.settings.webRead!==false
  const webAuto=webSearchEnabled||webReadEnabled
  const editingHasImages = !!(editing && conversation?.messages.find(m => m.id === editing)?.attachments?.length)
  const hasInputImages = !!files.length || editingHasImages
  const imageCompatibility = activeOption ? visionSupport(activeOption, activeOption.providerId) : 'unknown'
  const submitTurn = async (regenerate = false, dictated?:string) => {
    const turnDraft = dictated ?? draft
    const imageMode = imageContext || (!!selectedImage && wantsImage(turnDraft))
    if ((dictating && dictated===undefined) || preparing.current || working || (!regenerate && !turnDraft.trim() && !hasInputImages)) return
    if (!account.user) return setNotice('Sign in to send messages and sync conversations.')
    if (temporary) return
    if (!online) return setNotice('You are offline. Reconnect before sending.')
    if (engine.busy) return setNotice('Wait for model selection to finish.')
    if (imageMode && state.settings.imageGeneration === false) return setNotice('Image generation is disabled in Tools & resources.')
    if (!imageMode && hasInputImages && state.settings.imageAnalysis === false) return setNotice('Image analysis is disabled in Tools & resources.')
    if (docs.drafts.length && state.settings.documentAnalysis === false) return setNotice('Document analysis is disabled in Tools & resources.')
    if (!imageMode && state.settings.skillsEnabled === false && invokedSkill(turnDraft)) return setNotice('Skills are disabled in Tools & resources.')
    if (docs.drafts.length && (imageMode || regenerate)) return setNotice('Send your files in a text message or remove them first.')
    if (docs.drafts.some(d=>!d.saved)) return setNotice('Wait for processing, retry failed files or remove them.')
    const documents = docs.drafts.length ? docs.drafts.map(d=>d.saved!.id) : undefined
    if (imageMode) {
      if (editing || regenerate) return setNotice('Choose a text chat model to edit or retry a text message.')
      if (!turnDraft.trim()) return setNotice('Describe the image or changes you want.')
      if (!selectedImage) { setModelQuery(''); setModelOpen(true); return setNotice('Choose a model with a verified image-generation or editing route from the model dropdown.') }
      if (files.length + Number(!!reference) > 1) return setNotice('Use just one reference image.')
      if (!selectedImage.operations[operation]) return setNotice(operation === 'edit' ? 'Choose a model that supports editing.' : 'This model requires a reference.')
    }
    if (!imageMode && !activeModel) {
      if (catalogModels.length) { setModelQuery(''); setModelOpen(true); return setNotice('Choose a model before sending. Metered models require explicit selection.') }
      return setNotice('Connect a provider in Settings to start chatting.')
    }
    if (!imageMode && !activeOption?.available) {
      setModelQuery(''); setModelOpen(true)
      return setNotice(activeOption?.legacy ? 'Personal model groups are retired. Choose an individual model from your provider.' : 'The saved model is unavailable. Choose a model before sending.')
    }
    if (files.length && files.some(f => !f.type.startsWith('image/'))) return setNotice('Chat currently supports images. Remove other file types before sending.')
    if (files.length > MAX_CHAT_IMAGES) return setNotice('Attach up to three images per message.')
    if (!imageMode && hasInputImages && imageCompatibility === 'no') { setModelQuery(''); setModelOpen(true); return setNotice('This model does not accept images. Choose a vision-capable model.') }
    const directSearch=!regenerate&&!imageMode&&!!automaticPublicSearch(turnDraft), directRead=!regenerate&&!imageMode&&!!automaticPublicRead(turnDraft)
    const explicitWeb=!privateFiles&&!privateSkills&&!invokedSkill(turnDraft)&&!hasInputImages&&((directSearch&&webSearchEnabled&&historyApi.webAvailable)||(directRead&&webReadEnabled))
    const last = conversation?.messages.at(-1)
    if (regenerate && last?.role !== 'assistant') return
    setNotice('')
    const requested=/\b(?:create|generate|make|build|export|produce|write|prepare)\b.{0,100}\b(?:artifact|pdf|docx|xlsx|csv|spreadsheet|chart|diagram|(?:code|markdown|json|text|source|html) file|(?:web|html) prototype|downloadable document)\b/i.test(turnDraft)
    const artifact=!imageMode&&!regenerate&&(canvasMode || requested)
      ? canvasMode&&canvasMode!==true?{id:canvasMode.id,version:canvasMode.version}:true : undefined
    if(artifact&&!enabled)return setNotice('Artifacts are disabled in Tools & resources.')
    const sentDraft = turnDraft, sentEdit = editing, sentFiles = files
    let images: ChatImage[] | undefined
    if (!regenerate && files.length) {
      preparing.current = true
      setProcessingImages(true)
      try { images = await Promise.all(files.map(prepareImage)) }
      catch (error) { setNotice(error instanceof Error ? error.message : 'Could not prepare the image.'); return }
      finally { preparing.current = false; setProcessingImages(false) }
      if (path() !== route) return
    }
    const text = turnDraft.trim()
    const action = imageMode ? { type: 'image' as const, text, reference: images?.[0], referenceId: reference || undefined }
      : regenerate && last ? { type: 'regenerate' as const, messageId: last.id }
      : editing ? { type: 'edit' as const, messageId: editing, text, images, documents }
      : { type: 'send' as const, text, images, documents }
    void historyApi.submit(conversation, activeModel, action, newProjectId, {
      reasoning: conversation?.reasoning || state.settings.reasoning,
      artifact, web: !artifact && !imageMode && explicitWeb, webAuto:!artifact&&!imageMode&&webAuto,
      begin(cid, requestId) {
        // The preview is transient: the database remains authoritative. Do
        // not show a second copy of the draft while the server reserves it.
        const messages = [...(conversation?.messages ?? [])]
        const at = Date.now()
        if (action.type === 'regenerate') messages.pop()
        else {
          let branch: number | undefined
          if (action.type === 'edit') {
            const index = messages.findIndex(m => m.id === action.messageId)
            if (index >= 0) { branch = (messages[index].branch || 1) + 1; messages.splice(index) }
          }
          messages.push({ id: 'pending-' + requestId, role: 'user', text: action.text.trim(), at, branch, attachments: images ?? (action.type === 'edit' ? conversation?.messages.find(m => m.id === action.messageId)?.attachments : undefined) })
        }
        messages.push({ id: requestId, imageOperation: imageMode ? operation : undefined, role: 'assistant', text: '', state: 'streaming', at })
        setPendingView({ route, chat: { id: cid, title: sentDraft.trim().slice(0, 55) || 'Image attachment', updated: at,
          reasoning: state.settings.reasoning, tools: [], ...conversation, model: activeModel, messages } })
        if (!regenerate) {
          setDraft('')
          setFiles([])
          setEditing(null)
          if (input.current) input.current.style.height = 'auto'
        }
        setFollowing(true)
      },
      accepted(cid) {
        setCanvasMode(undefined)
        if (documents) docs.clear()
        setReference('')
        setReferenceEdit(false)
        setPendingView(null)
        for (const file of sentFiles) if (file.url?.startsWith('blob:')) URL.revokeObjectURL(file.url)
        if (!conversation && path() === route) navigate('/app/chat/' + cid)
      },
      rejected() {
        setPendingView(null)
        // Restore an unsaved draft rather than silently discarding it. The
        // history hook still blocks retries if server acceptance is uncertain.
        if (!regenerate) { setDraft(sentDraft); if (path() === route) { setFiles(sentFiles); setEditing(sentEdit) } }
      },
    })
  }
  const regenerate = () => submitTurn(true)
  const editMessage = (m: Message) => {
    if (!conversation || working) return
    setReferenceEdit(false); setReference(''); setDraft(m.text); setEditing(m.id); input.current?.focus()
  }
  const addFiles = (incoming: FileList | File[], imagesOnly = false) => {
    if (working || preparing.current) return ''
    const media: File[] = [], uploads: File[] = []
    for (const file of Array.from(incoming)) {
      if (voice || imagesOnly || file.size > 25*1024*1024 || /^(image|audio|video)\//.test(file.type) || /\.(png|jpe?g|webp|gif|avif|bmp|heic|heif)$/i.test(file.name)) media.push(file)
      else uploads.push(file)
    }
    if (uploads.length) {
      const error = state.settings.documentAnalysis === false ? 'Document analysis is disabled in Tools & resources.' : imageMode || temporary ? 'Use a regular text chat for documents.' : docs.add(uploads)
      setNotice(error)
      if (!media.length || error) return error
    }
    if (media.length && !imageMode && state.settings.imageAnalysis === false) { setNotice('Image analysis is disabled in Tools & resources.'); return 'Image analysis is disabled in Tools & resources.' }
    const { accepted, errors } = stageAttachments(media, MAX_CHAT_IMAGES - files.length, imagesOnly)
    if (accepted.length) setFiles(old => [...old, ...accepted].slice(0, MAX_CHAT_IMAGES))
    setNotice(errors.join(' · ').replace('Maximum 10 attachments per message.', 'Maximum three images per message.') || (accepted.length ? `${accepted.length} file${accepted.length > 1 ? 's' : ''} ready to send` : ''))
    return errors.join(' · ')
  }
  const removeDraftFile = (file: Attachment) => {
    setFiles(old => old.filter(item => item.id !== file.id))
    if (file.url && !conversation?.messages.some(m => m.attachments?.some(a => a.url === file.url))) URL.revokeObjectURL(file.url)
  }
  const selectModel = (model: string) => {
    setNotice('')
    const option = catalogModels.find(m => m.id === model)
    if (!option || (!option.available && !option.operations.generate && !option.operations.edit)) return
    setCanvasMode(undefined)
    setSelection({route,scope,model})
    if (conversation) updateChat(conversation.id, c => ({ ...c, model }))
  }
  session.current = {
    ...speechConfig,
    validate() {
      if (!activeOption?.available) throw Error('Choose a connected text chat model first.')
      if (!state.settings.recognition && !recognitionAPI()) throw Error('Choose a transcription provider in Settings. Browser recognition is unavailable.')
      if (!voiceSettings.synthesis && (!window.speechSynthesis || !window.SpeechSynthesisUtterance)) throw Error('Choose a speech provider in Settings. Browser playback is unavailable.')
      for (const ref of [voiceSettings.recognition,voiceSettings.synthesis]) {
        if (ref && !(ref===ariesRef&&ariesAvailable) && !catalogModels.some(m=>m.id===ref)) throw Error('Speech model disconnected. Check Voice settings.')
      }
    },
    async ask(text, signal, voiceDelta) {
      const saved = voiceChat.current
      const chat = saved ? stateRef.current.conversations.find(c=>c.id===saved) : conversation
      if (saved && !chat) throw Error('Reload the conversation before continuing.')
      if (!activeOption?.available || engine.busy || !online) throw Error('Check your connection and selected model.')
      const directSearch=!!automaticPublicSearch(text),directRead=!!automaticPublicRead(text)
      const explicitWeb=!privateFiles&&!privateSkills&&!invokedSkill(text)&&!chat?.messages.some(m=>m.documents?.length||m.attachments?.length||m.skillRef)&&((directSearch&&webSearchEnabled&&historyApi.webAvailable)||(directRead&&webReadEnabled))
      signal.throwIfAborted()
      const cancel = ()=>stop()
      signal.addEventListener('abort',cancel,{once:true})
      try {
        const result = await historyApi.submit(chat,activeModel,{type:'send',text},newProjectId,{
          reasoning:chat?.reasoning || state.settings.reasoning, web:explicitWeb, webAuto,
          voiceDelta, begin(){}, accepted(id){voiceChat.current=id}, rejected(){},
        })
        if (!result || result.state || !result.text) throw Error(result?.error || 'Voice turn interrupted. Check chat history before trying again.')
        return { text: result.text, privateReply: !!result.memoryRefs?.length || !!result.skillRef, sensitiveReply: !!result.documentSources?.length || !!chat?.projectId || !!newProjectId }
      } finally { signal.removeEventListener('abort',cancel) }
    },
  }
  const startDictation = () => {
    reader.stop()
    setNotice('')
    setDictating(true)
  }
  const openVoice = () => {
    if (temporary) return setNotice('Use a regular chat for voice conversations.')
    if (account.user && (files.length || docs.drafts.length)) return setNotice('Send or remove draft attachments before starting a voice conversation.')
    reader.stop()
    setDictating(false)
    voiceChat.current = conversationId
    setVoice(true)
  }
  const endVoice = () => {
    setVoice(false)
    if (voiceChat.current && !conversationId) navigate('/app/chat/'+voiceChat.current)
    requestAnimationFrame(()=>input.current?.focus())
  }
  const chooseAttachment = (ref: React.RefObject<HTMLInputElement | null>) => { setModal(null); ref.current?.click() }
  const onDrop = (e: DragEvent) => { e.preventDefault(); if (!temporary) addFiles(e.dataTransfer.files) }
  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => { if (e.clipboardData.files.length) addFiles(e.clipboardData.files) }
  const confirm = (label: string, fn: () => void) => { setNotice(label); setConfirmAction(() => fn); setModal('confirm') }
  const removeChat = async (chatId: string) => {
    const chat = stateRef.current.conversations.find(c => c.id === chatId)
    if (!chat) return
    if (account.user) {
      if (!await historyApi.change(chat, null)) return
    } else update(s => ({ ...s, conversations: s.conversations.filter(c => c.id !== chatId) }))
    if (path() === '/app/chat/' + chatId) navigate('/app')
  }
  const chatAction = (action: 'pin' | 'archive' | 'rename' | 'delete' | 'clear' | 'restore') => { if (!conversation) return; const cid = conversation.id; if (action === 'delete') return confirm('Delete this conversation and all its artifact versions permanently?', () => removeChat(cid)); if (action === 'clear') return confirm('Clear all messages in this conversation?', () => updateChat(cid, c => ({ ...c, messages: [] }))); if (action === 'rename') { setRenameDraft(conversation.title); setModal('rename'); return } updateChat(cid, c => ({ ...c, pinned: action === 'pin' ? !c.pinned : c.pinned, archived: action === 'restore' ? false : action === 'archive' ? true : c.archived })) }
  const createProject = async () => {
    if (account.user) {
      const created = await projects.create(projectDraft.name,projectDraft.description)
      if (created) { setProjectDraft({name:'',description:''}); go('/app/projects/'+created.id) }
      return
    }
    if (!projectDraft.name.trim()) return; const newProject = { id: id(), name: projectDraft.name.trim(), description: projectDraft.description.trim(), instructions: '', memory: false, files: [] }; update(s => ({ ...s, projects: [...s.projects, newProject] })); setModal(null); setProjectDraft({ name: '', description: '' }); navigate(`/app/projects/${newProject.id}`) }
  const setAppearance = (appearance: State['settings']['appearance']) => {
    setAccountNotice('')
    // Record the choice before starting the asynchronous sync, including a quick reload.
    const persisted = loadState(scope)
    saveState({ ...persisted, settings: { ...persisted.settings, appearance },
      pendingAppearance: account.user ? appearance : undefined }, scope)
    update(current => ({
      ...current,
      settings: { ...current.settings, appearance },
      pendingAppearance: account.user ? appearance : undefined,
    }))
  }
  const saveSettings = async () => {
    if (!account.client) return
    const { appearance: _appearance, ...settings } = stateRef.current.settings
    setSavingAccount(true)
    setAccountNotice('')
    try {
      await saveAccountPreferences(account.client, settings)
      setAccountNotice('Account settings saved.')
    } catch (error) {
      setAccountNotice(error instanceof Error ? error.message : 'Unable to save settings.')
    } finally {
      setSavingAccount(false)
    }
  }
  const setSetting = <K extends keyof State['settings']>(key: K, value: State['settings'][K]) => { setAccountNotice(''); update(s => ({ ...s, settings: { ...s.settings, [key]: value } })) }
  const changeWebSetting=async(key:'webSearch'|'webRead',value:boolean)=>{
    if(savingWeb || savingAccount)return
    const next={webSearch:stateRef.current.settings.webSearch!==false,webRead:stateRef.current.settings.webRead!==false,[key]:value}
    setSavingWeb(true);setWebNotice('')
    try{if(account.client&&account.user)await saveWebSettings(account.client,next)
      update(s=>({...s,settings:{...s.settings,...next}}));setWebNotice('Web settings saved.')
    }catch(e){setWebNotice(e instanceof Error?e.message:'Could not save web settings. Try again.')}finally{setSavingWeb(false)}
  }
  const changeResourceSetting=async(key:ResourceKey,value:boolean)=>{
    if(savingWeb || savingAccount)return
    setSavingWeb(true);setWebNotice('')
    try{
      if(account.client&&account.user)await saveResourceSettings(account.client,key,value)
      update(s=>({...s,settings:{...s.settings,[key]:value}}));setWebNotice('Resource settings saved.')
    }catch(e){setWebNotice(e instanceof Error?e.message:'Could not save resource settings. Try again.')}finally{setSavingWeb(false)}
  }
  const openArtifact = (a: Artifact) => { setArtifactId(a.id); setSidebar(false) }
  const go = (next: string) => { if (working) stop(); navigate(next); setModal(null); setSidebar(false) }
  const jumpToMessage = (messageId: string) => {
    setModal(null); setFollowing(false)
    if (visibleMessages.some(m => m.id === messageId)) requestAnimationFrame(() => document.getElementById('message-' + messageId)?.scrollIntoView({ block: 'center', behavior: 'instant' }))
    else { jumpTarget.current = messageId; setMessageWindow({ route, count: allMessages.length }) }
  }
  const createProjectForChat = async () => {
    if (!targetChat || !stateRef.current.conversations.some(c => c.id === targetChat.id) || !projectName.trim()) return
    if (account.user) {
      const created = await projects.create(projectName,'')
      if (created) {
        setProjectName(''); setModal(null)
        await historyApi.change(targetChat,{projectId:created.id})
      }
      return
    }
    const created = { id: id(), name: projectName.trim().slice(0, 80), description: '', instructions: '', memory: false, files: [] }
    update(s => ({ ...s, projects: [...s.projects, created] }))
    updateChat(targetChat.id, c => ({ ...c, projectId: created.id }))
    setProjectName(''); setModal(null)
  }
  const allFiles = libraryFiles(state)
  const openLibraryFile = (file: LibraryFile) => account.user && file.kind !== 'attachment'
    ? docs.select({...file,bytes:file.size}) : setSelectedFile(file)
  const removeLibraryFile = (file: LibraryFile) => confirm(
    'Delete “'+file.name+'” from '+(file.kind==='project'?'project':'conversation')+' “'+file.ownerName+'”? Existing messages will remain. This file and its previews will no longer be available there.',
    async () => {
      if (libraryRemoving.current) return
      libraryRemoving.current=true
      setLibraryBusy(true)
      try {
        // Resolve by the original owner and file, never a currently open chat.
        const latest=stateRef.current
        if(file.kind==='project'){
          const project=latest.projects.find(p=>p.id===file.ownerId && p.files.some(f=>f.id===file.id))
          if(!project || project.archived)return
          if(account.user){
            if(!await projects.change(project,{type:'remove',file:file.id}))return
          }else update(s=>({...s,projects:s.projects.map(p=>p.id===project.id?{...p,files:p.files.filter(f=>f.id!==file.id)}:p)}))
        }else{
          const chat=latest.conversations.find(c=>c.id===file.ownerId)
          if(!chat)return
          const target={kind:file.kind,id:file.id}
          if(!removeChatFile(chat,target))return
          if(account.user){
            if(!await historyApi.change(chat,{removeFile:target}))return
          }else update(s=>({...s,conversations:s.conversations.map(c=>c.id===chat.id?removeChatFile(c,target)||c:c)}))
        }
        if(file.url?.startsWith('blob:')&&!libraryFiles(latest).some(f=>f.key!==file.key&&f.url===file.url)) URL.revokeObjectURL(file.url)
        // Selected previews should not outlive the now-deleted file.
        setSelectedFile(current=>current?.id===file.id?null:current)
        docs.select(undefined)
      }finally{libraryRemoving.current=false;setLibraryBusy(false)}
    })

  return <div className="fc-app" onDragOver={e => e.preventDefault()} onDrop={onDrop}>
    <a className="fc-skip" href="#fc-main">Skip to content</a>
    {sidebar && <button className="fc-scrim" aria-label="Close navigation" onClick={() => setSidebar(false)} />}
    <aside ref={navigation} id="fc-navigation" inert={mobileNavigation && !sidebar} className={'fc-sidebar ' + (sidebar ? 'open ' : '') + (collapsed ? 'collapsed' : '')} aria-label="Workspace navigation">
      <div className="fc-side-top"><a className="fc-brand" href="/" aria-label="Fathom home"><Mark /><span>fathom</span></a><button ref={navigationCollapse} aria-label="Collapse sidebar" onClick={() => setCollapsed(!collapsed)} className="fc-collapse"><Menu size={18} /></button><button ref={navigationClose} className="fc-mobile-close" aria-label="Close sidebar" onClick={() => setSidebar(false)}><X size={18} /></button></div>
      <div className="fc-side-scroll"><button className="fc-new" onClick={() => newChat()}><Plus size={18} /><span>New conversation</span><kbd>⇧⌘O</kbd></button><button className="fc-side-link" onClick={() => setModal('search')}><Search size={18} /><span>Search conversations</span></button><button className="fc-side-link fc-explore-toggle" aria-expanded={exploreOpen} aria-controls="fc-explore-links" onClick={() => setExploreOpen(value => !value)}><Compass size={18} /><span>Explore</span><ChevronDown className={exploreOpen ? 'open' : ''} size={15} /></button>{exploreOpen && <div id="fc-explore-links" className="fc-explore-links"><button className={'fc-side-link ' + (route === '/app/explore/images' ? 'active' : '')} onClick={() => go('/app/explore/images')}><ImageIcon size={17} /><span>Images</span></button><button className={'fc-side-link ' + (route === '/app/explore/memory' ? 'active' : '')} onClick={() => go('/app/explore/memory')}><Brain size={17} /><span>Memory</span></button><button className={'fc-side-link ' + (route === '/app/explore/skills' ? 'active' : '')} onClick={() => go('/app/explore/skills')}><BookOpen size={17} /><span>Skills</span></button></div>}<button className="fc-side-link" onClick={() => go('/app/library')}><BookOpen size={18} /><span>Library</span></button><button className="fc-side-link" onClick={() => go('/app/projects')}><Folder size={18} /><span>Projects</span></button><button className="fc-side-link" onClick={() => go('/app/history')}><History size={18} /><span>History</span></button><div className="fc-side-heading"><span>PROJECTS</span><button aria-label="Create project" onClick={() => setModal('project')}><Plus size={15} /></button></div>{state.projects.filter(p=>!p.archived).map(p => <button className={'fc-side-link ' + (projectId === p.id ? 'active' : '')} key={p.id} onClick={() => go(`/app/projects/${p.id}`)}><Folder size={16} /><span>{p.name}</span></button>)}<div className="fc-side-heading"><span>RECENT</span></div>{state.conversations.filter(c => !c.archived && !c.temporary).sort((a,b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updated - a.updated).slice(0, 24).map(c => <div className="fc-side-chat-row" style={{display:"grid",gridTemplateColumns:"minmax(0,1fr) 30px",alignItems:"center",width:"100%"}} key={c.id}><button style={{minWidth:0,width:'100%'}} className={'fc-side-link fc-chat-link ' + (c.id === conversationId ? 'active' : '')} onClick={() => go(`/app/chat/${c.id}`)}>{c.pinned ? <Pin size={15} /> : <FileText size={15} />}<span>{c.title}</span></button><button className="fc-side-more" style={{width:30,height:32,display:collapsed && !sidebar ? "none" : "grid",placeItems:"center"}} aria-label={`Actions for ${c.title}`} aria-expanded={sideMenu?.id === c.id} onClick={e => { const r = e.currentTarget.getBoundingClientRect(); setSideMenu(v => v?.id === c.id ? null : {id:c.id,x:Math.max(8,Math.min(r.right,window.innerWidth-224)),y:Math.max(8,Math.min(r.bottom,window.innerHeight-340))}) }}><MoreHorizontal size={17}/></button></div>)}</div>
      <div className="fc-side-bottom"><a className="fc-side-link" href="/cloud"><Globe2 size={18} /><span>Cloud workspace</span></a><button className="fc-profile" aria-label="Open profile and settings" onClick={() => go('/app/settings')}><ProfileAvatar name={state.settings.name||'Fathom explorer'} image={account.profileImage} preview={account.photoUpdate?.preview}/><span className="fc-profile-copy"><strong>{state.settings.name || 'Fathom explorer'}</strong><small>PROFILE & SETTINGS</small></span><Settings size={18} className="fc-profile-settings" aria-hidden="true" /></button></div>
    </aside>
    {sideMenu && menuChat && createPortal(<div className="fc-side-context" role="group" aria-label="Conversation actions" style={{position:"fixed",left:sideMenu.x,top:sideMenu.y,zIndex:2147483647,width:216,maxHeight:"calc(100dvh - 16px)",overflowY:"auto",background:"var(--fc-panel, #19151f)",color:"var(--fc-text, #eeeaf4)",border:"1px solid var(--fc-line, #ffffff22)",borderRadius:12,padding:6,boxShadow:"0 12px 40px #0006"}}><button onClick={() => {updateChat(menuChat.id,c=>({...c,pinned:!c.pinned}));setSideMenu(null)}}><Pin size={16}/>{menuChat.pinned?'Unpin':'Pin'}</button><button onClick={() => {setActionTarget(menuChat.id);setRenameDraft(menuChat.title);setModal('rename');setSideMenu(null)}}><Edit3 size={16}/>Rename</button><button onClick={() => {setActionTarget(menuChat.id);setModal('share');setSideMenu(null)}}><Share2 size={16}/>Share</button><button onClick={() => {void copyToClipboard(new URL('/app/chat/'+menuChat.id,location.origin).href).then(()=>setNotice('Private link copied. Only your signed-in account can open it.')).catch(()=>setNotice('Could not copy link.'));setSideMenu(null)}}><Link2 size={16}/>Copy private link</button><hr/><button disabled title="Secure chat locking requires account services"><LockKeyhole size={16}/>Lock <small>Unavailable</small></button><hr/><button onClick={() => {setActionTarget(menuChat.id);setModal('project-picker');setSideMenu(null)}}><Folder size={16}/>Move to project</button><hr/><button onClick={() => {updateChat(menuChat.id,c=>({...c,archived:true}));setSideMenu(null)}}><Archive size={16}/>Archive</button><button className="danger" onClick={() => {const cid=menuChat.id;setSideMenu(null);confirm('Delete this conversation and all its artifact versions permanently?',()=>removeChat(cid))}}><Trash2 size={16}/>Delete</button></div>,document.body)}<div className="fc-main-wrap" inert={mobileNavigation && sidebar}><header className="fc-top"><button ref={navigationToggle} className="fc-menu" aria-label="Open navigation" aria-controls="fc-navigation" aria-expanded={sidebar} onClick={() => setSidebar(true)}><Menu size={20} /></button><div className="fc-breadcrumb"><span>FATHOM / {route.includes('explore') ? 'EXPLORE' : route.includes('settings') ? 'SETTINGS' : route.includes('library') ? 'LIBRARY' : route.includes('projects') ? 'PROJECTS' : route.includes('history') ? 'HISTORY' : 'CHAT'}</span><strong>{conversation?.title || project?.name || (isSettings ? settingsSection?.title || 'Settings' : route === '/app/explore/images' ? 'Images' : route === '/app/explore/memory' ? 'Memory' : route === '/app/explore/skills' ? 'Skills' : temporary ? 'Temporary chat' : 'Your workspace')}</strong></div><div className="fc-top-actions"><SurfaceSwitcher surface="chat"/>{(temporary || route === '/app' || !!conversation || !!newProjectId) && <button className={temporary ? 'fc-private-active' : undefined} onClick={() => newChat(undefined, !temporary)} title={temporary ? 'Return to regular chat' : 'Temporary chat'} aria-label="Temporary chat" aria-pressed={temporary}><PrivateChatIcon/></button>}<button onClick={() => newChat()} title="New chat" aria-label="New chat"><Plus size={19} /></button><ChatActionsMenu conversation={conversation} onAction={action => { setActionTarget(conversation?.id ?? null); chatAction(action) }} onModal={next => { setActionTarget(conversation?.id ?? null); if (next === 'find-chat') setQuery(''); setModal(next) }} /></div></header>
      <main id="fc-main" className={'fc-main' + (chatSurface || temporary ? ' fc-main-conversation' : '')} tabIndex={-1}>
        {modal!=='project' && modal!=='project-picker' && projects.status}
        {!canvas.current && canvas.alert}
        {historyApi.problem && <div role="alert" className="fc-banner">{historyApi.problem} <button onClick={() => void historyApi.reload()}>Reload history</button></div>}
        {historyApi.loading && <div role="status" className="fc-banner">Loading conversations…</div>}
        {temporary && <TemporaryChat key={scope} models={models} defaultModel={models.some(m=>m.id===defaultModel)?defaultModel:''} busy={engine.busy} settings={state.settings} mobile={mobileKeyboard} favorites={favoriteModels} onConnect={() => go('/app/settings/providers')}/>}
        {chatSurface && <div className="fc-chat-layout">
        {account.user && (newProjectId || conversation?.projectId) && state.projects.filter(p=>p.id===(newProjectId||conversation?.projectId)).map(p=><button className="fc-banner" key={p.id} onClick={()=>go('/app/projects/'+p.id)}>Project · {p.name}{p.archived?' · Archived':''}</button>)}
        <div className="fc-chat-scroll" ref={scroller} onScroll={e => { const el = e.currentTarget; setFollowing(el.scrollHeight - el.scrollTop - el.clientHeight < 100) }}>
          {conversation?.archived && <div className="fc-banner">Archived conversation <button onClick={() => chatAction('restore')}>Restore</button></div>}
          {!online && <div className="fc-banner">You are offline. Sending and syncing are paused.</div>}
          {(!displayedChat || !displayedChat.messages.length) ? <div className="fc-welcome"><h1>{greeting()}, {state.settings.name.trim() || 'there'}.</h1></div> : <div className="fc-messages">{allMessages.length > visibleMessages.length && <button className="fc-earlier" onClick={revealEarlier}>Show earlier messages · {allMessages.length - visibleMessages.length}</button>}{visibleMessages.map(m => <article key={m.id} id={`message-${m.id}`} className={'fc-message ' + m.role}><div className="fc-message-label">{m.role === 'user' ? 'YOU' : account.user ? 'FATHOM' : 'LOCAL DEMO'} <span>{date(m.at)}{m.branch ? ` · branch ${m.branch}` : ''}{m.resolvedModel ? ` · ${m.resolvedModel}` : ''}</span></div><div className="fc-message-content">{m.role === 'assistant' && <WebActivity message={m} />}{m.skillRef && <small className="fc-skill-reply"><BookOpen size={14}/> Skill applied</small>}{m.role === 'assistant' ? <div className="fc-prose">
            {m.artifactRequest && m.state==='streaming' && <span role="status">{m.savingArtifact?'Saving version…':m.artifactBytes?'Creating file · '+human(m.artifactBytes)+' received':'Waiting for artifact…'}</span>}
            {m.imageOperation && m.state === 'streaming' && <span role="status">{m.savingImage ? 'Saving image…' : m.imageOperation === 'edit' ? 'Editing image…' : 'Generating image…'}</span>}
            {m.imageOperation && m.state === 'stopped' && <small>Image request stopped</small>}
            {m.imageId && <ImageResult id={m.imageId} chat={displayedChat.id} prompt={allMessages[allMessages.indexOf(m)-1]?.text || ''}
              edit={working || editing ? undefined : () => {
                setReference(m.imageId!); setReferenceEdit(true); setNotice(''); if (!selectedImage?.operations.edit) setModelOpen(true); input.current?.focus()
              }} />}
            <MarkdownAnswer components={{ p: ({ children }) => <p>{docs.cite(citedText(children, m.citations), m.documentSources)}</p>, li: ({ children }) => <li>{docs.cite(citedText(children, m.citations), m.documentSources)}</li>, img: ({ alt }) => <span>{alt || "Image unavailable"}</span>, a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>, code: ({ children, className }) => <code className={className}>{children}</code>, pre: ({ children }) => <CodeBlock>{children}</CodeBlock> }}>{m.text}</MarkdownAnswer>{m.state === 'streaming' && !m.text && <span className="fc-response-loader" role="status" aria-label="Waiting for response"><i /><i /><i /></span>}{m.truncated && <small>Older turns were omitted to fit the model context.</small>}{m.error && <p role="alert">{m.error}</p>}</div> : m.text ? <p>{m.text}</p> : null}{docs.sources(m)}{account.user && (m.memoryRefs?.length || m.role === 'user') ? <MessageMemory message={m} /> : null}{m.attachments?.length ? <div className="fc-message-files">{m.attachments.map(f => <button key={f.id} onClick={() => setSelectedFile(f)}>{f.type.startsWith('image/') && f.url ? <img className="fc-sent-image" src={f.url} alt={f.name} /> : <File size={16} />}<span>{f.name}<small>{human(f.size)}{f.status === 'missing' ? ' · reattach to open' : ''}</small></span></button>)}</div> : null}{m.role === 'assistant' && <WebSources citations={m.citations} chatId={displayedChat.id} messageId={m.id} complete={m.state !== 'streaming'} />}{m.artifactId && account.user && inlineArtifact(m)}{m.artifactId && !account.user && <button className="fc-resource" onClick={() => { const a = state.artifacts.find(a => a.id === m.artifactId); if (a) openArtifact(a) }}>Open artifact</button>}</div>{!m.imageOperation && !optimistic && m.state !== 'streaming' && <div className="fc-message-actions">{m.role === 'assistant' ? <>{m.text && !m.state && !dictating && reader.controls(m.id,m.text,!!m.memoryRefs?.length || !!m.skillRef || (voiceSettings.synthesis===ariesRef&&(!!m.documentSources?.length || !!displayedChat.projectId)))}<MessageCopy text={m.text} />{m.text && <button title="Download response" aria-label="Download response" onClick={() => { try { download(new Blob([m.text], { type: 'text/plain;charset=utf-8' }), 'fathom-response.txt') } catch { setNotice('Could not download this response. Copy the text instead.') } }}><Download size={15} /></button>}{m.state === 'error' && displayedChat.messages.at(-1)?.id === m.id && !working && <button onClick={regenerate}>Retry</button>}{m.state === 'stopped' && <span>Stopped</span>}{displayedChat.messages.at(-1)?.id === m.id && !working && (!m.state || m.state === 'stopped') && <button title="Regenerate" onClick={regenerate}><RotateCcw size={15} /></button>}</> : <><button title="Edit and branch" onClick={() => editMessage(m)}><Edit3 size={15} /></button><MessageCopy text={m.text} /></>}</div>}</article>)}</div>}
        </div>{!bottom && <button className="fc-jump" onClick={() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'instant' }); setFollowing(true) }}><ArrowDown size={16} /> Latest</button>}
        <div className="fc-compose-wrap"><div className="fc-compose-meta">
          {!imageMode && canvasMode && <button className="fc-reference" title="Cancel artifact revision" onClick={()=>setCanvasMode(undefined)}>Revising artifact <X size={14}/></button>}
          {!imageMode && <button onClick={() => conversation ? updateChat(conversation.id, c => ({ ...c, reasoning: c.reasoning === 'Fast' ? 'Balanced' : c.reasoning === 'Balanced' ? 'Deep' : 'Fast' })) : setSetting('reasoning', state.settings.reasoning === 'Fast' ? 'Balanced' : state.settings.reasoning === 'Balanced' ? 'Deep' : 'Fast')}>Reasoning: {conversation?.reasoning || state.settings.reasoning}</button>}
        </div>
          {reference && <button className="fc-reference" disabled={working} onClick={() => {setReference('');setReferenceEdit(false)}}>Editing image · {reference.slice(0,8)} <X size={14}/></button>}
          {dictating && <Dictation config={speechConfig} draft={draft} cancel={()=>setDictating(false)}
            fail={(error,text)=>{setDictating(false);if(text)setDraft(old=>[old.trimEnd(),text].filter(Boolean).join(' ').slice(0,32000));setNotice(error)}}
            done={(text,send)=>{
              setDictating(false)
              const combined=[draft.trimEnd(),text].filter(Boolean).join(' ').slice(0,32000)
              setDraft(combined)
              if(send && combined.trim()) void submitTurn(false,combined)
              else setNotice('Review your transcript before sending.')
              requestAnimationFrame(()=>input.current?.focus())
            }}/>}
          <div className={dictating?"fc-composer fv-composer-hidden":"fc-composer"} onDragOver={e => e.preventDefault()} onDrop={e => { e.stopPropagation(); onDrop(e) }}>{docs.cards(working)}{files.length > 0 && <div className="fc-attachments">{files.map(f => <div key={f.id} className="fc-attachment"><button onClick={() => setSelectedFile(f)}>{f.type.startsWith('image/') && f.url ? <img src={f.url} alt="" /> : <File size={17} />}<span>{f.name}<small>{human(f.size)}</small></span></button><button aria-label={`Remove ${f.name}`} onClick={() => removeDraftFile(f)}><X size={15} /></button></div>)}</div>}{skillPicker.panel}<textarea ref={input} readOnly={working || processingImages || dictating} maxLength={32000} aria-label="Message Fathom" enterKeyHint={mobileKeyboard ? 'enter' : 'send'} placeholder={imageMode ? operation === 'edit' ? 'Describe your changes…' : 'Describe an image…' : 'Where should we begin?'} rows={1} value={draft} onChange={e => { setDraft(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${Math.min(e.target.scrollHeight, 220)}px` }} onPaste={onPaste} onKeyDown={(e: KeyboardEvent<HTMLTextAreaElement>) => { if (skillPicker.handleKey(e)) return; if (enterSends(e, 'enter', mobileKeyboard)) { e.preventDefault(); submitTurn() } }} /><div className="fc-compose-bottom"><div><input ref={picker} type="file" multiple hidden onChange={(e: ChangeEvent<HTMLInputElement>) => { if (e.target.files) addFiles(e.target.files); e.target.value = '' }} /><input ref={photoPicker} type="file" accept="image/*" multiple hidden onChange={(e: ChangeEvent<HTMLInputElement>) => { if (e.target.files) addFiles(e.target.files); e.target.value = '' }} /><input ref={cameraPicker} type="file" accept="image/*" capture="environment" hidden onChange={(e: ChangeEvent<HTMLInputElement>) => { if (e.target.files) addFiles(e.target.files); e.target.value = '' }} /><input ref={videoPicker} type="file" accept="video/*" capture="environment" hidden onChange={(e: ChangeEvent<HTMLInputElement>) => { if (e.target.files) addFiles(e.target.files); e.target.value = '' }} /><button title="Add to chat" aria-label="Add to chat" onClick={() => setModal('attach')}><Paperclip size={18} /></button><button disabled={working || dictating} title="Dictate message" aria-label="Dictate message" onClick={startDictation}><Mic size={18}/></button>{!!files.length && !editing && !working && <button data-fv-entry disabled={dictating} title="Start voice mode" aria-label="Start voice mode" onClick={openVoice}><VoiceIcon /></button>}</div><div>{editing && <button onClick={() => { setEditing(null); setDraft(''); setFiles([]) }}>Cancel edit</button>}{<div className="fc-model-anchor" ref={modelAnchor}><button className="fc-model-picker" aria-label="Choose model" aria-expanded={modelOpen} onClick={() => { setModelQuery(''); setModelOpen(v => !v) }}><Sparkles size={14} /> <span>{activeOption?.name || (activeModel ? 'Unavailable model' : 'Choose model')}</span> <ChevronDown size={13} /></button> {modelOpen && <ModelCatalogDropdown models={catalogModels} query={modelQuery} setQuery={setModelQuery} activeModel={activeModel} favorites={favoriteModels} busy={engine.busy} working={working||processingImages} hasImages={hasInputImages} allowImages imageEnabled={state.settings.imageGeneration!==false} onSelect={m => { selectModel(m); setModelOpen(false); modelAnchor.current?.querySelector('button')?.focus() }} onFavorite={(model,enabled) => void engine.run({ action:'favorite', model, enabled })} onConnect={() => go('/app/settings/providers')} />}</div>}{working ? <button className="fc-send" title="Stop response" onClick={stop}><Square size={16} fill="currentColor" /></button> : !docs.drafts.length && !imageMode && !editing && !draft.trim() && !files.length ? <button data-fv-entry className="fc-send" disabled={dictating} title="Start voice mode" aria-label="Start voice mode" onClick={openVoice}><VoiceIcon /></button> : <button className="fc-send" title={editing ? 'Save edit and branch' : 'Send'} disabled={dictating || processingImages || (!draft.trim() && !hasInputImages)} onClick={() => submitTurn()}><ArrowUp size={18} /></button>}</div></div></div><p className="fc-footnote">{!account.user ? 'Sign in to chat.' : processingImages ? 'Preparing images…' : imageMode ? state.settings.imageGeneration===false ? 'Image generation is disabled in Tools & resources.' : !selectedImage ? 'Choose an image model from the model dropdown.' : activeOption?.providerId==='fathom_image_pilot' ? 'Private pilot · Prompt sent to Cloudflare · Free daily allowance · Generation only.' : 'Send a prompt to create, or attach one image to edit. Provider charges may apply.' : privateSkills ? 'Selected skill instructions go only to your chat model. Web is off for this context.' : privateFiles ? 'File excerpts go to your selected model. Web is off for private files.' : hasInputImages ? imageCompatibility === 'no' ? 'Selected model is text-only. Choose a vision-capable model.' : imageCompatibility === 'unknown' ? 'Image support is unverified for this model.' : 'Images are sent to the selected model.' : activeOption?.legacy ? 'Personal groups are retired; select an individual model in your provider.' : activeModel && !activeOption ? 'Saved model unavailable; choose a model before sending.' : activeOption?.providerId === 'clod' ? 'CLōD allowance and pricing depend on your team/key. Use a $0 sandbox key for no-spend testing.' : 'Chats sync to your account.'} Shift+Enter for a new line.</p>{engine.error && <p role="alert" className="fc-notice">{engine.error}</p>}{notice && <p role="status" className="fc-notice">{notice}<button aria-label="Dismiss notice" onClick={() => setNotice('')}><X size={13} /></button></p>}</div></div>}
        {route === '/app/history' && <Section title="Conversation history" subtitle="Search, pin and organize your conversations."><div className="fc-filter"><input aria-label="Search history" placeholder="Search titles and messages" value={query} onChange={e => setQuery(e.target.value)} /><button onClick={() => setQuery('')}>Clear</button></div><div className="fc-list">{state.conversations.filter(c => !c.temporary && (c.title + c.messages.map(m => m.text).join(' ')).toLowerCase().includes(query.toLowerCase())).sort((a,b) => b.updated - a.updated).map(c => <div className="fc-row" key={c.id}><button onClick={() => go(`/app/chat/${c.id}`)}><strong>{c.title}</strong><small>{date(c.updated)} · {c.messages.length} messages · {c.archived ? 'Archived' : c.pinned ? 'Pinned' : 'Recent'}</small></button><button title={c.pinned ? 'Unpin' : 'Pin'} onClick={() => updateChat(c.id, x => ({ ...x, pinned: !x.pinned }))}><Pin size={16} /></button><button title={c.archived ? 'Restore' : 'Archive'} onClick={() => updateChat(c.id, x => ({ ...x, archived: !x.archived }))}><Archive size={16} /></button><button title="Delete" onClick={() => confirm(`Delete “${c.title}”?`, () => removeChat(c.id))}><Trash2 size={16} /></button></div>)}{!historyApi.loading && !state.conversations.length && <Empty title="No conversations yet" text="Begin a chat to see it here." action={() => newChat()} />}</div></Section>}
        {route === '/app/projects' && <Section title="Projects" subtitle={account.user ? "Your conversations, files and instructions across devices." : "Keep related work on this device."}><button className="fc-button" onClick={() => setModal('project')}><Plus size={16} /> Create project</button><div className="fc-grid">{state.projects.map(p => <button className="fc-tile" key={p.id} onClick={() => go(`/app/projects/${p.id}`)}><Folder size={22} /><strong>{p.archived?'Archived · ':p.pinned?'Pinned · ':''}{p.name}</strong><span>{p.description || 'A space for focused work'}</span><small>{state.conversations.filter(c => c.projectId === p.id).length} conversations</small></button>)}</div>{!state.projects.length && <Empty title="A place for the whole idea" text="Create your first project to collect its conversations and material." action={() => setModal('project')} />}</Section>}
        {account.user && project && <ProjectPanel key={project.id+String(project.archived)} project={project} api={projects} chats={state.conversations} start={()=>newChat(project.id)} go={go} preview={docs.select} confirm={confirm} move={id=>updateChat(id,c=>({...c,projectId:project.id}))}/>}
        {!account.user && project && <Section title={project.name} subtitle={project.description || 'Project workspace · local to this device'}><div className="fc-inline-actions"><button className="fc-button" onClick={() => newChat(project.id)}><Plus size={16} /> New project chat</button><button onClick={() => { const name = prompt('Project name', project.name)?.trim(); if (name) update(s => ({ ...s, projects: s.projects.map(p => p.id === project.id ? { ...p, name } : p) })) }}>Rename</button><button onClick={() => confirm(`Delete “${project.name}” and unlink its conversations?`, () => { update(s => ({ ...s, projects: s.projects.filter(p => p.id !== project.id), conversations: s.conversations.map(c => c.projectId === project.id ? { ...c, projectId: undefined } : c) })); go('/app/projects') })}>Delete project</button></div><div className="fc-settings-group"><h2>Instructions</h2><p>Project instructions are saved on this device. Project instructions are unavailable in text chat.</p><textarea aria-label="Project instructions" value={project.instructions} onChange={e => update(s => ({ ...s, projects: s.projects.map(p => p.id === project.id ? { ...p, instructions: e.target.value } : p) }))} placeholder="How should a future assistant approach this project?" /><label className="fc-setting-line">Project memory <input type="checkbox" checked={project.memory} onChange={e => update(s => ({ ...s, projects: s.projects.map(p => p.id === project.id ? { ...p, memory: e.target.checked } : p) }))} /> <small>UI preference only; no memory service is connected.</small></label></div><div className="fc-settings-group"><h2>Files</h2><input aria-label="Add project files" type="file" multiple onChange={e => { const additions = Array.from(e.target.files || []).filter(f => f.size <= 25 * 1024 * 1024).map(f => ({ id: id(), name: f.name, type: f.type, size: f.size, url: URL.createObjectURL(f), status: 'ready' as const })); update(s => ({ ...s, projects: s.projects.map(p => p.id === project.id ? { ...p, files: [...p.files, ...additions] } : p) })) }} />{project.files.map(f => <div className="fc-row" key={f.id}><button onClick={() => setSelectedFile(f)}>{f.name} · {human(f.size)}</button><button aria-label={`Remove ${f.name}`} onClick={() => update(s => ({ ...s, projects: s.projects.map(p => p.id === project.id ? { ...p, files: p.files.filter(x => x.id !== f.id) } : p) }))}><X size={16} /></button></div>)}</div><div className="fc-settings-group"><h2>Conversations</h2>{state.conversations.filter(c => c.projectId === project.id).map(c => <button className="fc-row" key={c.id} onClick={() => go(`/app/chat/${c.id}`)}>{c.title} <small>{date(c.updated)}</small></button>)}{!state.conversations.some(c => c.projectId === project.id) && <p>No project conversations yet.</p>}</div></Section>}
        {route === '/app/explore/images' && <ImagesPage chats={state.conversations} startChat={startImageTemplate} openChat={id => go(`/app/chat/${id}`)} />}
        {route === '/app/explore/skills' && <SkillsPage key={scope} remote={skills} confirmDelete={(name,action)=>confirm('Delete “'+name+'”? This removes the skill from your account.',action)}/> }
        {route === '/app/explore/memory' && <MemoryPage key={scope} state={state} confirmClear={action => confirm('Clear all memories saved to your account?', action)} save={(content, editingId) => update(s => ({ ...s, memories: editingId ? s.memories.map(m => m.id === editingId ? { ...m, content } : m) : [{ id: id(), content, created: Date.now() }, ...s.memories] }))} remove={memoryId => update(s => ({ ...s, memories: s.memories.filter(m => m.id !== memoryId) }))} clear={() => confirm('Clear all saved memories on this device?', () => update(s => ({ ...s, memories: [] })))} settings={() => go('/app/settings/personalization')} />}
        {route === '/app/library' && <section className="fc-library"><header className="fc-library-header"><div><span className="fc-overline">YOUR WORKSPACE</span><h1>Library</h1><p>Everything you save, create and upload, in one place.</p></div><div className="fc-library-mark"><BookOpen size={30} strokeWidth={1.3}/></div></header><div className="fc-library-summary"><div><Sparkles size={19}/><span>Saved artifacts<strong>{state.artifacts.filter(a=>a.saved).length+canvas.items.length}</strong></span></div><div><FileText size={19}/><span>Uploaded files<strong>{allFiles.length}</strong></span></div></div><div className="fc-library-toolbar"><div className="fc-library-tabs">{[['all','All items'],['artifact','Artifacts'],['file','Files']].map(([value,label])=><button key={value} aria-pressed={libraryFilter===value} onClick={()=>setLibraryFilter(value)}>{label}</button>)}</div><div className="fc-library-controls">{libraryFilter==='artifact'&&account.user&&<select className="fc-canvas-project" aria-label="Filter artifacts by project" value={artifactProject} onChange={e=>setArtifactProject(e.target.value)}><option value="">All projects</option><option value="personal">Personal</option>{state.projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>}<label><Search size={16}/><input aria-label="Search library" placeholder="Search library" value={libraryQuery} onChange={e=>setLibraryQuery(e.target.value)}/></label><div className="fc-library-view"><button aria-label="Grid view" aria-pressed={libraryView==='grid'} onClick={()=>setLibraryView('grid')}>▦</button><button aria-label="List view" aria-pressed={libraryView==='list'} onClick={()=>setLibraryView('list')}>☰</button></div></div></div><div className={'fc-library-items '+libraryView}>{libraryItems.map(item=>canvas.card(item,true,state.projects.find(p=>p.id===item.projectId)?.name))}{state.artifacts.filter(a=>a.saved && (libraryFilter!=='artifact'||!artifactProject||artifactProject==='personal') && libraryFilter!=='file' && a.title.toLowerCase().includes(libraryQuery.toLowerCase())).map(a=><article className="fc-library-card" key={a.id}><button className={'fc-library-cover kind-'+a.kind} onClick={()=>openArtifact(a)} aria-label={'Open '+a.title}><span>{a.kind}</span><div>{a.kind==='code'||a.kind==='html'?<FileText size={34} strokeWidth={1.2}/>:a.kind==='chart'||a.kind==='data'||a.kind==='table'?<Brain size={34} strokeWidth={1.2}/>:<BookOpen size={34} strokeWidth={1.2}/>}</div><small>{a.content.slice(0,110)}</small></button><div className="fc-library-info"><button onClick={()=>openArtifact(a)}><strong>{a.title}</strong><small>{a.kind} · Version {a.version}</small></button><button className="fc-library-remove" title="Remove from library" aria-label={'Remove '+a.title} onClick={()=>confirm('Remove this artifact from your library?',()=>update(s=>({...s,artifacts:s.artifacts.map(x=>x.id===a.id?{...x,saved:false}:x)})))}><Trash2 size={16}/></button></div></article>)}{allFiles.filter(f=>libraryFilter!=='artifact' && f.name.toLowerCase().includes(libraryQuery.toLowerCase())).map(f=><article className="fc-library-card" key={f.key}><button className="fc-library-cover kind-file" onClick={()=>openLibraryFile(f)}>{f.type.startsWith('image/')&&f.url?<img src={f.url} alt=""/>:<File size={36} strokeWidth={1.2}/>}<span>{f.name.split('.').pop()?.toUpperCase()||'FILE'}</span></button><div className="fc-library-info"><button onClick={()=>openLibraryFile(f)}><strong>{f.name}</strong><small>{human(f.size)} · {f.kind==='project'?'Project file':f.kind==='document'?'Chat document':f.status==='missing'?'Reattach to open':account.user?'Chat attachment':'On this device'}<br/>{f.ownerName}{f.archived?' · Restore to delete':''}</small></button><button className="fc-library-remove" aria-label={'Delete '+f.name+' from '+f.ownerName} title={f.archived?'Restore the project before deleting its files':'Delete file'} disabled={!!f.archived||libraryBusy||projects.busy||working||historyApi.loading} onClick={()=>removeLibraryFile(f)}><Trash2 size={16}/></button></div></article>)}</div>{!libraryItems.length&&!state.artifacts.some(a=>a.saved&&(libraryFilter!=='artifact'||!artifactProject||artifactProject==='personal')&&libraryFilter!=='file'&&a.title.toLowerCase().includes(libraryQuery.toLowerCase()))&&!allFiles.some(f=>libraryFilter!=='artifact'&&f.name.toLowerCase().includes(libraryQuery.toLowerCase()))&&<Empty title={libraryQuery?'No matching items':'Nothing here yet'} text={libraryQuery?'Try a different search.':'Files and saved artifacts from your chats will appear here.'}/>}<p className="fc-library-local">{account.user ? 'Chat and project files sync to your account. Local notes stay on this device.' : 'Stored on this device.'}</p></section>}
        {isSettings && <SettingsLayout route={route} go={go} save={account.user && account.client && settingsSection && ['profile','personalization','voice'].includes(settingsSection.id) ? <><button className="fc-button" disabled={savingAccount || savingWeb} onClick={saveSettings}>{savingAccount ? 'Saving…' : 'Save account settings'}</button>{accountNotice && <p role="status">{accountNotice}</p>}<small>Save to sync these preferences across your devices.</small></> : undefined}>
          {settingsSection?.id === 'profile' && <ProfileSettings name={state.settings.name} theme={state.settings.appearance} onName={v=>setSetting('name',v)} onTheme={setAppearance} retryTheme={themeSyncFailed && state.pendingAppearance ? () => setThemeRetry(count => count + 1) : undefined} saving={savingAccount||savingWeb} clearDrafts={clearDrafts}/>}
          {settingsSection?.id === 'providers' && <ApiKeysUsageSettings engine={engine} />}
          {settingsSection?.id === 'personalization' && <div className="fc-settings-group"><h2>Personalization</h2><p>Save account settings to synchronize custom instructions across devices. Saved instructions are included in new requests.</p><textarea aria-label="Custom instructions" value={state.settings.instructions} onChange={e => setSetting('instructions', e.target.value)} placeholder="What should Fathom know about your preferences?" /><div className="fc-inline-actions"><button className="fc-button" onClick={() => go('/app/explore/memory')}>Manage memory</button></div></div>}
          {settingsSection?.id === 'web' && <ResourceSettings settings={state.settings} busy={savingWeb || savingAccount} notice={webNotice} changeWeb={(key,enabled)=>void changeWebSetting(key,enabled)} changeResource={(key,enabled)=>void changeResourceSetting(key,enabled)}/>}
          {settingsSection?.id === 'voice' && <div className="fc-settings-group"><h2>Voice & audio</h2><SpeechSettings models={catalogModels} settings={voiceSettings} ariesAvailable={ariesAvailable} client={account.client} change={values=>{setAccountNotice('');update(s=>({...s,settings:{...s.settings,...values}}))}}/><Setting label="Volume"><input type="range" min="0" max="100" value={state.settings.volume} onChange={e => setSetting('volume', Number(e.target.value))} /></Setting></div>}

          {settingsSection?.id === 'privacy' && <div className="fc-settings-group"><h2>Privacy & local data</h2><p>Signed-in chats and projects sync to your account. Account settings sync only when saved. Generated images use private account storage. Local file previews last for this session. Workspace exports contain conversation text, saved artifacts, settings and file metadata, not attachment bytes or provider credentials.</p><div className="fc-inline-actions"><button className="fc-button" onClick={() => exportState(state)}><Download size={16} /> Export workspace data</button><button onClick={() => confirm('Clear local Fathom Chat data for this workspace on this browser?', () => { clearDrafts(); try { localStorage.removeItem(scope) } catch { /* device storage unavailable */ }; setState({ ...initialState(), conversations: account.user ? stateRef.current.conversations : [], settings: { ...defaults, ...(account.user ? { name: account.user.name, ...(account.preferences ?? {}) } : {}) } }); go('/app') })}>Clear local data</button></div></div>}
        </SettingsLayout>}
        {!isSettings && !['/app','/app/create-image','/app/temporary','/app/history','/app/projects','/app/library','/app/explore/images','/app/explore/memory','/app/explore/skills'].includes(route) && !historyApi.loading && !conversation && !project && !newProjectId && <Section title="This page is unavailable" subtitle="The item might have been deleted on this device."><button className="fc-button" onClick={() => go('/app')}>Go to chat</button></Section>}
      </main></div>
    {canvas.current && <Canvas key={canvas.current.id} api={canvas} item={canvas.current} enabled={enabled}
      canRevise={!working && canvas.current.chatId===conversationId && (canvas.current.projectId??undefined)===conversation?.projectId}
      go={()=>{const chat=canvas.current!.chatId;canvas.close();go('/app/chat/'+chat)}}
      revise={item=>{canvas.close();setCanvasMode(item);setReferenceEdit(false);setReference('');setEditing(null);input.current?.focus()}}/>}
    {!temporary && activeArtifact && <ArtifactPanel key={activeArtifact.id} artifact={activeArtifact} close={() => setArtifactId(null)} update={patch => update(s => ({ ...s, artifacts: s.artifacts.map(a => a.id === activeArtifact.id ? { ...a, ...patch } : a) }))} />}
    {docs.preview}
    {selectedFile && <FileView file={selectedFile} onClose={() => setSelectedFile(null)} onEdit={() => { if (!selectedFile) return; if (route !== '/app' && !conversation) go('/app'); setFiles([selectedFile]); setEditing(null); setReferenceEdit(true); setReference(''); if (!selectedImage?.operations.edit) setModelOpen(true); setDraft(''); setSelectedFile(null); setTimeout(() => input.current?.focus(), 10) }} />}
    {voice && <VoiceMode nativeRecognition={!!account.user && !state.settings.recognition} models={models} transport={account.user ? transport : undefined} close={endVoice}
      context={{ conversationId, messages: conversation?.messages || [], model: activeModel || '', attachments: files }}
      selectModel={selectModel} favorites={favoriteModels} reducedMotion={matchMedia('(prefers-reduced-motion: reduce)').matches}
      outputVolume={state.settings.volume} online={online} addFiles={addFiles} removeFile={removeDraftFile} />}
    {modal && <Dialog title={{ models: 'Choose a model', tools: 'Capabilities & permissions', share: 'Share conversation', project: 'New project', confirm: 'Confirm action', palette: 'Go somewhere', search: 'Search conversations', attach: 'Add to chat', outline: 'Conversation outline', 'project-picker': 'Add to project', 'chat-files': 'Uploaded files', 'find-chat': 'Find in chat', rename: 'Rename conversation' }[modal]} close={() => setModal(null)} variant={modal === 'attach' ? 'attach' : undefined}>{(modal === 'rename' || modal === 'share' || modal === 'project-picker') && !targetChat && <p role="status">This conversation is no longer available. Close this dialog to continue.</p>}{modal === 'rename' && targetChat && <div className="fc-menu-results"><label>Conversation title<input data-dialog-initial-focus maxLength={90} value={renameDraft} onChange={e => setRenameDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && renameDraft.trim()) { updateChat(targetChat.id, c => ({ ...c, title: renameDraft.trim() })); setModal(null) } }} /></label><button className="fc-button" disabled={!renameDraft.trim()} onClick={() => { updateChat(targetChat.id, c => ({ ...c, title: renameDraft.trim() })); setModal(null) }}>Save name</button></div>}
      {modal === 'outline' && conversation && <div className="fc-menu-results">{conversation.messages.filter(m => m.role === 'user').map((m, i) => <button className="fc-option" key={m.id} onClick={() => jumpToMessage(m.id)}><span><small>{String(i + 1).padStart(2, '0')} · YOU</small><strong>{m.text.slice(0, 100) || m.attachments?.[0]?.name || 'Attachment'}</strong></span></button>)}{!conversation.messages.some(m => m.role === 'user') && <p>No messages yet.</p>}</div>}
      {modal === 'project-picker' && targetChat && <div className="fc-menu-results">{projects.status}<p>Move this conversation to a project. Previous project files stay behind.</p><button className="fc-option" onClick={() => { updateChat(targetChat.id, c => ({ ...c, projectId: undefined })); setModal(null) }}>None {targetChat.projectId ? '' : '✓'}</button>{state.projects.filter(p=>!p.archived).map(p => <button className="fc-option" key={p.id} onClick={() => { updateChat(targetChat.id, c => ({ ...c, projectId: p.id })); setModal(null) }}>{p.name} {targetChat.projectId === p.id ? '✓' : ''}</button>)}<label>Create a project<input aria-label="New project name" maxLength={80} value={projectName} onChange={e => setProjectName(e.target.value)} placeholder="Project name" /></label><button className="fc-button" disabled={projects.busy || !projectName.trim()} onClick={createProjectForChat}>Create and add</button></div>}
      {modal === 'chat-files' && conversation && <div className="fc-menu-results">{conversation.messages.flatMap(m => m.attachments || []).map(f => <button className="fc-option" key={f.id} onClick={() => { setModal(null); setSelectedFile(f) }}><span><strong>{f.name}</strong><small>{human(f.size)} · {f.status === 'missing' ? 'Reattach to open' : 'Local session'}</small></span><File size={16} /></button>)}{conversation.messages.flatMap(m=>m.documents || []).map(d=><button key={d.id} className="fc-option" onClick={()=>{setModal(null);docs.select(d)}}>{d.name}<small>{human(d.bytes)} · Private</small></button>)}{!conversation.messages.some(m => m.attachments?.length || m.documents?.length) && <p>No files have been attached to this conversation.</p>}</div>}
      {modal === 'find-chat' && conversation && <div className="fc-menu-results"><input data-dialog-initial-focus aria-label="Find in chat" placeholder="Search this conversation" value={query} onChange={e => setQuery(e.target.value)} />{query.trim() && conversation.messages.filter(m => m.text.toLowerCase().includes(query.trim().toLowerCase())).map(m => <button className="fc-option" key={m.id} onClick={() => jumpToMessage(m.id)}><span><small>{m.role === 'user' ? 'YOU' : account.user ? 'FATHOM' : 'LOCAL DEMO'} · {date(m.at)}</small><strong>{m.text.slice(0, 120)}</strong></span></button>)}{query.trim() && !conversation.messages.some(m => m.text.toLowerCase().includes(query.trim().toLowerCase())) && <p>No matches in this conversation.</p>}</div>}
      {modal === 'attach' && <div className="fc-attach-sheet"><div className="fc-attach-grid"><button onClick={() => chooseAttachment(cameraPicker)}><Camera size={22} /><span>Camera</span></button><button onClick={() => chooseAttachment(photoPicker)}><ImageIcon size={22} /><span>Photos</span></button><button onClick={() => chooseAttachment(picker)}><File size={22} /><span>Files</span></button></div><button className="fc-attach-row" onClick={() => chooseAttachment(videoPicker)}><Video size={20} /><span>Record video</span></button>{state.projects.length > 0 && <div className="fc-attach-project"><label htmlFor="fc-attach-project">Add to project</label><select id="fc-attach-project" value={conversation?.projectId || newProjectId || ''} onChange={e => { const project = e.target.value; if (conversation) updateChat(conversation.id, c => ({ ...c, projectId: project || undefined })); else navigate(project ? `/app/new/${project}` : '/app'); setModal(null) }}><option value="">None</option>{state.projects.filter(p=>!p.archived).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>} {!state.projects.length && <button className="fc-attach-row" onClick={() => setModal('project')}><Folder size={20} /><span>Add to project <small>Create your first project</small></span></button>}<p>Attach up to six documents per chat (4 MiB each) or three images per turn. PDF, DOCX, TXT, Markdown, CSV, XLSX, JSON and source code are supported.</p></div>}{modal === 'share' && targetChat && <><p>This conversation is private. A copied workspace link can only be opened while signed in to your own account. Public sharing is not available yet.</p><div className="fc-share-summary"><strong>{targetChat.title}</strong><small>{targetChat.messages.length} messages · Private</small></div><button className="fc-button" disabled title="Public sharing requires a connected backend"><Link2 size={16}/> Create public link</button><small>Public sharing is not connected yet.</small></>}{modal === 'project' && <>{projects.status}<label>Name<input data-dialog-initial-focus value={projectDraft.name} maxLength={80} onChange={e => setProjectDraft({ ...projectDraft, name: e.target.value })} /></label><label>Description<input maxLength={500} value={projectDraft.description} onChange={e => setProjectDraft({ ...projectDraft, description: e.target.value })} /></label><button className="fc-button" disabled={projects.busy || !projectDraft.name.trim()} onClick={createProject}>Create project</button></>}{modal === 'confirm' && <><p>{notice}</p><div className="fc-inline-actions"><button onClick={() => setModal(null)}>Cancel</button><button className="fc-button" onClick={() => { confirmAction?.(); setModal(null); setNotice('') }}>Confirm</button></div></>}{(modal === 'palette' || modal === 'search') && <><input data-dialog-initial-focus aria-label="Search messages or choose an action" placeholder="Search messages or choose an action" value={query} onChange={e => setQuery(e.target.value)} />{modal === 'palette' && [['New conversation', '/app'], ['Temporary chat', '/app/temporary'], ['Projects', '/app/projects'], ['Library', '/app/library'], ['History', '/app/history'], ['Settings', '/app/settings']].filter(([name]) => name.toLowerCase().includes(query.toLowerCase())).map(([name, url]) => <button className="fc-option" key={url} onClick={() => { if (url === '/app') newChat(); else go(url); setModal(null) }}>{name}</button>)}{state.conversations.filter(c => (c.title + c.messages.map(m => m.text).join(' ')).toLowerCase().includes(query.toLowerCase())).slice(0, 15).map(c => <button className="fc-option" key={c.id} onClick={() => go(`/app/chat/${c.id}`)}>{c.title}<small>{date(c.updated)}</small></button>)}</>}</Dialog>}
  </div>
}
function VoiceIcon() { return <AudioLines size={20} strokeWidth={2.3} aria-hidden="true" /> }
function Section({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) { return <section className="fc-section"><span className="fc-overline">FATHOM / WORKSPACE</span><h1>{title}</h1><p className="fc-section-subtitle">{subtitle}</p>{children}</section> }
function Empty({ title, text, action }: { title: string; text: string; action?: () => void }) { return <div className="fc-empty"><Sparkles size={24} /><h2>{title}</h2><p>{text}</p>{action && <button className="fc-button" onClick={action}>Get started</button>}</div> }
function Setting({ label, children }: { label: string; children: ReactNode }) { return <label className="fc-setting-line"><span>{label}</span>{children}</label> }
