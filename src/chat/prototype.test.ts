import { expect, it } from 'vitest'
import { prototype as preview } from './prototype'

it('removes navigations, forms, remote assets, nested frames and event attributes from the preview', () => {
  const { html, js } = preview(
    `
    <base href="https://outside.test/"><meta http-equiv="refresh" content="0;url=https://outside.test">
    <style>@import "https://outside.test";</style><iframe srcdoc="<script>attack()</script>"></iframe>
    <a href="javascript:attack()">Click</a><img src="https://outside.test" onerror="attack()">
    <svg onload="attack()"></svg><form action="/api"><input type="file"></form>
    <button id="ok" onclick="attack()" style="background:url(https://outside.test)">Hello</button>
    <script>fetch('https://outside.test')</script>`,
    'testnonce',
  )
  expect(html).toContain('nonce="testnonce"')
  expect(html).toContain("default-src 'none'")
  expect(html).toContain("connect-src 'none'")
  expect(html).toContain('Hello</button>')
  expect(html).not.toMatch(
    /outside\.test|attack\(|<form|<iframe|javascript:|onclick=|<svg|<img|http-equiv="refresh"/,
  )
  expect(js).toBe("fetch('https://outside.test')")
  expect(() => preview('<div>'.repeat(100), 'nonce')).toThrow(/complex/)
})

it('executes clicks in the isolated interpreter and stops runaway scripts', async () => {
  const { vi } = await import('vitest')
  const channel = {
    postMessage: vi.fn(),
    onmessage: undefined as undefined | ((e: { data: unknown }) => Promise<void>),
  }
  vi.stubGlobal('self', channel)
  try {
    await import('./prototype.worker')
    const send = (data: unknown) => channel.onmessage!({ data })
    await send({
      nodes: [['test', 'Go']],
      js: `
      const btn=document.querySelector('#test')
      btn.onclick=()=>btn.textContent=[typeof parent,typeof fetch,typeof localStorage,typeof postMessage,typeof WebSocket,typeof process].join(',')
      btn.onchange=()=>{while(true){}}
    `,
    })
    expect(channel.postMessage).toHaveBeenLastCalledWith([])
    await send({ type: 'click', id: 'test' })
    expect(channel.postMessage).toHaveBeenLastCalledWith([
      ['test', 'textContent', Array(6).fill('undefined').join(',')],
    ])
    await send({ type: 'change', id: 'test' })
    expect(channel.postMessage).toHaveBeenLastCalledWith(null)
  } finally {
    vi.unstubAllGlobals()
  }
})
