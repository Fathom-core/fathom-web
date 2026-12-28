// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import MarkdownAnswer from './MarkdownAnswer'
import CodeBlock from './CodeBlock'

const imports = vi.hoisted(() => ({ math: 0, code: 0 }))
vi.mock('./MathMarkdown', () => { imports.math++; throw new Error('Fixture chunk unavailable') })
vi.mock('./HighlightedCode', () => { imports.code++; throw new Error('Fixture chunk unavailable') })
afterEach(cleanup)

it('does not request optional renderers for ordinary chat, and keeps text readable if either chunk fails', async () => {
  const ordinary = render(<MarkdownAnswer components={{}}>{'A **normal** reply'}</MarkdownAnswer>)
  expect(screen.getByText('normal').tagName).toBe('STRONG')
  expect(imports).toEqual({ math: 0, code: 0 })
  ordinary.unmount()
  const math = render(<MarkdownAnswer components={{}}>{'Equation: $x+1$'}</MarkdownAnswer>)
  await waitFor(() => expect(imports.math).toBe(1))
  await act(async () => {})
  expect(math.container.textContent).toContain('Equation: $x+1$')
  math.unmount()
  const code = render(<CodeBlock><code className="language-python">{'print("hello")'}</code></CodeBlock>)
  await waitFor(() => expect(imports.code).toBe(1))
  await act(async () => {})
  expect(code.container.querySelector('pre')?.textContent).toBe('print("hello")')
  expect(screen.getByRole('button', { name: 'Copy code' })).toBeTruthy()
})
