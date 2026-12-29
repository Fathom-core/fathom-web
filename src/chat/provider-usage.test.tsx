// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react'
import {afterEach,expect,it,vi} from 'vitest'
import {fixtureClient} from './account-fixture'
import * as account from './account'
import {ApiKeysUsageSettings,useProviders} from './Providers'
afterEach(()=>{cleanup();vi.restoreAllMocks();vi.unstubAllGlobals()})

function Page(){
  const engine=useProviders()
  return <><output data-testid="resolved">{engine.defaultModel}</output><ApiKeysUsageSettings engine={engine}/></>
}

function setup() {
  const client=fixtureClient('tester')
  vi.spyOn(account,'useAccount').mockReturnValue({user:{id:'tester',name:'Tester',email:'qa@example.test'},client:client as unknown as ReturnType<typeof account.useAccount>['client'],preferences:null})
  const generalModels=[{id:'apollo',name:'Apollo 1.0',enabled:true,available:true},{id:'vision',name:'Apollo Vision',enabled:true,available:false}]
  let defaultModel='ref1', status='ok'
  const request=vi.fn(async(path:string,options:RequestInit)=>{
    if(path.includes('/usage?days=')){
      if(status==='error') return new Response('',{status:503})
      const counts={chats:'12',images:'0',input:'1234',output:null,inputReports:'4',outputReports:'0'}
      return Response.json({connections:[{id:'key1',chatRequests:'12',imageRequests:'0',speechRequests:'3',tokenReports:'2',reportedTokens:'1234'}],
        activity:{days:Number(path.split('=')[1]),today:'2026-01-15',totals:counts,daily:[{day:'2026-01-15',...counts}],
          models:status==='empty'?[]:[{source:'personal',provider:'groq',model:'sample',...counts}]}})
    }
    if(options.method==='POST'){
      const command=JSON.parse(String(options.body))
      if(command.action==='general-model')generalModels.find(m=>m.id===command.id)!.enabled=command.enabled
      if(command.action==='default')defaultModel=command.model
    }
    return Response.json({generalModels,sharedModels:generalModels[0].enabled?[{provider:'fathom_apollo',id:'dolphin',name:'Apollo 1.0',ref:'text',capabilities:['Output: text']}]:[],
      connections:[{id:'key1',provider:'groq',mask:'••••1234',checkedAt:new Date().toISOString(),models:[{id:'sample',ref:'ref1',name:'Sample model',capabilities:['Output: text'],context:''}]}],defaultModel,favoriteModels:[]})
  })
  vi.stubGlobal('fetch',request)
  return {request,change:(next:string)=>{status=next}}
}

it('keeps masked keys, applies eligible defaults and never substitutes a paid key when access changes',async()=>{
  setup()
  render(<Page/>)
  expect(await screen.findByText(/Groq · ••••1234/)).toBeTruthy()
  expect(await screen.findByText('1,234',{selector:'dd'})).toBeTruthy()
  expect(screen.getByTestId('resolved').textContent).toBe('ref1')
  expect(screen.queryByRole('option',{name:/Vision/})).toBeNull()
  fireEvent.change(screen.getByLabelText('Default model'),{target:{value:'text'}})
  await waitFor(()=>expect(screen.getByTestId('resolved').textContent).toBe('text'))
  fireEvent.click(screen.getByRole('switch',{name:'Apollo 1.0'}))
  await waitFor(()=>expect(screen.getByTestId('resolved').textContent).toBe(''))
  expect(screen.queryByRole('option',{name:/Apollo/})).toBeNull()
  expect(screen.getByRole('option',{name:/Sample model/})).toBeTruthy()
  cleanup()
  render(<Page/>)
  expect((await screen.findByRole('switch',{name:'Apollo 1.0'}) as HTMLInputElement).checked).toBe(false)
  expect((screen.getByRole('switch',{name:'Apollo Vision'}) as HTMLInputElement).checked).toBe(true)
})

it('labels incomplete reports, changes periods and metrics, and recovers from unavailable data',async()=>{
  const {change,request}=setup()
  render(<Page/>)
  await screen.findByRole('button',{name:/Input tokens, 1,234 \(partial\)/})
  fireEvent.click(screen.getByRole('button',{name:'Output tokens, Not reported'}))
  expect(screen.getByText('No output tokens reported in this period.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'Chat requests, 12'}))
  fireEvent.click(screen.getByRole('button',{name:'90 days'}))
  await waitFor(()=>expect(screen.getByRole('slider').getAttribute('max')).toBe('89'))
  expect(request.mock.calls.some(([url])=>url.endsWith('days=90'))).toBe(true)
  change('error')
  fireEvent.click(screen.getByRole('button',{name:'30 days'}))
  await screen.findByRole('alert')
  change('empty')
  fireEvent.click(screen.getByRole('button',{name:'Try again'}))
  await screen.findByText('No activity in the last 30 days')
})
