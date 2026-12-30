// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import CloudSettings, { defaultCloudPreferences, readCloudPreferences, saveCloudPreferences } from './CloudSettings'
import type { GitHubConnection } from './CloudApp'

beforeEach(() => localStorage.clear())
afterEach(() => cleanup())
const unavailable: GitHubConnection = { status:'unavailable',repositories:[] }

function Fixture({ github=unavailable, onConnect=()=>{} }: { github?:GitHubConnection; onConnect?:()=>void } = {}) {
  const [preferences,setPreferences]=useState(readCloudPreferences)
  return <CloudSettings github={github} workspaceCount={2} workspaceFileCount={6} onBack={()=>{}} onConnectGithub={onConnect} preferences={preferences} onPreferencesChange={next=>{saveCloudPreferences(next);setPreferences(next)}} />
}
it('applies local preferences immediately and restores them on remount',()=>{
  const app=render(<Fixture />)
  const panel=screen.getByRole('combobox',{name:'Default workspace panel'}) as HTMLSelectElement
  expect(panel.value).toBe('chat')
  fireEvent.change(panel,{target:{value:'terminal'}})
  fireEvent.click(screen.getByRole('switch',{name:'Show file explorer'}))
  expect(readCloudPreferences()).toEqual({initialPanel:'terminal',showFileExplorer:false})
  app.unmount()
  render(<Fixture />)
  expect((screen.getByRole('combobox',{name:'Default workspace panel'}) as HTMLSelectElement).value).toBe('terminal')
  expect((screen.getByRole('switch',{name:'Show file explorer'}) as HTMLInputElement).checked).toBe(false)
  fireEvent.click(screen.getByRole('button',{name:'Reset preferences'}))
  expect(readCloudPreferences()).toEqual(defaultCloudPreferences)
})
it('describes unavailable backend capabilities and reports real local totals',()=>{
  const connect=vi.fn()
  render(<Fixture onConnect={connect}/>)
  fireEvent.click(screen.getByRole('button',{name:'GitHub'}))
  expect(screen.getByText('Not available yet')).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'GitHub setup'}))
  expect(connect).toHaveBeenCalledOnce()
  fireEvent.click(screen.getByRole('button',{name:'Runtime & agent'}))
  expect(screen.getByText('Browser preview')).toBeTruthy()
  expect(screen.getAllByText('Not connected').length).toBeGreaterThan(2)
  fireEvent.click(screen.getByRole('button',{name:'Data & privacy'}))
  expect(screen.getByText('2')).toBeTruthy()
  expect(screen.getByText('6')).toBeTruthy()
  expect(screen.getByText('Session only')).toBeTruthy()
})
it('shows GitHub account metadata and refreshes the authorized repository list',()=>{
  const refresh=vi.fn()
  render(<Fixture github={{status:'connected',login:'octocat',repositories:[{id:1,fullName:'octocat/test',defaultBranch:'main',private:true}],refresh}}/>)
  fireEvent.click(screen.getByRole('button',{name:'GitHub'}))
  expect(screen.getByText('octocat')).toBeTruthy()
  expect(screen.getByText('Connected')).toBeTruthy()
  expect(screen.getByText('1')).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'Refresh'}))
  expect(refresh).toHaveBeenCalledOnce()
})
it('uses safe defaults if storage data is corrupt or stale',()=>{
  localStorage.setItem('fathom-cloud-settings-v1',JSON.stringify({initialPanel:'bad',showFileExplorer:'yes'}))
  expect(readCloudPreferences()).toEqual(defaultCloudPreferences)
  localStorage.setItem('fathom-cloud-settings-v1','invalid')
  expect(readCloudPreferences()).toEqual(defaultCloudPreferences)
})
