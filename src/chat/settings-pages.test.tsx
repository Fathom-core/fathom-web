// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ChatApp from './ChatApp'
import * as account from './account'
import { fixtureClient } from './account-fixture'
import { defaults } from './domain'

beforeEach(() => {
  localStorage.clear()
  history.replaceState(null, '', '/app/settings')
  vi.stubGlobal('crypto', {randomUUID: () => 'fixture'})
  vi.stubGlobal('matchMedia', () => ({matches:false,addEventListener(){},removeEventListener(){}}))
  Element.prototype.scrollTo = vi.fn()
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

it('opens individual settings routes, keeping unrelated controls out of the page', () => {
  render(<ChatApp />)
  expect(screen.getByRole('navigation',{name:'Settings categories'}).querySelectorAll('a')).toHaveLength(6)
  expect(screen.queryByLabelText('Display name')).toBeNull()
  fireEvent.click(screen.getByRole('link',{name:/Profile & account/}))
  expect(location.pathname).toBe('/app/settings/profile')
  fireEvent.change(screen.getByLabelText('Display name'),{target:{value:'Fixture name'}})
  expect(screen.getByLabelText('Theme')).toBeTruthy()
  expect(screen.queryByLabelText('Reduce motion')).toBeNull()
  expect(screen.queryByRole('link',{name:/^Appearance/})).toBeNull()
  expect(screen.queryByRole('link',{name:/Chat & keyboard/})).toBeNull()
  expect(screen.queryByRole('link',{name:/Notifications/})).toBeNull()
  fireEvent.click(screen.getByRole('link',{name:/API keys & usage/}))
  expect(screen.getByText('Sign in to connect a provider and discover models.')).toBeTruthy()
  expect(screen.getByLabelText('Default model')).toBeTruthy()
  expect(screen.queryByLabelText('Theme')).toBeNull()
  fireEvent.click(screen.getByRole('link',{name:/Profile & account/}))
  expect((screen.getByLabelText('Display name') as HTMLInputElement).value).toBe('Fixture name')
  expect(screen.getByRole('link',{name:/Profile & account/}).getAttribute('aria-current')).toBe('page')
  fireEvent.click(screen.getByRole('link',{name:'All settings'}))
  expect(location.pathname).toBe('/app/settings')
  expect(screen.queryByLabelText('Display name')).toBeNull()
})

it('supports direct settings URLs and browser history', () => {
  history.replaceState(null,'','/app/settings/voice')
  render(<ChatApp />)
  expect(screen.getByRole('heading',{level:1,name:'Voice & audio'})).toBeTruthy()
  expect(screen.getByLabelText('Volume')).toBeTruthy()
  act(() => { history.pushState(null,'','/app/settings/web'); dispatchEvent(new PopStateEvent('popstate')) })
  expect(screen.getByLabelText('Web search')).toBeTruthy()
  expect(screen.getByRole('heading',{level:1,name:'Tools & resources'})).toBeTruthy()
  const image=screen.getByLabelText('Image generation & editing') as HTMLInputElement
  expect(image.checked).toBe(true)
  fireEvent.click(image)
  expect(image.checked).toBe(false)
  expect((screen.getByLabelText('Image analysis') as HTMLInputElement).checked).toBe(true)
  expect(screen.queryByLabelText('Volume')).toBeNull()
  expect(screen.queryByText('This page is unavailable')).toBeNull()
})

it('shows the settings gear within the existing profile navigation button', () => {
  history.replaceState(null, '', '/app')
  render(<ChatApp />)
  const profile=screen.getByRole('button',{name:'Open profile and settings'})
  expect(profile.querySelector('svg.fc-profile-settings[aria-hidden="true"]')).toBeTruthy()
  fireEvent.click(profile)
  expect(location.pathname).toBe('/app/settings')
})

it('uses one conversation scroll surface and preserves other settings page scrolling', () => {
  history.replaceState(null, '', '/app')
  const {container}=render(<ChatApp />)
  const main=container.querySelector('#fc-main')!
  expect(main.classList.contains('fc-main-conversation')).toBe(true)
  expect(main.querySelectorAll('.fc-chat-scroll')).toHaveLength(1)
  expect(main.querySelector('.fc-chat-layout > .fc-compose-wrap')).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'Open profile and settings'}))
  expect(main.classList.contains('fc-main-conversation')).toBe(false)
  act(() => { history.pushState(null,'','/app/temporary'); dispatchEvent(new PopStateEvent('popstate')) })
  expect(main.classList.contains('fc-main-conversation')).toBe(true)
  expect(main.querySelectorAll('.fc-chat-scroll')).toHaveLength(1)
})

