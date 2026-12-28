import { z } from 'zod'
import { parse } from 'csv-parse/sync'
import { existsSync } from 'node:fs'
import { ChatError } from './completion.mjs'

export const formats = [
  'txt',
  'md',
  'json',
  'csv',
  'pdf',
  'docx',
  'xlsx',
  'html',
  'js',
  'ts',
  'py',
  'css',
  'sh',
  'java',
  'go',
  'rs',
  'cpp',
  'chart',
  'diagram',
]
export const title = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .refine((s) => s.isWellFormed() && !/[\x00-\x1f]/.test(s))
const source = z
  .string()
  .max(150000)
  .refine((s) => s.isWellFormed() && !!s.trim() && !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(s))
const shape = z.strictObject({ title, format: z.enum(formats), content: source })
const label = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .refine((s) => s.isWellFormed() && !/[\x00-\x1f\ufffe\uffff]/.test(s))
const chart = z
  .array(z.strictObject({ label, value: z.number().finite().min(-1e12).max(1e12) }))
  .min(1)
  .max(60)
const diagram = z
  .array(z.tuple([label, label]))
  .min(1)
  .max(60)
export function preview(format, content) {
  if (format === 'csv' || format === 'xlsx') {
    const rows = parse(content, { bom: true, skip_empty_lines: true, max_record_size: 32767 })
    if (!rows.length || rows.length > 1000 || rows[0].length > 64 || rows.length * rows[0].length > 12000)
      throw Error()
    return rows
  }
  if (format === 'chart') return chart.parse(JSON.parse(content))
  if (format === 'diagram') return diagram.parse(JSON.parse(content))
  if (format === 'json') JSON.parse(content)
  if (format === 'html' && !/<[a-z][^>]*>/i.test(content)) throw Error()
}
export function validate(value) {
  try {
    const item = shape.parse(value)
    if (Buffer.byteLength(item.content) > 200000) throw Error()
    if (['pdf', 'docx'].includes(item.format) && item.content.split('\n').length > 4000) throw Error()
    preview(item.format, item.content)
    return item
  } catch {
    throw new ChatError('Invalid artifact. Check the format and size, CSV columns or JSON structure.')
  }
}
export function decode(raw) {
  let value
  try {
    value = JSON.parse(raw.trim().replace(/^\x60{3}(?:json)?\s*([\s\S]*?)\s*\x60{3}$/i, '$1'))
  } catch {
    throw new ChatError(
      'The model did not return a complete artifact. Try a shorter request or a different chat model.',
    )
  }
  return validate(value)
}

export async function fileBytes(format, content) {
  if (format === 'xlsx') {
    const { default: write } = await import('write-excel-file/node')
    const rows = preview(format, content).map((row) =>
      row.map((v) =>
        /^-?(0|[1-9]\d*)(\.\d+)?$/.test(v) && v.length < 16 ? Number(v) : { type: String, value: v },
      ),
    )
    return write(rows).toBuffer()
  }
  if (format === 'csv') {
    // Quote every cell and neutralize spreadsheet formula prefixes.
    const rows = preview(format, content)
    return Buffer.from(
      rows
        .map((row) =>
          row
            .map(
              (v) =>
                '"' +
                (/^[\s\uFEFF]*[=+@-]/.test(v) && !/^-[0-9.]+$/.test(v) ? "'" : '') +
                v.replaceAll('"', '""') +
                '"',
            )
            .join(','),
        )
        .join('\r\n'),
    )
  }
  if ((format === 'docx' || format === 'pdf') && content.split('\n').length > 4000)
    throw new ChatError('This export exceeds 4,000 lines. Download the source instead.')
  if (format === 'docx') {
    const { Document, Paragraph, Packer } = await import('docx')
    const children = content.split(/\r?\n/).map((text) => new Paragraph({ text }))
    return Packer.toBuffer(new Document({ sections: [{ children }] }))
  }
  if (format === 'pdf') {
    const { default: PDF } = await import('pdfkit')
    const doc = new PDF({ size: 'A4', margin: 48 })
    const font = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
    if (existsSync(font)) doc.font(font)
    const chunks = []
    const done = new Promise((resolve, reject) => {
      doc
        .on('data', (chunk) => chunks.push(chunk))
        .on('end', () => resolve(Buffer.concat(chunks)))
        .on('error', reject)
    })
    doc.fontSize(11).text(content, { lineGap: 3 })
    doc.end()
    return done
  }
  return Buffer.from(content)
}

// Vector downloads contain fixed drawing primitives and escaped text only.
export function drawing(format, content) {
  const data = preview(format, content)
  const escape = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  const text = (x, s) => '<text x="' + x + '" y="28" fill="#221936">' + escape(s) + '</text>'
  const max = format === 'chart' ? Math.max(...data.map((row) => Math.abs(row.value))) || 1 : 1
  const rows = data.map((row, i) => {
    const bar = format === 'chart'
    const width = bar ? (Math.abs(row.value) / max) * 560 : 0
    const body = bar
      ? text(12, row.label) +
        '<rect x="740" y="10" height="24" fill="' +
        (row.value < 0 ? '#bf4928' : '#7850cc') +
        '" width="' +
        width +
        '"/>' +
        text(1320, String(row.value))
      : text(12, row[0]) + text(743, '→') + text(800, row[1])
    return '<g transform="translate(0 ' + i * 44 + ')">' + body + '</g>'
  })
  return Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="1580" height="' +
      data.length * 44 +
      '" font-family="monospace" font-size="14"><rect width="100%" height="100%" fill="white"/>' +
      rows.join('') +
      '</svg>',
  )
}
