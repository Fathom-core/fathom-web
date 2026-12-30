import { useEffect, useRef, useState } from 'react'
import type { MouseEvent } from 'react'
import './surface-switcher.css'

type Surface = 'cloud' | 'chat'
const destinations={cloud:'/cloud',chat:'/app'} as const

export default function SurfaceSwitcher({surface}: {surface:Surface}) {
  const [selected,setSelected]=useState(surface)
  const timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined)
  const pending=useRef(false)
  useEffect(()=>{
    const restore=(event:PageTransitionEvent)=>{
      if(!event.persisted)return
      pending.current=false
      if(timer.current!==undefined)clearTimeout(timer.current)
      setSelected(surface)
    }
    window.addEventListener('pageshow',restore)
    return()=>{
      window.removeEventListener('pageshow',restore)
      if(timer.current!==undefined)clearTimeout(timer.current)
    }
  },[surface])
  function switchTo(event:MouseEvent<HTMLAnchorElement>,target:Surface) {
    // Preserve native navigation for modified clicks, open-in-new-tab and no JS.
    if(event.button!==0||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey)return
    event.preventDefault()
    if(pending.current||target===surface)return
    if(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches){
      window.location.assign(destinations[target])
      return
    }
    pending.current=true
    setSelected(target)
    timer.current=setTimeout(()=>window.location.assign(destinations[target]),160)
  }
  return <nav className={'fathom-surface-switch '+(selected==='chat'?'is-chat':'is-cloud')} aria-label="Switch between Chat and Cloud">
    <span className="fathom-surface-indicator" aria-hidden="true"/>
    <a href={destinations.cloud} aria-current={surface==='cloud'?'page':undefined} onClick={e=>switchTo(e,'cloud')}>Cloud</a>
    <a href={destinations.chat} aria-current={surface==='chat'?'page':undefined} onClick={e=>switchTo(e,'chat')}>Chat</a>
  </nav>
}
