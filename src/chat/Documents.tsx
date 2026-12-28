import { Children, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Download, FileText, X } from 'lucide-react'
import { accountCredential, accountFetch, useAccount } from './account'
import type { ChatDocument, DocumentSource, Message } from './domain'
import './documents.css'

type Draft = { token: string; file: File; status: string; error?: string; saved?: ChatDocument; request?: XMLHttpRequest }
type Preview = ChatDocument & { index?: number }
type Chunk = { label: string; text: string }
// Vercel's catch-all API rewrite accepts this collection route without a trailing slash.
const endpoint = '/api/documents'

export function useDocuments(key: string) {
  const {client} = useAccount()
  const cache = useRef(new Map<string,Draft[]>())
  const queue = useRef<Promise<void>>(Promise.resolve())
  const [, refresh] = useState(0)
  const [selected, select] = useState<Preview>()
  const drafts = cache.current.get(key) || []
  const update = (items: Draft[]) => { cache.current.set(key,items); refresh(v=>v+1) }
  useEffect(() => { select(undefined) }, [key])

  async function upload(item: Draft) {
    item.error = undefined
    item.status = 'Uploading…'
    refresh(v=>v+1)
    try {
      if(!client)throw Error('Sign in again to upload.')
      const credential=await accountCredential(client)
      credential.assertCurrent()
      if (!cache.current.get(key)?.includes(item)) return
      const request = item.request = new XMLHttpRequest()
      request.open('POST', endpoint+'?name='+encodeURIComponent(item.file.name))
      request.setRequestHeader('Authorization','Bearer '+credential.token)
      request.setRequestHeader('Content-Type','application/octet-stream')
      request.timeout = 90000
      request.responseType = 'json'
      request.upload.onprogress = event => {
        item.status = event.loaded >= item.file.size ? 'Processing…' : 'Uploading '+Math.floor(100*event.loaded/item.file.size)+'%'
        refresh(v=>v+1)
      }
      await new Promise<void>(resolve => {
        request.onloadend = () => {
          try{credential.assertCurrent()}catch(e){item.error=e instanceof Error?e.message:'Account changed.';refresh(v=>v+1);resolve();return}
          if (request.status === 200 && request.response?.id) {
            item.saved = request.response
            item.status = 'Ready'
          } else item.error = request.response?.error || 'Upload interrupted.'
          refresh(v=>v+1)
          resolve()
        }
        request.send(item.file)
      })
    } catch (e) {
      item.error = e instanceof Error ? e.message : 'Upload failed.'
      refresh(v=>v+1)
    }
  }

  function schedule(item: Draft) {
    item.error = undefined
    item.status = 'Waiting…'
    refresh(v=>v+1)
    queue.current = queue.current.catch(()=>{}).then(async()=> {
      if (cache.current.get(key)?.includes(item)) await upload(item)
    })
  }

  function add(files:File[]) {
    const next = [...(cache.current.get(key) || [])]
    for (const file of files) {
      if (!client) return 'Sign in to upload documents.'
      if (next.length >= 6) return 'Attach up to six files.'
      if (!file.size || file.size > 4194304) return 'Choose a nonempty file up to 4 MiB.'
      const item = {token:crypto.randomUUID(),file,status:'Waiting…'}
      next.push(item)
      update(next)
      schedule(item)
    }
    return ''
  }
  function remove(item:Draft) {
    item.request?.abort()
    update(drafts.filter(d=>d!==item))
    if (client && item.saved) void accountFetch(client,endpoint+'/'+item.saved.id,{method:'DELETE'}).catch(()=>{})
  }
  function cards(busy:boolean) {
    return drafts.length ? <div className="fc-docs">{drafts.map(d=><div key={d.token} className="fc-doc">
      <button disabled={!d.saved} onClick={()=>select(d.saved)}><FileText size={16}/><span>{d.file.name}<small role="status">{d.error || d.status}</small></span></button>
      {d.error && <button disabled={busy} onClick={()=>schedule(d)}>Retry</button>}
      <button disabled={busy} aria-label={'Remove '+d.file.name} onClick={()=>remove(d)}><X size={14}/></button>
    </div>)}</div> : null
  }
  function sources(m:Message) {
    return <>
      {m.documents?.map(d=><button key={d.id} className="fc-doc-link" onClick={()=>select(d)}><FileText size={15}/>{d.name}</button>)}
      {!!m.documentSources?.length && <details className="fc-doc-sources">
        <summary>{m.documentSources.length} file excerpts{m.partialDocuments ? ' · Partial coverage' : ''}</summary>
        {m.documentSources.map((d,i)=>d.deleted?<span key={i}>[D{i+1}] Deleted file</span>:<button className="fc-doc-link" key={i} onClick={()=>select({...d,bytes:0})}>[D{i+1}] {d.name} · {d.label}</button>)}
      </details>}
    </>
  }
  function cite(children:ReactNode, refs?:DocumentSource[]) {
    if (!refs?.length) return children
    return Children.map(children, child=>typeof child !== 'string' ? child : child.split(/(\[D\d+\])/g).map((part,i)=>{
      if (!(i%2)) return part
      const source = refs[Number(part.slice(2,-1))-1]
      return source?.deleted ? <span key={i}>[Deleted file]</span> : source ? <button key={i} className="fc-doc-link" onClick={()=>select({...source,bytes:0})}>{source.name} · {source.label}</button> : '[unverified reference]'
    }))
  }
  return { add, cards, sources, cite, select, clear:()=>update([]), drafts,
    preview:selected && <DocumentPreview key={selected.id} file={selected} close={()=>select(undefined)}/> }
}

