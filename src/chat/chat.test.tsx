// @vitest-environment jsdom
import {fixtureClient,fixtureToken} from './account-fixture'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { playback } from './speech'
import ChatApp from './ChatApp'
import AuthPage from './AuthPage'
import * as accountModule from './account'
import { ArtifactPanel } from './Media'
import type { Conversation, Message } from './domain'
import { initialState, loadState, saveState } from './domain'

beforeEach(() => {
  localStorage.clear()
  history.replaceState(null, '', '/app')
  vi.stubGlobal('crypto', { randomUUID: () => Math.random().toString(36).slice(2) })
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }))
  Element.prototype.scrollTo = vi.fn()
  if (!URL.createObjectURL) URL.createObjectURL = () => 'blob:fixture'
  if (!URL.revokeObjectURL) URL.revokeObjectURL = () => {}
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', '') }
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open') }
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

// The UI exercises the HTTP boundary. The server suite separately checks signed
// tokens, real SQL, provider routing and the raw upstream stream parser.
async function signedInChat(pause = false, beforeAck?: Promise<void>, reject = false, options: { withRecall?: boolean; noDefault?: boolean; initial?: Conversation; modelId?: string; catalog?: object; aries?: boolean } = {}) {
  const client = fixtureClient('account')
  vi.spyOn(accountModule, 'useAccount').mockReturnValue({
    client: client as unknown as ReturnType<typeof accountModule.useAccount>['client'],
    user: { id: 'account', name: 'Tester', email: 'qa@example.test' }, preferences: null,
  })
  const model = { id: options.modelId || 'test', ref: 'connected', name: 'Test model', capabilities: [] }
  let chat: Conversation | undefined = options.initial
  const withRecall = options.withRecall
  const entry = { id: 'm1', version: 'v1', content: 'Front center is private', created: 1 }
  let memory = { enabled: !!withRecall, entries: withRecall ? [entry] : [], revision: 'initial' }
  const noDefault = options.noDefault
  const projects: object[] = []
  const customCatalog = options.catalog
  const ariesAvailable=options.aries===true
  const fetcher = vi.fn(async (url: string, options: RequestInit) => {
    if(url==='/api/speech/aries')return Response.json({available:ariesAvailable})
    if (url === '/api/memory') {
      if (options.body) {
        const op = JSON.parse(String(options.body))
        if (op.type === 'import' || op.type === 'add') memory.entries = [{...entry,content:op.items?.[0] ?? op.content}]
        if (op.type === 'recall') memory.enabled = op.enabled
        if (op.type === 'clear') memory.entries = []
        memory = {...memory,revision:'next'}
      }
      return Response.json(memory)
    }
    if (url === '/api/account/web-settings' || url === '/api/account/resource-settings') return Response.json(JSON.parse(String(options.body)))
    if (url === '/api/providers') return Response.json(customCatalog ?? { defaultModel: noDefault ? '' : model.ref, favoriteModels: [],
      ...(noDefault ? {connections:[],sharedModels:[{...model,provider:'fathom_apollo',capabilities:['Input: text','Output: text']}]} :
      {connections: [{ id: 'provider', provider: 'groq', mask: '••••test', models: [model] }]}) })
    if (url === '/api/projects/new-project') {
      const body=JSON.parse(String(options.body))
      projects[0]={...projects[0],...body,revision:'r2'}
      return Response.json({id:'new-project',revision:'r2'})
    }
    if (url === '/api/projects') {
      const project = {...JSON.parse(String(options.body)),id:'new-project',revision:'r1',instructions:'',files:[],memory:false}
      projects.push(project)
      return Response.json(project)
    }
    if (url.startsWith('/api/artifacts')) {
      const item={id:'file1',title:'Proposal',format:'md',chatId:chat?.id,projectId:null,version:1,snippet:'Test snippet'}
      if (url.startsWith('/api/artifacts/file1/')) return Response.json({...item,selected:1,content:'# Heading\n![alt](https://outside.test)'})
      return Response.json({items:[item]})
    }
    if (url === '/api/chats') return Response.json({ projects, chats: chat ? [chat] : [], webAvailable: true })
    if (url.startsWith('/api/documents/')) return Response.json({chunks:[{label:'Page 1',text:'Verified excerpt'}]})
    if (url.includes('/images/')) return new Response('pixels', { headers: { 'Content-Type': 'image/png' } })
    if (url.includes('/source-icons/')) return Response.json({ icons: { 'example.org':'data:image/png;base64,AAAA' } })
    const body = JSON.parse(String(options.body))
    if (url === '/api/chats/temporary/turn') return new Response([JSON.stringify({started:true}),JSON.stringify({delta:'Temporary response'}),JSON.stringify({done:true})].join('\n')+'\n',{headers:{'Content-Type':'application/x-ndjson'}})
    if (options.method === 'PATCH') {
      chat = { ...chat!, ...body }
      return Response.json(chat)
    }
    if (url.endsWith('/stop')) return Response.json({ stopped: true })
    if (beforeAck) await beforeAck
    if (reject) return Response.json({ error: 'Model rejected this request.' }, { status: 422 })
    const reply: Message = { id: body.requestId, text: '', role: 'assistant', state: 'streaming', at: 1 }
    if(body.artifact)Object.assign(reply,{artifactId:'file1',artifactVersion:1,artifactRequest:body.artifact})
    if (withRecall) reply.memoryRefs = [{id:'m1',version:'v1'}]
    chat = { id: url.split('/')[3], title: 'Saved chat', updated: 1, reasoning: 'Fast', tools: [],
      model: body.model, revision: 'rev', projectId: body.projectId,
      messages: [{ id: 'user', text: body.action.text, role: 'user', at: 1, branch: body.action.type === 'edit' ? 2 : 1, attachments: body.action.images }, reply] }
    const first = JSON.stringify({ chat }) + '\n'
    const stream = new ReadableStream({
      start(controller) {
        const emit = (s: string) => controller.enqueue(new TextEncoder().encode(s))
        emit(first)
        if (body.web) {
          const web = { activity: [{ name: 'web_search', status: 'done', target: 'lunar eclipse' }],
            citations: [{ title: 'Eclipse', url: 'https://example.org/eclipse' }] }
          emit(JSON.stringify({ web }) + '\n')
          Object.assign(reply, web)
        }
        emit(JSON.stringify({ delta: body.web ? 'Source [1] and [9]' : 'Partial' }) + '\n')
        if (pause) {
          pause = false
          options.signal?.addEventListener('abort', () => controller.error(new Error('Stopped')))
        } else {
          if (body.action.documents) Object.assign(reply, { text: 'Source [D1] and [D99]', documentSources:[{id:'doc',name:'file.pdf',index:0,label:'Page 1'}], state: undefined })
          else if (body.action.type === 'image') Object.assign(reply, { imageOperation: 'generate', imageId: body.requestId, state: undefined })
          else Object.assign(reply, { text: 'Actual **result**', state: undefined })
          emit(JSON.stringify({ done: true, reply }) + '\n')
          controller.close()
        }
      },
    })
    return new Response(stream, { headers: { 'Content-Type': 'application/x-ndjson' } })
  })
  vi.stubGlobal('fetch', fetcher)
  render(<ChatApp />)
  await screen.findByText('Test model')
  await waitFor(() => expect(screen.queryByText('Loading conversations…')).toBeNull())
  return { current: () => chat, fetcher, client }
}

