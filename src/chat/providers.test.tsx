// @vitest-environment jsdom
import {fixtureClient} from './account-fixture'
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
  const client = fixtureClient('tester')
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
  const prompt = screen.getByRole('switch', { name:'Censored prompt for new key' }) as HTMLInputElement
  expect(prompt.checked).toBe(false)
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
  expect(JSON.parse(String(options.body))).toEqual({ action: 'connect', key, provider: 'agentrouter', promptMode: 'uncensored' })
  expect(JSON.stringify([localStorage, sessionStorage])).not.toContain(key)
  fireEvent.change(input, { target: { value: 'sk-evomap-' + key } })
  expect(screen.getByText(/Detected · EvoMap/)).toBeTruthy()
  expect(request).toHaveBeenCalledTimes(2)
  expect(connect.disabled).toBe(true)
  fireEvent.change(screen.getByLabelText('Where did you create this key?'), { target: { value: 'evomap_gateway' } })
  fireEvent.click(prompt)
  fireEvent.click(connect)
  await screen.findByText('Provider connected.')
  expect(JSON.parse(String(request.mock.calls[2][1].body))).toEqual({
    action: 'connect', provider: 'evomap_gateway', key: 'sk-evomap-' + key, promptMode: 'censored',
  })
  expect(input.value).toBe('')
  expect(request).toHaveBeenCalledTimes(3)
})

it('clears a retired personal default with no selectable alias or automatic provider switch', async () => {
  const client = fixtureClient('tester')
  vi.spyOn(account,'useAccount').mockReturnValue({
    user:{id:'tester',name:'Tester',email:'qa@example.test'},
    client:client as unknown as ReturnType<typeof account.useAccount>['client'], preferences:null,
  })
  const legacy = {id:'fathom-group/kitani',ref:'retired-ref',name:'Kitani AI (retired personal group)',
    capabilities:['No inference access'],context:'',legacy:true}
  const individual = {id:'qwen/indiv',ref:'personal-ref',name:'Individual Qwen',capabilities:['Output: text'],context:''}
  const catalog = {connections:[{provider:'kitani',id:'connection-id',mask:'masked',models:[individual]}],
    legacyModels:[{provider:'kitani',mask:'masked',model:legacy}],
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
  expect(screen.getByTestId('default').textContent).toBe('')
  expect(screen.queryByRole('button',{name:/retired personal group/})).toBeNull()
  expect(screen.getByRole('button',{name:/Individual Qwen, Kitani/}).getAttribute('aria-pressed')).toBe('false')
})

it('requires explicit selection even for BYOK allowances with potentially billable overages', async () => {
  const client = fixtureClient('tester')
  vi.spyOn(account,'useAccount').mockReturnValue({
    user:{id:'tester',name:'Tester',email:'qa@example.test'},
    client:client as unknown as ReturnType<typeof account.useAccount>['client'],preferences:null,
  })
  const catalog = {connections:[{provider:'clod',id:'c',mask:'masked',models:[
    {id:'clod/paid',ref:'paid',name:'Paid model',capabilities:['Output: text'],billing:'metered'},
    {id:'clod/free',ref:'free',name:'Free model',capabilities:['Output: text'],billing:'free_allowance'},
    {id:'clod/unknown',ref:'unknown',name:'Unknown model',capabilities:['Output: text'],billing:'unknown'},
  ]}],defaultModel:'',favoriteModels:[]}
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json(catalog)))
  function Picker() {
    const engine = useProviders()
    return <><p data-testid="default">{engine.defaultModel}</p><ModelCatalogDropdown models={engine.catalogModels}
      query="" setQuery={vi.fn()} activeModel={engine.defaultModel} favorites={[]} busy={engine.busy} working={false}
      hasImages={false} onSelect={vi.fn()} onFavorite={vi.fn()} onConnect={vi.fn()}/></>
  }
  render(<Picker/>)
  await screen.findByRole('button',{name:/Free model, CLōD/})
  expect(screen.getByTestId('default').textContent).toBe('')
  expect(screen.getByText(/Free allowance · limits apply/)).toBeTruthy()
  expect(screen.getByText(/Metered · charges may apply/)).toBeTruthy()
  expect(screen.getByText(/Pricing unknown/)).toBeTruthy()
  cleanup()
  catalog.connections[0].models.splice(1,1)
  render(<Picker/>)
  await screen.findByRole('button',{name:/Paid model, CLōD/})
  expect(screen.getByTestId('default').textContent).toBe('')
})

it('shows the private Fathom image pilot independently of personal keys without auto-selecting it', async()=>{
  const client=fixtureClient('tester')
  vi.spyOn(account,'useAccount').mockReturnValue({user:{id:'tester',name:'Tester',email:'qa@example.test'},client:client as unknown as ReturnType<typeof account.useAccount>['client'],preferences:null})
  const catalog={connections:[],sharedModels:[{id:'@cf/black-forest-labs/flux-1-schnell',ref:'pilot-ref',name:'Apollo Vision',capabilities:['Input: text','Output: image'],billing:'free_allowance'}],favoriteModels:[],defaultModel:''}
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json(catalog)))
  function Picker(){
    const engine=useProviders()
    return <><p data-testid="default">{engine.defaultModel}</p><p data-testid="connections">{engine.connections.length}</p><ModelCatalogDropdown models={engine.catalogModels} query="" setQuery={vi.fn()} activeModel={engine.defaultModel} favorites={[]} busy={engine.busy} working={false} hasImages={false} allowImages onSelect={vi.fn()} onConnect={vi.fn()}/></>
  }
  render(<Picker/>)
  const image=await screen.findByRole('button',{name:/Apollo Vision, Fathom/}) as HTMLButtonElement
  expect(image.disabled).toBe(false)
  expect(screen.getByTestId('default').textContent).toBe('')
  expect(screen.getByTestId('connections').textContent).toBe('0')
})
