import { useEffect, useRef, useState } from 'react'
import { ArrowUp, Camera, ChevronDown, File, Image as ImageIcon, Mic, Paperclip, Sparkles, X } from 'lucide-react'
import { useAccount } from '../chat/account'
import { useProviders } from '../chat/Providers'
import ModelCatalogDropdown from '../chat/ModelCatalogDropdown'
import Dialog from '../chat/WorkspaceDialog'
import { Dictation } from '../chat/SpeechControls'
import { defaults } from '../chat/domain'
import { enterSends } from '../chat/compose-keys'
import '../chat/voice.css'

export type CloudAttachment = { id: string; file: File }
export type AttachmentSummary = { id: string; name: string; size: number }
const MAX_FILES = 6
const MAX_BYTES = 4 * 1024 * 1024
type Props = {
  prompt: string; setPrompt: (text: string) => void
  attachments: CloudAttachment[]; setAttachments: (files: CloudAttachment[]) => void
  onSend: (text: string, files: CloudAttachment[], model: string) => void
}
const formatSize = (size: number) => size < 1024 * 1024 ? `${Math.max(1, Math.ceil(size / 1024))} KB` : `${(size / 1024 / 1024).toFixed(1)} MB`

export default function CloudComposer({prompt,setPrompt,attachments,setAttachments,onSend}:Props) {
  const account = useAccount()
  const providers = useProviders(false)
  const [selected, setSelected] = useState('')
  const [modelOpen, setModelOpen] = useState(false)
  const [attachOpen, setAttachOpen] = useState(false)
  const [modelQuery, setModelQuery] = useState('')
  const [dictating, setDictating] = useState(false)
  const [notice, setNotice] = useState('')
  const input = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const photoPicker = useRef<HTMLInputElement>(null)
  const cameraPicker = useRef<HTMLInputElement>(null)
  const anchor = useRef<HTMLDivElement>(null)
  const models = providers.models
  const model = models.find(m => m.id === selected) || models.find(m=>m.id === providers.defaultModel)
  const hasImages = attachments.some(a=>a.file.type.startsWith('image/'))
  const validModel = model && (!hasImages || model.vision !== 'no') ? model : undefined
  useEffect(()=>{setSelected('');setModelOpen(false)},[account.user?.id])
  useEffect(()=>{
    const area = input.current
    if (area) { area.style.height='auto'; area.style.height=`${Math.min(area.scrollHeight,220)}px` }
  },[prompt,dictating])
  useEffect(()=>{
    if(!modelOpen)return
    const outside=(e:PointerEvent)=>{if(e.target instanceof Node&&!anchor.current?.contains(e.target))setModelOpen(false)}
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'){setModelOpen(false);anchor.current?.querySelector('button')?.focus()}}
    document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape)
    return ()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape)}
  },[modelOpen])
  function addFiles(files:FileList | File[]) {
    const next = [...attachments]
    let rejected = false
    for(const file of Array.from(files)) {
      if (file.size > MAX_BYTES || next.length >= MAX_FILES) { rejected = true; continue }
      if(next.some(a=>a.file.name===file.name&&a.file.size===file.size&&a.file.lastModified===file.lastModified))continue
      next.push({id:crypto.randomUUID?.() || String(Date.now())+Math.random(),file})
    }
    setAttachments(next)
    setNotice(rejected ? 'Attach up to six files, 4 MB each.' : '')
  }
  function chooseAttachment(ref: React.RefObject<HTMLInputElement | null>) {
    setAttachOpen(false)
    ref.current?.click()
  }
  function send(text=prompt) {
    if (!text.trim() && !attachments.length) return
    onSend(text,attachments,validModel?.name || '')
    setNotice('')
  }
  function finishDictation(text:string,submit:boolean) {
    setDictating(false)
    const combined=[prompt.trimEnd(),text].filter(Boolean).join(' ').slice(0,32000)
    setPrompt(combined)
    if(submit)send(combined)
    else requestAnimationFrame(()=>input.current?.focus())
  }
  return <div className="cw-composer-wrap">
    {dictating ? <Dictation config={{client:null,settings:{...defaults,recognition:''}}} draft={prompt}
      cancel={()=>setDictating(false)} done={finishDictation}
      fail={(error,text)=>{finishDictation(text,false);setNotice(error)}} /> :
      <form className="cw-chat-composer cw-chat-composer-rich" onSubmit={e=>{e.preventDefault();send()}}
        onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();addFiles(e.dataTransfer.files)}}>
        {attachments.length>0&&<div className="cw-compose-attachments">{attachments.map(a=><div className="cw-compose-attachment" key={a.id}>
          <File size={18}/><span><strong>{a.file.name}</strong><small>{formatSize(a.file.size)}</small></span>
          <button type="button" aria-label={`Remove ${a.file.name}`} onClick={()=>setAttachments(attachments.filter(item=>item.id!==a.id))}><X size={15}/></button>
        </div>)}</div>}
        <textarea ref={input} rows={1} aria-label="Ask Fathom agent" maxLength={32000} enterKeyHint="enter" value={prompt} placeholder="What would you like to build?"
          onChange={e=>setPrompt(e.target.value)} onKeyDown={e=>{
            const mobile = typeof matchMedia==='function'&&(matchMedia('(pointer: coarse)').matches||matchMedia('(max-width: 760px)').matches)
            if(enterSends(e,'enter',mobile)){e.preventDefault();send()}
          }} onPaste={e=>{if(e.clipboardData.files.length){e.preventDefault();addFiles(e.clipboardData.files)}}}/>
        <div className="cw-compose-toolbar">
          <div className="cw-compose-left"><input ref={picker} type="file" aria-label="Attach files" multiple hidden onChange={e=>{if(e.target.files)addFiles(e.target.files);e.target.value=''}}/>
            <input ref={photoPicker} type="file" aria-label="Select photos" accept="image/*" multiple hidden onChange={e=>{if(e.target.files)addFiles(e.target.files);e.target.value=''}}/>
            <input ref={cameraPicker} type="file" aria-label="Take photo" accept="image/*" capture="environment" hidden onChange={e=>{if(e.target.files)addFiles(e.target.files);e.target.value=''}}/>
            <button type="button" className="cw-compose-tool" title="Add files" aria-label="Add files" aria-haspopup="dialog" aria-expanded={attachOpen} onClick={()=>{setModelOpen(false);setAttachOpen(true)}}><Paperclip size={18}/></button>
            <button type="button" className="cw-compose-tool" title="Dictate message" aria-label="Dictate message" onClick={()=>{setNotice('');setDictating(true)}}><Mic size={18}/></button>
          </div>
          <div className="cw-compose-right"><div className="cw-model-anchor" ref={anchor}>
            <button type="button" className="cw-model-picker" aria-label="Choose model" aria-expanded={modelOpen} onClick={()=>{setModelQuery('');setModelOpen(v=>!v)}}><Sparkles size={14}/><span>{validModel?.name || 'Choose model'}</span><ChevronDown size={14}/></button>
            {modelOpen&&<ModelCatalogDropdown models={models} query={modelQuery} setQuery={setModelQuery} activeModel={validModel?.id || ''} favorites={providers.favoriteModels} busy={providers.busy} working={false} hasImages={hasImages}
              onSelect={id=>{setSelected(id);setModelOpen(false);anchor.current?.querySelector('button')?.focus()}} onConnect={()=>{location.href=account.user?'/app/settings/providers':'/login'}} />}
          </div><button className="cw-compose-send" type="submit" aria-label="Send task" disabled={!prompt.trim()&&!attachments.length}><ArrowUp size={18}/></button></div>
        </div>
      </form>}
    {attachOpen&&<Dialog title="Add to workspace" variant="attach" close={()=>setAttachOpen(false)}>
      <div className="fc-attach-sheet"><div className="fc-attach-grid">
        <button type="button" onClick={()=>chooseAttachment(cameraPicker)}><Camera size={22}/><span>Camera</span></button>
        <button type="button" onClick={()=>chooseAttachment(photoPicker)}><ImageIcon size={22}/><span>Photos</span></button>
        <button type="button" onClick={()=>chooseAttachment(picker)}><File size={22}/><span>Files</span></button>
      </div><p>Attach up to six files, 4 MB each. Files stay in this session.</p></div>
    </Dialog>}
    <p className="cw-compose-footnote">Local preview · Agent execution not connected{attachments.length>0?' · Files stay in this session':''}</p>
    {notice&&<p role="status" className="cw-compose-notice">{notice}</p>}
  </div>
}
