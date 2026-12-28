import type { KeyboardEvent } from 'react'

export function enterSends(event: KeyboardEvent<HTMLTextAreaElement>, shortcut: 'enter' | 'ctrl', mobile: boolean) {
  return !mobile && event.key === 'Enter' && !event.repeat && !event.nativeEvent.isComposing && !event.shiftKey &&
    (shortcut === 'enter' ? !event.ctrlKey && !event.metaKey : event.ctrlKey || event.metaKey)
}
export function phoneKeyboard(mobileNavigation: boolean) {
  return mobileNavigation || matchMedia('(pointer: coarse)').matches
}