describe('local chat workspace', () => {
  it('shows a short personalized greeting and opens account settings from the profile', () => {
    const saved = initialState()
    saved.settings.name = 'Micheal'
    saveState(saved)
    render(<ChatApp />)
    expect(screen.getByRole('heading', { name: /Good (morning|afternoon|evening), Micheal\./ })).toBeTruthy()
    expect(screen.queryByText('Follow the thought.')).toBeNull()
    expect(screen.queryByText('Help me shape an idea')).toBeNull()
    expect(screen.queryByRole('button', { name: /^Settings$/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Open profile and settings' }))
    expect(location.pathname).toBe('/app/settings')
    fireEvent.click(screen.getByRole('link', { name: /Profile & account/ }))
    expect(location.pathname).toBe('/app/settings/profile')
    expect(screen.getByRole('link', { name: 'Log in' }).getAttribute('href')).toBe('/login')
    expect(screen.getByRole('link', { name: 'Create account' }).getAttribute('href')).toBe('/signup')
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull()
  })

  it('keeps guest drafts unsent and never generates demo replies', () => {
    render(<ChatApp />)
    fireEvent.change(screen.getByLabelText('Message Fathom'), { target: { value: 'Draft' } })
    fireEvent.click(screen.getByTitle('Send'))
    expect(screen.getByRole('status').textContent).toContain('Sign in')
    expect(loadState().conversations).toHaveLength(0)
  })

  it('opens an inline artifact, edits the source and targets the selected version for revision',async()=>{
    const {fetcher}=await signedInChat()
    const sendText=(value:string)=>{
      const input=screen.getByLabelText('Message Fathom')
      fireEvent.change(input,{target:{value}})
      fireEvent.keyDown(input,{key:'Enter'})
    }
    expect(screen.queryByRole('button',{name:'Artifact'})).toBeNull()
    sendText('Create an artifact for a proposal')
    fireEvent.click(await screen.findByLabelText('Preview Proposal'))
    const panel=within(screen.getByLabelText('Artifact canvas'))
    expect(await panel.findByRole('heading',{name:'Heading'})).toBeTruthy()
    expect(panel.queryByRole('img')).toBeNull()
    fireEvent.click(panel.getByText('Edit'))
    expect((panel.getByLabelText('Edit artifact source') as HTMLTextAreaElement).value).toContain('# Heading')
    fireEvent.click(panel.getByText('Cancel'))
    fireEvent.click(panel.getByText('Ask for changes'))
    sendText('Make it shorter')
    await waitFor(()=>expect(fetcher.mock.calls.filter(([p])=>p.endsWith('/turn')).map(([,opts])=>JSON.parse(String(opts?.body)).artifact)).toEqual([true,{id:'file1',version:1}]))
  })

  it('sends once, renders Markdown and reloads account history without a local transcript', async () => {
    const api = await signedInChat()
    const input = screen.getByLabelText('Message Fathom')
    fireEvent.change(input, { target: { value: 'Plan a garden' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect((await screen.findByText('result')).tagName).toBe('STRONG')
    expect(api.fetcher.mock.calls.filter(([path]) => path.endsWith('/turn'))).toHaveLength(1)
    expect(location.pathname).toMatch(/^\/app\/chat\//)
    expect(JSON.stringify(localStorage)).not.toContain('Plan a garden')
    cleanup()
    render(<ChatApp />)
    expect(await screen.findByText('Plan a garden')).toBeTruthy()
  })

  it('clears Enter submissions immediately and renders one animated placeholder while awaiting acknowledgement', async () => {
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    const api = await signedInChat(false, gate)
    const input = screen.getByLabelText('Message Fathom') as HTMLTextAreaElement
    fireEvent.change(input, { target: { value: 'Please make a plan' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(input.value).toBe('')
    expect(screen.getByText('Please make a plan')).toBeTruthy()
    expect(screen.getAllByLabelText('Waiting for response')).toHaveLength(1)
    expect(screen.queryByText(/Preparing response/)).toBeNull()
    fireEvent.keyDown(input, { key: 'Enter' })
    release()
    await screen.findByText('result')
    expect(screen.queryByLabelText('Waiting for response')).toBeNull()
    expect(api.fetcher.mock.calls.filter(([url]) => url.endsWith('/turn'))).toHaveLength(1)
  })

  it('restores the draft if the server rejects it before acknowledgement', async () => {
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    await signedInChat(false, gate, true)
    const input = screen.getByLabelText('Message Fathom') as HTMLTextAreaElement
    fireEvent.change(input, { target: { value: 'Preserve my draft' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(input.value).toBe('')
    expect(screen.getAllByLabelText('Waiting for response')).toHaveLength(1)
    release()
    await screen.findByText('Model rejected this request.')
    expect(input.value).toBe('Preserve my draft')
    expect(screen.queryByLabelText('Waiting for response')).toBeNull()
  })

  it('uses an eligible default when the user never chose a model', async () => {
    const api = await signedInChat(false, undefined, false, { noDefault: true })
    fireEvent.change(screen.getByLabelText('Message Fathom'), { target: { value: 'First message' } })
    fireEvent.keyDown(screen.getByLabelText('Message Fathom'), { key: 'Enter' })
    await screen.findByText('result')
    expect(api.current()?.model).toBe('connected')
  })

  it('retains unsent drafts through navigation and reload, without copying to another chat', async () => {
    await signedInChat()
    fireEvent.change(screen.getByLabelText('Message Fathom'), { target: { value: 'Unsent private draft' } })
    fireEvent.click(screen.getByRole('button', { name: 'Open profile and settings' }))
    fireEvent.click(screen.getByRole('button', { name: 'New chat' }))
    expect((screen.getByLabelText('Message Fathom') as HTMLTextAreaElement).value).toBe('Unsent private draft')
    cleanup()
    render(<ChatApp />)
    expect((screen.getByLabelText('Message Fathom') as HTMLTextAreaElement).value).toBe('Unsent private draft')
    await screen.findByText('Test model')
    await waitFor(() => expect(screen.queryByText('Loading conversations…')).toBeNull())
    fireEvent.keyDown(screen.getByLabelText('Message Fathom'), { key: 'Enter' })
    await screen.findByText('result')
    expect(JSON.stringify(localStorage)).not.toContain('Unsent private draft')
  })

  it('opens a long chat with the latest 40 messages and exposes older messages on demand', async () => {
    const chat: Conversation = { id: 'long-chat', title: 'Long chat', updated: 1, reasoning: 'Fast', tools: [], model: 'connected', revision: 'rev',
      messages: Array.from({ length: 200 }, (_, i) => ({ id: String(i), text: 'Message number ' + i, role: i % 2 ? 'assistant' : 'user', at: 1 })) }
    history.replaceState(null, '', '/app/chat/long-chat')
    await signedInChat(false, undefined, false, { initial: chat })
    expect(screen.getByText('Message number 199')).toBeTruthy()
    expect(screen.queryByText('Message number 0')).toBeNull()
    expect(document.querySelectorAll('.fc-message')).toHaveLength(40)
    expect(Element.prototype.scrollTo).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: /Show earlier messages/ }))
    expect(document.querySelectorAll('.fc-message')).toHaveLength(80)
    expect(screen.getByText('Message number 120')).toBeTruthy()
  })

  it('sends image-only messages with an empty caption and keeps a persisted preview', async () => {
    const {fetcher} = await signedInChat()
    const url = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDzqiiivjj+kT//2Q=='
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 2, height: 2, close: vi.fn() })))
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ fillStyle: '', fillRect: vi.fn(), drawImage: vi.fn() } as never)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(url)
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const image = new File(['fixture'], 'reference.png', { type:'image/png' })
    fireEvent.change(document.querySelector('input[type=file]')!, { target: { files:[image] } })
    fireEvent.keyDown(screen.getByLabelText('Message Fathom'), {key:'Enter'})
    await screen.findByText('result')
    const request = fetcher.mock.calls.find(([path]) => path.endsWith('/turn'))!
    expect(JSON.parse(String(request[1].body)).action.text).toBe('')
    expect(screen.queryByText('Describe the attached image.')).toBeNull()
    expect(JSON.parse(String(request[1].body)).action.images[0]).toMatchObject({name:'reference.png',url,type:'image/jpeg',size:634})
    expect(screen.getByAltText('reference.png').getAttribute('src')).toBe(url)
    expect((screen.getByLabelText('Message Fathom') as HTMLTextAreaElement).value).toBe('')
  })

  it('warns about GLM-5.1 before sending an image and identifies it in the model picker', async () => {
    const { fetcher } = await signedInChat(false, undefined, false, { modelId:'evomap-glm-5.1' })
    fireEvent.change(document.querySelector('input[type=file]')!, { target:{files:[new File(['image'], 'reference.png', {type:'image/png'})]} })
    expect(screen.getByText(/Selected model is text-only/)).toBeTruthy()
    fireEvent.click(screen.getByTitle('Send'))
    expect(screen.getByText('Text only', {exact:true})).toBeTruthy()
    expect(screen.getByText(/This model does not accept images/)).toBeTruthy()
    expect(fetcher.mock.calls.some(([url]) => url.endsWith('/turn'))).toBe(false)
  })

  it('shows a useful catalog for unfamiliar models, search, vision and image generation separately', async () => {
    await signedInChat(false,undefined,false,{catalog:{defaultModel:'connected',favoriteModels:[],connections:[
      {id:'test',provider:'agentrouter',mask:'••••test',models:[
        {id:'new-model',ref:'connected',name:'Test model',capabilities:['Input: text','Input: image','Output: text'],focus:['Coding','Writing']},
        {id:'new-creator',ref:'image',name:'New Creator',capabilities:['Input: text','Output: image']},
        {id:'mystery',ref:'unknown',name:'Mystery 9000',capabilities:[]}
      ]}]}})
    fireEvent.click(screen.getByRole('button',{name:'Choose model'}))
    const catalog = screen.getByLabelText('Available models')
    expect(within(catalog).getAllByText('AgentRouter').length).toBe(3)
    expect(catalog.textContent).not.toContain('••••test')
    expect(within(catalog).getByText('Coding · Writing · Image analysis')).toBeTruthy()
    expect(within(catalog).getByText('Image endpoint unverified')).toBeTruthy()
    expect((within(catalog).getByRole('button',{name:/New Creator, AgentRouter/}) as HTMLButtonElement).disabled).toBe(true)
    expect(within(catalog).getByText('Image input: No · Image generation: Yes')).toBeTruthy()
    expect(within(catalog).getByText('Image input: Unknown · Image generation: Unknown')).toBeTruthy()
    fireEvent.change(within(catalog).getByLabelText('Search models or skills'),{target:{value:'coding'}})
    expect(within(catalog).queryByText('New Creator')).toBeNull()
    fireEvent.change(within(catalog).getByLabelText('Search models or skills'),{target:{value:'image generation'}})
    expect(within(catalog).queryByRole('button',{name:/^Image creation$/})).toBeNull()
    expect(within(catalog).getByText('New Creator')).toBeTruthy()
    expect(within(catalog).queryByText('Mystery 9000')).toBeNull()
  })

  it('saves project instructions and memory preference to the account without caching them locally', async () => {
    const api=await signedInChat()
    fireEvent.click(screen.getByRole('button',{name:'Create project'}))
    fireEvent.change(screen.getByLabelText('Name'),{target:{value:'Design'}})
    fireEvent.click(screen.getByRole('dialog').querySelector('.fc-button')!)
    fireEvent.change(await screen.findByLabelText('Project instructions'),{target:{value:'Use metric units'}})
    fireEvent.change(screen.getByLabelText('Project name'),{target:{value:'Engineering'}})
    fireEvent.click(screen.getByLabelText('Use account memory'))
    fireEvent.click(screen.getByText('Save changes'))
    await screen.findByRole('heading',{name:'Engineering'})
    const write=api.fetcher.mock.calls.find(([url])=>url==='/api/projects/new-project')
    expect(JSON.parse(String(write![1].body))).toMatchObject({revision:'r1',type:'settings',memory:true,instructions:'Use metric units'})
    expect(localStorage.getItem('fathom-chat-v1:account:account') || '').not.toContain('Use metric units')
  })

  it('creates a project and associates a new conversation with it', async () => {
    const api = await signedInChat()
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Garden' } })
    fireEvent.click(screen.getByRole('dialog').querySelector('.fc-button')!)
    await waitFor(() => expect(location.pathname).toMatch(/^\/app\/projects\//))
    fireEvent.click(screen.getByRole('button', { name: 'New project chat' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Message Fathom' }), { target: { value: 'First steps' } })
    fireEvent.click(screen.getByTitle('Send'))
    await waitFor(() => expect(api.current()?.projectId).toBe('new-project'))
    expect(loadState('fathom-chat-v1:account:account').projects).toEqual([])
  })

  it('removes ephemeral file URLs and excludes temporary chats from persistence', () => {
    const state = initialState()
    state.projects.push({ id: 'p', name: 'P', description: '', instructions: '', memory: false, files: [{ id: 'f', name: 'one.txt', type: 'text/plain', size: 1, url: 'blob:private' }] })
    state.conversations.push({ id: 't', title: 'Private', messages: [], updated: 0, model: 'fathom-preview', reasoning: 'Fast', tools: [], temporary: true })
    saveState(state)
    expect(localStorage.getItem('fathom-chat-v1')).not.toContain('blob:private')
    expect(loadState().projects[0].files[0].status).toBe('missing')
    expect(loadState().conversations).toHaveLength(0)
  })

  it('stops a reply and preserves an editable user branch', async () => {
    await signedInChat(true)
    fireEvent.change(screen.getByRole('textbox', { name: 'Message Fathom' }), { target: { value: 'First idea' } })
    fireEvent.click(screen.getByTitle('Send'))
    await screen.findByText('Partial')
    fireEvent.click(screen.getByTitle('Stop response'))
    await waitFor(() => expect(screen.getByText('Stopped')).toBeTruthy())
    fireEvent.click(screen.getByTitle('Edit and branch'))
    fireEvent.change(screen.getByRole('textbox', { name: 'Message Fathom' }), { target: { value: 'Revised idea' } })
    fireEvent.click(screen.getByTitle('Save edit and branch'))
    expect(await screen.findByText('Revised idea')).toBeTruthy()
    expect(screen.getByText(/branch 2/)).toBeTruthy()
  })

  it('rejects a file over the attachment size limit', () => {
    const { container } = render(<ChatApp />)
    const file = new File(['x'], 'oversize.pdf', { type: 'application/pdf' })
    Object.defineProperty(file, 'size', { value: 26 * 1024 * 1024 })
    fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [file] } })
    expect(screen.getByRole('status').textContent).toContain('25 MB limit')
  })

  it('switches the empty send action to voice and opens attachment choices first', () => {
    const { container } = render(<ChatApp />)
    expect(screen.getByRole('button', { name: 'Start voice mode' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Start voice mode' }).querySelector('.lucide-audio-lines')).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Dictate message' })).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'Record voice note' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Add to chat' }))
    expect(screen.getByRole('dialog').textContent).toContain('Camera')
    expect(screen.getByRole('dialog').textContent).toContain('Photos')
    expect(screen.getByRole('dialog').textContent).toContain('Files')
    expect(screen.getByRole('dialog').textContent).toContain('Record video')
    const photoClick = vi.spyOn(container.querySelector<HTMLInputElement>('input[accept="image/*"][multiple]')!, 'click').mockImplementation(() => {})
    fireEvent.click(screen.getByRole('button', { name: 'Photos' }))
    expect(photoClick).toHaveBeenCalledOnce()
    fireEvent.change(screen.getByRole('textbox', { name: 'Message Fathom' }), { target: { value: 'Hello' } })
    expect(screen.getByTitle('Send')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Start voice mode' })).toBeNull()
  })

  it('opens top-right actions and organizes an active conversation', async () => {
    const api = await signedInChat()
    fireEvent.click(screen.getByRole('button', { name: 'Conversation actions' }))
    expect(screen.getByText(/Start a conversation to manage its sharing/)).toBeTruthy()
    expect(screen.queryByRole('menuitem', { name: 'History' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Conversation actions' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Message Fathom' }), { target: { value: 'An idea to find' } })
    fireEvent.click(screen.getByTitle('Send'))
    await screen.findByText('result')
    fireEvent.click(screen.getByRole('button', { name: 'Conversation actions' }))
    expect(screen.getByRole('menuitem', { name: 'Share or export' })).toBeTruthy()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Pin' }))
    await waitFor(() => expect(api.current()?.pinned).toBe(true))
    fireEvent.click(screen.getByRole('button', { name: 'Conversation actions' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Conversation title' }), { target: { value: 'A renamed idea' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save name' }))
    await waitFor(() => expect(api.current()?.title).toBe('A renamed idea'))
    fireEvent.click(screen.getByRole('button', { name: 'Conversation actions' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Find in chat' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Find in chat' }), { target: { value: 'idea' } })
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: /An idea to find/ })).toBeTruthy()
  })

  it('opens Explore and manages explicit local memories', async () => {
    render(<ChatApp />)
    fireEvent.click(screen.getByRole('button', { name: 'Explore' }))
    fireEvent.click(screen.getByRole('button', { name: 'Images' }))
    fireEvent.click(screen.getByRole('button', { name: 'Your images' }))
    expect(screen.getByText('No generated images yet')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Memory' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Add a memory' }), { target: { value: 'I like concise explanations.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save memory' }))
    await waitFor(() => expect(loadState().memories[0]?.content).toBe('I like concise explanations.'))
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Add a memory' }), { target: { value: 'I like clear explanations.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save edit' }))
    await waitFor(() => expect(loadState().memories[0]?.content).toBe('I like clear explanations.'))
    fireEvent.click(screen.getByRole('button', { name: /Delete memory: I like clear explanations/ }))
    await waitFor(() => expect(loadState().memories).toHaveLength(0))
  })

  it('loads older browser state without memory and image arrays', () => {
    const old = initialState() as Partial<ReturnType<typeof initialState>>
    delete old.memories
    delete old.generatedImages
    localStorage.setItem('fathom-chat-v1', JSON.stringify(old))
    expect(loadState().memories).toEqual([])
    expect(loadState().generatedImages).toEqual([])
  })
})

describe('account frontend', () => {
  it('returns a user with a restored session to chat without asking for credentials', async () => {
    const redirect = vi.fn()
    const account = vi.spyOn(accountModule, 'useAccount').mockReturnValue({
      client: null, preferences: null, user: { id: 'verified-user', name: 'Session Tester', email: 'qa@example.test', emailVerified: true }
    })
    try {
      render(<AuthPage mode="login" onAuthenticated={redirect} />)
      await waitFor(() => expect(redirect).toHaveBeenCalled())
      expect(screen.queryByLabelText('Email address')).toBeNull()
    } finally {
      account.mockRestore()
    }
  })

  it('validates signup locally and does not save or submit credentials', () => {
    const { container } = render(<AuthPage mode="signup" />)
    expect(container.querySelector('.fc-auth-scene svg')).toBeTruthy()
    fireEvent.change(screen.getByRole('textbox', { name: 'Display name' }), { target: { value: 'Alex' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Email address' }), { target: { value: 'alex@example.test' } })
    fireEvent.change(screen.getByLabelText('Password', { exact: true }), { target: { value: 'examplepass' } })
    fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'examplepass' } })
    fireEvent.click(screen.getByRole('button', { name: /Create account/ }))
    expect(screen.getByRole('status').textContent).toContain('No account was created')
    expect(localStorage.length).toBe(0)
  })
})

describe('artifact revisions', () => {
  it('keeps source history and restores an older version as a new edit', () => {
    let artifact: ReturnType<typeof initialState>['artifacts'][number] = {id:'plan',kind:'markdown',title:'Notes',content:'An idea worth exploring',version:1,saved:true}
    const update = (patch: Partial<typeof artifact>) => { artifact = { ...artifact, ...patch }; rendered.rerender(<ArtifactPanel artifact={artifact} close={() => {}} update={update} />) }
    const rendered = render(<ArtifactPanel artifact={artifact} close={() => {}} update={update} />)
    fireEvent.click(screen.getByText('Edit source'))
    fireEvent.change(screen.getByRole('textbox', { name: 'Edit artifact source' }), { target: { value: 'Updated idea' } })
    fireEvent.click(screen.getByText('Save version'))
    expect(artifact.version).toBe(2)
    expect(artifact.revisions?.[0].version).toBe(1)
    fireEvent.change(screen.getByRole('combobox', { name: 'Artifact version' }), { target: { value: '1' } })
    fireEvent.click(screen.getByText('Compare'))
    expect(screen.getByLabelText('Version comparison')).toBeTruthy()
    fireEvent.click(screen.getByText('Restore as new version'))
    expect(artifact.version).toBe(3)
    expect(artifact.content).toContain('An idea worth exploring')
  })
})

it('automatically uses web, receives activity and renders a clickable source', async () => {
  const { fetcher } = await signedInChat(true)
  expect(screen.queryByRole('button', { name: 'Tools' })).toBeNull()
  fireEvent.change(screen.getByLabelText('Message Fathom'), { target: { value: 'Check online for the next eclipse' } })
  fireEvent.click(screen.getByTitle('Send'))
  expect(await screen.findByText(/Search · lunar eclipse/)).toBeTruthy()
  const inline = screen.getByRole('link', { name: /\[1\] example.org/ })
  expect(inline.textContent).toBe('example.org')
  expect(inline.getAttribute('href')).toBe('https://example.org/eclipse')
  fireEvent.click(screen.getByRole('button', { name: '1 source' }))
  const panel = screen.getByRole('dialog', { name: 'Sources' })
  const link = within(panel).getByRole('link', { name: /Eclipse/ })
  expect(link.getAttribute('href')).toBe('https://example.org/eclipse')
  expect(link.getAttribute('rel')).toContain('noreferrer')
  expect(within(panel).getByText('Citations')).toBeTruthy()
  fireEvent.click(within(panel).getByRole('button', { name: 'Close sources' }))
  expect(screen.queryByRole('dialog', { name: 'Sources' })).toBeNull()
  expect(screen.queryByRole('link', { name: '[9]' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Tools' })).toBeNull()
  expect(JSON.parse(String(fetcher.mock.calls.find(([path]) => path.endsWith('/turn'))?.[1].body)).web).toBe(true)
  fireEvent.click(screen.getByTitle('Stop response'))
  await screen.findByText('Stopped')
})

it('marks models with explicit negative capability metadata as unavailable for web', async () => {
  await signedInChat(false, undefined, false, { catalog: {
    connections: [{ id: 'c', provider: 'custom', mask: '••••test', models: [
      { id: 'a', name: 'Test model', capabilities: ['No tools'], ref: 'ref' },
    ] }], favoriteModels: [], defaultModel: 'ref',
  } })
  fireEvent.click(screen.getByRole('button', { name: 'Choose model' }))
  expect(screen.getByText('Native tools · No')).toBeTruthy()
  expect(screen.queryByRole('checkbox')).toBeNull()
})

it('explains unavailable EvoMap image routes in the normal dropdown without enabling requests', async () => {
  const { fetcher } = await signedInChat(false, undefined, false, { catalog: {
    defaultModel: 'connected', favoriteModels: [], connections: [{
      id: 'evo', provider: 'evomap_gateway', mask: '••••test', models: [
        { id: 'evomap-glm-5.1', ref: 'connected', name: 'Test model', capabilities: ['Output: text'] },
        { id: 'other-image-model', ref: 'unverified', name: 'Other Image Model', capabilities: ['Input: text', 'Input: image', 'Output: image'] },
      ],
    }],
  } })
  fireEvent.click(screen.getByRole('button', { name: 'Choose model' }))
  const unavailable = screen.getByRole('button', {name:/Other Image Model, EvoMap/}) as HTMLButtonElement
  expect(unavailable.disabled).toBe(true)
  expect(screen.getByText('Image endpoint unverified')).toBeTruthy()
  fireEvent.click(unavailable)
  expect(fetcher.mock.calls.some(([url]) => url.endsWith('/turn'))).toBe(false)

})

it('selects the EvoMap Gemini image model for generation without using the text chat model', async () => {
  const { fetcher } = await signedInChat(false, undefined, false, { catalog: {
    defaultModel: 'connected', favoriteModels: [], connections: [{
      id: 'evo', provider: 'evomap_gateway', mask: '••••test', models: [
        { id: 'evomap-glm-5.1', ref: 'connected', name: 'Test model', capabilities: ['Output: text'] },
        { id: 'gemini-3.1-flash-image', ref: 'evo-image', name: 'Gemini 3.1 Flash Image', capabilities: ['Input: text','Output: image'] },
      ],
    }],
  } })
  fireEvent.click(screen.getByRole('button', { name: 'Choose model' }))
  const option = screen.getByRole('button', {name:/Gemini 3.1 Flash Image, EvoMap/}) as HTMLButtonElement
  expect(option.disabled).toBe(false)
  fireEvent.click(option)
  fireEvent.change(screen.getByLabelText('Message Fathom'),{target:{value:'A golden apple'}})
  fireEvent.click(screen.getByTitle('Send'))
  await screen.findByRole('link',{name:'Download'})
  const turns = fetcher.mock.calls.filter(([url])=>url.endsWith('/turn')).map(([,opts])=>JSON.parse(String(opts.body)))
  expect(turns[0]).toMatchObject({model:'evo-image',action:{type:'image',text:'A golden apple'}})
})

it('uses an explicitly selected image model for creation and editing, then returns to chat', async () => {
  const { fetcher } = await signedInChat(false, undefined, false, { catalog: {
    defaultModel: 'connected', favoriteModels: [], connections: [
      { id: 'a', provider: 'openai', mask: '••••test', models: [
        { id: 'gpt-4o', ref: 'connected', name: 'Test model', capabilities: [] },
        { id: 'gpt-image-1', ref: 'paint', name: 'Painter', capabilities: [] },
      ] },
    ],
  } })
  const choose = (name:RegExp) => {
    fireEvent.click(screen.getByRole('button', {name:'Choose model'}))
    fireEvent.click(screen.getByRole('button',{name}))
  }
  expect(screen.queryByRole('button',{name:'Image'})).toBeNull()
  choose(/Painter, OpenAI/)
  const submit = (value: string) => {
    fireEvent.change(screen.getByLabelText('Message Fathom'), { target: { value } })
    fireEvent.click(screen.getByTitle('Send'))
  }
  submit('Sunset')
  const download = await screen.findByRole('link', { name: 'Download' })
  expect(download.getAttribute('download')).toMatch(/\.png$/)
  const turns = () => fetcher.mock.calls.filter(([url]) => url.endsWith('/turn')).map(([, opts]) => JSON.parse(String(opts.body)))
  expect(turns()[0]).toMatchObject({ model: 'paint', action: { type: 'image', text: 'Sunset' } })
  fireEvent.click(screen.getByText('Edit image'))
  submit('Add a boat')
  await waitFor(() => expect(turns()[1]?.action.referenceId).toBe(turns()[0].requestId))
  await screen.findByText('Edit image')
  choose(/Test model, OpenAI/)
  expect(screen.getByText('Test model')).toBeTruthy()
  expect(fetcher.mock.calls.some(([url, opts]) => url === '/api/providers' && opts.method === 'POST')).toBe(false)
})


it('opens a template as an editable image prompt and sends only after choosing a model', async () => {
  const { fetcher } = await signedInChat(false, undefined, false, { catalog: {
    defaultModel: 'connected', favoriteModels: [], connections: [{
      id: 'a', provider: 'openai', mask: '••••test', models: [
        { id: 'gpt-4o', ref: 'connected', name: 'Test model', capabilities: [] },
        { id: 'gpt-image-1', ref: 'paint', name: 'Painter', capabilities: [] },
      ],
    }],
  } })
  fireEvent.change(screen.getByLabelText('Message Fathom'), { target: { value: 'Preserve this normal draft' } })
  fireEvent.click(screen.getByRole('button', { name: 'Explore' }))
  fireEvent.click(screen.getByRole('button', { name: 'Images' }))
  fireEvent.click(screen.getByRole('button', { name: 'Use Space graphic novel template' }))
  const prompt = screen.getByLabelText('Image prompt') as HTMLTextAreaElement
  expect(prompt.value).toContain('retro-futurist space suit')
  fireEvent.change(prompt, { target: { value: 'A custom illustrated astronaut' } })
  fireEvent.click(screen.getByRole('button', { name: 'Use prompt' }))
  await waitFor(() => expect((screen.getByLabelText('Message Fathom') as HTMLTextAreaElement).value).toBe('A custom illustrated astronaut'))
  expect(location.pathname).toBe('/app/create-image')
  expect(fetcher.mock.calls.filter(([url]) => url.endsWith('/turn'))).toHaveLength(0)
  expect(screen.queryByRole('button', {name:'Image'})).toBeNull()
  fireEvent.click(screen.getByRole('button', {name:'Choose model'}))
  fireEvent.click(screen.getByRole('button', {name:/Painter, OpenAI/}))
  fireEvent.click(screen.getByTitle('Send'))
  await screen.findByRole('link', { name: 'Download' })
  const turns = fetcher.mock.calls.filter(([url]) => url.endsWith('/turn')).map(([, opts]) => JSON.parse(String(opts.body)))
  expect(turns[0]).toMatchObject({ model: 'paint', action: { type: 'image', text: 'A custom illustrated astronaut' } })
  expect(location.pathname).toMatch(/^\/app\/chat\//)
  fireEvent.click(screen.getByRole('button', { name: /New conversation/ }))
  expect((screen.getByLabelText('Message Fathom') as HTMLTextAreaElement).value).toBe('Preserve this normal draft')
})

it('retries file uploads, retains cards through navigation and opens only verified excerpt references',async()=>{
  const {fetcher} = await signedInChat()
  let attempt = 0
  vi.stubGlobal('XMLHttpRequest', class {
    upload = {}
    onloadend = () => {}
    open() {}
    setRequestHeader() {}
    send() {
      const failed = attempt++ === 0
      Object.assign(this,{status:failed ? 503 : 200,response:failed ? {error:'Storage unavailable'} : {id:'doc',name:'file.pdf',bytes:123}})
      this.onloadend()
    }
  })
  fireEvent.change(document.querySelector('input[type=file]')!,{target:{files:[new File(['test'],'file.pdf')]}})
  fireEvent.click(await screen.findByText('Retry'))
  await screen.findByText('Ready')
  fireEvent.click(screen.getByRole('button',{name:'Open profile and settings'}))
  fireEvent.click(screen.getByRole('button',{name:'New chat'}))
  expect(screen.getByLabelText('Remove file.pdf')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Message Fathom'),{target:{value:'Compare'}})
  fireEvent.click(screen.getByTitle('Send'))
  const ref = await screen.findByRole('button',{name:'file.pdf · Page 1'})
  expect(screen.getByText(/unverified reference/)).toBeTruthy()
  const request = fetcher.mock.calls.find(([url])=>url.endsWith('/turn'))!
  expect(JSON.parse(String(request[1].body)).action.documents).toEqual(['doc'])
  fireEvent.click(ref)
  expect(await screen.findByText('Verified excerpt')).toBeTruthy()
})


it('queues multiple documents instead of exhausting concurrent workers',async()=>{
  await signedInChat()
  type Request = {complete:()=>void}
  const requests: Request[] = []
  const urls: string[] = []
  vi.stubGlobal('XMLHttpRequest', class {
    upload = {}
    onloadend = () => {}
    open(method:string,url:string) {
      expect(method).toBe('POST')
      urls.push(url)
    }
    setRequestHeader() {}
    send() {
      requests.push({complete:()=>{
        Object.assign(this,{status:200,response:{id:'doc'+requests.length,name:'file.txt',bytes:1}})
        this.onloadend()
      }})
    }
  })
  fireEvent.change(document.querySelector('input[type=file]')!, {target:{files:[new File(['a'],'first.txt'),new File(['b'],'second.txt')]}})
  await waitFor(()=>expect(requests.length).toBe(1))
  expect(screen.getByText('Waiting…')).toBeTruthy()
  requests[0].complete()
  await waitFor(()=>expect(requests.length).toBe(2))
  requests[1].complete()
  await waitFor(()=>expect(screen.getAllByText('Ready')).toHaveLength(2))
  expect(urls).toEqual(['/api/documents?name=first.txt','/api/documents?name=second.txt'])
})

function speechBrowser() {
  const track = Object.assign(new EventTarget(), {enabled:true,readyState:'live',stop:vi.fn()})
  const stream = {getAudioTracks:()=>[track],getTracks:()=>[track]}
  const getUserMedia=vi.fn(async()=>stream)
  Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia}})
  const sessions:Recognition[] = []
  class Recognition {
    start(){sessions.push(this);this.onstart?.()}
    onstart?:()=>void
    hasFinal=false
    stop(){if(this.hasFinal)this.onend();else this.finish('Front center')}
    abort=vi.fn()
    onresult!:(event:unknown)=>void
    onend!:()=>void
    final(transcript:string){this.hasFinal=true;this.onresult({results:[[{transcript}]]})}
    finish(transcript:string){this.final(transcript);this.onend()}
    interim(transcript:string){this.onresult({results:[Object.assign([{transcript}],{isFinal:false})]})}
  }
  const synth = {getVoices:()=>[],speak:vi.fn(),cancel:vi.fn(),pause:vi.fn(),resume:vi.fn()}
  vi.stubGlobal('SpeechRecognition',Recognition)
  vi.stubGlobal('speechSynthesis',synth)
  vi.stubGlobal('SpeechSynthesisUtterance',class { constructor(public text:string){} })
  return {track,sessions,synth,getUserMedia}
}

it('keeps dictated text editable, cancels safely and controls Markdown-free playback',async()=>{
  const {sessions,synth,getUserMedia} = speechBrowser()
  const {fetcher} = await signedInChat()
  const button = (name:string)=>screen.getByRole('button',{name})
  fireEvent.click(button('Dictate message'))
  await waitFor(()=>expect(sessions.length).toBe(1))
  fireEvent.click(button('Cancel recording'))
  expect(sessions[0].abort).toHaveBeenCalled()
  fireEvent.click(button('Dictate message'))
  await waitFor(()=>expect(sessions.length).toBe(2))
  fireEvent.click(button('Stop recording'))
  const box = await screen.findByDisplayValue('Front center')
  expect(fetcher.mock.calls.some(([url])=>url.endsWith('/turn'))).toBe(false)
  expect(getUserMedia).not.toHaveBeenCalled()
  fireEvent.change(box,{target:{value:'Edited transcript'}})
  fireEvent.click(screen.getByTitle('Send'))
  fireEvent.click(await screen.findByRole('button',{name:'Read aloud'}))
  expect(synth.speak.mock.lastCall![0].text).toBe('Actual result')
  fireEvent.click(button('Pause reading'))
  fireEvent.click(button('Resume reading'))
  fireEvent.click(button('Stop reading'))
  expect(synth.pause).toHaveBeenCalled()
  expect(synth.resume).toHaveBeenCalled()
  expect(synth.cancel).toHaveBeenCalled()
  Reflect.deleteProperty(navigator,'mediaDevices')
})

it('loops real chat submissions into one saved conversation, interrupts and releases the microphone',async()=>{
  vi.spyOn(navigator,'userAgent','get').mockReturnValue('Mozilla/5.0 (Linux; Android 15) Chrome/140.0.0.0 Mobile')
  const {sessions,synth,track,getUserMedia} = speechBrowser()
  const {fetcher} = await signedInChat()
  const click = (name:string)=>fireEvent.click(screen.getByRole('button',{name}))
  click('Start voice mode')
  click('Enable microphone')
  await waitFor(()=>expect(sessions.length).toBe(1))
  expect(screen.queryByRole('button',{name:'Finish turn'})).toBeNull()
  sessions[0].interim('Front')
  expect(await screen.findByText('Front',{exact:true})).toBeTruthy()
  sessions[0].final('Front center')
  await waitFor(()=>expect(synth.speak).toHaveBeenCalledTimes(1),{timeout:3500})
  synth.speak.mock.lastCall![0].onstart()
  expect(sessions).toHaveLength(1)
  click('Interrupt response')
  expect(sessions).toHaveLength(1)
  await waitFor(()=>expect(sessions.length).toBe(2),{timeout:1500})
  // A late recognition result from a completed recognizer cannot become a turn.
  sessions[0].final('Actual result')
  expect(fetcher.mock.calls.filter(([url])=>url.endsWith('/turn'))).toHaveLength(1)
  sessions[1].final(synth.speak.mock.lastCall![0].text)
  expect(screen.queryByText('Actual result',{exact:true})).toBeNull()
  await act(async()=>{ await new Promise(resolve=>setTimeout(resolve,900)) })
  expect(fetcher.mock.calls.filter(([url])=>url.endsWith('/turn'))).toHaveLength(1)
  // A recognizer can return the genuine utterance in a new cycle.
  sessions[1].onend()
  await waitFor(()=>expect(sessions).toHaveLength(3),{timeout:1500})
  sessions[2].interim('Wait another question')
  expect(await screen.findByText('Wait another question',{exact:true})).toBeTruthy()
  sessions[2].final('Wait another question')
  await waitFor(()=>expect(synth.speak).toHaveBeenCalledTimes(2),{timeout:3500})
  expect(sessions).toHaveLength(3)
  synth.speak.mock.lastCall![0].onstart()
  synth.speak.mock.lastCall![0].onend()
  await waitFor(()=>expect(sessions.length).toBe(4),{timeout:1500})
  click('Mute microphone')
  expect(sessions[3].abort).toHaveBeenCalled()
  click('End voice session')
  const turns = fetcher.mock.calls.filter(([url])=>url.endsWith('/turn'))
  expect(turns.length).toBe(2)
  expect(turns[0][0]).toBe(turns[1][0])
  expect(JSON.parse(String(turns[1][1].body))).toMatchObject({revision:'rev',model:'connected',action:{type:'send',text:'Wait another question'}})
  expect(location.pathname).toBe('/app/chat/'+turns[0][0].split('/')[3])
  expect(track.stop).not.toHaveBeenCalled()
  expect(getUserMedia).not.toHaveBeenCalled()
  expect(screen.getByText('result')).toBeTruthy()
  Reflect.deleteProperty(navigator,'mediaDevices')
})

it('displays live partial text, restarts on engine end and keeps each final segment once',async()=>{
  const {sessions,getUserMedia}=speechBrowser()
  const {fetcher}=await signedInChat()
  const box=screen.getByRole('textbox',{name:'Message Fathom'})
  fireEvent.change(box,{target:{value:'Existing draft'}})
  fireEvent.click(screen.getByRole('button',{name:'Dictate message'}))
  await waitFor(()=>expect(sessions.length).toBe(1))
  sessions[0].interim('hello')
  expect(await screen.findByText('hello',{exact:true})).toBeTruthy()
  sessions[0].interim('hello world')
  expect(await screen.findByText('hello world',{exact:true})).toBeTruthy()
  sessions[0].finish('hello world')
  await waitFor(()=>expect(sessions.length).toBe(2),{timeout:1500})
  sessions[1].interim('second sentence')
  expect(await screen.findByText('second sentence',{exact:true})).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'Stop recording'}))
  expect(await screen.findByDisplayValue('Existing draft hello world Front center')).toBeTruthy()
  expect(fetcher.mock.calls.some(([url])=>url.endsWith('/turn'))).toBe(false)
  expect(getUserMedia).not.toHaveBeenCalled()
  Reflect.deleteProperty(navigator,'mediaDevices')
})

it('only sends on explicit dictation send and preserves the typed draft',async()=>{
  const {sessions}=speechBrowser()
  const {fetcher}=await signedInChat()
  fireEvent.change(screen.getByRole('textbox',{name:'Message Fathom'}),{target:{value:'Existing draft'}})
  fireEvent.click(screen.getByRole('button',{name:'Dictate message'}))
  await waitFor(()=>expect(sessions.length).toBe(1))
  sessions[0].interim('Front center')
  await screen.findByText('Front center',{exact:true})
  expect(fetcher.mock.calls.some(([url])=>url.endsWith('/turn'))).toBe(false)
  fireEvent.click(screen.getByRole('button',{name:'Send recording'}))
  await waitFor(()=>expect(fetcher.mock.calls.some(([url])=>url.endsWith('/turn'))).toBe(true))
  const turn=fetcher.mock.calls.find(([url])=>url.endsWith('/turn'))
  expect(JSON.parse(String(turn![1].body))).toMatchObject({action:{type:'send',text:'Existing draft Front center'}})
  Reflect.deleteProperty(navigator,'mediaDevices')
})

it('previews browser entries before explicit import, keeps originals and enables recall separately', async () => {
  const state = initialState()
  state.memories = [{ id:'local', content:'<img src=x onerror=bad()>', created:1 }]
  saveState(state)
  saveState({...state, memories:[{id:'foreign',content:'Other account',created:1}]}, 'fathom-chat-v1:account:other')
  const { fetcher } = await signedInChat()
  const writes = () => fetcher.mock.calls.filter(([url, init]) => url === '/api/memory' && init.method === 'POST')
  fireEvent.click(screen.getByRole('button',{name:'Explore'}))
  fireEvent.click(screen.getByRole('button',{name:'Memory'}))
  await screen.findByText('No saved memories yet.')
  expect(screen.queryByText(state.memories[0].content)).toBeNull()
  fireEvent.click(screen.getByText('Preview browser memories'))
  expect(screen.queryByText('Other account')).toBeNull()
  fireEvent.click(screen.getByLabelText(state.memories[0].content))
  expect(writes()).toHaveLength(0)
  fireEvent.click(screen.getByText('Import selected'))
  await screen.findByText('Edit')
  expect(JSON.parse(String(writes()[0][1].body))).toEqual({revision:'initial',type:'import',confirmed:true,items:[state.memories[0].content]})
  expect(document.querySelector('.fc-memory-list img')).toBeNull()
  expect(loadState().memories).toEqual(state.memories)
  expect(loadState('fathom-chat-v1:account:account').memories).toEqual([])
  const toggle = screen.getByLabelText('Use memory in chats') as HTMLInputElement
  expect(toggle.checked).toBe(false)
  fireEvent.click(toggle)
  await waitFor(()=>expect(toggle.checked).toBe(true))
})

it('only saves a suggested memory after review and confirmation', async () => {
  const {fetcher} = await signedInChat()
  fireEvent.change(screen.getByLabelText('Message Fathom'),{target:{value:'Remember that I prefer tea'}})
  fireEvent.click(screen.getByTitle('Send'))
  await screen.findByText('result')
  expect(fetcher.mock.calls.some(([url]) => url === '/api/memory')).toBe(false)
  fireEvent.click(screen.getByText('Review suggested memory'))
  const confirm = screen.getByText('Confirm save') as HTMLButtonElement
  await waitFor(()=>expect(confirm.disabled).toBe(false))
  expect(fetcher.mock.calls.some(([url,init]) => url === '/api/memory' && init.body)).toBe(false)
  fireEvent.change(screen.getByLabelText('Suggested memory'),{target:{value:'Green tea'}})
  fireEvent.click(confirm)
  await screen.findByText('Saved to Memory')
  const write = fetcher.mock.calls.find(([url,init]) => url === '/api/memory' && init.body)
  expect(JSON.parse(String(write![1].body))).toEqual({revision:'initial',type:'add',content:'Green tea'})
})

it('handles recalled voice turns and read-aloud with on-device speech only', async () => {
  const {sessions,synth} = speechBrowser()
  const local = {voiceURI:'offline',localService:true}
  Object.assign(synth,{getVoices:()=>[{voiceURI:'cloud',localService:false},local]})
  const {fetcher} = await signedInChat(false,undefined,false,{withRecall:true})
  const click = (name:string)=>fireEvent.click(screen.getByRole('button',{name}))
  click('Start voice mode')
  click('Enable microphone')
  await waitFor(()=>expect(sessions.length).toBe(1))
  sessions[0].final('Front center')
  await waitFor(()=>expect(synth.speak).toHaveBeenCalledOnce(),{timeout:3500})
  expect(sessions).toHaveLength(1) // private memory is not captured by online recognition during playback
  expect(synth.speak.mock.lastCall![0].voice).toBe(local)
  click('End voice session')
  click('Memories used (1)')
  await screen.findByText('Front center is private')
  click('Read aloud')
  expect(synth.speak.mock.lastCall![0].voice).toBe(local)
  click('Stop reading')
  Object.assign(synth,{getVoices:()=>[{voiceURI:'cloud',localService:false}]})
  const settings = {...initialState().settings,synthesis:'paid',voice:'cloud'}
  await expect(playback('Private reply',{settings,client:accountModule.useAccount().client},true).done).rejects.toThrow(/on-device/)
  // The eligibility GET contains no reply content; no synthesis or transcription request may be made.
  expect(fetcher.mock.calls.some(([url,init])=>url.startsWith('/api/speech/')&&init.method==='POST')).toBe(false)
  expect(fetcher.mock.calls.filter(([url])=>url==='/api/speech/aries').every(([,init])=>!init.body)).toBe(true)
  Reflect.deleteProperty(navigator,'mediaDevices')
})

it('rejects a switched account before opening a document upload XHR',async()=>{
  const {client}=await signedInChat()
  vi.spyOn(client,'token').mockResolvedValue({data:{token:fixtureToken('other-account')},error:null} as never)
  const xhr=vi.fn()
  vi.stubGlobal('XMLHttpRequest',xhr)
  fireEvent.change(document.querySelector('input[type=file]')!,{target:{files:[new File(['synthetic'],'scope-test.pdf')]}})
  expect(await screen.findByText(/Your sign-in changed/)).toBeTruthy()
  expect(xhr).not.toHaveBeenCalled()
})

it('never submits a memory suggestion from a previously mounted account after session rotation',async()=>{
  const {fetcher,client}=await signedInChat()
  fireEvent.change(screen.getByLabelText('Message Fathom'),{target:{value:'Remember that I prefer tea'}})
  fireEvent.click(screen.getByTitle('Send'))
  await screen.findByText('result')
  fireEvent.click(screen.getByText('Review suggested memory'))
  const confirm=screen.getByText('Confirm save') as HTMLButtonElement
  await waitFor(()=>expect(confirm.disabled).toBe(false))
  vi.spyOn(client,'token').mockResolvedValue({data:{token:fixtureToken('other-account')},error:null} as never)
  fireEvent.click(confirm)
  expect(await screen.findByText(/Could not sync memory/)).toBeTruthy()
  expect(fetcher.mock.calls.some(([url,init])=>url==='/api/memory'&&init.method==='POST')).toBe(false)
})

it('keeps confirmed native dictation in an editable draft when Android backgrounds the page', async()=>{
  const {sessions}=speechBrowser()
  const {fetcher}=await signedInChat()
  const hidden=vi.spyOn(document,'hidden','get').mockReturnValue(false)
  fireEvent.change(screen.getByRole('textbox',{name:'Message Fathom'}),{target:{value:'Existing draft'}})
  fireEvent.click(screen.getByRole('button',{name:'Dictate message'}))
  await waitFor(()=>expect(sessions.length).toBe(1))
  sessions[0].finish('confirmed words')
  await waitFor(()=>expect(sessions.length).toBe(2),{timeout:1500})
  sessions[1].interim('unconfirmed words')
  await screen.findByText('unconfirmed words',{exact:true})
  hidden.mockReturnValue(true)
  fireEvent(document,new Event('visibilitychange'))
  expect(await screen.findByDisplayValue('Existing draft confirmed words')).toBeTruthy()
  expect(await screen.findByText(/Recording paused when the page was hidden/)).toBeTruthy()
  expect(sessions[1].abort).toHaveBeenCalled()
  expect(fetcher.mock.calls.some(([url])=>url.endsWith('/turn'))).toBe(false)
  hidden.mockRestore()
  Reflect.deleteProperty(navigator,'mediaDevices')
})

it('does not submit the existing draft if native recognition only has interim words at an explicit send', async()=>{
  const {sessions}=speechBrowser()
  const {fetcher}=await signedInChat()
  fireEvent.change(screen.getByRole('textbox',{name:'Message Fathom'}),{target:{value:'Existing draft'}})
  fireEvent.click(screen.getByRole('button',{name:'Dictate message'}))
  await waitFor(()=>expect(sessions.length).toBe(1))
  sessions[0].stop=()=>sessions[0].onend()
  sessions[0].interim('unconfirmed words')
  await screen.findByText('unconfirmed words',{exact:true})
  fireEvent.click(screen.getByRole('button',{name:'Send recording'}))
  expect(await screen.findByText(/No speech detected/)).toBeTruthy()
  expect(await screen.findByDisplayValue('Existing draft')).toBeTruthy()
  expect(fetcher.mock.calls.some(([url])=>url.endsWith('/turn'))).toBe(false)
  Reflect.deleteProperty(navigator,'mediaDevices')
})


it('opens an accessible confirmation before clearing account memories, without clearing local originals',async()=>{
  const local=initialState()
  local.memories=[{id:'local',content:'Local original',created:1}]
  saveState(local)
  const {fetcher}=await signedInChat(false,undefined,false,{withRecall:true})
  fireEvent.click(screen.getByRole('button',{name:'Explore'}))
  fireEvent.click(screen.getByRole('button',{name:'Memory'}))
  await screen.findByText('Front center is private')
  const writes=()=>fetcher.mock.calls.filter(([url,init])=>url==='/api/memory'&&init.method==='POST')
  const clear=screen.getByRole('button',{name:'Clear all'})
  clear.focus()
  fireEvent.click(clear)
  const dialog=screen.getByRole('dialog',{name:'Confirm action'})
  expect(within(dialog).getByText('Clear all memories saved to your account?')).toBeTruthy()
  expect(writes()).toHaveLength(0)
  fireEvent.click(within(dialog).getByRole('button',{name:'Cancel'}))
  expect(document.activeElement).toBe(clear)
  expect(writes()).toHaveLength(0)
  fireEvent.click(clear)
  fireEvent.click(within(screen.getByRole('dialog',{name:'Confirm action'})).getByRole('button',{name:'Confirm'}))
  await screen.findByText('No saved memories yet.')
  expect(writes()).toHaveLength(1)
  expect(JSON.parse(String(writes()[0][1].body))).toEqual({revision:'initial',type:'clear'})
  expect(loadState().memories).toEqual(local.memories)
})


it('replaces response feedback and local-note icons with an exact text download', async()=>{
  const initial:Conversation={id:'download-chat',title:'QA download',updated:1,model:'connected',reasoning:'Fast',tools:[],messages:[{id:'q',role:'user',text:'Do not export this question',at:1},{id:'a',role:'assistant',text:'Exact **response** 🌍\nSecond line',at:2}],revision:'rev'}
  history.replaceState(null,'','/app/chat/download-chat')
  let blob:Blob|undefined,filename=''
  vi.spyOn(URL,'createObjectURL').mockImplementation(value=>{blob=value as Blob;return 'blob:response-qa'})
  vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(function(this:HTMLAnchorElement){filename=this.download})
  const {fetcher}=await signedInChat(false,undefined,false,{initial})
  const button=await screen.findByRole('button',{name:'Download response'})
  expect(screen.queryByTitle('Helpful')).toBeNull()
  expect(screen.queryByTitle('Not helpful')).toBeNull()
  expect(screen.queryByTitle('Save reply as local note')).toBeNull()
  fireEvent.click(button)
  expect(filename).toBe('fathom-response.txt')
  const contents=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=reject;reader.readAsText(blob!)})
  expect(contents).toBe(initial.messages[1].text)
  expect(fetcher.mock.calls.some(([,opts])=>opts.method==='PATCH'||opts.method==='POST')).toBe(false)
})

