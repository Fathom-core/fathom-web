import { parse, type DefaultTreeAdapterMap } from 'parse5'

const tags = new Set(
  'main section article div header footer nav aside h1 h2 h3 h4 h5 h6 p span strong b em i small code pre br hr ul ol li table tbody thead tr td th button input label select option textarea output progress details summary style'.split(
    ' ',
  ),
)
const attrs = new Set(
  'id class title style value checked selected disabled placeholder min max step rows cols for role aria-label'.split(
    ' ',
  ),
)
const escape = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const css = (s: string) => (/[@\\<]|url\s*\(|image-set|\/\*/i.test(s) ? '' : s)

// Only this trusted relay runs inside the opaque iframe. It exchanges text and
// form properties through a private port. Guest code never enters the iframe.
const relay = `
window.addEventListener('message',function(e){
  if(e.source!==parent||!e.ports[0])return
  const port=e.ports[0]
  const nodes=new Map(Array.from(document.querySelectorAll('[id]'),el=>[el.id,el]))
  const fields=['textContent','value','checked','className']
  port.onmessage=({data})=>{
    for(const [id,field,value] of data){
      const el=nodes.get(id)
      if(el && fields.includes(field) && ['string','boolean','number'].includes(typeof value))el[field]=value
    }
  }
  port.postMessage({nodes:Array.from(nodes,([id,el])=>[id,el.textContent.slice(0,4096),el.value,el.checked,el.className])})
  for(const type of ['click','input','change'])document.addEventListener(type,event=>{
    const el=event.target.closest('[id]')
    if(el)port.postMessage({type,id:el.id,value:el.value,checked:el.checked})
  })
},{once:true})
`
export function prototype(content: string, nonce?: string) {
  const scripts: string[] = []
  let count = 0
  function render(n: DefaultTreeAdapterMap['node'], depth = 0): string {
    if (depth > 64 || ++count > 3000) throw Error('Preview structure is too complex.')
    if (n.nodeName === '#text' && 'value' in n) return escape(n.value)
    if (!('childNodes' in n)) return ''
    const children = () => n.childNodes.map((c) => render(c, depth + 1)).join('')
    if (!('tagName' in n) || ['html', 'body', 'head'].includes(n.tagName)) return children()
    const tag = n.tagName
    const raw = () => n.childNodes.map((t) => ('value' in t ? t.value : '')).join('')
    if (tag === 'script') {
      scripts.push(raw())
      return ''
    }
    if (tag === 'style') return '<style>' + css(raw()) + '</style>'
    if (!tags.has(tag)) return ''
    const attributes = n.attrs
      .map(({ name, value }) => {
        if (
          name === 'type' &&
          tag === 'input' &&
          /^(text|range|checkbox|number|radio|color|date)$/.test(value)
        )
          return ' type="' + value + '"'
        if (!attrs.has(name)) return ''
        return ' ' + name + '="' + escape(name === 'style' ? css(value) : value) + '"'
      })
      .join('')
    return (
      '<' +
      tag +
      attributes +
      '>' +
      (['input', 'br', 'hr'].includes(tag) ? '' : children() + '</' + tag + '>')
    )
  }
  const markup = render(parse(content))
  if (!nonce) return { html: markup, js: '' }
  const policy =
    "default-src 'none'; script-src 'nonce-" +
    nonce +
    "'; style-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'; object-src 'none'"
  return {
    html:
      '<!doctype html><meta http-equiv="Content-Security-Policy" content="' +
      policy +
      '"><meta charset="utf-8"><style>body{font:16px system-ui;overflow-wrap:anywhere}</style><script nonce="' +
      nonce +
      '">' +
      relay +
      '</script>' +
      markup,
    js: scripts.join('\n'),
  }
}
