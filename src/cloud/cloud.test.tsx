// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import CloudApp from './CloudApp'

beforeEach(() => { localStorage.clear(); history.replaceState({}, '', '/cloud') })
afterEach(() => { cleanup(); vi.restoreAllMocks() })

it('creates a local workspace and saves a file for the isolated preview', () => {
  render(<CloudApp />)
  fireEvent.click(screen.getByRole('button', { name: /create workspace/i }))
  fireEvent.change(screen.getByPlaceholderText('My next idea'), { target: { value: 'Orbit notes' } })
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /create workspace/i }))
  expect(screen.getByText('Orbit notes', { selector: '.cw-crumb strong' })).toBeTruthy()
  const editor = screen.getByRole('textbox', { name: /edit index.html/i })
  fireEvent.change(editor, { target: { value: '<h1>Edited</h1>' } })
  expect(screen.getByRole('button', { name: 'Save file' }).hasAttribute('disabled')).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: 'Save file' }))
  const saved = JSON.parse(localStorage.getItem('fathom-cloud-preview-v1') || '[]')
  expect(saved[0].savedFiles['index.html']).toBe('<h1>Edited</h1>')
  expect(screen.getByTitle('Local site preview').getAttribute('srcdoc')).toContain('Edited')
})

it('never presents terminal text or a repository URL as executed or connected', () => {
  render(<CloudApp />)
  fireEvent.click(screen.getByRole('button', { name: /create workspace/i }))
  fireEvent.click(screen.getByRole('button', { name: /connect a repository/i }))
  fireEvent.change(screen.getByPlaceholderText('My next idea'), { target: { value: 'Repo preview' } })
  fireEvent.change(screen.getByPlaceholderText('https://github.com/owner/repo'), { target: { value: 'https://github.com/acme/site' } })
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /create workspace/i }))
  fireEvent.click(screen.getByRole('button', { name: /terminal/i }))
  fireEvent.change(screen.getByRole('textbox', { name: /terminal command preview/i }), { target: { value: 'npm test' } })
  fireEvent.submit(screen.getByRole('textbox', { name: /terminal command preview/i }).closest('form')!)
  expect(screen.getByText(/no command was run/i)).toBeTruthy()
  expect(screen.getByText(/not connected/i)).toBeTruthy()
})