it('automatically searches an explicitly public online lookup without opening Tools',async()=>{
  const {fetcher}=await signedInChat(false,undefined,false,{catalog:{connections:[{id:'c',provider:'custom',mask:'••••test',models:[{id:'a',name:'Test model',capabilities:['No tools'],ref:'ref'}]}],favoriteModels:[],defaultModel:'ref'}})
  fireEvent.change(screen.getByLabelText('Message Fathom'),{target:{value:'Check online for the next lunar eclipse'}})
  expect(screen.queryByRole('button',{name:'Tools'})).toBeNull()
  fireEvent.click(screen.getByTitle('Send'))
  await screen.findByText(/Search · lunar eclipse/)
  const turn=fetcher.mock.calls.find(([url])=>url.endsWith('/turn'))
  expect(JSON.parse(String(turn?.[1].body))).toMatchObject({web:true,action:{text:'Check online for the next lunar eclipse'}})
})

it('saves separate default-on web settings and disables automatic web for ordinary turns',async()=>{
  const {fetcher}=await signedInChat()
  fireEvent.click(screen.getByRole('button',{name:'Open profile and settings'}))
  fireEvent.click(screen.getByRole('link',{name:/Tools & resources/}))
  const search=screen.getByLabelText('Web search') as HTMLInputElement
  const read=screen.getByLabelText('Read public pages') as HTMLInputElement
  expect(search.checked).toBe(true)
  expect(read.checked).toBe(true)
  fireEvent.click(search)
  await waitFor(()=>expect(search.checked).toBe(false))
  expect(read.checked).toBe(true)
  fireEvent.click(read)
  await waitFor(()=>expect(read.checked).toBe(false))
  expect(fetcher.mock.calls.filter(([url])=>url==='/api/account/web-settings').map(([,opts])=>JSON.parse(String(opts.body)))).toEqual([{webSearch:false,webRead:true},{webSearch:false,webRead:false}])
  fireEvent.click(screen.getByRole('button',{name:'New chat'}))
  fireEvent.change(screen.getByLabelText('Message Fathom'),{target:{value:'Explain CSS flexbox'}})
  fireEvent.click(screen.getByTitle('Send'))
  await screen.findByText('result')
  const turn=fetcher.mock.calls.find(([url])=>url.endsWith('/turn'))
  expect(JSON.parse(String(turn?.[1].body)).webAuto).toBeUndefined()
  expect(JSON.parse(String(turn?.[1].body)).web).toBeUndefined()
})

