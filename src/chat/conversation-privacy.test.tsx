// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ChatApp from './ChatApp'
import * as accountModule from './account'
import { fixtureClient } from './account-fixture'
import { exportState, initialState, saveState } from './domain'
import type { Conversation } from './domain'

beforeEach(()=>{
  localStorage.clear()
  history.replaceState(null,'','/app')
  vi.stubGlobal('crypto',{randomUUID:()=>Math.random().toString(36).slice(2)})
  vi.stubGlobal('matchMedia',()=>({matches:false,addEventListener(){},removeEventListener(){}}))
  Element.prototype.scrollTo=vi.fn()
  HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','')}
  HTMLDialogElement.prototype.close=function(){this.removeAttribute('open')}
  if(!URL.createObjectURL)URL.createObjectURL=()=> 'blob:fixture'
  if(!URL.revokeObjectURL)URL.revokeObjectURL=()=>{}
})
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.restoreAllMocks()})

const chat=(id:string,title:string):Conversation=>({id,title,updated:1,reasoning:'Fast',tools:[],model:'connected',revision:'rev-'+id,messages:[]})
async function setup() {
  const first=chat('target','Other conversation'), current=chat('open','Open conversation')
  let chats=[first,current]
  const client=fixtureClient('account')
  vi.spyOn(accountModule,'useAccount').mockReturnValue({client,user:{id:'account',name:'Test',email:'test@example.test'},preferences:null})
  const fetcher=vi.fn(async(url:string,options?:RequestInit)=>{
    if(url==='/api/providers')return Response.json({defaultModel:'connected',favoriteModels:[],connections:[{id:'provider',provider:'groq',mask:'••••test',models:[{id:'test',ref:'connected',name:'Test model',capabilities:[]}]}]})
    if(url==='/api/projects')return Response.json({id:'project',revision:'new'})
    if(url==='/api/chats')return Response.json({chats,webAvailable:true})
    if(options?.method==='PATCH'){
      const target=chats.find(c=>url.endsWith('/'+c.id))
      if(!target)return Response.json({error:'missing'},{status:409})
      const next={...target,...JSON.parse(String(options.body))}
      chats=chats.map(c=>c.id===target.id?next:c)
      return Response.json(next)
    }
    return Response.json({error:'unexpected'},{status:422})
  })
  vi.stubGlobal('fetch',fetcher)
  history.replaceState(null,'','/app/chat/open')
  render(<ChatApp/>)
  await screen.findByRole('button',{name:'Actions for Other conversation'})
  return {fetcher,removeTarget(){chats=[current];window.dispatchEvent(new Event('online'))}}
}

it('does not retarget a rename dialog when the explicit conversation is removed during sync',async()=>{
  const api=await setup()
  fireEvent.click(screen.getByRole('button',{name:'Actions for Other conversation'}))
  fireEvent.click(within(screen.getByRole('group',{name:'Conversation actions'})).getByRole('button',{name:'Rename'}))
  expect((screen.getByLabelText('Conversation title') as HTMLInputElement).value).toBe('Other conversation')
  act(()=>api.removeTarget())
  await screen.findByText('This conversation is no longer available. Close this dialog to continue.')
  expect(screen.queryByRole('button',{name:'Save name'})).toBeNull()
  expect(screen.queryByRole('button',{name:'Actions for Other conversation'})).toBeNull()
  expect(screen.getByRole('button',{name:'Actions for Open conversation'})).toBeTruthy()
  expect(api.fetcher.mock.calls.filter(([,opts])=>opts?.method==='PATCH')).toHaveLength(0)
})

it('creates and attaches a project to the selected sidebar conversation, not the open chat',async()=>{
  const api=await setup()
  fireEvent.click(screen.getByRole('button',{name:'Actions for Other conversation'}))
  fireEvent.click(within(screen.getByRole('group',{name:'Conversation actions'})).getByRole('button',{name:'Move to project'}))
  fireEvent.change(screen.getByRole('textbox',{name:'New project name'}),{target:{value:'Selected project'}})
  fireEvent.click(screen.getByRole('button',{name:'Create and add'}))
  await waitFor(()=>expect(api.fetcher.mock.calls.filter(([,opts])=>opts?.method==='PATCH')).toHaveLength(1))
  const [url,opts]=api.fetcher.mock.calls.find(([,options])=>options?.method==='PATCH')!
  expect(url).toBe('/api/chats/target')
  expect(JSON.parse(String(opts?.body)).projectId).toBeTruthy()
})

it('does not carry unsaved artifact source into a different selected artifact',()=>{
  saveState({...initialState(),artifacts:[
    {id:'plan',kind:'markdown',title:'A beginning, in three steps',content:'Example',version:1,saved:true},
    {id:'data',kind:'data',title:'Sample data',content:'{}',version:1,saved:true}
  ]})
  history.replaceState(null,'','/app/library')
  render(<ChatApp/>)
  fireEvent.click(screen.getByRole('button',{name:'Open A beginning, in three steps'}))
  fireEvent.click(screen.getByRole('button',{name:'Edit source'}))
  fireEvent.change(screen.getByLabelText('Edit artifact source'),{target:{value:'Private unsaved source'}})
  fireEvent.click(screen.getByRole('button',{name:'Open Sample data'}))
  expect(screen.queryByLabelText('Edit artifact source')).toBeNull()
  expect(screen.queryByText('Private unsaved source')).toBeNull()
  expect(screen.getByRole('heading',{name:'Sample data'})).toBeTruthy()
})

it('exports ordinary workspace text but never legacy temporary conversations or attachment URLs',async()=>{
  const state=initialState()
  state.conversations=[
    {...chat('normal','Saved chat'),messages:[{id:'one',role:'user',text:'Ordinary workspace text',at:1,attachments:[{id:'file',name:'private.png',type:'image/png',size:1024,url:'blob:private-reference'}]}]},
    {...chat('temp','Temporary chat'),temporary:true,messages:[{id:'two',role:'user',text:'Temporary private text',at:1}]},
  ]
  let blob:Blob|undefined
  vi.spyOn(URL,'createObjectURL').mockImplementation(value=>{blob=value as Blob;return 'blob:synthetic-export'})
  vi.spyOn(URL,'revokeObjectURL').mockImplementation(()=>{})
  vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>{})
  exportState(state)
  expect(blob).toBeTruthy()
  const data=await new Promise<string>((resolve,reject)=>{
    const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=reject;reader.readAsText(blob!)
  })
  expect(data).toContain('Ordinary workspace text')
  expect(data).toContain('private.png')
  expect(data).not.toContain('Temporary private text')
  expect(data).not.toContain('blob:private-reference')
  expect(JSON.parse(data).conversations).toHaveLength(1)
})
