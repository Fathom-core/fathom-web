import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import { FileUp, FolderOpen, X } from 'lucide-react'
import { importProject, sourcesFromDrop, sourcesFromFiles } from './project-import'
import type { ImportedProject } from './project-import'
import './project-import.css'
export type { ImportedProject } from './project-import'

export default function ProjectImport({project,onChange,onBusyChange}: {
  project: ImportedProject|null
  onChange: (next:ImportedProject|null)=>void
  onBusyChange?: (busy:boolean)=>void
}){
  const files = useRef<HTMLInputElement>(null)
  const folder = useRef<HTMLInputElement>(null)
  const active = useRef<AbortController|null>(null)
  const [dragging,setDragging] = useState(false)
  const [busy,setBusy] = useState(false)
  const [failed,setFailed] = useState<ImportedProject|null>(null)
  const [error,setError] = useState('')
  const dropDepth = useRef(0)
  useEffect(() => {
    folder.current?.setAttribute('webkitdirectory','')
    return () => { active.current?.abort(); active.current=null; onBusyChange?.(false) }
    // The importing panel owns its own lifecycle; parent callbacks may change.
  }, [])
  const setWorking=(value:boolean)=>{setBusy(value);onBusyChange?.(value)}
  function cancel() {
    active.current?.abort();active.current=null;setWorking(false)
  }
  async function begin(read:(signal:AbortSignal)=>ReturnType<typeof sourcesFromFiles>) {
    active.current?.abort()
    const operation = new AbortController()
    active.current=operation;setWorking(true);setFailed(null);setError('')
    try {
      const source = await read(operation.signal)
      const result=await importProject(source,operation.signal)
      if(active.current!==operation)return
      if(!result.importedCount) {
        setFailed(result);setError('No supported text files found. Choose another file or folder.')
      } else onChange(result)
    } catch(error) {
      if(active.current===operation && !operation.signal.aborted) setError(error instanceof Error ? error.message : 'Could not import those files.')
    } finally {
      if(active.current===operation) { active.current=null;setWorking(false) }
    }
  }
  const choose=(event:ChangeEvent<HTMLInputElement>)=>{
    const selection=Array.from(event.currentTarget.files||[])
    event.currentTarget.value=''
    if(selection.length)void begin(()=>sourcesFromFiles(selection))
  }
  const summary=failed||project
  return <section className="cw-project-import" aria-label="Import a local project">
    <input ref={files} type="file" multiple aria-label="Select project files" hidden onChange={choose}/>
    <input ref={folder} type="file" multiple aria-label="Select project folder" hidden onChange={choose}/>
    <div className={'cw-project-drop'+(dragging?' is-dragging':'')+(project?' has-project':'')} onDragEnter={event=>{event.preventDefault();dropDepth.current++;setDragging(true)}} onDragOver={event=>{event.preventDefault();event.dataTransfer.dropEffect='copy'}} onDragLeave={event=>{event.preventDefault();dropDepth.current--;if(dropDepth.current<=0){dropDepth.current=0;setDragging(false)}}} onDrop={event=>{event.preventDefault();event.stopPropagation();dropDepth.current=0;setDragging(false);const transfer=event.dataTransfer;void begin(signal=>sourcesFromDrop(transfer,signal))}}>
      <div className="cw-project-drop-icon"><FileUp size={22}/></div>
      <div className="cw-project-import-copy">
        <strong>{busy?'Reading your project…':project?'Local project selected':'Drag a file or folder here'}</strong>
        <small>{busy?'Reading supported text files on this device.':project?`${project.name} · ${project.importedCount} file${project.importedCount===1?'':'s'} · ${Math.max(1,Math.ceil(project.bytes/1024))} KiB`:'Or choose existing code to start working locally.'}</small>
      </div>
      <div className="cw-project-import-actions">
        {busy?<button type="button" onClick={cancel}>Cancel import</button>:<>
          <button type="button" onClick={()=>files.current?.click()}><FileUp size={15}/> {project?'Replace files':'Files'}</button>
          <button type="button" onClick={()=>folder.current?.click()}><FolderOpen size={15}/> Folder</button>
          {project&&<button type="button" className="cw-import-remove" title="Remove imported project" aria-label="Remove imported project" onClick={()=>{setFailed(null);setError('');onChange(null)}}><X size={16}/></button>}
        </>}
      </div>
    </div>
    {busy&&<div role="status" className="cw-project-import-status">Importing locally. No files are being sent to a server.</div>}
    {error&&<p role="alert" className="cw-project-import-error">{error}</p>}
    {summary&&summary.ignoredCount>0&&<details className="cw-project-import-warnings"><summary>{summary.ignoredCount} item{summary.ignoredCount===1?'':'s'} skipped or not scanned</summary><ul>{summary.warnings.map((warning,i)=><li key={i}>{warning}</li>)}</ul>{summary.ignoredCount>summary.warnings.length&&<small>Additional skipped items are not listed.</small>}</details>}
    <small className="cw-project-import-hint">UTF-8 text files only · Up to 120 files, 1 MiB total · Private files and dependency folders are excluded.</small>
  </section>
}
