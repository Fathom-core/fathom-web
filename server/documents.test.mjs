import { it, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import sharp from 'sharp'
import { extract, ground } from './documents.mjs'
import { imageStore } from './images.mjs'

function office(files) {
  return execFileSync('python3',['-I','-c',`
import io,json,sys,zipfile
b=io.BytesIO()
with zipfile.ZipFile(b,'w') as z:
    for name,text in json.load(sys.stdin).items():
        z.writestr(name,text)
sys.stdout.buffer.write(b.getvalue())`],{input:JSON.stringify(files)})
}

it('reads DOCX headings and rejects macro parts, entity declarations and spoofed archives',async()=>{
  const parts = {
    '[Content_Types].xml':'<Types><Override ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    'word/document.xml':'<document><p><pPr><pStyle val="Heading1"/></pPr><t>Overview</t></p><p><t>Annual report</t></p></document>',
  }
  expect((await extract('report.docx',office(parts)))[1]).toEqual({label:'Overview · ¶2',text:'Annual report'})
  await expect(extract('a.xlsx',office(parts))).rejects.toThrow()
  await expect(extract('a.docx',office({...parts,'word/vbaProject.bin':'bad'}))).rejects.toThrow()
  await expect(extract('a.docx',office({...parts,'word/document.xml':'<!DOCTYPE test><document/>'}))).rejects.toThrow()
})

it('keeps sheet references, cached values and formulas as inert text',async()=>{
  const bytes = office({
    '[Content_Types].xml':'<Types><Override ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>',
    'xl/workbook.xml':'<workbook><sheets><sheet name="Costs" id="id1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':'<Relationships><Relationship Id="id1" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml':'<worksheet><row><c r="A1" t="inlineStr"><is><t>Cost</t></is></c><c r="B1"><f>2+3</f><v>5</v></c></row></worksheet>',
  })
  expect(await extract('costs.xlsx',bytes)).toEqual([{label:'Costs!A1:B1',text:'A1: Cost | B1: =2+3 (cached: 5)'}])
})

it('reads code and JSON as data and refuses binary, corrupt, oversized and unsupported input',async()=>{
  expect((await extract('sample.js',Buffer.from('throw Error("never run")')))[0].text).toContain('never run')
  expect((await extract('a.json',Buffer.from('{"a":1}')))[0].label).toBe('L1–1')
  for (const [name,data] of [['bad.json','not json'],['bad.exe','hello'],['bad.txt','a\0'],['big.txt',Buffer.alloc(4194305)]])
    await expect(extract(name,Buffer.from(data))).rejects.toThrow()
})

it('ranks relevant chunks at the end of a large file within the selected budget',async()=>{
  const chunks = await extract('notes.txt',Buffer.from('irrelevant line\n'.repeat(30000)+'zephyr 565'))
  const route = {}, reply = {}
  await ground(async()=>[{id:'id',name:'notes.txt',chunks}], 'user',
    {messages:[{text:'zephyr'},reply]}, {action:{documents:['id']}}, route, reply)
  const result = route.documentContext(5000)
  expect(result).toContain('zephyr 565')
  expect(Buffer.byteLength(result)).toBeLessThanOrEqual(5000)
  expect(reply.partialDocuments).toBe(true)
  expect(()=>route.documentContext(4)).toThrow(/context/)
})

it('creates short-lived signed object URLs',async()=>{
  const store = imageStore({ IMAGE_BUCKET_URL:'https://a.r2.cloudflarestorage.com/bucket', IMAGE_REGION:'auto',
    IMAGE_ACCESS_KEY_ID:'test', IMAGE_SECRET_ACCESS_KEY:'secret' })
  const url = new URL(await store('SIGN','documents/user/file'))
  expect(url.searchParams.get('X-Amz-Expires')).toBe('60')
  expect(url.searchParams.get('X-Amz-Signature')).toBeTruthy()
})

// Two pages: selectable text and a raster-only scan.
function pdf(scan) {
  const stream = (params,data) => '<< '+params+' /Length '+data.length+' >>\nstream\n'+data+'\nendstream'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 180] /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 180] /Resources << /XObject << /I 8 0 R >> >> /Contents 7 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    stream('', 'BT /F1 24 Tf 20 90 Td (Page One) Tj ET'),
    stream('', 'q 600 0 0 180 0 0 cm /I Do Q'),
    stream('/Type /XObject /Subtype /Image /Width 600 /Height 180 /BitsPerComponent 8 /ColorSpace /DeviceRGB /Filter /DCTDecode',scan.toString('latin1')),
  ]
  let body='%PDF-1.4\n', table='xref\n0 9\n0000000000 65535 f \n'
  objects.forEach((obj,i)=>{
    table+=String(body.length).padStart(10,'0')+' 00000 n \n'
    body+=(i+1)+' 0 obj\n'+obj+'\nendobj\n'
  })
  return Buffer.from(body+table+'trailer\n<< /Size 9 /Root 1 0 R >>\nstartxref\n'+body.length+'\n%%EOF\n','latin1')
}

