import ReactMarkdown from 'react-markdown'
import type { Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'

export type MarkdownProps = { children: string; components: Components }

export default function PlainMarkdown({ children, components }: MarkdownProps) {
  return <ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} components={components}>{children}</ReactMarkdown>
}
