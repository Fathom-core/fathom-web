import {useLayoutEffect, useRef, useState} from 'react'
import type {KeyboardEvent, PointerEvent, RefObject} from 'react'

const handleWidth = 8
// Keep both surfaces useful, even at the smallest split-view breakpoint.
function bounds(available: number) {
  const minChat = Math.min(240, available * .42)
  const minInspector = Math.min(290, available * .45)
  return {min: minChat, max: available-minInspector}
}
function clamp(value: number, available: number) {
  const {min,max} = bounds(available)
  return Math.min(max, Math.max(min,value))
}

export default function WorkspaceDivider({body,chat,onResize}: {
  body: RefObject<HTMLDivElement|null>
  chat: RefObject<HTMLElement|null>
  onResize: (inspectorPercent:number)=>void
}) {
  const divider = useRef<HTMLDivElement>(null)
  const drag = useRef<{pointerId:number;clientX:number;chatWidth:number}|null>(null)
  const [dragging,setDragging] = useState(false)
  const [range,setRange] = useState({now:47,min:30,max:70})
  const availableWidth=()=>Math.max(0,(body.current?.getBoundingClientRect().width??0)-handleWidth)
  const updateRange=()=>{
    const available=availableWidth()
    const actual=chat.current?.getBoundingClientRect().width??0
    if(available<=0||actual<=0)return
    const {min,max}=bounds(available)
    setRange({now:Math.round(clamp(actual,available)/available*100),min:Math.round(min/available*100),max:Math.round(max/available*100)})
  }
  useLayoutEffect(()=>{
    updateRange()
    if(typeof ResizeObserver==='undefined'||!body.current||!chat.current)return
    const observer=new ResizeObserver(updateRange)
    observer.observe(body.current);observer.observe(chat.current)
    return()=>observer.disconnect()
    // Refs stay stable for the lifetime of the visible split.
  },[body,chat])
  const resize=(width:number)=>{
    const available=availableWidth()
    if(available<=0)return
    const next=clamp(width,available)
    const {min,max}=bounds(available)
    setRange({now:Math.round(next/available*100),min:Math.round(min/available*100),max:Math.round(max/available*100)})
    onResize(100-next/available*100)
  }
  const begin=(event:PointerEvent<HTMLDivElement>)=>{
    if(event.button!==0||drag.current||availableWidth()<=0||!chat.current)return
    event.preventDefault()
    drag.current={pointerId:event.pointerId,clientX:event.clientX,chatWidth:chat.current.getBoundingClientRect().width}
    event.currentTarget.setPointerCapture?.(event.pointerId)
    setDragging(true)
  }
  const move=(event:PointerEvent<HTMLDivElement>)=>{
    const start=drag.current
    if(!start||event.pointerId!==start.pointerId)return
    resize(start.chatWidth+(event.clientX-start.clientX))
  }
  const finish=(event:PointerEvent<HTMLDivElement>)=>{
    if(!drag.current||event.pointerId!==drag.current.pointerId)return
    drag.current=null
    if(event.currentTarget.hasPointerCapture?.(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId)
    setDragging(false)
  }
  const key=(event:KeyboardEvent<HTMLDivElement>)=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return
    event.preventDefault()
    const available=availableWidth()
    const current=chat.current?.getBoundingClientRect().width??0
    const {min,max}=bounds(available)
    const delta=event.shiftKey?80:24
    resize(event.key==='Home'?min:event.key==='End'?max:current+(event.key==='ArrowLeft'?-delta:delta))
  }
  return <div ref={divider} className="cw-splitter" role="separator" tabIndex={0}
    aria-label="Resize chat and workspace panel" aria-orientation="vertical" aria-controls="cw-workspace-conversation"
    aria-valuemin={range.min} aria-valuemax={range.max} aria-valuenow={range.now} aria-valuetext={`${range.now}% chat width`}
    data-dragging={dragging||undefined}
    onPointerDown={begin} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish} onKeyDown={key}/>
}
