// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import MarkdownAnswer from './MarkdownAnswer'
import CodeBlock from './CodeBlock'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

it('renders ordinary Markdown immediately and suppresses remote images via existing component policy', () => {
  const { container } = render(<MarkdownAnswer components={{ img: ({ alt }) => <span>{alt}</span> }}>
    {'Plain **answer** with ![private](https://example.test/tracker.png) and <script>hidden()</script>'}
  </MarkdownAnswer>)
  expect(screen.getByText('answer').tagName).toBe('STRONG')
  expect(screen.getByText('private')).toBeTruthy()
  expect(container.querySelector('img,script,.katex')).toBeNull()
})

it('renders inline and display math after loading while preserving escaped text', async () => {
  const { container } = render(<MarkdownAnswer components={{}}>
    {String.raw`Inline $x^2$ and escaped \$5.

$$
\frac{1}{2}
$$`}
  </MarkdownAnswer>)
  await waitFor(() => expect(container.querySelectorAll('.katex')).toHaveLength(2))
  expect(container.querySelectorAll('.katex math')).toHaveLength(2)
  expect(container.querySelector('.katex-display')).not.toBeNull()
  expect(container.textContent).toContain('escaped $5')
  // Older messages revealed later reuse the already resolved renderer.
  const next = render(<MarkdownAnswer components={{}}>{String.raw`$\href{https://example.test}{unsafe}$ and $\includegraphics{https://example.test/pixel.png}$`}</MarkdownAnswer>)
  expect(next.container.querySelectorAll('.katex')).toHaveLength(2)
  expect(next.container.querySelector('a[href],img[src]')).toBeNull()
})

it('renders plain copyable code immediately, then applies syntax highlighting', async () => {
  const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
  const write = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:write}})
  try {
    const program = 'const count = 1;\nconsole.log(count);'
    const { container } = render(<CodeBlock><code className="language-javascript">{program}</code></CodeBlock>)
    expect(container.querySelector('pre')?.textContent).toBe(program)
    fireEvent.click(screen.getByRole('button', { name: 'Copy code' }))
    await screen.findByRole('button', { name: 'Copied' })
    expect(write).toHaveBeenCalledWith(program)
    await waitFor(() => expect(container.querySelector('pre code span')).not.toBeNull())
    expect(container.querySelector('pre')?.textContent).toBe(program)
  } finally {
    if (original) Object.defineProperty(navigator,'clipboard',original)
    else Reflect.deleteProperty(navigator,'clipboard')
  }
})