function DocumentPreview({file,close}:{file:Preview;close:()=>void}) {
  const {client} = useAccount()
  const dialog = useRef<HTMLDialogElement>(null)
  const [chunks,setChunks] = useState<Chunk[]>([])
  const [error,setError] = useState('')
  const [page,setPage] = useState(file.index ?? 0)
  const [attempt,retry] = useState(0)
  useEffect(()=>{
    const el = dialog.current!
    el.showModal()
    return ()=>el.close()
  },[])
  useEffect(()=>{
    if (!client) return
    setError('')
    setChunks([])
    const controller = new AbortController()
    void accountFetch(client,endpoint+'/'+file.id,{signal:controller.signal}).then(async r=>{
      if (!r.ok) throw new Error()
      const result=await r.json()
      if(!Array.isArray(result.chunks)||!result.chunks.length) throw new Error()
      if(controller.signal.aborted)return
      setChunks(result.chunks)
      setPage(old=>Math.max(0,Math.min(old,result.chunks.length-1)))
    }).catch(()=>{ if (!controller.signal.aborted) setError('Preview unavailable.') })
    return ()=>controller.abort()
  },[file.id,client,attempt])
  async function download() {
    try {
      const r = await accountFetch(client!,endpoint+'/'+file.id+'/download')
      if (!r.ok) throw new Error()
      const link = document.createElement('a')
      link.href = (await r.json()).url
      if (link.protocol !== 'https:') throw new Error()
      link.referrerPolicy = 'no-referrer'
      link.download = file.name
      link.click()
    } catch { setError('Download unavailable.') }
  }
  return <dialog className="fc-modal fc-doc-preview" ref={dialog} onCancel={close}>
    <header><h2>{file.name}</h2><button aria-label="Close preview" onClick={close}><X size={18}/></button></header>
    <section>
      {error && <button onClick={()=>retry(v=>v+1)}>{error} Retry preview</button>}
      {chunks.length ? <>
        <select aria-label="Document location" value={page} onChange={e=>setPage(Number(e.target.value))}>
          {chunks.map((c,i)=><option key={i} value={i}>{i+1} · {c.label}</option>)}
        </select>
        <pre key={page}>{chunks[page]?.text}</pre>
        <footer><button disabled={!page} onClick={()=>setPage(page-1)}>Previous</button>
          <button disabled={page>=chunks.length-1} onClick={()=>setPage(page+1)}>Next</button>
          <button onClick={download}><Download size={15}/> Download</button></footer>
      </> : !error && 'Loading preview…'}
    </section>
  </dialog>
}
