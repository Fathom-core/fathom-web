import { isValidElement, lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
function PlainCode({ code }: { code: string; language: string }) {
  return <pre style={{ background: 'transparent', margin: 0, padding: '15px', fontSize: 12 }}><code>{code}</code></pre>
}
const HighlightedCode = lazy(() => import('./HighlightedCode').catch(() => ({ default: PlainCode })))

function textContent(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textContent).join('')
  if (isValidElement<{ children?: ReactNode }>(node)) return textContent(node.props.children)
  return ''
}

export default function CodeBlock({ children }: { children: ReactNode }) {
  const element = isValidElement<{ className?: string; children?: ReactNode }>(children) ? children : null
  const code = textContent(element?.props.children ?? children).replace(/\n$/, '')
  const language = element?.props.className?.replace('language-', '') || 'text'
  const [feedback, setFeedback] = useState<'idle' | 'copied' | 'failed'>('idle')
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const copyAttempt = useRef(0)
  useEffect(() => {
    setFeedback('idle')
    return () => { copyAttempt.current++; clearTimeout(timer.current) }
  }, [code])
  async function copy() {
    const attempt = ++copyAttempt.current
    clearTimeout(timer.current)
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable')
      await navigator.clipboard.writeText(code)
      if (copyAttempt.current === attempt) setFeedback('copied')
    } catch {
      if (copyAttempt.current === attempt) setFeedback('failed')
    }
    if (copyAttempt.current === attempt) timer.current = setTimeout(() => setFeedback('idle'), 3000)
  }
  return <div className="fc-code"><div className="fc-code-heading"><span>{language}</span><button type="button" onClick={() => void copy()} title={feedback === 'failed' ? 'Clipboard unavailable. Select code manually or retry.' : undefined}>{feedback === 'copied' ? 'Copied' : feedback === 'failed' ? 'Copy failed — retry' : 'Copy code'}</button><span role="status" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)' }}>{feedback === 'copied' ? 'Code copied.' : feedback === 'failed' ? 'Clipboard unavailable. Select the code to copy manually.' : ''}</span></div><Suspense fallback={<PlainCode code={code} language={language} />}><HighlightedCode code={code} language={language} /></Suspense></div>
}
