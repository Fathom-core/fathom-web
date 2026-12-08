import { useEffect, useRef, useState } from 'react'
import { Archive, BookOpen, Edit3, File, FolderPlus, History, List, MoreVertical, Pin, Plus, Search, Settings2, Share2, Sparkles, Trash2 } from 'lucide-react'
import type { Conversation } from './domain'

type Action = 'pin' | 'archive' | 'restore' | 'rename' | 'clear' | 'delete'
type Modal = 'share' | 'outline' | 'project-picker' | 'chat-files' | 'find-chat' | 'tools' | 'search'

export default function ChatActionsMenu({ conversation, onAction, onModal, onGo, onNewChat }: {
  conversation?: Conversation
  onAction: (action: Action) => void
  onModal: (modal: Modal) => void
  onGo: (route: string) => void
  onNewChat: () => void
}) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => { setOpen(false) }, [conversation?.id])
  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false) }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); setOpen(false); root.current?.querySelector<HTMLButtonElement>('.fc-actions-trigger')?.focus() } }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape, true)
    root.current?.querySelector<HTMLButtonElement>('[role=menuitem]')?.focus()
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape, true) }
  }, [open])
  const run = (fn: () => void) => { setOpen(false); fn() }
  const item = (label: string, Icon: typeof Pin, fn: () => void, danger = false) => <button key={label} role="menuitem" className={danger ? 'fc-actions-danger' : ''} onClick={() => run(fn)}><Icon size={17} aria-hidden="true" /><span>{label}</span></button>

  return <div className="fc-actions" ref={root}>
    <button className="fc-actions-trigger" aria-label="Conversation actions" aria-haspopup="menu" aria-expanded={open} title="Conversation actions" onClick={() => setOpen(value => !value)}><MoreVertical size={20} /></button>
    {open && <div className="fc-actions-popover" role="menu" aria-label={conversation ? `${conversation.title} actions` : 'Workspace actions'}>
      <div className="fc-actions-heading" title={conversation?.title}>{conversation?.title || 'Your workspace'}</div>
      {conversation ? <>
        {item('Share or export', Share2, () => onModal('share'))}
        {item(conversation.pinned ? 'Unpin' : 'Pin', Pin, () => onAction('pin'))}
        {item('Rename', Edit3, () => onAction('rename'))}
        {item('Conversation outline', List, () => onModal('outline'))}
        {item('Add to project', FolderPlus, () => onModal('project-picker'))}
        {item('Tools', Sparkles, () => onModal('tools'))}
        {item('Uploaded files', File, () => onModal('chat-files'))}
        {item('Find in chat', Search, () => onModal('find-chat'))}
        <div className="fc-actions-divider" role="separator" />
        {item(conversation.archived ? 'Restore' : 'Archive', Archive, () => onAction(conversation.archived ? 'restore' : 'archive'))}
        {item('Clear messages', BookOpen, () => onAction('clear'))}
        {item('Delete', Trash2, () => onAction('delete'), true)}
      </> : <>
        {item('New conversation', Plus, onNewChat)}
        {item('Search conversations', Search, () => onModal('search'))}
        {item('History', History, () => onGo('/app/history'))}
        {item('Projects', FolderPlus, () => onGo('/app/projects'))}
        {item('Library', BookOpen, () => onGo('/app/library'))}
        {item('Settings', Settings2, () => onGo('/app/settings'))}
      </>}
    </div>}
  </div>
}
