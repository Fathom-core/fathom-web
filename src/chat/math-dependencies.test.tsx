// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import katex from 'katex'
import ReactMarkdown from 'react-markdown'
import rehypeKatex from 'rehype-katex'
import remarkMath from 'remark-math'
import { afterEach, describe, expect, it } from 'vitest'

afterEach(cleanup)

function renderMath(markdown: string) {
  return render(
    <ReactMarkdown skipHtml remarkPlugins={[remarkMath]} rehypePlugins={[rehypeKatex]}>
      {markdown}
    </ReactMarkdown>
  ).container
}

describe('patched markdown math dependencies', () => {
  it('renders inline and display formulas with MathML and styled HTML', () => {
    const root = renderMath(String.raw`Inline $x^2 + y^2 = z^2$.

$$
\frac{1}{2}
$$`)
    expect(root.querySelectorAll('.katex')).toHaveLength(2)
    expect(root.querySelectorAll('.katex .katex-mathml math')).toHaveLength(2)
    expect(root.querySelectorAll('.katex .katex-html')).toHaveLength(2)
    expect(root.querySelector('.katex-display')).not.toBeNull()
  })

  it('handles invalid math without suppressing later valid expressions', () => {
    const root = renderMath(String.raw`Invalid $\frac{1}{$; valid $1+2$.`)
    expect(root.querySelector('.katex-error')).not.toBeNull()
    expect(root.querySelector('.katex math')).not.toBeNull()
  })

  it('ignores inherited trust options in the patched renderer', () => {
    const html = katex.renderToString(String.raw`\href{https://example.test}{click}`, Object.create({ trust: true }))
    const doc = new DOMParser().parseFromString(html, 'text/html')
    expect(doc.querySelector('a[href]')).toBeNull()
  })

  it('does not create untrusted links or external image requests from math', () => {
    const root = renderMath(String.raw`$\href{https://example.test}{click}$ and $\includegraphics{https://example.test/pixel.png}$`)
    expect(root.querySelector('a[href]')).toBeNull()
    expect(root.querySelector('img[src]')).toBeNull()
  })
})
