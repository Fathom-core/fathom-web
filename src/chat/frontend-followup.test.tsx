// @vitest-environment jsdom
import {fixtureClient} from './account-fixture'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import * as account from './account'
import { ProviderSettings, useProviders } from './Providers'
import MessageCopy, { copyToClipboard } from './MessageCopy'

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

it('shows clear copy feedback for a whole message and handles denied or unavailable clipboard', async () => {
  const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
  const write = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('denied'))
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: write } })
  try {
    render(<MessageCopy text={'Reply\nwith exact text'} />)
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
    await screen.findByRole('button', { name: 'Message copied' })
    expect(write).toHaveBeenCalledWith('Reply\nwith exact text')
    fireEvent.click(screen.getByRole('button', { name: 'Message copied' }))
    await screen.findByRole('button', { name: 'Copy failed — retry' })
    expect(screen.getByRole('status').textContent).toContain('Select the message manually')
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined })
    await expect(copyToClipboard('private fixture')).rejects.toThrow('Clipboard unavailable')
  } finally {
    if (original) Object.defineProperty(navigator, 'clipboard', original)
    else Reflect.deleteProperty(navigator, 'clipboard')
  }
})

it('keeps failed provider credentials cleared and gives a correct retry instruction', async () => {
  const client = fixtureClient('fixture')
  vi.spyOn(account,'useAccount').mockReturnValue({
    user: { id: 'fixture', name: 'Tester', email: 'qa@example.test' },
    client: client as unknown as ReturnType<typeof account.useAccount>['client'], preferences: null,
  })
  const fixtureKey = 'test-fixture-key-not-valid'
  const catalog = { connections: [], defaultModel: '', favoriteModels: [] }
  const fetcher = vi.fn(async (_path: string, options: RequestInit) =>
    options.method === 'POST'
      ? Response.json({ error: 'Provider did not accept this key.' }, { status: 422 })
      : Response.json(catalog))
  vi.stubGlobal('fetch', fetcher)
  function Settings() { return <ProviderSettings engine={useProviders()} /> }
  render(<Settings />)
  const input = screen.getByLabelText('API key') as HTMLInputElement
  await waitFor(() => expect(input.disabled).toBe(false))
  fireEvent.change(input,{ target: { value: fixtureKey } })
  fireEvent.change(screen.getByLabelText('Choose the provider for this key'), { target: { value: 'agentrouter' } })
  fireEvent.click(screen.getByRole('button', { name: 'Connect provider' }))
  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toContain('Provider did not accept this key.')
  expect(alert.textContent).toContain('Your key was cleared for security. Paste it again')
  expect(input.value).toBe('')
  expect(document.body.textContent).not.toContain(fixtureKey)
  fireEvent.click(screen.getByRole('button', { name: 'Reload connections' }))
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  expect(fetcher.mock.calls.filter(([,opts]) => opts.method === 'POST')).toHaveLength(1)
})