it('routes explicit voice lookup through Fathom web retrieval without manual toggling',async()=>{
  const {sessions,synth}=speechBrowser()
  const {fetcher}=await signedInChat()
  fireEvent.click(screen.getByRole('button',{name:'Start voice mode'}))
  fireEvent.click(screen.getByRole('button',{name:'Enable microphone'}))
  await waitFor(()=>expect(sessions.length).toBe(1))
  sessions[0].final('Check online for the next lunar eclipse')
  await waitFor(()=>expect(synth.speak).toHaveBeenCalledOnce(),{timeout:3500})
  const turn=fetcher.mock.calls.find(([url])=>url.endsWith('/turn'))
  expect(JSON.parse(String(turn?.[1].body))).toMatchObject({web:true,action:{text:'Check online for the next lunar eclipse'}})
  fireEvent.click(screen.getByRole('button',{name:'End voice session'}))
})

it('uses a temporary chat endpoint without saving conversation history or drafts, and resets on exit', async () => {
  const {fetcher,current} = await signedInChat()
  const temporaryEntry=screen.getByRole('button',{name:'Temporary chat'})
  expect(temporaryEntry.closest('.fc-top-actions')).toBeTruthy()
  expect(temporaryEntry.closest('.fc-sidebar')).toBeNull()
  fireEvent.click(temporaryEntry)
  expect(location.pathname).toBe('/app/temporary')
  expect(screen.getByText('Not saved to history or memory.')).toBeTruthy()
  expect(document.querySelector('.fc-temporary-banner')).toBeNull()
  fireEvent.click(screen.getByRole('button',{name:'Choose model'}))
  fireEvent.click(screen.getByRole('button',{name:/Test model, Groq/}))
  expect(screen.queryByRole('button',{name:/Test model, Groq/})).toBeNull()
  const input = screen.getByRole('textbox',{name:'Message Fathom'})
  fireEvent.change(input,{target:{value:'Ephemeral private first turn'}})
  fireEvent.click(screen.getByRole('button',{name:'Send'}))
  await screen.findByText('Temporary response')
  fireEvent.change(input,{target:{value:'Ephemeral follow-up'}})
  await waitFor(()=>expect(screen.getByRole('button',{name:'Send'})).toBeTruthy())
  fireEvent.click(screen.getByRole('button',{name:'Send'}))
  await waitFor(()=>expect(screen.getAllByText('Temporary response')).toHaveLength(2))
  const turns=fetcher.mock.calls.filter(([url])=>url.endsWith('/turn'))
  expect(turns.map(([url])=>url)).toEqual(['/api/chats/temporary/turn','/api/chats/temporary/turn'])
  expect(JSON.parse(String(turns[1][1].body))).toMatchObject({history:[{role:'user',text:'Ephemeral private first turn'},{role:'assistant',text:'Temporary response'}]})
  expect(current()).toBeUndefined()
  expect(JSON.stringify(localStorage)).not.toContain('Ephemeral')
  expect(screen.queryByRole('button',{name:'Exit'})).toBeNull()
  expect(screen.getByRole('button',{name:'Temporary chat'}).getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(screen.getByRole('button',{name:'Temporary chat'}))
  fireEvent.click(screen.getByRole('button',{name:'Temporary chat'}))
  expect(screen.queryByText('Ephemeral private first turn')).toBeNull()
  expect(screen.queryByText('Temporary response')).toBeNull()
})

it('uses the normal composer in temporary chat and keeps image attachments in transient requests only', async () => {
  const {fetcher,current} = await signedInChat()
  const url = 'data:image/jpeg;base64,/9j/2Q=='
  vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 2, height: 2, close: vi.fn() })))
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ fillStyle: '', fillRect: vi.fn(), drawImage: vi.fn() } as never)
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(url)
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:private-preview')
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  fireEvent.click(screen.getByRole('button',{name:'Temporary chat'}))
  const area = document.querySelector('.fc-chat-layout.fc-temporary')!
  expect(area.querySelector('.fc-chat-scroll')).toBeTruthy()
  expect(area.querySelector('.fc-composer')).toBeTruthy()
  expect(area.querySelector('.fc-sidebar')).toBeNull()
  expect(screen.getByRole('button',{name:'Add to chat'})).toBeTruthy()
  expect(screen.queryByRole('button',{name:'Start fresh'})).toBeNull()
  expect(screen.queryByRole('button',{name:'Start voice mode'})).toBeNull()
  expect(screen.queryByRole('button',{name:'Dictate message'})).toBeNull()
  const picker = area.querySelector('input[type=file]')!
  fireEvent.change(picker,{target:{files:[new File(['fixture'],'private-image.png',{type:'image/png'})]}})
  await screen.findByRole('button',{name:'Remove private-image.png'})
  expect(revoke).toHaveBeenCalledWith('blob:private-preview')
  fireEvent.click(screen.getByRole('button',{name:'Send'}))
  await screen.findByText('Temporary response')
  const turns = () => fetcher.mock.calls.filter(([path])=>path.endsWith('/turn'))
  expect(turns().map(([path])=>path)).toEqual(['/api/chats/temporary/turn'])
  expect(JSON.parse(String(turns()[0][1].body))).toMatchObject({text:'',attachments:[{name:'private-image.png',url,type:'image/jpeg',size:4}]})
  expect(screen.getByAltText('private-image.png').getAttribute('src')).toBe(url)
  fireEvent.change(screen.getByRole('textbox',{name:'Message Fathom'}),{target:{value:'Follow up on the image'}})
  fireEvent.click(screen.getByRole('button',{name:'Send'}))
  await waitFor(()=>expect(screen.getAllByText('Temporary response')).toHaveLength(2))
  expect(JSON.parse(String(turns()[1][1].body)).history[0].attachments[0].url).toBe(url)
  expect(current()).toBeUndefined()
  expect(JSON.stringify(localStorage)).not.toContain('private-image.png')
  expect(JSON.stringify(localStorage)).not.toContain(url)
  fireEvent.click(screen.getByRole('button',{name:'Temporary chat'}))
  fireEvent.click(screen.getByRole('button',{name:'Temporary chat'}))
  expect(screen.queryByAltText('private-image.png')).toBeNull()
})

