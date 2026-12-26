export type Attachment = { id: string; name: string; type: string; size: number; url?: string; status?: 'ready' | 'missing' }
export type Citation = { title: string; url: string }
export type Message = { id: string; role: 'user' | 'assistant'; text: string; at: number; attachments?: Attachment[]; citations?: Citation[]; state?: 'streaming' | 'stopped' | 'error'; feedback?: 'up' | 'down'; branch?: number; artifactId?: string }
export type Conversation = { id: string; title: string; messages: Message[]; updated: number; pinned?: boolean; archived?: boolean; projectId?: string; model: string; reasoning: 'Fast' | 'Balanced' | 'Deep'; tools: string[]; temporary?: boolean }
export type Project = { id: string; name: string; description: string; instructions: string; memory: boolean; files: Attachment[] }
export type Artifact = { id: string; title: string; kind: 'markdown' | 'code' | 'html' | 'data' | 'table' | 'chart' | 'diagram'; content: string; version: number; saved: boolean; revisions?: { version: number; content: string; at: number }[] }
export type MemoryEntry = { id: string; content: string; created: number }
export type GeneratedImage = { id: string; prompt: string; url: string; created: number }
export type Preferences = { appearance: 'dark' | 'light' | 'system'; reducedMotion: boolean; sendKey: 'enter' | 'ctrl'; defaultModel: string; reasoning: Conversation['reasoning']; instructions: string; name: string; voice: string; volume: number; notifications: boolean; favoriteModels: string[] }
export type State = { version: 1; conversations: Conversation[]; projects: Project[]; artifacts: Artifact[]; memories: MemoryEntry[]; generatedImages: GeneratedImage[]; settings: Preferences }
export const models = [
  { id: 'fathom-preview', name: 'Fathom Preview', provider: 'Fathom', category: 'Featured', capabilities: ['Vision', 'Tools', 'Reasoning'], context: 'Demo', available: true },
  { id: 'open-model', name: 'Open model concept', provider: 'Local / BYO', category: 'Open models', capabilities: ['Vision', 'Reasoning'], context: 'Not connected', available: false },
  { id: 'custom-endpoint', name: 'Custom endpoint', provider: 'Your provider', category: 'Custom', capabilities: ['Tools'], context: 'Not connected', available: false },
] as const
export const capabilities = [
  ['Web search', 'Find current sources after a search service is connected.'], ['Deep research', 'Plan and review a longer investigation.'],
  ['Image generation', 'Create or edit images when a media service is connected.'], ['Data analysis', 'Explore uploaded tables and documents.'],
  ['Code execution', 'Run code in a future isolated environment.'], ['Extended planning', 'Structure a multi-step task.'],
  ['Agent tasks', 'Delegate work with scoped permissions.'], ['Scheduled tasks', 'Run tasks at a chosen time.'],
  ['Connected apps / MCP', 'Choose external connections with explicit access.'],
] as const
export const id = () => crypto.randomUUID()
export const defaults: Preferences = { appearance: 'dark', reducedMotion: false, sendKey: 'enter', defaultModel: 'fathom-preview', reasoning: 'Balanced', instructions: '', name: '', voice: 'Browser default', volume: 75, notifications: false, favoriteModels: [] }
export const initialState = (): State => ({ version: 1, conversations: [], projects: [], memories: [], generatedImages: [], artifacts: [
  { id: 'sample-plan', title: 'A beginning, in three steps', kind: 'markdown', content: '# An idea worth exploring\n\n1. Write down the question.\n2. Gather what you already know.\n3. Make the next small experiment.\n\n*Local example artifact · no model generated this.*', version: 1, saved: true },
  { id: 'sample-data', title: 'Sample data', kind: 'data', content: '{\n  "product": "Fathom",\n  "mode": "local demo",\n  "connected": false\n}', version: 1, saved: true },
  { id: 'sample-html', title: 'Sample canvas', kind: 'html', content: '<main style="font: 20px sans-serif; padding: 50px; background: #17111e; color: #eeeaf4; min-height: 100vh"><h1>Make room for thought.</h1><p>An isolated example preview.</p></main>', version: 1, saved: true },
  { id: 'sample-code', title: 'Small function', kind: 'code', content: 'export function greet(name: string) {\n  return `Hello, ${name}!`\n}', version: 1, saved: true },
  { id: 'sample-table', title: 'Example comparison', kind: 'table', content: 'Capability,Demo status\nConversation,Local mock\nSearch,Requires service\nVoice,Microphone preview', version: 1, saved: true },
  { id: 'sample-chart', title: 'Example activity chart', kind: 'chart', content: '35,56,42,72,64,90,78', version: 1, saved: true },
  { id: 'sample-diagram', title: 'Example workflow', kind: 'diagram', content: 'Idea → Conversation → Project → Artifact', version: 1, saved: true },
], settings: defaults })

const KEY = 'fathom-chat-v1'
export function loadState(scope = KEY): State {
  try {
    const raw = localStorage.getItem(scope)
    if (!raw) return initialState()
    const parsed = JSON.parse(raw) as State
    if (parsed.version !== 1 || !Array.isArray(parsed.conversations) || !Array.isArray(parsed.projects) || !Array.isArray(parsed.artifacts)) return initialState()
    return { ...parsed, memories: Array.isArray(parsed.memories) ? parsed.memories.filter(m => typeof m.content === 'string') : [], generatedImages: Array.isArray(parsed.generatedImages) ? parsed.generatedImages : [], settings: { ...defaults, ...parsed.settings }, projects: parsed.projects.map(p => ({ ...p, files: (p.files || []).map(a => ({ ...a, url: undefined, status: 'missing' })) })), conversations: parsed.conversations.map(c => ({ ...c, messages: c.messages.map(m => ({ ...m, state: m.state === 'streaming' ? 'stopped' : m.state, attachments: m.attachments?.map(a => ({ ...a, url: undefined, status: 'missing' })) })) })) }
  } catch { return initialState() }
}
export function saveState(state: State, scope = KEY) {
  try { localStorage.setItem(scope, JSON.stringify({ ...state, projects: state.projects.map(p => ({ ...p, files: p.files.map(a => ({ ...a, url: undefined })) })), conversations: state.conversations.filter(c => !c.temporary).map(c => ({ ...c, messages: c.messages.map(m => ({ ...m, attachments: m.attachments?.map(a => ({ ...a, url: undefined })) })) })) })) }
  catch { /* Storage disabled or quota exhausted: in-memory state remains usable. */ }
}
export function exportState(state: State) {
  const blob = new Blob([JSON.stringify(state, (_key, value) => _key === 'url' ? undefined : value, 2)], { type: 'application/json' })
  download(blob, 'fathom-local-data.json')
}
export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a'); link.href = url; link.download = name; link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
