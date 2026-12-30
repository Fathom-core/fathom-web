// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import SurfaceSwitcher from './SurfaceSwitcher'

afterEach(()=>{cleanup();vi.useRealTimers();vi.unstubAllGlobals()})
it('marks the current surface and moves the highlight immediately towards the other page',()=>{
  vi.useFakeTimers()
  vi.stubGlobal('matchMedia',()=>({matches:false}))
  const {unmount}=render(<SurfaceSwitcher surface="cloud"/>)
  const cloud=screen.getByRole('link',{name:'Cloud'})
  const chat=screen.getByRole('link',{name:'Chat'})
  expect(cloud.getAttribute('href')).toBe('/cloud')
  expect(chat.getAttribute('href')).toBe('/app')
  expect(cloud.getAttribute('aria-current')).toBe('page')
  fireEvent.click(chat)
  expect(screen.getByRole('navigation',{name:'Switch between Chat and Cloud'}).classList.contains('is-chat')).toBe(true)
  expect(vi.getTimerCount()).toBe(1)
  unmount()
  expect(vi.getTimerCount()).toBe(0)
})
it('shows the reverse direction and does not navigate when choosing the current surface',()=>{
  vi.useFakeTimers()
  render(<SurfaceSwitcher surface="chat"/>)
  const chat=screen.getByRole('link',{name:'Chat'})
  expect(chat.getAttribute('aria-current')).toBe('page')
  fireEvent.click(chat)
  expect(vi.getTimerCount()).toBe(0)
  vi.stubGlobal('matchMedia',()=>({matches:false}))
  fireEvent.click(screen.getByRole('link',{name:'Cloud'}))
  expect(screen.getByRole('navigation').classList.contains('is-cloud')).toBe(true)
})
