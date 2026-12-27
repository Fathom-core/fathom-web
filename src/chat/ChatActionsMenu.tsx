import { useEffect, useRef, useState } from 'react'
import { Archive, BookOpen, Edit3, File, FolderPlus, List, MoreVertical, Pin, Search, Share2, Trash2 } from 'lucide-react'
import type { Conversation } from './domain'

type Action = 'pin' | 'archive' | 'restore' | 'rename' | 'clear' | 'delete'
type Modal = 'share' | 'outline' | 'project-picker' | 'chat-files' | 'find-chat'

export default function ChatActionsMenu({ conversation, onAction, onModal }: {
  conversation?: Conversation
  onAction: (action: Action) => void
  onModal: (modal: Modal) => void
}) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const focusLast = useRef(false)
  const trigger = () => root.current?.querySelector<HTMLButtonElement>('.fc-actions-trigger')
  const items = () => Array.from(root.current?.querySelectorAll<HTMLButtonElement>('[role=menuitem]') ?? [])
  useEffect(() => { setOpen(false) }, [conversation?.id])
  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false) }
    const outsideFocus = (event: FocusEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false) }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && root.current?.contains(document.activeElement)) {
        event.preventDefault(); event.stopPropagation(); setOpen(false); trigger()?.focus()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outsideFocus)
    document.addEventListener('keydown', escape, true)
    const buttons = items()
    buttons[focusLast.current ? buttons.length - 1 : 0]?.focus()
    focusLast.current = false
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outsideFocus)
      document.removeEventListener('keydown', escape, true)
    }
  }, [open])
  const run = (fn: () => void) => { setOpen(false); trigger()?.focus(); fn() }
  const item = (label: string, Icon: typeof Pin, fn: () => void, danger = false) => <button type="button" key={label} role="menuitem" tabIndex={-1} className={danger ? 'fc-actions-danger' : ''} onClick={() => run(fn)}><Icon size={17} aria-hidden="true" /><span>{label}</span></button>

  return <div className="fc-actions" ref={root}>
    <button type="button" className="fc-actions-trigger" aria-label="Conversation actions" aria-haspopup="menu" aria-expanded={open} title="Conversation actions" onClick={() => setOpen(value => !value)} onKeyDown={e => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
      e.preventDefault()
      if (!open) { focusLast.current = e.key === 'ArrowUp'; setOpen(true) }
      else { const buttons = items(); buttons[e.key === 'ArrowUp' ? buttons.length - 1 : 0]?.focus() }
    }}><MoreVertical size={20} /></button>
    {open && <div className="fc-actions-popover" role="menu" onKeyDown={e => {
      const buttons = items()
      const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
      let next = index
      if (e.key === 'ArrowDown') next = (index + 1) % buttons.length
      else if (e.key === 'ArrowUp') next = (index - 1 + buttons.length) % buttons.length
      else if (e.key === 'Home') next = 0
      else if (e.key === 'End') next = buttons.length - 1
      else if (e.key === 'Tab') { trigger()?.focus(); setOpen(false); return }
      else return
      e.preventDefault()
      buttons[next]?.focus()
    }} aria-label={conversation ? `${conversation.title} actions` : 'Workspace actions'}>
      <div className="fc-actions-heading" title={conversation?.title}>{conversation?.title || 'Conversation actions'}</div>
      {conversation ? <>
        {item('Share or export', Share2, () => onModal('share'))}
        {item(conversation.pinned ? 'Unpin' : 'Pin', Pin, () => onAction('pin'))}
        {item('Rename', Edit3, () => onAction('rename'))}
        {item('Conversation outline', List, () => onModal('outline'))}
        {item('Add to project', FolderPlus, () => onModal('project-picker'))}
        {item('Uploaded files', File, () => onModal('chat-files'))}
        {item('Find in chat', Search, () => onModal('find-chat'))}
        <div className="fc-actions-divider" role="separator" />
        {item(conversation.archived ? 'Restore' : 'Archive', Archive, () => onAction(conversation.archived ? 'restore' : 'archive'))}
        {item('Clear messages', BookOpen, () => onAction('clear'))}
        {item('Delete', Trash2, () => onAction('delete'), true)}
      </> : <p className="fc-actions-empty">Start a conversation to manage its sharing, pinning, project and archive options here.</p>}
    </div>}
  </div>
}
