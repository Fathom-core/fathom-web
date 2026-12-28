import { expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { drawing, decode, fileBytes, preview, validate } from './artifact-formats.mjs'

function xml(input, member) {
  return execFileSync(
    'python3',
    [
      '-c',
      `
import io,sys,zipfile,xml.etree.ElementTree as ET
with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as z:
  assert z.testzip() is None
  print(' '.join(ET.fromstring(z.read(sys.argv[1])).itertext()))
`,
      member,
    ],
    { input, encoding: 'utf8' },
  )
}

it('creates actual Office documents, a readable PDF and formula-safe CSV', async () => {
  const table = 'Name,Sales\n"Kent, West",123\n=SUM(A1),-50'
  const book = await fileBytes('xlsx', table)
  expect(xml(book, 'xl/worksheets/sheet1.xml')).toContain('123')
  expect(xml(book, 'xl/sharedStrings.xml')).toContain('Kent, West')
  expect(xml(book, 'xl/sharedStrings.xml')).toContain('=SUM(A1)')
  expect((await fileBytes('csv', table)).toString()).toContain('"\'=SUM(A1)","-50"')
  const doc = 'Private report\nJalapeño & co.'
  expect(xml(await fileBytes('docx', doc), 'word/document.xml')).toContain('Jalapeño & co.')
  const pdf = await fileBytes('pdf', doc)
  expect(pdf.toString('ascii', 0, 5)).toBe('%PDF-')
  expect(pdf.toString('ascii', -10 + pdf.length)).toContain('%%EOF')
  for (const ext of ['txt', 'md', 'html', 'js', 'json'])
    expect((await fileBytes(ext, doc)).toString()).toBe(doc)
}, 10000)

it('accepts the structured adapter and validates chart, diagram, spreadsheet and JSON inputs', () => {
  const item = { title: 'Data', format: 'chart', content: '[{"label":"A","value":2}]' }
  expect(decode('```json\n' + JSON.stringify(item) + '\n```')).toEqual(item)
  expect(preview('diagram', '[["one","two"]]')).toEqual([['one', 'two']])
  expect(preview('chart', item.content)[0].value).toBe(2)
  for (const [format, content] of [
    ['chart', '{}'],
    ['diagram', '[["bad"]]'],
    ['csv', 'a,b\nc'],
    ['xlsx', 'a\n'.repeat(1001)],
    ['json', '{'],
    ['exe', 'abc'],
    ['html', 'html'],
    ['txt', 'x'.repeat(150001)],
  ]) {
    expect(() => validate({ ...item, format, content })).toThrow(/Invalid artifact/)
  }
  expect(() => validate({ ...item, script: 'injected' })).toThrow()
})

it('draws safe standalone vectors from untrusted chart and diagram labels', () => {
  for (const [format, content] of [
    ['chart', '[{"label":"<script>","value":10}]'],
    ['diagram', '[["<script>","end"]]'],
  ]) {
    const svg = drawing(format, content).toString()
    expect(svg).toContain('<svg')
    expect(svg).toContain('&lt;script&gt;')
    expect(svg).not.toContain('<script>')
  }
})
