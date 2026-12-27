"""Bounded, single-request document reader. No shell, network clients or Office runtime."""
import csv
import io
import json
import os
import posixpath
import re
import resource
import subprocess
import sys
import xml.etree.ElementTree as ET
import zipfile

resource.setrlimit(resource.RLIMIT_AS, (192 << 20, 192 << 20))
resource.setrlimit(resource.RLIMIT_CPU, (20, 21))
resource.setrlimit(resource.RLIMIT_FSIZE, (16 << 20, 16 << 20))
chunks = []
size = 0


def check(ok, reason='Invalid, encrypted or corrupt file.'):
    if not ok:
        raise ValueError(reason)


def emit(label, text):
    global size
    check('\0' not in text + label)
    text = text.rstrip()
    for offset in range(0, len(text), 1400):
        part = text[offset:offset+1400]
        size += len(part.encode()) + len(label.encode())
        check(size <= 1_500_000 and len(chunks) < 4000, 'Too much extracted text. Split the file.')
        chunks.append({'label': label[:140], 'text': part})


class Rows:
    # Keep small tables together, retaining the exact address on every line.
    def __init__(self):
        self.rows = []
        self.length = 0

    def add(self, label, text):
        if self.length + len(label) + len(text) > 1300:
            self.flush()
        self.rows.append((label, text))
        self.length += len(label) + len(text) + 3

    def flush(self):
        if len(self.rows) == 1:
            emit(*self.rows[0])
        elif self.rows:
            emit(self.rows[0][0] + ' – ' + self.rows[-1][0],
                 '\n'.join(k + ': ' + v for k, v in self.rows))
        self.rows.clear()
        self.length = 0


def plain(data, ext):
    check(ext in 'txt md markdown csv json js jsx ts tsx mjs cjs py rb go rs java kt swift php html css scss sql c cpp h hpp cs sh bash yaml yml xml toml r lua vue svelte dart scala pl ps1'.split(),
          'Unsupported file extension.')
    text = data.decode('utf-8-sig')
    check(not re.search(r'[\x00-\x08\x0b\x0e-\x1f]', text) and not data.startswith((b'%PDF-', b'PK\x03\x04')),
          'Expected UTF-8 text, found binary content.')
    if ext == 'json':
        parsed = json.loads(text, parse_constant=lambda _: check(False))
        if len(text) > 1400 and '\n' not in text:
            text = json.dumps(parsed, ensure_ascii=False, indent=1)
    if ext == 'csv':
        rows = csv.reader(io.StringIO(text), strict=True)
        table = Rows()
        header = next(rows)
        check(0 < len(header) <= 512, 'Too many CSV columns.')
        for i, row in enumerate(rows, 2):
            if row:
                check(len(row) == len(header), 'Inconsistent CSV columns.')
                table.add(f'Row {i}', ' | '.join(f'{k}: {v}' for k, v in zip(header, row)))
        table.flush()
        if not chunks:
            emit('Header', ' | '.join(header))
        return
    heading = ''
    block = []
    start = 1
    for i, line in enumerate(text.splitlines(), 1):
        title = ext in ('md', 'markdown') and re.match(r'^#{1,6}\s+', line)
        if title or len(block) >= 24 or sum(map(len, block)) + len(line) > 1350:
            emit(f'{heading} L{start}–{i-1}'.strip(), '\n'.join(block))
            block, start = [], i
        if title:
            heading = line.lstrip('# ')[:80]
        block.append(line)
    emit(f'{heading} L{start}–{start+len(block)-1}'.strip(), '\n'.join(block))


