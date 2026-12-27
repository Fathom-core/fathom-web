// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import * as account from './account'
import { ProviderSettings, useProviders } from './Providers'
import ModelCatalogDropdown from './ModelCatalogDropdown'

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

it('shows a platform model as the default for an account that has no personal provider key', async () => {
  const client = { token: async () => ({ data: { token: 'session' } }) }
  vi.spyOn(account, 'useAccount').mockReturnValue({
    user: { id: 'tester', name: 'Tester', email: 'qa@example.test' },
    client: client as unknown as ReturnType<typeof account.useAccount>['client'], preferences: null,
  })
  const model = { id: 'fathom-platform/kitani', ref: 'shared-ref', name: 'Kitani AI',
    capabilities: ['Input: text','Output: text','No tools','No image generation'], context: '16384 context tokens',
    group: {members:['first','second','third']}, platform: { sharedMinute:10,sharedDaily:190 } }
  const catalog = { connections: [], platformModels:[{provider:'kitani',model}], defaultModel: '', favoriteModels: [] }
  const request = vi.fn(async (_path: string, _options: RequestInit) => Response.json(catalog))
  vi.stubGlobal('fetch', request)
  const selected = vi.fn()
  function Picker() {
    const engine = useProviders()
    return <ModelCatalogDropdown models={engine.catalogModels} query="" setQuery={vi.fn()}
      activeModel={engine.defaultModel} favorites={[]} busy={engine.busy} working={false}
      hasImages={false} onSelect={selected} onFavorite={vi.fn()} onConnect={vi.fn()} />
  }
  render(<Picker />)
  const option = await screen.findByRole('button',{name:/Kitani AI, Kitani/})
  await waitFor(() => expect(option.getAttribute('aria-pressed')).toBe('true'))
  expect(option.textContent).toContain('Fathom free')
  expect(option.textContent).toContain('No individual daily cap')
  expect(option.textContent).toContain('190/day and 10/min shared across Fathom users')
  expect(option.textContent).toContain('3 shared models')
  fireEvent.click(option)
  expect(selected).toHaveBeenCalledWith(model.ref)
})

it('keeps a retired personal default with no selectable alias or automatic provider switch', async () => {
  const client = { token: async () => ({ data: { token: 'session' } }) }
  vi.spyOn(account,'useAccount').mockReturnValue({
    user:{id:'tester',name:'Tester',email:'qa@example.test'},
    client:client as unknown as ReturnType<typeof account.useAccount>['client'], preferences:null,
  })
  const legacy = {id:'fathom-group/kitani',ref:'retired-ref',name:'Kitani AI (retired personal group)',
    capabilities:['No inference access'],context:'',legacy:true}
  const individual = {id:'qwen/indiv',ref:'personal-ref',name:'Individual Qwen',capabilities:['Output: text'],context:''}
  const builtin = {id:'fathom-platform/kitani',ref:'shared-ref',name:'Kitani AI',group:{members:['qwen']},
    platform:{sharedDaily:190,sharedMinute:10},capabilities:['Output: text'],context:''}
  const catalog = {connections:[{provider:'kitani',id:'connection-id',mask:'masked',models:[individual]}],
    legacyModels:[{provider:'kitani',mask:'masked',model:legacy}],platformModels:[{provider:'kitani',model:builtin}],
    defaultModel:legacy.ref,favoriteModels:[]}
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json(catalog)))
  function Picker() {
    const engine = useProviders()
    return <><p data-testid="default">{engine.defaultModel}</p><ModelCatalogDropdown models={engine.catalogModels}
      query="" setQuery={vi.fn()} activeModel={engine.defaultModel} favorites={[]} busy={engine.busy}
      working={false} hasImages={false} onSelect={vi.fn()} onFavorite={vi.fn()} onConnect={vi.fn()} /></>
  }
  render(<Picker/>)
  await screen.findByRole('button',{name:/Individual Qwen, Kitani/})
  expect(screen.getByTestId('default').textContent).toBe('retired-ref')
  expect(screen.queryByRole('button',{name:/retired personal group/})).toBeNull()
  expect(screen.getByRole('button',{name:/Kitani AI, Kitani/}).getAttribute('aria-pressed')).toBe('false')
})
