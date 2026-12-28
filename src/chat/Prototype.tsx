import { useEffect, useRef, useState } from 'react'
import { prototype } from './prototype'

export default function Prototype({ content }: { content: string }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const el = frame.current!
    let worker: Worker | undefined,
      port: MessagePort | undefined,
      timer = 0
    const cleanup = () => {
      clearTimeout(timer)
      worker?.terminate()
      port?.close()
      el.onload = null
    }
    const fail = () => {
      cleanup()
      setError(
        'Script stopped. This offline preview supports basic controls only. Check the source or download the HTML.',
      )
    }
    try {
      const { html, js } = prototype(content, crypto.randomUUID().replaceAll('-', ''))
      el.onload = () => {
        if (!js) return
        const channel = new MessageChannel()
        port = channel.port1
        let ready = false
        port.onmessage = ({ data }) => {
          if (!data.nodes && !ready) return
          if (data.nodes) {
            worker = new Worker(new URL('./prototype.worker.ts', import.meta.url), { type: 'module' })
            worker.onerror = fail
            worker.onmessage = ({ data }) => {
              clearTimeout(timer)
              if (!data) return fail()
              ready = true
              port?.postMessage(data)
            }
          }
          clearTimeout(timer)
          timer = window.setTimeout(fail, ready ? 1500 : 10000)
          worker?.postMessage({ ...data, js: data.nodes ? js : undefined })
        }
        el.contentWindow?.postMessage('start', '*', [channel.port2])
      }
      el.srcdoc = html
    } catch {
      fail()
    }
    return cleanup
  }, [content])
  return (
    <>
      {error && <p role="alert">{error}</p>}
      <iframe
        ref={frame}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        title="Offline interactive preview"
      />
    </>
  )
}