it('keeps mobile Enter as a newline and preserves the sent multiline text', async () => {
  vi.stubGlobal('matchMedia',(query:string)=>({ matches: query === '(max-width:800px)' || query === '(pointer: coarse)', addEventListener(){}, removeEventListener(){} }))
  const {fetcher,current}=await signedInChat()
  const composer=screen.getByRole('textbox',{name:'Message Fathom'})
  fireEvent.change(composer,{target:{value:'First line'}})
  expect(composer.getAttribute('enterkeyhint')).toBe('enter')
  expect(fireEvent.keyDown(composer,{key:'Enter'})).toBe(true)
  expect(fetcher.mock.calls.filter(([url])=>url.endsWith('/turn'))).toHaveLength(0)
  fireEvent.change(composer,{target:{value:'First line\nSecond line\n\nFourth line'}})
  fireEvent.click(screen.getByTitle('Send'))
  await screen.findByText('result')
  const message='First line\nSecond line\n\nFourth line'
  expect(current()?.messages[0].text).toBe(message)
  expect(document.querySelector('.fc-message.user .fc-message-content p')?.textContent).toBe(message)
})

it('selects a Google image model directly and sends generation without a second tool toggle', async () => {
  const {fetcher} = await signedInChat(false, undefined, false, {catalog:{
    defaultModel:'chat', favoriteModels:[], connections:[{id:'g',provider:'gemini',mask:'••••test',models:[
      {id:'gemini-3-flash',ref:'chat',name:'Test model',capabilities:['generateContent']},
      {id:'gemini-3.1-flash-image',ref:'nano',name:'Nano Banana',capabilities:['generateContent']},
    ]}]
  }})
  fireEvent.click(screen.getByRole('button',{name:'Choose model'}))
  const image=screen.getByRole('button',{name:/Nano Banana,/}) as HTMLButtonElement
  expect(image.disabled).toBe(false)
  fireEvent.click(image)
  expect(screen.getByRole('button',{name:'Choose model'}).textContent).toContain('Nano Banana')
  fireEvent.change(screen.getByLabelText('Message Fathom'),{target:{value:'Generate an image of a golden apple'}})
  fireEvent.click(screen.getByTitle('Send'))
  await screen.findByRole('link',{name:'Download'})
  const turns=fetcher.mock.calls.filter(([url])=>url.endsWith('/turn')).map(([,opts])=>JSON.parse(String(opts.body)))
  expect(turns).toHaveLength(1)
  expect(turns[0]).toMatchObject({model:'nano',action:{type:'image',text:'Generate an image of a golden apple'}})
  expect(screen.getByRole('button',{name:'Choose model'}).textContent).toContain('Nano Banana')
})

