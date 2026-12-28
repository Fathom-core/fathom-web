import { lazy, Suspense } from 'react'
import PlainMarkdown from './PlainMarkdown'
import type { MarkdownProps } from './PlainMarkdown'

// The shared lazy module (and its CSS) is fetched just once when a visible
// answer contains math delimiters. Ordinary chat never needs KaTeX. If a chunk
// is unavailable, keep the original Markdown readable rather than crash.
const MathMarkdown = lazy(() => import('./MathMarkdown').catch(() => ({ default: PlainMarkdown })))

export default function MarkdownAnswer(props: MarkdownProps) {
  if (!props.children.includes('$')) return <PlainMarkdown {...props} />
  return <Suspense fallback={<PlainMarkdown {...props} />}><MathMarkdown {...props} /></Suspense>
}
