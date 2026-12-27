import { publicUrl, readPublic } from './web.mjs'
import { parse } from 'parse5'
import { getDomain } from 'tldts'

const types = 'image/png, image/x-icon, image/vnd.microsoft.icon, image/webp, image/jpeg, image/gif'
const cache = new Map()
const pending = new Map()
let active = 0

// Prefer the fixed favicon path, then an explicitly declared same-site icon
// from the homepage. Only one same-site redirect is ever allowed per GET.
function sameSite(host, url) {
  const domain = getDomain(host, { allowPrivateDomains: true })
  return url.hostname === host || (!!domain && getDomain(url.hostname, { allowPrivateDomains: true }) === domain)
}
function declaredIcon(html, origin, host) {
  const stack = [parse(html)]
  while (stack.length) {
    const node = stack.pop()
    if (node.tagName === 'link') {
      const attrs = Object.fromEntries((node.attrs || []).map(a => [a.name, a.value]))
      if (attrs.href && /(?:^|\s)(?:icon|apple-touch-icon)(?:\s|$)/i.test(attrs.rel || '')) {
        try {
          const url = publicUrl(new URL(attrs.href, origin).href)
          if (sameSite(host, url) && !url.search) return url
        } catch { /* Ignore malformed and cross-site assets. */ }
      }
    }
    if (node.childNodes) stack.push(...node.childNodes.slice().reverse())
  }
  return null
}

export async function sourceIcon(host, read = readPublic) {
  const existing = cache.get(host)
  if (existing && existing.until > Date.now()) return existing.icon
  if (pending.has(host)) return pending.get(host)
  if (active >= 6) return null
  const task = (async () => {
    active++
    let icon = null
    try {
      const url = publicUrl('https://' + host + '/favicon.ico')
      if (url.hostname !== host || url.pathname !== '/favicon.ico' || url.search) return null
      const signal = AbortSignal.timeout(4500)
      const redirectAllowed = next => sameSite(host, next) && !next.search
      const fetchIcon = async target => {
        const result = await read(target, signal, types, undefined, { maxBytes: 32768, raw: true, redirectAllowed })
        if (Buffer.isBuffer(result.body) && result.body.length && result.body.length <= 32768 && types.split(', ').includes(result.type))
          return 'data:' + result.type + ';base64,' + result.body.toString('base64')
        return null
      }
      try { icon = await fetchIcon(url) } catch { /* Try the declared favicon. */ }
      if (!icon && !signal.aborted) {
        const home = new URL('/', url)
        const page = await read(home, signal, 'text/html', undefined, { maxBytes: 384000, redirectAllowed })
        const declared = declaredIcon(page.body, home, host)
        if (declared && declared.href !== url.href) icon = await fetchIcon(declared)
      }
    } catch { /* Source icons are decorative; missing icons have a local fallback. */ }
    finally { active-- }
    if (cache.size >= 96) cache.delete(cache.keys().next().value)
    cache.set(host, { icon, until: Date.now() + (icon ? 86400000 : 900000) })
    return icon
  })()
  pending.set(host, task)
  try { return await task } finally { pending.delete(host) }
}

export async function citationIcons(citations, load = sourceIcon) {
  const hosts = new Set()
  for (const c of Array.isArray(citations) ? citations.slice(0, 12) : []) {
    try { hosts.add(publicUrl(c.url).hostname) } catch { /* Disallow unsafe or malformed URLs. */ }
  }
  const icons = {}
  const unique = [...hosts]
  for (let i = 0; i < unique.length; i += 3) {
    for (const [host, icon] of await Promise.all(unique.slice(i, i + 3).map(async host => [host, await load(host)]))) {
      if (icon) icons[host] = icon
    }
  }
  return icons
}
