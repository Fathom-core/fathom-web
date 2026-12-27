import { id } from './domain'
import type { Attachment } from './domain'

const sourceFiles = new WeakMap<Attachment, File>()
export const voiceAttachmentSource = (attachment: Attachment) => sourceFiles.get(attachment)
const rasterTypes:Record<string,string> = {jpg:'jpeg',jpeg:'jpeg',png:'png',webp:'webp',gif:'gif',avif:'avif',bmp:'bmp',heic:'heic',heif:'heif'}
export function rasterMime(file:Pick<File,'type'|'name'>) {
  const mime=file.type.toLowerCase()
  if (/^image\/(jpeg|png|webp|gif|avif|bmp|heic|heif)$/.test(mime)) return mime
  if (mime==='image/jpg') return 'image/jpeg'
  if (mime && mime!=='application/octet-stream') return ''
  const extension=file.name.split('.').pop()?.toLowerCase()
  return extension && rasterTypes[extension] ? 'image/'+rasterTypes[extension] : ''
}

export function stageAttachments(incoming: FileList | File[], slots: number, imagesOnly = false) {
  const accepted: Attachment[] = []
  const errors: string[] = []
  for (const file of Array.from(incoming)) {
    const image = rasterMime(file)
    const supported = image || /^(audio|video|text)\//.test(file.type)
      || /^application\/(pdf|json|msword|vnd\.|zip)/.test(file.type)
      || /\.(txt|md|csv|tsx?|jsx?|py|docx?|pptx?|xlsx?)$/i.test(file.name)
    if (!file.size || file.size > 25 * 1024 * 1024) { errors.push(`${file.name}: ${file.size ? '25 MB limit' : 'empty file'}`); continue }
    if (imagesOnly ? !image : !supported) { errors.push(`${file.name}: unsupported ${imagesOnly ? 'image' : 'file'} format`); continue }
    if (accepted.length >= slots) { errors.push('Maximum 10 attachments per message.'); break }
    try {
      const attachment: Attachment = {
        id: id(), name: file.name, type: image || file.type,
        size: file.size, url: URL.createObjectURL(image && file.type!==image ? new Blob([file],{type:image}) : file), status: 'ready',
      }
      sourceFiles.set(attachment, file)
      accepted.push(attachment)
    } catch { errors.push(`${file.name}: could not prepare this file`) }
  }
  return { accepted, errors }
}
