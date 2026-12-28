import { useRef, useState } from 'react'
import { accountFetch, useAccount } from './account'
import type { ChatDocument, Conversation, Project } from './domain'
import './projects.css'

type Result = { id:string; revision:string }
type Settings = Pick<Project,'name'|'description'|'instructions'|'memory'>
type Change = ({type:'settings'} & Settings) | {type:'archive'|'pin';value:boolean} | {type:'remove';file:string}

export function useProjects(reload:()=>Promise<void>) {
  const {client} = useAccount()
  const [error,setError] = useState('')
  const [progress,setProgress] = useState('')
  const running = useRef(false)
  async function request(path:string,method:string,body:object) {
    if (!client) throw Error('Sign in to manage projects.')
    const response = await accountFetch(client,path,{method,body:body instanceof File ? body : JSON.stringify(body),
      signal:AbortSignal.timeout(body instanceof File ? 120000 : 20000)})
    const data = await response.json()
    if (!response.ok) throw Error(data.error || 'Project request failed. Reload and retry.')
    return data as Result
  }
  async function run(action:()=>Promise<Result>) {
    if (running.current) return
    running.current=true
    setError('')
    setProgress('Saving project…')
    try {
      const result = await action()
      await reload()
      return result
    } catch(e) {
      setError(e instanceof Error ? e.message : 'Could not save project. Please retry.')
      await reload()
    } finally {
      setProgress('')
      running.current=false
    }
  }
  const create = (name:string,description:string) => run(()=>request('/api/projects','POST',{name,description}))
  const change = (p:Project,change:Change|null) => run(()=>request('/api/projects/'+p.id,change?'PATCH':'DELETE',{...change,revision:p.revision}))
  const upload = (p:Project,files:File[]) => run(async()=>{
    if (files.length+p.files.length>6) throw Error('Choose up to six files per project.')
    let revision=p.revision!
    for (const file of files) {
      if (!file.size || file.size>4194304) throw Error('Choose nonempty files up to 4 MiB each.')
      setProgress('Processing '+file.name+'…')
      const staged=await request('/api/documents?name='+encodeURIComponent(file.name),'POST',file)
      const saved=await request('/api/projects/'+p.id,'PATCH',{revision,type:'attach',file:staged.id})
      revision=saved.revision
    }
    return {id:p.id,revision}
  })
  return {create,change,upload,busy:!!progress,status:error
    ? <div className="fc-banner" role="alert">{error} <button onClick={()=>setError('')}>Dismiss</button></div>
    : progress && <div role="status" className="fc-banner">{progress}</div>}
}

export function ProjectPanel({project:p,api,chats,start,go,move,preview,confirm}:{
  project:Project;api:ReturnType<typeof useProjects>;chats:Conversation[]
  start:()=>void;go:(path:string)=>void;move:(id:string)=>void;preview:(doc:ChatDocument)=>void
  confirm:(label:string,action:()=>void)=>void
}) {
  const [draft,setDraft]=useState<Project>()
  const value=draft || p
  const stale=draft && draft.revision!==p.revision
  const locked=api.busy || !!draft
  const members=chats.filter(c=>c.projectId===p.id)
  return <section className="fc-section fc-project">
    <button className="fc-memory-settings" onClick={()=>go('/app/projects')}>← Projects</button>
    <h1>{p.name}</h1><p className="fc-section-subtitle">{p.description}</p>
    <div className="fc-inline-actions">
      {!p.archived && <><button className="fc-button" onClick={start} disabled={locked}>New project chat</button>
        <button disabled={locked} onClick={()=>void api.change(p,{type:'pin',value:!p.pinned})}>{p.pinned?'Unpin':'Pin'}</button></>}
      <button disabled={locked} onClick={()=>void api.change(p,{type:'archive',value:!p.archived})}>{p.archived?'Restore':'Archive'}</button>
      <button disabled={locked} onClick={()=>confirm('Delete “'+p.name+'” and its files and artifacts? Conversations and existing replies will stay in your history.',async()=>{
        if(await api.change(p,null)) go('/app/projects')
      })}>Delete project</button>
    </div>
    {p.archived ? <p>Archived. Restore this project to edit it or continue chatting.</p> :
      <fieldset disabled={api.busy} className="fc-settings-group">
        <h2>Project settings</h2>
        <label>Project name<input value={value.name} maxLength={80} onChange={e=>setDraft({...value,name:e.target.value})}/></label>
        <label>Description<input value={value.description} maxLength={500} onChange={e=>setDraft({...value,description:e.target.value})}/></label>
        <label>Project instructions<textarea maxLength={4000} value={value.instructions} onChange={e=>setDraft({...value,instructions:e.target.value})}/></label>
        <label className="fc-setting-line">Use account memory<input type="checkbox" checked={value.memory} onChange={e=>setDraft({...value,memory:e.target.checked})}/></label>
        <p>Instructions, relevant file excerpts and eligible memories go to your selected chat provider. Memory must also be enabled in Explore. Web and image requests skip project context.</p>
        {stale && <p role="alert">Another device changed this project. Cancel to see the latest version.</p>}
        {draft && <div className="fc-inline-actions"><button disabled={api.busy} onClick={()=>setDraft(undefined)}>Cancel</button>
          <button className="fc-button" disabled={api.busy || stale || !value.name.trim()} onClick={async()=>{
            const {name,description,instructions,memory}=value
            if(await api.change(p,{type:'settings',name,description,instructions,memory})) setDraft(undefined)
          }}>Save changes</button></div>}
      </fieldset>}
    <div className="fc-settings-group"><h2>Files · {p.files.length}/6</h2>
      {!p.archived && <label>Add project files · 4 MiB each<input aria-label="Add project files" type="file" multiple disabled={locked||p.files.length>=6}
        onChange={e=>{const files=Array.from(e.target.files||[]);e.target.value='';if(files.length)void api.upload(p,files)}}/></label>}
      {p.files.map(f=><div key={f.id} className="fc-row">
        <button onClick={()=>preview({...f,bytes:f.size})}>{f.name}</button>
        {!p.archived && <button disabled={locked} onClick={()=>confirm('Remove '+f.name+' from this project? Existing replies remain in history.',()=>void api.change(p,{type:'remove',file:f.id}))}>Remove</button>}
      </div>)}
    </div>
    <div className="fc-settings-group"><h2>Conversations</h2>
      {!p.archived && <select aria-label="Add existing conversation" value="" disabled={locked} onChange={e=>move(e.target.value)}>
        <option value="" disabled>Add existing conversation</option>
        {chats.filter(c=>c.projectId!==p.id).map(c=><option key={c.id} value={c.id}>{c.title}{c.projectId?' · Move here':''}</option>)}
      </select>}
      {members.map(c=><button className="fc-row" key={c.id} onClick={()=>go('/app/chat/'+c.id)}>{c.title}</button>)}
      {!members.length && <p>No project conversations yet.</p>}
    </div>
  </section>
}
