import { useEffect, useState } from 'react'
import { Download, Edit3 } from 'lucide-react'
import { accountFetch, useAccount } from './account'
import './images.css'

export default function ImageResult({ chat, id, prompt, edit }: {
  chat: string; id: string; prompt: string; edit?: () => void
}) {
  const { client } = useAccount()
  const [asset, setAsset] = useState<{ url: string; filename: string }>()
  const [failed, setFailed] = useState(false)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (!client) return
    const controller = new AbortController()
    let url = ''
    setAsset(undefined)
    setFailed(false)
    async function load() {
      const response = await accountFetch(client!, '/api/chats/' + chat + '/images/' + id, {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(35000)]), redirect: 'error',
      })
      if (!response.ok) throw new Error()
      const blob = await response.blob()
      if (!/^image\/(png|jpeg|webp)$/.test(blob.type)) throw new Error()
      if (!controller.signal.aborted) {
        url = URL.createObjectURL(blob)
        setAsset({ url, filename: 'fathom-' + id + '.' + blob.type.split('/')[1] })
      }
    }
    void load().catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url) }
  }, [client, chat, id, attempt])
  if (failed) return <button onClick={() => retry(n => n + 1)}>Image unavailable · Reload image</button>
  if (!asset) return <small role="status">Loading image…</small>
  return <div className="fc-result">
    <img src={asset.url} alt={prompt || 'Generated image'} onError={() => setFailed(true)} />
    <a href={asset.url} download={asset.filename}><Download size={15}/> Download</a>
    {edit && <button onClick={edit}><Edit3 size={15}/> Edit image</button>}
  </div>
}
