// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import * as accountModule from './account'
import AuthPage from './AuthPage'
import ChatActionsMenu from './ChatActionsMenu'
import CodeBlock from './CodeBlock'
import { WebPermissions } from './WebTools'
import type { Conversation } from './domain'

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('frontend interaction regressions', () => {
  it('does not permit web search for private files, even with a retained enabled state', () => {
    const toggle = vi.fn()
    const props = { available: true, model: 'Test model', support: 'yes' as const, enabled: true, busy: false, toggle, unavailable: [] }
    const { rerender } = render(<WebPermissions {...props} privateFiles />)
    const box = screen.getByRole('checkbox', { name: 'Web search and reading' }) as HTMLInputElement
    expect(box.checked).toBe(false)
    expect(box.disabled).toBe(true)
    fireEvent.click(box)
    expect(toggle).not.toHaveBeenCalled()
    rerender(<WebPermissions {...props} />)
    expect(box.checked).toBe(true)
    expect(box.disabled).toBe(false)
    fireEvent.click(box)
    expect(toggle).toHaveBeenCalledWith(false)
  })

  it('navigates conversation actions with the keyboard and restores focus on Escape', () => {
    const conversation: Conversation = { id: 'c', title: 'Test', updated: 0, messages: [], model: '', reasoning: 'Fast', tools: [] }
    const onAction = vi.fn()
    render(<><ChatActionsMenu conversation={conversation} onAction={onAction} onModal={vi.fn()} /><button>Outside</button></>)
    const trigger = screen.getByRole('button', { name: 'Conversation actions' })
    trigger.focus()
    fireEvent.keyDown(trigger, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Share or export' }))
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' })
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Delete' }))
    fireEvent.keyDown(document.activeElement!, { key: 'Home' })
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Share or export' }))
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Pin' }))
    fireEvent.keyDown(document.activeElement!, { key: 'End' })
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Delete' }))
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(trigger)
    fireEvent.keyDown(trigger, { key: 'ArrowUp' })
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Delete' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Pin' }))
    expect(onAction).toHaveBeenCalledWith('pin')
    expect(document.activeElement).toBe(trigger)
    fireEvent.click(trigger)
    fireEvent.focusIn(screen.getByRole('button', { name: 'Outside' }))
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('copies exact multiline code and reports clipboard failure without an unhandled rejection', async () => {
    const copy = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('denied'))
    const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: copy } })
    try {
      render(<CodeBlock><code className="language-javascript">{['let a = 1;\n', 'console.log(a);\n']}</code></CodeBlock>)
      fireEvent.click(screen.getByRole('button', { name: 'Copy code' }))
      await screen.findByRole('button', { name: 'Copied' })
      expect(copy).toHaveBeenCalledWith('let a = 1;\nconsole.log(a);')
      fireEvent.click(screen.getByRole('button', { name: 'Copied' }))
      await screen.findByRole('button', { name: 'Copy failed — retry' })
      expect(screen.getByRole('status').textContent).toContain('Clipboard unavailable')
    } finally {
      if (original) Object.defineProperty(navigator, 'clipboard', original)
      else Reflect.deleteProperty(navigator, 'clipboard')
    }
  })

  it('guards duplicate password-reset requests and uses new-password autofill for reset', async () => {
    let resolveRequest!: (value: object) => void
    const requestPasswordReset = vi.fn(() => new Promise<object>(resolve => { resolveRequest = resolve }))
    const client = { emailOtp: { requestPasswordReset } }
    vi.spyOn(accountModule, 'useAccount').mockReturnValue({
      client: client as unknown as ReturnType<typeof accountModule.useAccount>['client'], user: null, preferences: null,
    })
    const { container } = render(<AuthPage mode="login" />)
    fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }))
    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'test@example.test' } })
    const form = container.querySelector('form')!
    fireEvent.submit(form)
    fireEvent.submit(form)
    expect(requestPasswordReset).toHaveBeenCalledTimes(1)
    expect((screen.getByLabelText('Email address') as HTMLInputElement).readOnly).toBe(true)
    resolveRequest({})
    await waitFor(() => expect(screen.getByRole('button', { name: 'Reset password' })).toBeTruthy())
    expect(container.querySelector('input[type=password]')?.getAttribute('autocomplete')).toBe('new-password')
  })
})
