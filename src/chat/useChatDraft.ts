import { useRef, useState } from 'react'
import type { SetStateAction } from 'react'

// Only unsent text is retained, per signed-in account and chat route. Never
// cache the conversation transcript or temporary-chat drafts here.
export function useChatDraft(scope: string, route: string) {
  const key = scope + ':draft:' + route
  const memory = useRef(new Map<string, string>())
  const [, refresh] = useState(0)
  const read = () => {
    if (memory.current.has(key)) return memory.current.get(key)!
    if (route === '/app/temporary') return ''
    try { return localStorage.getItem(key) || '' } catch { return '' }
  }
  const set = (action: SetStateAction<string>) => {
    const next = (typeof action === 'function' ? action(read()) : action).slice(0, 32000)
    memory.current.set(key, next)
    if (route !== '/app/temporary') {
      try { if (next) localStorage.setItem(key, next); else localStorage.removeItem(key) } catch { /* device storage unavailable */ }
    }
    refresh(v => v + 1)
  }
  return [read(), set] as const
}
