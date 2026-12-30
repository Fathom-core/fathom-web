export const PROJECT_IMPORT_LIMITS = { files: 120, bytes: 1024 * 1024, paths: 500, depth: 24 } as const
export type ImportedProject = {
  name: string
  files: Record<string, string>
  importedCount: number
  ignoredCount: number
  warnings: string[]
  bytes: number
}
type Candidate = { path: string; file: File }
type Source = { candidates: Candidate[]; warnings: string[]; ignoredCount: number }
const emptySource = (): Source => ({ candidates: [], warnings: [], ignoredCount: 0 })

function ignore(source: Source, path: string, reason: string) {
  source.ignoredCount++
  if (source.warnings.length < 20) source.warnings.push(`${path || 'Unnamed item'}: ${reason}`)
}
function checkAbort(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('Import cancelled', 'AbortError')
}
function unsafeReason(path: string): string | undefined {
  const parts = path.split('/')
  if (path.startsWith('/') || path.includes('\\') || /[\x00-\x1f:\x7f]/.test(path) || parts.length > PROJECT_IMPORT_LIMITS.depth || path.length > 512 ||
      parts.some(p => !p || p === '.' || p === '..' || ['__proto__', 'prototype', 'constructor'].includes(p))) return 'unsafe path'
  if (parts.some(p => ['node_modules', '.git', '.ssh', '.aws', '.venv', '__pycache__'].includes(p.toLowerCase()))) return 'dependency cache or private directory'
  if (parts.some(p => /^\.env(?:\.|$)/i.test(p) || /(?:\.pem|\.key|\.p12|\.pfx|\.jks|\.kdbx|\.keystore)$/i.test(p) || /^(?:\.npmrc|\.pypirc|id_rsa|id_ed25519|credentials\.json|secrets?\.(?:json|ya?ml|toml))$/i.test(p))) return 'potential credentials'
}

export async function sourcesFromFiles(files: Iterable<File>): Promise<Source> {
  const source = emptySource()
  let seen = 0
  for (const file of files) {
    const path = file.webkitRelativePath || file.name
    if (++seen > PROJECT_IMPORT_LIMITS.paths) { ignore(source, path, 'selection limit exceeded'); continue }
    const reason = unsafeReason(path)
    if (reason) { ignore(source, path, reason); continue }
    source.candidates.push({ path, file })
  }
  return source
}

// Capture entries synchronously while DataTransfer access is still authorized by
// the drop event; directory reads can continue asynchronously afterwards.
export async function sourcesFromDrop(transfer: DataTransfer, signal?: AbortSignal): Promise<Source> {
  const source = emptySource()
  const items = Array.from(transfer.items || []).filter(item => item.kind === 'file')
  const roots = items.map(item => {
    const entry = item.webkitGetAsEntry?.()
    return { entry, file: entry ? null : item.getAsFile() }
  })
  if (!roots.length) return sourcesFromFiles(Array.from(transfer.files))
  let visited = 0
  let exhausted = false
  const walk = async (entry: FileSystemEntry, parent: string) => {
    checkAbort(signal)
    const path = parent ? `${parent}/${entry.name}` : entry.name
    if (++visited > PROJECT_IMPORT_LIMITS.paths) {
      if (!exhausted) { ignore(source, path, 'directory traversal limit reached; remaining items not scanned'); exhausted = true }
      return
    }
    const reason = unsafeReason(path)
    if (reason) { ignore(source, path, reason); return }
    try {
      if (entry.isFile) {
        const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject))
        source.candidates.push({ path, file })
      } else if (entry.isDirectory) {
        const reader = (entry as FileSystemDirectoryEntry).createReader()
        while (!exhausted) {
          checkAbort(signal)
          const children = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject))
          if (!children.length) break
          for (const child of children) {
            await walk(child, path)
            if (exhausted) break
          }
        }
      } else ignore(source, path, 'unsupported entry')
    } catch (error) {
      checkAbort(signal)
      ignore(source, path, error instanceof Error ? 'could not read entry' : 'entry unavailable')
    }
  }
  for (const {entry, file} of roots) {
    if (exhausted) break
    if (entry) await walk(entry, '')
    else if (file) {
      const reason = unsafeReason(file.name)
      if (reason) ignore(source, file.name, reason)
      else if (++visited > PROJECT_IMPORT_LIMITS.paths) { ignore(source, file.name, 'selection limit reached'); exhausted = true }
      else source.candidates.push({path:file.name,file})
    } else ignore(source, '', 'unavailable entry')
  }
  return source
}
async function readFile(file: File): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === 'function') return file.arrayBuffer()
  return new Promise<ArrayBuffer>((resolve,reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(file)
  })
}

export async function importProject(source: Source, signal?: AbortSignal): Promise<ImportedProject> {
  const files: Record<string,string> = Object.create(null)
  // Strip exactly one common top-level folder; preserve all subdirectories.
  const first = source.candidates[0]?.path || ''
  const root = first.includes('/') && source.candidates.every(c => c.path.startsWith(first.split('/')[0] + '/')) ? first.split('/')[0] : ''
  let bytes = 0, importedCount = 0
  for (const item of source.candidates) {
    checkAbort(signal)
    const path = root ? item.path.slice(root.length + 1) : item.path
    const reason = unsafeReason(path)
    if (reason) { ignore(source,item.path,reason); continue }
    if (Object.prototype.hasOwnProperty.call(files,path)) { ignore(source,item.path,'duplicate path'); continue }
    if (importedCount >= PROJECT_IMPORT_LIMITS.files) { ignore(source,item.path,'file count limit exceeded'); continue }
    if (bytes + item.file.size > PROJECT_IMPORT_LIMITS.bytes) { ignore(source,item.path,'project exceeds 1 MiB'); continue }
    try {
      const data = await readFile(item.file)
      checkAbort(signal)
      // Fatal UTF-8 decoding prevents binary or damaged text entering the editor.
      const value = new TextDecoder('utf-8',{fatal:true}).decode(data)
      if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)) {
        ignore(source,item.path,'binary/non-text file'); continue
      }
      files[path] = value
      bytes += item.file.size
      importedCount++
    } catch {
      checkAbort(signal)
      ignore(source,item.path,'not valid UTF-8 text or could not read')
    }
  }
  checkAbort(signal)
  return {name: (root || (source.candidates.length===1 ? first.replace(/\.[^.]+$/, '') : 'Imported project')).slice(0,70) || 'Imported project',files,importedCount,ignoredCount:source.ignoredCount,warnings:source.warnings,bytes}
}
