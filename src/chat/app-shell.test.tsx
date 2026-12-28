// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ChatApp from './ChatApp'
import WorkspaceDialog from './WorkspaceDialog'

beforeEach(() => {
  localStorage.clear()
  history.replaceState(null,'','/app')
  vi.stubGlobal('crypto',{randomUUID:()=> 'fixture'})
  vi.stubGlobal('matchMedia',()=>({matches:false,addEventListener(){},removeEventListener(){}}))
  Element.prototype.scrollTo = vi.fn()
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open','') }
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open') }
})
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.restoreAllMocks()})

it('keeps the mobile drawer and background out of navigation when hidden, with focus return',()=>{
  vi.stubGlobal('matchMedia',(query:string)=>({matches:query==='(max-width:800px)',addEventListener(){},removeEventListener(){}}))
  const { container } = render(<ChatApp/>)
  const drawer=container.querySelector('#fc-navigation')!
  const main=container.querySelector('.fc-main-wrap')!
  const open=screen.getByRole('button',{name:'Open navigation'})
  expect(drawer.hasAttribute('inert')).toBe(true)
  expect(main.hasAttribute('inert')).toBe(false)
  open.focus()
  fireEvent.click(open)
  expect(drawer.hasAttribute('inert')).toBe(false)
  expect(main.hasAttribute('inert')).toBe(true)
  expect(open.getAttribute('aria-expanded')).toBe('true')
  const close=within(drawer as HTMLElement).getByRole('button',{name:'Close sidebar'})
  expect(document.activeElement).toBe(close)
  fireEvent.click(close)
  expect(drawer.hasAttribute('inert')).toBe(true)
  expect(main.hasAttribute('inert')).toBe(false)
  expect(open.getAttribute('aria-expanded')).toBe('false')
  expect(document.activeElement).toBe(open)
})

it('labels the native dialog, focuses its search field, restores opener on close',()=>{
  render(<ChatApp/>)
  const opener=screen.getByRole('button',{name:'Search conversations'})
  opener.focus()
  fireEvent.click(opener)
  const dialog=screen.getByRole('dialog',{name:'Search conversations'})
  const search=within(dialog).getByRole('textbox',{name:'Search messages or choose an action'})
  expect(document.activeElement).toBe(search)
  fireEvent.click(within(dialog).getByRole('button',{name:'Close dialog'}))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.activeElement).toBe(opener)
})

it('dismisses a stale modal when browser navigation changes the route',()=>{
  render(<ChatApp/>)
  fireEvent.click(screen.getByRole('button',{name:'Open profile and settings'}))
  fireEvent.click(screen.getByRole('link',{name:/Privacy & data/}))
  fireEvent.click(screen.getByRole('button',{name:'Clear local data'}))
  expect(screen.getByRole('dialog',{name:'Confirm action'})).toBeTruthy()
  act(()=>{
    history.pushState(null,'','/app')
    dispatchEvent(new PopStateEvent('popstate'))
  })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('textbox',{name:'Message Fathom'})).toBeTruthy()
})

it('restores focus to a visible navigation control on mobile/desktop resize',()=>{
  let mobile=true
  let resize: (()=>void)|undefined
  vi.stubGlobal('matchMedia',(query:string)=>({
    get matches(){return query==='(max-width:800px)' && mobile},
    addEventListener(_event:string,fn:()=>void){if(query==='(max-width:800px)')resize=fn},
    removeEventListener(){},
  }))
  const {container}=render(<ChatApp/>)
  const drawer=container.querySelector('#fc-navigation')!
  const open=screen.getByRole('button',{name:'Open navigation'})
  fireEvent.click(open)
  expect(document.activeElement).toBe(screen.getByRole('button',{name:'Close sidebar'}))
  act(()=>{mobile=false;resize?.()})
  expect(drawer.hasAttribute('inert')).toBe(false)
  expect(open.getAttribute('aria-expanded')).toBe('false')
  const collapse=screen.getByRole('button',{name:'Collapse sidebar'})
  expect(document.activeElement).toBe(collapse)
  act(()=>{mobile=true;resize?.()})
  expect(drawer.hasAttribute('inert')).toBe(true)
  expect(document.activeElement).toBe(open)
})

it('falls back to workspace main focus if the dialog opener was removed',()=>{
  function Surface({ opener, dialog }: { opener: boolean; dialog: boolean }) {
    return <><main id="fc-main" tabIndex={-1}>{opener && <button>Opener</button>}</main>
      {dialog && <WorkspaceDialog title="Fixture" close={()=>{}}><p>Dialog content</p></WorkspaceDialog>}</>
  }
  const {rerender}=render(<Surface opener dialog={false}/>)
  screen.getByRole('button',{name:'Opener'}).focus()
  rerender(<Surface opener dialog/>)
  expect(document.activeElement).toBe(screen.getByRole('button',{name:'Close dialog'}))
  rerender(<Surface opener={false} dialog/>)
  rerender(<Surface opener={false} dialog={false}/>)
  expect(document.activeElement).toBe(screen.getByRole('main'))
})

it('opens the keyboard command palette and dismisses its native cancel event',()=>{
  render(<ChatApp/>)
  const composer=screen.getByRole('textbox',{name:'Message Fathom'})
  composer.focus()
  fireEvent.keyDown(composer,{key:'k',ctrlKey:true})
  const dialog=screen.getByRole('dialog',{name:'Go somewhere'})
  expect(document.activeElement).toBe(within(dialog).getByRole('textbox',{name:'Search messages or choose an action'}))
  const cancel=new Event('cancel',{bubbles:false,cancelable:true})
  fireEvent(dialog,cancel)
  expect(cancel.defaultPrevented).toBe(true)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.activeElement).toBe(composer)
})
