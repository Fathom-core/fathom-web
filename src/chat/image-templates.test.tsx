// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react'
import ChatApp from './ChatApp'
import { ImagesPage } from './ExplorePages'
import { imageTemplates } from './image-templates'
import type { Conversation } from './domain'
import * as account from './account'
import { fixtureClient } from './account-fixture'

beforeEach(() => {
  history.replaceState(null, '', '/app/explore/images')
  localStorage.clear()
  vi.stubGlobal('crypto', {randomUUID: () => Math.random().toString(36).slice(2)})
  vi.stubGlobal('matchMedia', () => ({matches:false,addEventListener(){},removeEventListener(){}}))
  Element.prototype.scrollTo = vi.fn()
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open','') }
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open') }
  URL.createObjectURL = vi.fn(() => 'blob:template-photo')
  URL.revokeObjectURL = vi.fn()
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

it('displays 24 distinct template cards with editable detailed prompts and category filters', () => {
  const launch = vi.fn()
  render(<ImagesPage chats={[]} startChat={launch} />)
  expect(imageTemplates).toHaveLength(24)
  expect(new Set(imageTemplates.map(t => t.id)).size).toBe(24)
  expect(imageTemplates.slice(0, 4).map(t => t.id)).toEqual(['space-graphic-novel', 'neon-crossing', 'pocket-alps', 'analog-street'])
  for (const title of ['Space graphic novel', 'Rainy city crossing', 'Pocket Alps', 'Analog street style']) {
    expect(screen.getByRole('button', {name:'Use ' + title + ' template'})).toBeTruthy()
  }
  expect(screen.getAllByRole('button', {name:/Use .+ template/})).toHaveLength(24)
  fireEvent.click(screen.getByRole('button', {name:'Portraits'}))
  expect(screen.getAllByRole('button', {name:/Use .+ template/}).length).toBeGreaterThan(2)
  expect(screen.queryByRole('button', {name:'Use Rainy city crossing template'})).toBeNull()
  fireEvent.click(screen.getByRole('button', {name:'All styles'}))
  fireEvent.click(screen.getByRole('button', {name:'Use Rainy city crossing template'}))
  const dialog = screen.getByRole('dialog')
  expect((within(dialog).getByLabelText('Image prompt') as HTMLTextAreaElement).value).toContain('photorealistic aerial photograph')
  expect(within(dialog).getByRole('button', {name:'Choose a photo'})).toBeTruthy()
  expect(within(dialog).getByRole('button', {name:'Take a photo'})).toBeTruthy()
  expect(within(dialog).getByLabelText('Capture reference photo').getAttribute('capture')).toBe('environment')
  fireEvent.click(within(dialog).getByRole('button', {name:'Cancel'}))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(launch).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', {name:'Your images'}))
  expect(screen.getByText('No generated images yet')).toBeTruthy()
})

it('stages a real photo and custom prompt in the normal composer prefilled from image template', async () => {
  render(<ChatApp />)
  fireEvent.click(screen.getByRole('button', {name:'Use Rainy city crossing template'}))
  const dialog = screen.getByRole('dialog')
  fireEvent.change(within(dialog).getByLabelText('Image prompt'), {target:{value:'Make this photo a rainy city scene'}})
  fireEvent.change(within(dialog).getByLabelText('Choose reference photo'), {target:{files:[new File(['sample'],'reference.jpg',{type:'image/jpeg'})]}})
  await waitFor(() => expect(location.pathname).toBe('/app/create-image'))
  expect((screen.getByLabelText('Message Fathom') as HTMLTextAreaElement).value).toBe('Make this photo a rainy city scene')
  expect(screen.getByText('reference.jpg')).toBeTruthy()
  expect(screen.queryByRole('button',{name:'Image'})).toBeNull()
  expect(screen.getByRole('button',{name:'Choose model'})).toBeTruthy()
  expect(localStorage.getItem('fathom-chat-v1:draft:/app')).toBeNull()
})

it('keeps the chooser open with an error when the file is unsupported', () => {
  render(<ChatApp />)
  fireEvent.click(screen.getByRole('button', {name:'Use Rainy city crossing template'}))
  const dialog = screen.getByRole('dialog')
  fireEvent.change(within(dialog).getByLabelText('Choose reference photo'), {target:{files:[new File(['content'],'data.txt',{type:'text/plain'})]}})
  expect(location.pathname).toBe('/app/explore/images')
  expect(within(dialog).getByRole('alert').textContent).toContain('unsupported image format')
})

it('keeps generated image history separate from the gallery', () => {
  const chats: Conversation[] = [{ id:'chat', title:'Artwork', updated:1, revision:'r', model:'paint', reasoning:'Fast', tools:[], messages:[
    {id:'prompt',role:'user',text:'Generated subject',at:1},
    {id:'response',role:'assistant',text:'',imageId:'saved-image',at:2}
  ] }]
  render(<ImagesPage chats={chats} startChat={vi.fn()} />)
  fireEvent.click(screen.getByRole('button',{name:/Your images/}))
  expect(screen.getByText('Generated subject')).toBeTruthy()
  expect(screen.queryByRole('button',{name:'Use Space graphic novel template'})).toBeNull()
})


it('loads generated images across conversations even before chat history hydrates; supports download, pagination and reopening chat', async () => {
  vi.spyOn(account,'useAccount').mockReturnValue({client:fixtureClient('gallery-owner'),user:{id:'gallery-owner',name:'Tester',email:'test@example.test'},preferences:null})
  const fetcher=vi.fn(async(url: string) => {
    if(url.startsWith('/api/chats/images')) return Response.json(url.includes('?before=') ?
      {images:[{id:'older',chat:'project-chat',prompt:'Older artwork',created:1}],before:null} :
      {images:[{id:'latest',chat:'archived-chat',prompt:'Latest artwork',created:2}],before:'next'})
    return new Response(new Blob(['image data'], {type:'image/png'}),{headers:{'Content-Type':'image/png'}})
  })
  vi.stubGlobal('fetch',fetcher)
  const open=vi.fn()
  render(<ImagesPage chats={[]} startChat={vi.fn()} openChat={open}/>)
  fireEvent.click(screen.getByRole('button',{name:'Your images'}))
  await screen.findByText('Latest artwork')
  await screen.findByRole('img',{name:'Latest artwork'})
  expect(screen.getByRole('link',{name:'Download'}).getAttribute('download')).toBe('fathom-latest.png')
  fireEvent.click(screen.getByRole('button',{name:'Open chat'}))
  expect(open).toHaveBeenCalledWith('archived-chat')
  fireEvent.click(screen.getByRole('button',{name:'Show more'}))
  await screen.findByText('Older artwork')
  expect(screen.getByText('Latest artwork')).toBeTruthy()
  expect(fetcher.mock.calls.some(([url])=>url==='/api/chats/images?before=next')).toBe(true)
})

it('shows gallery loading failures instead of misleading empty history, and retries', async () => {
  vi.spyOn(account,'useAccount').mockReturnValue({client:fixtureClient('gallery-owner'),user:{id:'gallery-owner',name:'Tester',email:'test@example.test'},preferences:null})
  const fetcher=vi.fn().mockResolvedValueOnce(new Response('',{status:503})).mockResolvedValueOnce(Response.json({images:[],before:null}))
  vi.stubGlobal('fetch',fetcher)
  render(<ImagesPage chats={[]} startChat={vi.fn()}/>)
  fireEvent.click(screen.getByRole('button',{name:'Your images'}))
  await screen.findByRole('alert')
  expect(screen.queryByText('No generated images yet')).toBeNull()
  fireEvent.click(screen.getByRole('button',{name:'Retry'}))
  await screen.findByText('No generated images yet')
})

it('refreshes the gallery when a generation saves while it is open', async () => {
  vi.spyOn(account,'useAccount').mockReturnValue({client:fixtureClient('gallery-owner'),user:{id:'gallery-owner',name:'Tester',email:'test@example.test'},preferences:null})
  let saved=false
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>{
    if(url==='/api/chats/images') return Response.json({images:saved?[{id:'new-image',chat:'chat',prompt:'New artwork',created:3}]:[],before:null})
    return new Response(new Blob(['image data'],{type:'image/png'}))
  }))
  const startChat=vi.fn()
  const {rerender}=render(<ImagesPage chats={[]} startChat={startChat}/>)
  fireEvent.click(screen.getByRole('button',{name:'Your images'}))
  await screen.findByText('No generated images yet')
  saved=true
  const chats:Conversation[]=[{id:'chat',title:'Artwork',updated:3,revision:'r',model:'paint',reasoning:'Fast',tools:[],messages:[{id:'reply',role:'assistant',text:'',imageId:'new-image',at:3}]}]
  rerender(<ImagesPage chats={chats} startChat={startChat}/>)
  await screen.findByText('New artwork')
  expect(screen.queryByText('No generated images yet')).toBeNull()
})
