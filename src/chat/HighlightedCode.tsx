import SyntaxHighlighter from 'react-syntax-highlighter/dist/esm/prism-light'
import markup from 'react-syntax-highlighter/dist/esm/languages/prism/markup'
import go from 'react-syntax-highlighter/dist/esm/languages/prism/go'
import cpp from 'react-syntax-highlighter/dist/esm/languages/prism/cpp'
import java from 'react-syntax-highlighter/dist/esm/languages/prism/java'
import rust from 'react-syntax-highlighter/dist/esm/languages/prism/rust'
import javascript from 'react-syntax-highlighter/dist/esm/languages/prism/javascript'
import typescript from 'react-syntax-highlighter/dist/esm/languages/prism/typescript'
import python from 'react-syntax-highlighter/dist/esm/languages/prism/python'
import json from 'react-syntax-highlighter/dist/esm/languages/prism/json'
import css from 'react-syntax-highlighter/dist/esm/languages/prism/css'
import bash from 'react-syntax-highlighter/dist/esm/languages/prism/bash'
import vscDarkPlus from 'react-syntax-highlighter/dist/esm/styles/prism/vsc-dark-plus'

for (const [name, grammar] of Object.entries({ markup, go, cpp, java, rust, javascript, typescript, python, json, css, bash })) SyntaxHighlighter.registerLanguage(name, grammar)

export default function HighlightedCode({ code, language }: { code: string; language: string }) {
  return <SyntaxHighlighter language={language} style={vscDarkPlus} customStyle={{ background: 'transparent', margin: 0, padding: '15px', fontSize: 12 }} wrapLongLines={false}>{code}</SyntaxHighlighter>
}
