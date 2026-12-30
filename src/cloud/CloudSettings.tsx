import { useState } from 'react'
import { ArrowLeft, ArrowUpRight, Check, ChevronRight, Cloud, Code2, Database, Folder, Github, HardDrive, Monitor, Settings2, ShieldCheck, Terminal, Unplug } from 'lucide-react'
import type { GitHubConnection } from './CloudApp'
import './cloud-settings.css'

export type CloudPreferences = {
  initialPanel: 'chat' | 'code' | 'browser' | 'terminal' | 'activity'
  showFileExplorer: boolean
}
export const defaultCloudPreferences: CloudPreferences = { initialPanel: 'chat', showFileExplorer: true }
const preferenceKey = 'fathom-cloud-settings-v1'
const panels = [
  { value: 'chat', label: 'Conversation only' },
  { value: 'code', label: 'Code' },
  { value: 'browser', label: 'Browser' },
  { value: 'terminal', label: 'Terminal' },
  { value: 'activity', label: 'Activity' },
] as const

export function readCloudPreferences(): CloudPreferences {
  try {
    const stored = JSON.parse(localStorage.getItem(preferenceKey) || '{}')
    return {
      initialPanel: panels.some(panel => panel.value === stored?.initialPanel) ? stored.initialPanel : defaultCloudPreferences.initialPanel,
      showFileExplorer: typeof stored?.showFileExplorer === 'boolean' ? stored.showFileExplorer : defaultCloudPreferences.showFileExplorer,
    }
  } catch { return { ...defaultCloudPreferences } }
}

export function saveCloudPreferences(preferences: CloudPreferences) {
  try { localStorage.setItem(preferenceKey, JSON.stringify(preferences)) }
  catch { /* Settings still apply to the current browser session. */ }
}

type SettingsSection = 'workspace' | 'github' | 'runtime' | 'storage'
const sections = [
  { id: 'workspace', label: 'Workspace', description: 'Editor & startup', icon: Settings2 },
  { id: 'github', label: 'GitHub', description: 'Repository access', icon: Github },
  { id: 'runtime', label: 'Runtime & agent', description: 'Execution & models', icon: Terminal },
  { id: 'storage', label: 'Data & privacy', description: 'Local storage', icon: ShieldCheck },
] as const

export type CloudSettingsProps = {
  github: GitHubConnection
  workspaceCount: number
  workspaceFileCount: number
  onBack: () => void
  onConnectGithub: () => void
  preferences: CloudPreferences
  onPreferencesChange: (next: CloudPreferences) => void
}

function ConnectionBadge({ active = false, children }: { active?: boolean; children: string }) {
  return <span className={'cws-badge' + (active ? ' cws-badge-active' : '')}><span />{children}</span>
}

