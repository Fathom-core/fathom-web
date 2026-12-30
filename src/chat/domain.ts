import type { ResourceKey } from '../../shared/tool-permissions.mjs'
export type Attachment = { id: string; name: string; type: string; size: number; url?: string; status?: 'ready' | 'missing' }
export type Citation = { title: string; url: string }
export type WebStep = { name: 'web_search' | 'read_page'; target: string; status: 'running' | 'done' | 'empty' | 'failed' | 'stopped' }
export type ChatDocument = {id:string; name:string; bytes:number}
export type DocumentSource = {id:string; name:string; label:string; index:number; deleted?:boolean}
export type Message = { artifactRequest?:true|{id:string;version:number}; artifactBytes?:number; savingArtifact?:boolean; artifactVersion?:number; skillRef?: {id: string; version: string}; memoryRefs?: { id: string; version: string }[]; documents?: ChatDocument[]; documentSources?: DocumentSource[]; partialDocuments?:boolean; savingImage?: boolean; imageOperation?: 'generate' | 'edit'; imageId?: string; activity?: WebStep[]; error?: string; truncated?: boolean; model?: string; resolvedModel?: string; id: string; role: 'user' | 'assistant'; text: string; at: number; attachments?: Attachment[]; citations?: Citation[]; state?: 'streaming' | 'stopped' | 'error'; feedback?: 'up' | 'down'; branch?: number; artifactId?: string }
export type Conversation = { revision?: string; id: string; title: string; messages: Message[]; updated: number; pinned?: boolean; archived?: boolean; projectId?: string; model: string; reasoning: 'Fast' | 'Balanced' | 'Deep'; tools: string[]; temporary?: boolean }
export type Project = { revision?:string; archived?:boolean; pinned?:boolean; id: string; name: string; description: string; instructions: string; memory: boolean; files: Attachment[] }
export type Artifact = { id: string; title: string; kind: 'markdown' | 'code' | 'html' | 'data' | 'table' | 'chart' | 'diagram'; content: string; version: number; saved: boolean; revisions?: { version: number; content: string; at: number }[] }
export type MemoryEntry = { id: string; content: string; created: number }
export type GeneratedImage = { id: string; prompt: string; url: string; created: number }
export type Preferences = { appearance: 'dark' | 'light' | 'system'; reducedMotion: boolean; sendKey: 'enter' | 'ctrl'; defaultModel: string; reasoning: Conversation['reasoning']; instructions: string; name: string; recognition?: string; synthesis?: string; voice: string; volume: number; notifications: boolean; webSearch?: boolean; webRead?: boolean; favoriteModels: string[] } & Partial<Record<ResourceKey, boolean>>
export type State = { version: 1; conversations: Conversation[]; projects: Project[]; artifacts: Artifact[]; memories: MemoryEntry[]; generatedImages: GeneratedImage[]; settings: Preferences; pendingAppearance?: Preferences['appearance'] }
export const capabilities = [
  ['Deep research', 'Plan and review a longer investigation.'],
  ['Data analysis', 'Explore uploaded tables and documents.'],
  ['Code execution', 'Run code in a future isolated environment.'], ['Extended planning', 'Structure a multi-step task.'],
  ['Agent tasks', 'Delegate work with scoped permissions.'], ['Scheduled tasks', 'Run tasks at a chosen time.'],
  ['Connected apps / MCP', 'Choose external connections with explicit access.'],
] as const
export const id = () => crypto.randomUUID()
export const defaults: Preferences = { appearance: 'dark', reducedMotion: false, sendKey: 'enter', defaultModel: '', reasoning: 'Balanced', instructions: '', name: '', voice: 'Browser default', volume: 75, notifications: false, webSearch: true, webRead: true, favoriteModels: [] }
export const initialState = (): State => ({ version: 1, conversations: [], projects: [], memories: [], generatedImages: [], artifacts: [
], settings: defaults })

const KEY = 'fathom-chat-v1'
export function loadState(scope = KEY): State {
  try {
    const raw = localStorage.getItem(scope)
    if (!raw) return initialState()
    const parsed = JSON.parse(raw) as State
    if (parsed.version !== 1 || !Array.isArray(parsed.conversations) || !Array.isArray(parsed.projects) || !Array.isArray(parsed.artifacts)) return initialState()
    return { ...parsed, artifacts: parsed.artifacts.filter(a=>a && typeof a.id==='string' && !a.id.startsWith('sample-')), memories: Array.isArray(parsed.memories) ? parsed.memories.filter(m => typeof m.content === 'string') : [], generatedImages: Array.isArray(parsed.generatedImages) ? parsed.generatedImages : [], settings: { ...defaults, ...parsed.settings }, projects: parsed.projects.map(p => ({ ...p, files: (p.files || []).map(a => ({ ...a, url: undefined, status: 'missing' })) })), conversations: parsed.conversations.map(c => ({ ...c, messages: c.messages.map(m => ({ ...m, state: m.state === 'streaming' ? 'stopped' : m.state, attachments: m.attachments?.map(a => ({ ...a, url: undefined, status: 'missing' })) })) })) }
  } catch { return initialState() }
}
export function saveState(state: State, scope = KEY) {
  try { localStorage.setItem(scope, JSON.stringify({ ...state, projects: state.projects.map(p => ({ ...p, files: p.files.map(a => ({ ...a, url: undefined })) })), conversations: state.conversations.filter(c => !c.temporary).map(c => ({ ...c, messages: c.messages.map(m => ({ ...m, attachments: m.attachments?.map(a => ({ ...a, url: undefined })) })) })) })) }
  catch { /* Storage disabled or quota exhausted: in-memory state remains usable. */ }
}
export function exportState(state: State) {
  const blob = new Blob([JSON.stringify({ ...state, conversations: state.conversations.filter(c => !c.temporary) }, (_key, value) => _key === 'url' ? undefined : value, 2)], { type: 'application/json' })
  download(blob, 'fathom-local-data.json')
}
export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a'); link.href = url; link.download = name; link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
