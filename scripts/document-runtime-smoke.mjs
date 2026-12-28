import assert from 'node:assert/strict'
import { accessSync, constants } from 'node:fs'
import sharp from 'sharp'
import { extract } from './server/documents.mjs'

assert.notEqual(process.getuid(), 0, 'Container must run as an unprivileged user')
for (const path of ['/app', '/app/server', '/app/server/index.mjs', '/app/shared', '/app/node_modules', '/app/node_modules/express/package.json', '/app/dist', '/app/package.json']) {
  accessSync(path, constants.R_OK)
  assert.throws(() => accessSync(path, constants.W_OK), { code: 'EACCES' }, `Runtime user must not be able to modify ${path}`)
}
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

const scan = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="180"><rect width="600" height="180" fill="white"/><text x="55" y="110" font-size="58" font-family="sans-serif">Hello World</text></svg>')).jpeg().toBuffer()
const result = await extract('mixed.pdf',pdf(scan))
assert.equal(result[0].text,'Page One')
assert.equal(result[1].label,'Page 2 · OCR')
assert.match(result[1].text,/Hello World/i)
console.log('Runtime OCR smoke passed')
