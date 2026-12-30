// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import ProjectImport from './ProjectImport'
import type { ImportedProject } from './project-import'
afterEach(()=>cleanup())
it('opens both file pickers, imports a file, and allows removing it',async()=>{
  const busy=vi.fn()
  function Probe(){
    const [project,setProject]=useState<ImportedProject|null>(null)
    return <ProjectImport project={project} onChange={setProject} onBusyChange={busy}/>
  }
  render(<Probe/>)
  const files=screen.getByLabelText('Select project files')
  const folder=screen.getByLabelText('Select project folder')
  expect(folder.hasAttribute('webkitdirectory')).toBe(true)
  const pickFiles=vi.spyOn(files,'click').mockImplementation(()=>{})
  const pickFolder=vi.spyOn(folder,'click').mockImplementation(()=>{})
  fireEvent.click(screen.getByRole('button',{name:'Files'}))
  fireEvent.click(screen.getByRole('button',{name:'Folder'}))
  expect(pickFiles).toHaveBeenCalledOnce()
  expect(pickFolder).toHaveBeenCalledOnce()
  fireEvent.change(files,{target:{files:[new File(['hello'],'index.html')]}})
  await waitFor(()=>expect(screen.getByText('Local project selected')).toBeTruthy())
  expect(screen.getByText(/index · 1 file/)).toBeTruthy()
  expect(busy).toHaveBeenCalledWith(true)
  expect(busy).toHaveBeenCalledWith(false)
  fireEvent.click(screen.getByRole('button',{name:'Remove imported project'}))
  expect(screen.getByText('Drag a file or folder here')).toBeTruthy()
})
