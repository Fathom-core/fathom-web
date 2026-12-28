import { useId, useLayoutEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { X } from 'lucide-react'

export default function WorkspaceDialog({ title, close, children, variant }: {
  title: string; close: () => void; children: ReactNode; variant?: 'attach'
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const opener = useRef(document.activeElement instanceof HTMLElement ? document.activeElement : null)
  useLayoutEffect(() => {
    const element = ref.current
    element?.showModal()
    return () => {
      if (element?.open) element.close()
      const active = document.activeElement
      // Route navigation may have deliberately focused a new visible control.
      if (active && active !== document.body && active !== opener.current && !element?.contains(active)) return
      const previous = opener.current
      if (previous?.isConnected && !previous.closest('[inert],[hidden]')) previous.focus()
      else {
        const main = document.getElementById('fc-main')
        if (main && !main.closest('[inert],[hidden]')) main.focus()
      }
    }
  }, [])
  useLayoutEffect(() => {
    // Native modal opening otherwise favors the close button before the input.
    // On a menu-to-dialog transition the title changes without remounting.
    const element = ref.current
    const target = element?.querySelector<HTMLElement>('[data-dialog-initial-focus]') ??
      element?.querySelector<HTMLElement>('button[aria-label="Close dialog"]')
    target?.focus()
  }, [title])

  return <dialog className={variant === 'attach' ? 'fc-modal fc-attach-dialog' : 'fc-modal'} ref={ref}
    aria-labelledby={heading} onCancel={event => { event.preventDefault(); close() }}
    onClick={event => { if (event.target === event.currentTarget) close() }}>
    <header><div><small>FATHOM</small><h2 id={heading}>{title}</h2></div>
      <button type="button" aria-label="Close dialog" onClick={close}><X size={19}/></button>
    </header><div className="fc-modal-body">{children}</div>
  </dialog>
}
