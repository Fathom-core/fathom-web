import { isValidElement } from 'react'
import type { ReactNode } from 'react'
import SyntaxHighlighter from 'react-syntax-highlighter/dist/esm/prism-light'
import javascript from 'react-syntax-highlighter/dist/esm/languages/prism/javascript'
import typescript from 'react-syntax-highlighter/dist/esm/languages/prism/typescript'
import python from 'react-syntax-highlighter/dist/esm/languages/prism/python'
import json from 'react-syntax-highlighter/dist/esm/languages/prism/json'
import css from 'react-syntax-highlighter/dist/esm/languages/prism/css'
import bash from 'react-syntax-highlighter/dist/esm/languages/prism/bash'
import { vscDarkPlus } from 'react-syntax-highlighter/dist/esm/styles/prism'

for (const [name, grammar] of Object.entries({ javascript, typescript, python, json, css, bash })) SyntaxHighlighter.registerLanguage(name, grammar)

export default function CodeBlock({ children }: { children: ReactNode }) {
  const element = isValidElement<{ className?: string; children?: ReactNode }>(children) ? children : null
  const code = String(element?.props.children || '').replace(/\n$/, '')
  const language = element?.props.className?.replace('language-', '') || 'text'
  return <div className="fc-code"><div className="fc-code-heading"><span>{language}</span><button onClick={() => void navigator.clipboard.writeText(code)}>Copy code</button></div><SyntaxHighlighter language={language} style={vscDarkPlus} customStyle={{ background: 'transparent', margin: 0, padding: '15px', fontSize: 12 }} wrapLongLines={false}>{code}</SyntaxHighlighter></div>
}
