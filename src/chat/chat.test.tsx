// @vitest-environment jsdom
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', '') }
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open') }
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

// The UI exercises the HTTP boundary. The server suite separately checks signed
// tokens, real SQL, provider routing and the raw upstream stream parser.
async function signedInChat(pause = false, beforeAck?: Promise<void>, reject = false) {
  const client = { token: async () => ({ data: { token: 'test' } }) }
  vi.spyOn(accountModule, 'useAccount').mockReturnValue({
    client: client as unknown as ReturnType<typeof accountModule.useAccount>['client'],
    user: { id: 'account', name: 'Tester', email: 'qa@example.test' }, preferences: null,
  })
  const model = { id: 'test', ref: 'connected', name: 'Test model', capabilities: [] }
  let chat: Conversation | undefined
  const fetcher = vi.fn(async (url: string, options: RequestInit) => {
    if (url === '/api/providers') return Response.json({ defaultModel: model.ref, favoriteModels: [],
      connections: [{ id: 'provider', provider: 'groq', mask: '••••test', models: [model] }] })
    if (url === '/api/chats') return Response.json({ chats: chat ? [chat] : [] })
    const body = JSON.parse(String(options.body))
    if (options.method === 'PATCH') {
      chat = { ...chat!, ...body }
      return Response.json(chat)
    }
    if (url.endsWith('/stop')) return Response.json({ stopped: true })
    if (beforeAck) await beforeAck
    if (reject) return Response.json({ error: 'Model rejected this request.' }, { status: 422 })
    const reply: Message = { id: body.requestId, text: '', role: 'assistant', state: 'streaming', at: 1 }
    chat = { id: url.split('/')[3], title: 'Saved chat', updated: 1, reasoning: 'Fast', tools: [],
      model: body.model, revision: 'rev', projectId: body.projectId,
      messages: [{ id: 'user', text: body.action.text, role: 'user', at: 1, branch: body.action.type === 'edit' ? 2 : 1 }, reply] }
    const first = JSON.stringify({ chat }) + '\n'
    const stream = new ReadableStream({
      start(controller) {
        const emit = (s: string) => controller.enqueue(new TextEncoder().encode(s))
        emit(first)
        emit(JSON.stringify({ delta: 'Partial' }) + '\n')
        if (pause) {
          pause = false
          options.signal?.addEventListener('abort', () => controller.error(new Error('Stopped')))
        } else {
          Object.assign(reply, { text: 'Actual **result**', state: undefined })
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
  return { current: () => chat, fetcher }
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
    expect(screen.getByRole('link', { name: 'Log in' }).getAttribute('href')).toBe('/login')
    expect(screen.getByRole('link', { name: 'Create account' }).getAttribute('href')).toBe('/signup')
    expect(screen.getByRole('button', { name: /Sign out · no active session/ }).hasAttribute('disabled')).toBe(true)
  })

  it('keeps guest drafts unsent and never generates demo replies', () => {
    render(<ChatApp />)
    fireEvent.change(screen.getByLabelText('Message Fathom'), { target: { value: 'Draft' } })
    fireEvent.click(screen.getByTitle('Send'))
    expect(screen.getByRole('status').textContent).toContain('Sign in')
    expect(loadState().conversations).toHaveLength(0)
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

  it('creates a project and associates a new conversation with it', async () => {
    const api = await signedInChat()
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Garden' } })
    fireEvent.click(screen.getByRole('dialog').querySelector('.fc-button')!)
    await waitFor(() => expect(location.pathname).toMatch(/^\/app\/projects\//))
    fireEvent.click(screen.getByRole('button', { name: 'New project chat' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Message Fathom' }), { target: { value: 'First steps' } })
    fireEvent.click(screen.getByTitle('Send'))
    await waitFor(() => expect(api.current()?.projectId).toBe(loadState().projects[0]?.id))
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
    let artifact = initialState().artifacts[0]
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