it('respects the account-wide image-generation setting in the unified selector', async () => {
  const {fetcher} = await signedInChat(false, undefined, false, {catalog:{
    defaultModel:'chat', favoriteModels:[], connections:[{id:'g',provider:'gemini',mask:'••••test',models:[
      {id:'gemini-3-flash',ref:'chat',name:'Test model',capabilities:['generateContent']},
      {id:'gemini-3.1-flash-image',ref:'nano',name:'Nano Banana',capabilities:['generateContent']},
    ]}]
  }})
  fireEvent.click(screen.getByRole('button',{name:'Open profile and settings'}))
  fireEvent.click(screen.getByRole('link',{name:/Tools & resources/}))
  const toggle=screen.getByLabelText('Image generation & editing') as HTMLInputElement
  expect(toggle.checked).toBe(true)
  fireEvent.click(toggle)
  await waitFor(()=>expect(toggle.checked).toBe(false))
  fireEvent.click(screen.getByRole('button',{name:'New chat'}))
  fireEvent.click(screen.getByRole('button',{name:'Choose model'}))
  expect((screen.getByRole('button',{name:/Nano Banana,/}) as HTMLButtonElement).disabled).toBe(true)
  expect(screen.getByText('Disabled in Tools & resources')).toBeTruthy()
  expect(fetcher.mock.calls.filter(([url])=>url.endsWith('/turn'))).toHaveLength(0)
})

it('offers the Aries voice only to eligible accounts and lets them keep Browser speech',async()=>{
  await signedInChat(false,undefined,false,{aries:true})
  fireEvent.click(screen.getByRole('button',{name:'Open profile and settings'}))
  fireEvent.click(screen.getByRole('link',{name:/Voice & audio/i}))
  const choice=await screen.findByLabelText('Spoken responses') as HTMLSelectElement
  await waitFor(()=>expect(choice.selectedOptions[0].textContent).toContain('Aries'))
  expect(screen.getByRole('button',{name:'Test Aries voice'})).toBeTruthy()
  fireEvent.change(choice,{target:{value:''}})
  expect(choice.value).toBe('')
  expect(screen.queryByRole('button',{name:'Test Aries voice'})).toBeNull()
})
