import { useEffect, useRef, useState } from 'react'
import type { SetStateAction } from 'react'

// Only unsent text is retained, per signed-in account and chat route. Never
// persist the conversation transcript or temporary-chat drafts here.
export function useChatDraft(scope: string, route: string) {
  const prefix = scope + ':draft:'
  const key = prefix + route
  const memory = useRef(new Map<string, string>())
  const epoch = useRef(0)
  const generation = epoch.current
  const [, refresh] = useState(0)
  // A temporary draft is available only while that route is open, never
  // restored after navigating away.
  useEffect(() => {
    if (route === '/app/temporary') return () => { memory.current.delete(key) }
  }, [route, key])
  const read = () => {
    if (memory.current.has(key)) return memory.current.get(key)!
    if (route === '/app/temporary') return ''
    try { return localStorage.getItem(key) || '' } catch { return '' }
  }
  const set = (action: SetStateAction<string>) => {
    // A request rejected after an explicit local-data clear must not
    // resurrect its captured draft.
    if (generation !== epoch.current) return
    const next = (typeof action === 'function' ? action(read()) : action).slice(0, 32000)
    memory.current.set(key, next)
    if (route !== '/app/temporary') {
      try { if (next) localStorage.setItem(key, next); else localStorage.removeItem(key) } catch { /* device storage unavailable */ }
    }
    refresh(v => v + 1)
  }
  const clear = () => {
    epoch.current++
    for (const draftKey of memory.current.keys()) {
      if (draftKey.startsWith(prefix)) memory.current.delete(draftKey)
    }
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const draftKey = localStorage.key(i)
        if (draftKey?.startsWith(prefix)) localStorage.removeItem(draftKey)
      }
    } catch { /* device storage unavailable */ }
    refresh(v => v + 1)
  }
  return [read(), set, clear] as const
}
