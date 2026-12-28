// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ChatApp from './ChatApp'
import * as accountModule from './account'
import { fixtureClient } from './account-fixture'
import { initialState } from './domain'
import type { Conversation, Project, State } from './domain'
import { libraryFiles } from './library-files'
import { removeChatFile } from '../../shared/remove-chat-file.mjs'

const image={id:'shared',name:'same.jpg',type:'image/jpeg',size:4,url:'data:image/jpeg;base64,/9j/2Q=='}
const doc={id:'doc',name:'notes.txt',bytes:15}
const chat:Conversation={id:'chat',title:'Primary chat',model:'connected',revision:'old',reasoning:'Fast',tools:[],updated:1,messages:[
  {id:'one',role:'user',text:'Keep this text',at:1,attachments:[image],documents:[doc]},
  {id:'two',role:'assistant',text:'Answer [D1] and [D2]',at:2,documentSources:[{id:'doc',name:doc.name,label:'Line 1',index:0},{id:'other',name:'other.txt',label:'Line 2',index:1}]},
  {id:'three',role:'user',text:'',at:3,attachments:[image]},
]}
const other:Conversation={...chat,title:'Another chat',id:'other',messages:[chat.messages[0]]}
const project:Project={id:'project',name:'Project One',description:'',instructions:'',memory:false,revision:'p1',files:[{id:'project-doc',name:'project.txt',size:3,type:'application/octet-stream'}]}
beforeEach(()=>{
  localStorage.clear()
  history.replaceState(null,'','/app/library')
  vi.stubGlobal('crypto',{randomUUID:()=>Math.random().toString(36).slice(2)})
  vi.stubGlobal('matchMedia',()=>({matches:false,addEventListener(){},removeEventListener(){}}))
  Element.prototype.scrollTo=vi.fn()
  HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','')}
  HTMLDialogElement.prototype.close=function(){this.removeAttribute('open')}
})
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.restoreAllMocks()})

function sample():State {return {...initialState(),conversations:[chat,other],projects:[project],artifacts:[]}}
function setup(fail=false) {
  const client=fixtureClient('account')
  vi.spyOn(accountModule,'useAccount').mockReturnValue({client,user:{id:'account',name:'Test',email:'test@example.test'},preferences:null})
  let state=sample()
  const fetcher=vi.fn(async(url:string,options?:RequestInit)=>{
    if(url==='/api/providers')return Response.json({defaultModel:'',favoriteModels:[],connections:[]})
    if(url==='/api/chats')return Response.json({chats:state.conversations,projects:state.projects,webAvailable:true})
    if(url==='/api/chats/chat' && options?.method==='PATCH'){
      if(fail)return Response.json({error:'Conversation changed'},{status:409})
      const next=removeChatFile(state.conversations[0],JSON.parse(String(options.body)).removeFile)!
      state={...state,conversations:[{...next,revision:'new'},other]}
      return Response.json(state.conversations[0])
    }
    if(url==='/api/projects/project' && options?.method==='PATCH'){
      state={...state,projects:[{...project,files:[],revision:'p2'}]}
      return Response.json({id:project.id,revision:'p2'})
    }
    return Response.json({error:'unexpected'},{status:422})
  })
  vi.stubGlobal('fetch',fetcher)
  render(<ChatApp/>)
  return fetcher
}

it('deduplicates repeated file references within each conversation and omits temporary chats',()=>{
  const state=sample()
  state.conversations.push({...chat,id:'temp',temporary:true})
  const files=libraryFiles(state)
  expect(files).toHaveLength(5)
  expect(files.filter(f=>f.kind==='attachment')).toHaveLength(2)
  expect(files.every(f=>f.ownerId!=='temp')).toBe(true)
})
it('confirms deletions by owner and preserves other conversations and chat text',async()=>{
  const fetcher=setup()
  const remove=await screen.findByRole('button',{name:'Delete same.jpg from Primary chat'})
  fireEvent.click(remove)
  expect(screen.getByText(/Existing messages will remain/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'Cancel'}))
  expect(fetcher.mock.calls.filter(([,o])=>o?.method==='PATCH')).toHaveLength(0)
  fireEvent.click(remove)
  fireEvent.click(screen.getByRole('button',{name:'Confirm'}))
  await waitFor(()=>expect(screen.queryByRole('button',{name:'Delete same.jpg from Primary chat'})).toBeNull())
  expect(screen.getByRole('button',{name:'Delete same.jpg from Another chat'})).toBeTruthy()
  expect(JSON.parse(String(fetcher.mock.calls.find(([u,o])=>u==='/api/chats/chat'&&o?.method==='PATCH')![1]?.body))).toEqual({revision:'old',removeFile:{kind:'attachment',id:'shared'}})
  fireEvent.click(screen.getByRole('button',{name:'Primary chat'}))
  expect(await screen.findByText('Keep this text')).toBeTruthy()
  expect(screen.getByText('[File deleted]')).toBeTruthy()
})
it('lists actual attached documents and removes project files through the project API',async()=>{
  const fetcher=setup()
  fireEvent.click(await screen.findByRole('button',{name:'Delete notes.txt from Primary chat'}))
  fireEvent.click(screen.getByRole('button',{name:'Confirm'}))
  await waitFor(()=>expect(screen.queryByRole('button',{name:'Delete notes.txt from Primary chat'})).toBeNull())
  expect(screen.getByRole('button',{name:'Delete notes.txt from Another chat'})).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'Delete project.txt from Project One'}))
  fireEvent.click(screen.getByRole('button',{name:'Confirm'}))
  await waitFor(()=>expect(screen.queryByRole('button',{name:'Delete project.txt from Project One'})).toBeNull())
  expect(JSON.parse(String(fetcher.mock.calls.find(([u,o])=>u==='/api/projects/project'&&o?.method==='PATCH')![1]?.body))).toEqual({revision:'p1',type:'remove',file:'project-doc'})
})
it('keeps the file visible if the server rejects a deletion',async()=>{
  setup(true)
  fireEvent.click(await screen.findByRole('button',{name:'Delete same.jpg from Primary chat'}))
  fireEvent.click(screen.getByRole('button',{name:'Confirm'}))
  await screen.findByText('Conversation changed')
  expect(screen.getByRole('button',{name:'Delete same.jpg from Primary chat'})).toBeTruthy()
})
