// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import ChatApp from './ChatApp'
import * as accountModule from './account'
import { fixtureClient } from './account-fixture'
import { skillCommand, invokedSkill, skillQuery } from '../../shared/skill-command.mjs'

beforeEach(() => {
  localStorage.clear()
  history.replaceState(null,'','/app')
  vi.stubGlobal('crypto',{randomUUID:()=> 'fixture'})
  vi.stubGlobal('matchMedia',()=>({matches:false,addEventListener(){},removeEventListener(){}}))
  Element.prototype.scrollTo=vi.fn()
  HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','')}
  HTMLDialogElement.prototype.close=function(){this.removeAttribute('open')}
})
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.restoreAllMocks()})

it('recognizes only leading standalone slash commands',()=>{
  expect(skillCommand('Réview My Code')).toBe('review-my-code')
  expect(invokedSkill('/review-my-code Task')).toBe('review-my-code')
  expect(invokedSkill('/usr/bin/code')).toBeUndefined()
  expect(invokedSkill('Explain https://example.com/path')).toBeUndefined()
  expect(skillQuery('/review')).toBe('review')
  expect(skillQuery('/review task')).toBeUndefined()
})

it('manages text and file skills through Explore and inserts a slash command without putting the body in the chat request',async()=>{
  vi.spyOn(accountModule,'useAccount').mockReturnValue({client:fixtureClient('account'),user:{id:'account',name:'Tester',email:'test@example.com'},preferences:null})
  let snapshot:{revision:string|null;entries:any[]}={revision:null,entries:[]}
  const fetcher=vi.fn(async(url:string,options:RequestInit)=>{
    if(url==='/api/skills'){
      if(options.body){
        const change=JSON.parse(String(options.body))
        expect(change.revision).toBe(snapshot.revision)
        if(change.type==='add') snapshot.entries.push({id:'skill',version:'v1',name:change.name,command:skillCommand(change.name),content:change.content,created:1,updated:1})
        if(change.type==='edit') snapshot.entries=snapshot.entries.map(item=>({...item,version:'v2',name:change.name,command:skillCommand(change.name),content:change.content}))
        if(change.type==='delete') snapshot.entries=[]
        snapshot.revision=String(Number(snapshot.revision??'0')+1)
      }
      return Response.json(snapshot)
    }
    if(url==='/api/chats')return Response.json({projects:[],chats:[],webAvailable:true})
    if(url==='/api/providers')return Response.json({defaultModel:'connected',favoriteModels:[],connections:[{id:'provider',provider:'groq',mask:'••••test',models:[{id:'test',ref:'connected',name:'Test model',capabilities:[]}]}]})
    if(url.endsWith('/turn')) {
      const body=JSON.parse(String(options.body)), reply={id:body.requestId,text:'Result',role:'assistant',at:2,skillRef:{id:'skill',version:'v2'}}
      const chat={id:url.split('/')[3],title:'Test chat',updated:1,reasoning:'Balanced',tools:[],model:'connected',revision:'rev',messages:[{id:'user',text:body.action.text,role:'user',at:1},reply]}
      return new Response([JSON.stringify({chat}),JSON.stringify({done:true,reply})].join('\n')+'\n',{headers:{'Content-Type':'application/x-ndjson'}})
    }
    return Response.json({})
  })
  vi.stubGlobal('fetch',fetcher)
  render(<ChatApp/>)
  await screen.findByText('Test model')
  fireEvent.click(screen.getByRole('button',{name:'Explore'}))
  fireEvent.click(screen.getByRole('button',{name:'Skills'}))
  await screen.findByText('No skills yet. Create one above to use it in chat.')
  fireEvent.change(screen.getByLabelText('Skill name'),{target:{value:'Code Review'}})
  const file=new File(['# Private instructions'],'review.md',{type:'text/markdown'})
  Object.defineProperty(file,'arrayBuffer',{value:async()=>new TextEncoder().encode('# Private instructions').buffer})
  fireEvent.change(screen.getByLabelText('Import text or Markdown'),{target:{files:[file]}})
  await waitFor(()=>expect((screen.getByLabelText('Skill instructions') as HTMLTextAreaElement).value).toBe('# Private instructions'))
  fireEvent.click(screen.getByRole('button',{name:'Save skill'}))
  await screen.findByRole('heading',{name:'Code Review'})
  fireEvent.click(screen.getByRole('button',{name:'Edit Code Review'}))
  fireEvent.change(screen.getByLabelText('Skill name'),{target:{value:'Review Checklist'}})
  fireEvent.click(screen.getByRole('button',{name:'Save changes'}))
  await screen.findByRole('heading',{name:'Review Checklist'})
  fireEvent.click(screen.getByRole('button',{name:/New conversation/}))
  const input=screen.getByLabelText('Message Fathom') as HTMLTextAreaElement
  fireEvent.change(input,{target:{value:'/rev'}})
  await screen.findByRole('button',{name:/Review Checklist/})
  fireEvent.keyDown(input,{key:'Enter'})
  expect(input.value).toBe('/review-checklist ')
  expect(fetcher.mock.calls.filter(([url])=>url.endsWith('/turn'))).toHaveLength(0)
  fireEvent.change(input,{target:{value:'/review-checklist review this'}})
  fireEvent.click(screen.getByTitle('Send'))
  const turn=await waitFor(()=>{const request=fetcher.mock.calls.find(([url])=>url.endsWith('/turn'));expect(request).toBeTruthy();return request!})
  expect(JSON.parse(String(turn[1].body)).action.text).toBe('/review-checklist review this')
  expect(String(turn[1].body)).not.toContain('Private instructions')
  expect(JSON.parse(String(turn[1].body)).web).not.toBe(true)
  await screen.findByText('Result')
  expect(screen.getByText('Skill applied')).toBeTruthy()
})
