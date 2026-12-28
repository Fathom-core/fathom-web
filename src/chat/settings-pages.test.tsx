// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ChatApp from './ChatApp'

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
  expect(screen.getByRole('navigation',{name:'Settings categories'}).querySelectorAll('a')).toHaveLength(9)
  expect(screen.queryByLabelText('Display name')).toBeNull()
  fireEvent.click(screen.getByRole('link',{name:/Profile & account/}))
  expect(location.pathname).toBe('/app/settings/profile')
  fireEvent.change(screen.getByLabelText('Display name'),{target:{value:'Fixture name'}})
  expect(screen.queryByLabelText('Appearance')).toBeNull()
  fireEvent.click(screen.getByRole('link',{name:/Appearance/}))
  expect(location.pathname).toBe('/app/settings/appearance')
  expect(screen.queryByLabelText('Display name')).toBeNull()
  fireEvent.click(screen.getByRole('link',{name:/API keys & providers/}))
  expect(screen.getByText('Sign in to connect a provider and discover models.')).toBeTruthy()
  expect(screen.queryByLabelText('Appearance')).toBeNull()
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
  expect(screen.queryByLabelText('Volume')).toBeNull()
  expect(screen.queryByText('This page is unavailable')).toBeNull()
})