def office(data, ext):
    check(data.startswith(b'PK\x03\x04'))
    archive = zipfile.ZipFile(io.BytesIO(data))
    entries = archive.infolist()
    check(len(entries) <= 1200 and sum(e.file_size for e in entries) <= 24 << 20,
          'Office archive exceeds decompression limits.')
    names = set(archive.namelist())
    check(len(names) == len(entries))
    for entry in entries:
        check(not entry.flag_bits & 1 and not re.search(r'vbaProject|/embeddings/|activeX|\.bin$|(?:^|/)\.\./', entry.filename, re.I),
              'Encrypted or active Office content is unsupported.')

    def xml(path):
        raw = archive.read(path)
        check(b'\0' not in raw and not re.search(br'<!DOCTYPE|<!ENTITY', raw, re.I))
        return ET.fromstring(raw.decode('utf-8-sig'))

    types = xml('[Content_Types].xml')
    expected = 'wordprocessingml.document' if ext == 'docx' else 'spreadsheetml.sheet'
    check(any(e.get('ContentType') == 'application/vnd.openxmlformats-officedocument.' + expected + '.main+xml' for e in types))

    def attr(node, key):
        return next((v for k, v in node.attrib.items() if k.split('}')[-1] == key), '')

    def value(node):
        return ''.join(t.text or '' for t in node.findall('.//{*}t'))

    if ext == 'docx':
        heading = 'Document'
        for i, p in enumerate(xml('word/document.xml').findall('.//{*}p'), 1):
            text = value(p)
            style = p.find('./{*}pPr/{*}pStyle')
            if style is not None and attr(style, 'val').lower().startswith(('heading', 'title')):
                heading = text[:90]
            emit(f'{heading} · ¶{i}', text)
        return
    strings = [value(s) for s in xml('xl/sharedStrings.xml')] if 'xl/sharedStrings.xml' in names else []
    paths = {r.get('Id'): posixpath.normpath(posixpath.join('xl', r.get('Target'))).lstrip('/')
             for r in xml('xl/_rels/workbook.xml.rels') if r.get('TargetMode') != 'External'}
    seen = set()
    for sheet in xml('xl/workbook.xml').findall('.//{*}sheet'):
        path = paths[attr(sheet, 'id')]
        check(path.startswith('xl/worksheets/') and path not in seen)
        seen.add(path)
        table = Rows()
        for row in xml(path).findall('.//{*}row'):
            cells = []
            for cell in row.findall('{*}c'):
                ref, kind = cell.get('r'), cell.get('t')
                check(re.fullmatch('[A-Z]{1,3}[1-9][0-9]{0,6}', ref))
                v = cell.findtext('{*}v') or ''
                if kind == 's':
                    check(v.isdigit())
                    v = strings[int(v)]
                if kind == 'inlineStr':
                    v = value(cell)
                f = cell.findtext('{*}f')
                if f:
                    v = '=' + f + (' (cached: ' + v + ')' if v else '')
                if v:
                    cells.append((ref, v))
            if cells:
                table.add(f"{sheet.get('name')}!{cells[0][0]}:{cells[-1][0]}", ' | '.join(k + ': ' + v for k, v in cells))
        table.flush()


def run(args, data):
    return subprocess.run(args, input=data, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                          timeout=12, check=True).stdout


def pdf(data):
    check(data.startswith(b'%PDF-') and b'%%EOF' in data[-2048:])
    info = run(['/usr/bin/pdfinfo', '-'], data)
    count = int(re.search(br'(?m)^Pages:\s+(\d+)', info)[1])
    check(0 < count <= 200, 'PDF exceeds 200 pages. Split the file.')
    pages = run(['/usr/bin/pdftotext', '-layout', '-enc', 'UTF-8', '-', '-'], data).decode().split('\f')
    scanned = 0
    for i in range(count):
        text = pages[i].strip()
        label = f'Page {i+1}'
        if not text:
            scanned += 1
            check(scanned <= 10 and os.access('/usr/bin/tesseract', os.X_OK),
                  'Scanned PDF needs local OCR. Install Tesseract or split into 10 scanned pages or fewer.')
            image = run(['/usr/bin/pdftoppm', '-f', str(i+1), '-l', str(i+1), '-singlefile', '-scale-to', '1700', '-png', '-'], data)
            text = run(['/usr/bin/tesseract', 'stdin', 'stdout', '-l', 'eng'], image).decode()
            label += ' · OCR'
        if not text.strip() and 'OCR' in label:
            emit(label, '[No text recognized on this page. It may be blank or unreadable.]')
        else:
            emit(label, text)
    check(any(not c['text'].startswith('[No text recognized') for c in chunks), 'No readable text was found.')


try:
    data = sys.stdin.buffer.read(4194305)
    check(0 < len(data) <= 4194304, 'Choose a nonempty file up to 4 MiB.')
    ext = sys.argv[1]
    if ext == 'pdf':
        pdf(data)
    elif ext in ('docx', 'xlsx'):
        office(data, ext)
    else:
        plain(data, ext)
    check(chunks, 'No readable text was found.')
    print(json.dumps(chunks, ensure_ascii=False))
except FileNotFoundError:
    print(json.dumps({'error': 'PDF tools unavailable. Install Poppler and Tesseract.'}))
except Exception as error:
    reason = str(error) if type(error) is ValueError and error.args and error.args[0] in (
        'No readable text was found.', 'Unsupported file extension.', 'Too much extracted text. Split the file.',
        'Office archive exceeds decompression limits.', 'Encrypted or active Office content is unsupported.',
        'PDF exceeds 200 pages. Split the file.', 'Inconsistent CSV columns.',
        'Scanned PDF needs local OCR. Install Tesseract or split into 10 scanned pages or fewer.'
    ) else 'Unreadable file. Check format, encryption, UTF-8 encoding and OCR availability.'
    print(json.dumps({'error': reason}))
