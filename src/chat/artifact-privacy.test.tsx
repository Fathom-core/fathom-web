// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { Artifact } from './domain'
import { ArtifactPanel, offlineHtml } from './Media'

afterEach(() => cleanup())
const artifact = (kind: Artifact['kind'], content: string): Artifact => ({ id: 'fixture', title: 'Fixture', kind, content, version: 1, saved: false })

it('does not fetch third-party images or emit raw HTML from saved model Markdown', () => {
  const { container } = render(<ArtifactPanel artifact={artifact('markdown',
    '# Saved reply\n![Tracking pixel](https://example.test/pixel.png)\n\n<img src="https://example.test/html-pixel.png">\n\n[External resource](https://example.test/article)\n\n[Unsafe](javascript:alert%281%29)')}
    close={vi.fn()} update={vi.fn()} />)
  expect(screen.getByText('Tracking pixel')).toBeTruthy()
  expect(container.querySelector('img')).toBeNull()
  const link = screen.getByRole('link', { name: 'External resource' })
  expect(link.getAttribute('target')).toBe('_blank')
  expect(link.getAttribute('rel')).toContain('noreferrer')
  expect(container.querySelector('a[href^="javascript:"]')).toBeNull()
})

it('prefixes HTML with an offline CSP, retains source and keeps the preview sandboxed', async () => {
  const content = '<!DOCTYPE html><html><head><link rel="stylesheet" href="https://example.test/tracker.css"></head><body><img src="https://example.test/pixel.png"><p style="color:red">Preview text</p></body></html>'
  const { container } = render(<ArtifactPanel artifact={artifact('html', content)} close={vi.fn()} update={vi.fn()} />)
  const frame = await screen.findByTitle('Isolated HTML preview')
  expect(frame.getAttribute('sandbox')).toBe('')
  expect(frame.getAttribute('referrerpolicy')).toBe('no-referrer')
  const markup = frame.getAttribute('srcdoc')!
  expect(markup).toBe(await offlineHtml(content))
  expect(markup).not.toContain('https://example.test')
  expect(markup.indexOf('Content-Security-Policy')).toBeLessThan(markup.indexOf('Preview text'))
  expect(markup).toContain("default-src 'none'")
  expect(markup).toContain("connect-src 'none'")
  expect(markup).toContain("frame-src 'none'")
  expect(markup).toContain("form-action 'none'")
  expect(markup).toContain("base-uri 'none'")
  expect(markup).toContain("style-src 'unsafe-inline'")
  expect(markup).toContain('img-src data:')
  fireEvent.click(screen.getByRole('button', { name: 'Source' }))
  expect(container.querySelector('iframe')).toBeNull()
  expect(container.querySelector('pre')?.textContent).toBe(content)
})

it('contains an over-complex legacy preview without crashing the chat',async()=>{
  render(<ArtifactPanel artifact={artifact('html','<section>'.repeat(100))} close={vi.fn()} update={vi.fn()}/>)
  expect(await screen.findByRole('alert')).toBeTruthy()
  expect(screen.queryByTitle('Isolated HTML preview')).toBeNull()
  fireEvent.click(screen.getByText('Source'))
  expect(document.querySelector('pre')?.textContent).toBe('<section>'.repeat(100))
})