it.skipIf(!existsSync('/usr/bin/tesseract') || !existsSync('/usr/bin/pdftotext'))('reads page numbers and performs real local OCR on scanned pages',async()=>{
  const scan = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="180"><rect width="600" height="180" fill="white"/><text x="55" y="110" font-size="58" font-family="sans-serif">Hello World</text></svg>')).jpeg().toBuffer()
  const result = await extract('mixed.pdf',pdf(scan))
  expect(result[0]).toEqual({label:'Page 1',text:'Page One'})
  expect(result[1].label).toBe('Page 2 · OCR')
  expect(result[1].text).toMatch(/Hello World/i)
},20000)

it('admits only one extraction worker on a memory-limited runtime',async()=>{
  const first = extract('first.txt',Buffer.from('one'))
  await expect(extract('second.txt',Buffer.from('two'))).rejects.toThrow(/processors busy/)
  expect((await first)[0].text).toBe('one')
  expect((await extract('second.txt',Buffer.from('two')))[0].text).toBe('two')
})

it('cleans only an unclaimed upload when client disconnects during storage or metadata commit',async()=>{
  const {persistStagedDocument}=await import('./documents.mjs')
  for (const disconnectAt of ['put','insert']) {
    let disconnected=false
    const operations=[]
    const store=async(method,key)=>{operations.push([method,key]);if(disconnectAt==='put')disconnected=true}
    const sql=async(strings,...values)=>{
      const statement=strings.join('?')
      operations.push([statement,values])
      if(disconnectAt==='insert'&&statement.includes('INSERT INTO fathom_app.documents'))disconnected=true
      return []
    }
    expect(await persistStagedDocument(sql,store,'test-user','fixture-id','fixture.txt',Buffer.from('sample'),[{label:'L1',text:'sample'}],()=>disconnected)).toBe(false)
    expect(operations[0][0]).toContain('INSERT INTO fathom_app.artifact_cleanup')
    expect(operations[2][0]).toContain('DELETE FROM fathom_app.artifact_cleanup')
    expect(operations[1]).toEqual(['PUT','documents/test-user/fixture-id'])
    expect(operations[2][0]).toContain('INSERT INTO fathom_app.documents')
    expect(operations[3][0]).toContain('DELETE FROM fathom_app.documents WHERE user_id=? AND id=? AND chat_id IS NULL')
    expect(operations[3][1]).toEqual(['test-user','fixture-id'])
  }
})

it('does not delete successful staged uploads or store already aborted ones',async()=>{
  const {persistStagedDocument}=await import('./documents.mjs')
  let operations=0
  const sql=async()=>{operations++;return []}
  const store=async()=>{operations++}
  const args=[sql,store,'test-user','fixture-id','fixture.txt',Buffer.from('sample'),[{label:'L1',text:'sample'}]]
  expect(await persistStagedDocument(...args,()=>true)).toBe(false)
  expect(operations).toBe(0)
  expect(await persistStagedDocument(...args,()=>false)).toBe(true)
  expect(operations).toBe(3)
})
