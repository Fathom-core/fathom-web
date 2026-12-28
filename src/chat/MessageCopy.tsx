import { useEffect, useRef, useState } from 'react'
import { Check, Copy, AlertCircle } from 'lucide-react'

/** Only copy on an explicit user action; never fall back to hidden DOM selection. */
export async function copyToClipboard(text: string) {
  if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable')
  await navigator.clipboard.writeText(text)
}

export default function MessageCopy({ text, source = false }: { text: string; source?: boolean }) {
  const [feedback, setFeedback] = useState<'idle' | 'copied' | 'failed'>('idle')
  const attempt = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => {
    setFeedback('idle')
    return () => { attempt.current++; clearTimeout(timer.current) }
  }, [text])

  async function copy() {
    const current = ++attempt.current
    clearTimeout(timer.current)
    try {
      await copyToClipboard(text)
      if (attempt.current === current) setFeedback('copied')
    } catch {
      if (attempt.current === current) setFeedback('failed')
    }
    if (attempt.current === current) timer.current = setTimeout(() => setFeedback('idle'), 4000)
  }

  const label = feedback === 'copied' ? (source ? 'Source copied' : 'Message copied') : feedback === 'failed' ? 'Copy failed — retry' : source ? 'Copy source' : 'Copy'
  return <>
    <button type="button" title={label} aria-label={label} onClick={() => void copy()}>
      {source ? (feedback === 'copied' ? 'Copied' : feedback === 'failed' ? 'Retry copy' : 'Copy') : feedback === 'copied' ? <Check size={15} /> : feedback === 'failed' ? <AlertCircle size={15} /> : <Copy size={15} />}
    </button>
    <span role="status" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)' }}>
      {feedback === 'copied' ? label + '.' : feedback === 'failed' ? (source ? 'Clipboard unavailable. Select the source manually or retry.' : 'Clipboard unavailable. Select the message manually or retry.') : ''}
    </span>
  </>
}
