// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react'
import {afterEach,expect,it,vi} from 'vitest'
import {fixtureClient} from './account-fixture'
import * as account from './account'
import {ApiKeysUsageSettings,useProviders} from './Providers'
afterEach(()=>{cleanup();vi.restoreAllMocks();vi.unstubAllGlobals()})
it('displays masked keys and measured usage, persists general-key preference, preserves own model options',async()=>{
  const client=fixtureClient('tester')
  vi.spyOn(account,'useAccount').mockReturnValue({user:{id:'tester',name:'Tester',email:'qa@example.test'},client:client as unknown as ReturnType<typeof account.useAccount>['client'],preferences:null})
  let catalog={sharedKeysEnabled:true,connections:[{id:'key1',provider:'groq',mask:'••••1234',checkedAt:new Date().toISOString(),models:[{id:'sample',ref:'ref1',name:'Sample model',capabilities:['Output: text'],context:''}]}],defaultModel:'',favoriteModels:[]}
  const request=vi.fn(async(path:string,options:RequestInit)=>{
    if(path.endsWith('/usage'))return Response.json({connections:[{id:'key1',chatRequests:'12',imageRequests:'0',speechRequests:'3',tokenReports:'2',reportedTokens:'1234'}]})
    if(options.method==='POST'){
      const command=JSON.parse(String(options.body))
      if(command.action==='shared-keys')catalog={...catalog,sharedKeysEnabled:command.enabled}
      if(command.action==='default')catalog={...catalog,defaultModel:command.model}
    }
    return Response.json(catalog)
  })
  vi.stubGlobal('fetch',request)
  function Page(){return <ApiKeysUsageSettings engine={useProviders()}/>}
  render(<Page/>)
  expect(await screen.findByText(/Groq · ••••1234/)).toBeTruthy()
  expect(await screen.findByText('1,234')).toBeTruthy()
  expect(screen.getByText('12')).toBeTruthy()
  const shared=screen.getByRole('checkbox',{name:/Use Fathom’s free general keys/}) as HTMLInputElement
  expect(shared.checked).toBe(true)
  fireEvent.click(shared)
  await waitFor(()=>expect(shared.checked).toBe(false))
  expect(catalog.sharedKeysEnabled).toBe(false)
  expect(screen.getByRole('option',{name:/Sample model/})).toBeTruthy()
  fireEvent.click(shared)
  await waitFor(()=>expect(shared.checked).toBe(true))
  expect(catalog.sharedKeysEnabled).toBe(true)
  expect(request.mock.calls.some(([path,opts])=>path==='/api/providers'&&opts.body&&JSON.parse(String(opts.body)).action==='shared-keys')).toBe(true)
})