it('keeps a theme through refresh and retries account sync without saving other settings', async () => {
  const client = fixtureClient('theme-account') as unknown as ReturnType<typeof account.useAccount>['client']
  const user = { id:'theme-account', name:'Tester', email:'qa@example.test' }
  const session = vi.spyOn(account, 'useAccount').mockReturnValue({ client, user, preferences:defaults })
  const themePath = '/api/account/profile/appearance'
  let available = false
  const patch = vi.fn((_value: unknown) => available ? Response.json({ appearance:'light' }) : Response.json({}, { status:503 }))
  const fetcher = vi.fn(async (path:string, options?:RequestInit) => {
    if (path === themePath && options?.method === 'PATCH') return patch(JSON.parse(String(options.body)))
    if (path === '/api/chats') return Response.json({ chats:[] })
    if (path === '/api/projects') return Response.json({ projects:[] })
    return Response.json({ connections:[], favoriteModels:[], defaultModel:'' })
  })
  vi.stubGlobal('fetch', fetcher)
  history.replaceState(null, '', '/app/settings/profile')
  const theme = () => screen.getByLabelText<HTMLSelectElement>('Theme')
  const first = render(<ChatApp />)
  fireEvent.change(theme(), { target:{ value:'light' } })
  expect(document.documentElement.dataset.chatTheme).toBe('light')
  await screen.findByText('Theme saved on this device. Account sync failed.')
  first.unmount()

  const refreshed = render(<ChatApp />)
  expect(theme().value).toBe('light')
  expect(document.documentElement.dataset.chatTheme).toBe('light')
  await screen.findByText('Theme saved on this device. Account sync failed.')
  available = true
  fireEvent.click(screen.getByRole('button', { name:'Retry sync' }))
  await waitFor(() => {
    const saved = JSON.parse(localStorage.getItem('fathom-chat-v1:account:theme-account')!)
    expect(saved.pendingAppearance).toBeUndefined()
  })
  expect(patch.mock.calls).toEqual([[{ appearance:'light' }], [{ appearance:'light' }], [{ appearance:'light' }]])
  expect(fetcher.mock.calls.some(([path]) => path === '/api/account/settings')).toBe(false)
  refreshed.unmount()

  session.mockReturnValue({ client, user, preferences:{ ...defaults, appearance:'system' } })
  render(<ChatApp />)
  expect(theme().value).toBe('system')
})

it('applies light and dark immediately and saves both without the account-save button', async()=>{
  const client=fixtureClient('auto-theme')
  const user={id:'auto-theme',name:'Tester',email:'qa@example.test'}
  let savedTheme: 'dark'|'light'|'system'='dark'
  vi.spyOn(account,'useAccount').mockImplementation(()=>({client,user,preferences:{...defaults,appearance:savedTheme}}))
  const fetcher=vi.fn(async(path:string, options?:RequestInit)=>{
    if(path==='/api/account/profile/appearance'){
      savedTheme=JSON.parse(String(options?.body)).appearance
      return Response.json({appearance:savedTheme})
    }
    if(path==='/api/chats')return Response.json({chats:[]})
    if(path==='/api/projects')return Response.json({projects:[]})
    return Response.json({connections:[],favoriteModels:[],defaultModel:''})
  })
  vi.stubGlobal('fetch',fetcher)
  history.replaceState(null,'','/app/settings/profile')
  const first=render(<ChatApp/>)
  fireEvent.change(screen.getByLabelText('Theme'),{target:{value:'light'}})
  expect(document.documentElement.dataset.chatTheme).toBe('light')
  await waitFor(()=>expect(savedTheme).toBe('light'))
  fireEvent.change(screen.getByLabelText('Theme'),{target:{value:'dark'}})
  expect(document.documentElement.dataset.chatTheme).toBe('dark')
  await waitFor(()=>expect(savedTheme).toBe('dark'))
  await waitFor(()=>expect(JSON.parse(localStorage.getItem('fathom-chat-v1:account:auto-theme')!).pendingAppearance).toBeUndefined())
  first.unmount()
  render(<ChatApp/>)
  expect(screen.getByLabelText<HTMLSelectElement>('Theme').value).toBe('dark')
  expect(fetcher.mock.calls.some(([path])=>path==='/api/account/settings')).toBe(false)
})