export default function CloudSettings({ github, workspaceCount, workspaceFileCount, onBack, onConnectGithub, preferences, onPreferencesChange }: CloudSettingsProps) {
  const [section, setSection] = useState<SettingsSection>('workspace')
  const selected = sections.find(entry => entry.id === section)!
  const update = (patch: Partial<CloudPreferences>) => onPreferencesChange({ ...preferences, ...patch })
  const githubLabel = github.status === 'connected' ? 'Connected' : github.status === 'loading' ? 'Connecting' : github.status === 'error' ? 'Connection error' : github.status === 'unavailable' ? 'Not available yet' : 'Not connected'
  const githubConnected = github.status === 'connected'
  return <div className="cws-page">
    <header className="cws-heading">
      <button type="button" className="cws-back" onClick={onBack}><ArrowLeft size={15} /> Workspaces</button>
      <div className="cws-heading-row">
        <div><h1>Cloud settings</h1><p>Manage your workspace experience, connections and execution environment.</p></div>
        <ConnectionBadge>Local preview</ConnectionBadge>
      </div>
    </header>
    <div className="cws-layout">
      <nav className="cws-nav" aria-label="Cloud settings categories">
        {sections.map(({ id, label, description, icon: Icon }) => <button type="button" key={id} onClick={() => setSection(id)} className={section === id ? 'cws-selected' : ''} aria-label={label} aria-current={section === id ? 'page' : undefined}><Icon size={19} /><span><strong>{label}</strong><small>{description}</small></span><ChevronRight size={15} className="cws-nav-chevron" /></button>)}
      </nav>
      <div className="cws-content" aria-label={selected.label + ' settings'}>
        {section === 'workspace' && <>
          <header className="cws-section-heading"><h2>Workspace preferences</h2><p>Choose how projects open on this device. Changes apply automatically when you open your next workspace.</p></header>
          <section className="cws-group" aria-label="Workspace layout">
            <div className="cws-group-header"><Monitor size={18} /><div><h3>Layout & startup</h3><p>Set up your workspace the way you like to work.</p></div></div>
            <div className="cws-row"><label htmlFor="cloud-start-panel"><strong id="cws-start-panel-label">Default workspace panel</strong><small id="cws-start-panel-description">Choose the tab that opens alongside the conversation.</small></label><select id="cloud-start-panel" aria-labelledby="cws-start-panel-label" aria-describedby="cws-start-panel-description" value={preferences.initialPanel} onChange={e => update({ initialPanel: e.target.value as CloudPreferences['initialPanel'] })}>{panels.map(panel => <option value={panel.value} key={panel.value}>{panel.label}</option>)}</select></div>
            <div className="cws-row"><label htmlFor="cloud-file-explorer"><strong id="cws-file-explorer-label">Show file explorer</strong><small id="cws-file-explorer-description">Open the file tree by default when viewing Code.</small></label><input id="cloud-file-explorer" aria-labelledby="cws-file-explorer-label" aria-describedby="cws-file-explorer-description" className="cws-switch" type="checkbox" role="switch" checked={preferences.showFileExplorer} onChange={e => update({ showFileExplorer: e.target.checked })} /></div>
            <div className="cws-row cws-footer-row"><span className="cws-muted"><Check size={14} /> Preferences apply automatically</span><button type="button" className="cws-secondary" disabled={preferences.initialPanel === defaultCloudPreferences.initialPanel && preferences.showFileExplorer === defaultCloudPreferences.showFileExplorer} onClick={() => onPreferencesChange({ ...defaultCloudPreferences })}>Reset preferences</button></div>
          </section>
          <section className="cws-group" aria-label="Workspace shortcuts">
            <div className="cws-group-header"><Code2 size={18} /><div><h3>Workspace shortcuts</h3><p>Quick access to common editor actions.</p></div></div>
            <div className="cws-row"><div><strong>Save active file</strong><small>Save changes to this browser and refresh the local preview.</small></div><div className="cws-keys"><kbd>Ctrl / ⌘</kbd><span>+</span><kbd>S</kbd></div></div>
            <div className="cws-row"><div><strong>Send task</strong><small>On desktop, Enter sends; Shift + Enter adds a new line.</small></div><div className="cws-keys"><kbd>Enter</kbd></div></div>
          </section>
        </>}
        {section === 'github' && <>
          <header className="cws-section-heading"><h2>GitHub connection</h2><p>Manage the repository account used for importing projects into Fathom Cloud.</p></header>
          <section className="cws-group" aria-label="GitHub account">
            <div className="cws-group-header cws-group-status"><Github size={22} /><div><h3>GitHub</h3><p>{githubConnected && github.login ? github.login : 'Repository connection'}</p></div><ConnectionBadge active={githubConnected}>{githubLabel}</ConnectionBadge></div>
            <div className="cws-row"><div><strong>Authorized repositories</strong><small>{githubConnected ? 'Repositories available to select from your linked account.' : 'Connect GitHub to see the repositories authorized for Fathom.'}</small></div><span className="cws-value">{githubConnected ? github.repositories.length : 'Unavailable'}</span></div>
            {github.error && <p role="alert" className="cws-alert">{github.error}</p>}
            <div className="cws-row"><div><strong>{githubConnected ? 'Repository access' : 'Connect a GitHub account'}</strong><small>{githubConnected ? 'Review the repositories available to Fathom.' : 'Open the repository setup to see available connection options.'}</small></div><button type="button" className="cws-secondary" onClick={onConnectGithub}>{githubConnected ? 'Browse repositories' : 'GitHub setup'} <ChevronRight size={15} /></button></div>
            {githubConnected && github.refresh && <div className="cws-row"><div><strong>Refresh repository list</strong><small>Load the latest authorized repositories.</small></div><button type="button" className="cws-secondary" onClick={github.refresh}>Refresh</button></div>}
          </section>
          <aside className="cws-information"><ShieldCheck size={19} /><div><h3>Repository permissions</h3><p>Live imports, Git commits, pushes and pull requests require the cloud backend. A repository selection alone does not copy files or modify GitHub.</p></div></aside>
        </>}
        {section === 'runtime' && <>
          <header className="cws-section-heading"><h2>Runtime & agent</h2><p>Review the execution services available to your Cloud workspaces.</p></header>
          <section className="cws-group" aria-label="Execution environment">
            <div className="cws-group-header cws-group-status"><Cloud size={21} /><div><h3>Execution environment</h3><p>Local tools and remote infrastructure</p></div><ConnectionBadge>Not connected</ConnectionBadge></div>
            <div className="cws-row"><div><strong>Runtime</strong><small>Isolated cloud container and command execution.</small></div><span className="cws-muted"><Unplug size={15} /> Not connected</span></div>
            <div className="cws-row"><div><strong>Browser preview</strong><small>Render saved HTML and CSS from the current local workspace.</small></div><ConnectionBadge active>Available locally</ConnectionBadge></div>
            <div className="cws-row"><div><strong>Agent execution</strong><small>Autonomous file changes, testing and debugging.</small></div><span className="cws-muted"><Unplug size={15} /> Not connected</span></div>
            <div className="cws-row"><div><strong>Deployments</strong><small>Hosted application previews and deployment history.</small></div><span className="cws-muted">Not connected</span></div>
          </section>
          <section className="cws-group" aria-label="AI models">
            <div className="cws-group-header"><Terminal size={19} /><div><h3>AI models & providers</h3><p>Cloud shares your Fathom account's model selection.</p></div></div>
            <div className="cws-row"><div><strong>Manage API keys and usage</strong><small>Connect providers and configure your default model in account settings.</small></div><a className="cws-secondary" href="/app/settings/providers">Account settings <ArrowUpRight size={14}/></a></div>
          </section>
        </>}
        {section === 'storage' && <>
          <header className="cws-section-heading"><h2>Data & privacy</h2><p>Understand where the workspace's files and conversation are saved.</p></header>
          <section className="cws-group" aria-label="Local storage">
            <div className="cws-group-header cws-group-status"><HardDrive size={20} /><div><h3>Browser storage</h3><p>Data saved on your current device.</p></div><ConnectionBadge active>On this device</ConnectionBadge></div>
            <div className="cws-metrics"><div><Folder size={18}/><strong>{workspaceCount}</strong><span>Workspaces</span></div><div><Database size={18}/><strong>{workspaceFileCount}</strong><span>Workspace files</span></div></div>
            <div className="cws-row"><div><strong>Workspace files & conversation</strong><small>Saved locally in this browser. Not synced across devices.</small></div><span className="cws-value">Local</span></div>
            <div className="cws-row"><div><strong>Conversation attachments</strong><small>File contents are available during the original browser session.</small></div><span className="cws-value">Session only</span></div>
            <div className="cws-row"><div><strong>Cloud storage sync</strong><small>Remote storage is not connected to the workspace preview.</small></div><span className="cws-muted">Not connected</span></div>
          </section>
          <aside className="cws-information"><ShieldCheck size={19} /><div><h3>Keep a copy of important files</h3><p>Clearing browser data may remove local workspaces, messages and preferences. You can remove an individual workspace from its workspace menu; this does not delete a GitHub repository.</p></div></aside>
        </>}
      </div>
    </div>
  </div>
}
