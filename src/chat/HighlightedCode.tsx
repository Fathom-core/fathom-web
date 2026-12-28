import SyntaxHighlighter from 'react-syntax-highlighter/dist/esm/prism-light'
import javascript from 'react-syntax-highlighter/dist/esm/languages/prism/javascript'
import typescript from 'react-syntax-highlighter/dist/esm/languages/prism/typescript'
import python from 'react-syntax-highlighter/dist/esm/languages/prism/python'
import json from 'react-syntax-highlighter/dist/esm/languages/prism/json'
import css from 'react-syntax-highlighter/dist/esm/languages/prism/css'
import bash from 'react-syntax-highlighter/dist/esm/languages/prism/bash'
import { vscDarkPlus } from 'react-syntax-highlighter/dist/esm/styles/prism'

for (const [name, grammar] of Object.entries({ javascript, typescript, python, json, css, bash })) SyntaxHighlighter.registerLanguage(name, grammar)

export default function HighlightedCode({ code, language }: { code: string; language: string }) {
  return <SyntaxHighlighter language={language} style={vscDarkPlus} customStyle={{ background: 'transparent', margin: 0, padding: '15px', fontSize: 12 }} wrapLongLines={false}>{code}</SyntaxHighlighter>
}
