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
