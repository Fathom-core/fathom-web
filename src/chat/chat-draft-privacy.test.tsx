// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ChatApp from './ChatApp'
import { useChatDraft } from './useChatDraft'

beforeEach(() => {
  localStorage.clear()
  history.replaceState(null, '', '/app')
  vi.stubGlobal('crypto', { randomUUID: () => 'fixture' })
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  Element.prototype.scrollTo = vi.fn()
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', '') }
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open') }
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

it('clears all route drafts for the selected scope and ignores a rejected request captured before clearing', () => {
  const scope = 'fathom-chat-v1:account:fixture'
  const { result, rerender } = renderHook(({ route }) => useChatDraft(scope, route), { initialProps: { route: '/app' } })
  act(() => result.current[1]('Original draft'))
  const rejectedRequestSetter = result.current[1]
  rerender({ route: '/app/chat/other' })
  act(() => result.current[1]('Other draft'))
  localStorage.setItem('fathom-chat-v1:account:other:draft:/app', 'Other account draft')
  localStorage.setItem(scope + ':draft:/app/chat/not-mounted', 'Saved draft')
  localStorage.setItem('another-application', 'Unrelated data')
  act(() => result.current[2]())
  expect(result.current[0]).toBe('')
  act(() => rejectedRequestSetter('Draft restored by old rejected request'))
  rerender({ route: '/app' })
  expect(result.current[0]).toBe('')
  expect(localStorage.getItem(scope + ':draft:/app')).toBeNull()
  expect(localStorage.getItem(scope + ':draft:/app/chat/other')).toBeNull()
  expect(localStorage.getItem(scope + ':draft:/app/chat/not-mounted')).toBeNull()
  expect(localStorage.getItem('fathom-chat-v1:account:other:draft:/app')).toBe('Other account draft')
  expect(localStorage.getItem('another-application')).toBe('Unrelated data')
  act(() => result.current[1]('New draft'))
  expect(result.current[0]).toBe('New draft')
})

it('does not restore temporary chat drafts after leaving the route', () => {
  const { result, rerender } = renderHook(({ route }) => useChatDraft('fathom-chat-v1', route), { initialProps: { route: '/app/temporary' } })
  act(() => result.current[1]('Temporary text'))
  expect(result.current[0]).toBe('Temporary text')
  expect(localStorage.getItem('fathom-chat-v1:draft:/app/temporary')).toBeNull()
  rerender({ route: '/app' })
  rerender({ route: '/app/temporary' })
  expect(result.current[0]).toBe('')
})

it('Settings Clear local data removes mounted and saved drafts only after confirmation', () => {
  localStorage.setItem('fathom-chat-v1:account:other:draft:/app', 'Preserve other account')
  localStorage.setItem('fathom-chat-v1:draft:/app/chat/old', 'Stored older draft')
  render(<ChatApp />)
  fireEvent.change(screen.getByRole('textbox', { name: 'Message Fathom' }), { target: { value: 'Clear me' } })
  fireEvent.click(screen.getByRole('button', { name: 'Open profile and settings' }))
  fireEvent.click(screen.getByRole('link',{name:/Privacy & data/}))
  fireEvent.click(screen.getByRole('button', { name: 'Clear local data' }))
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(localStorage.getItem('fathom-chat-v1:draft:/app')).toBe('Clear me')
  fireEvent.click(screen.getByRole('button', { name: 'Clear local data' }))
  fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
  expect((screen.getByRole('textbox', { name: 'Message Fathom' }) as HTMLTextAreaElement).value).toBe('')
  expect(localStorage.getItem('fathom-chat-v1:draft:/app')).toBeNull()
  expect(localStorage.getItem('fathom-chat-v1:draft:/app/chat/old')).toBeNull()
  expect(localStorage.getItem('fathom-chat-v1:account:other:draft:/app')).toBe('Preserve other account')
})
