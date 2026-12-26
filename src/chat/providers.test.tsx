// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import * as account from './account'
import { ProviderSettings, useProviders } from './Providers'

function Settings() {
  return <ProviderSettings engine={useProviders()} />
}
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('requires a destination for ambiguous keys and clears the password input on submit', async () => {
  const client = { token: async () => ({ data: { token: 'session' } }) }
  vi.spyOn(account, 'useAccount').mockReturnValue({
    user: { id: 'tester', name: 'Tester', email: 'qa@example.test' },
    client: client as unknown as ReturnType<typeof account.useAccount>['client'], preferences: null,
  })
  const catalog = { connections: [], defaultModel: '', favoriteModels: [] }
  const request = vi.fn(async (_path: string, _options: RequestInit) => Response.json(catalog))
  vi.stubGlobal('fetch', request)
  render(<Settings />)
  const input = screen.getByLabelText('API key') as HTMLInputElement
  await waitFor(() => expect(input.disabled).toBe(false))
  const key = crypto.randomUUID()
  fireEvent.change(input, { target: { value: key } })
  const connect = screen.getByText('Connect provider') as HTMLButtonElement
  expect(connect.disabled).toBe(true)
  expect(request).toHaveBeenCalledTimes(1)
  fireEvent.change(screen.getByLabelText('Choose the provider for this key'), { target: { value: 'agentrouter' } })
  fireEvent.click(connect)
  expect(input.value).toBe('')
  await screen.findByText('Provider connected.')
  const [path, options] = request.mock.calls[1]
  expect(path).toBe('/api/providers')
  expect(options.redirect).toBe('error')
  expect(JSON.parse(String(options.body))).toEqual({ action: 'connect', key, provider: 'agentrouter' })
  expect(JSON.stringify([localStorage, sessionStorage])).not.toContain(key)
  fireEvent.change(input, { target: { value: 'sk-evomap-' + key } })
  expect(screen.getByText(/Detected · EvoMap/)).toBeTruthy()
  expect(request).toHaveBeenCalledTimes(2)
  expect(connect.disabled).toBe(true)
  fireEvent.change(screen.getByLabelText('Where did you create this key?'), { target: { value: 'evomap_gateway' } })
  fireEvent.click(connect)
  await screen.findByText('Provider connected.')
  expect(JSON.parse(String(request.mock.calls[2][1].body))).toEqual({
    action: 'connect', provider: 'evomap_gateway', key: 'sk-evomap-' + key,
  })
  expect(input.value).toBe('')
  expect(request).toHaveBeenCalledTimes(3)
})
