import { id } from './domain'
import type { Attachment } from './domain'

const sourceFiles = new WeakMap<Attachment, File>()
export const voiceAttachmentSource = (attachment: Attachment) => sourceFiles.get(attachment)

export function stageAttachments(incoming: FileList | File[], slots: number, imagesOnly = false) {
  const accepted: Attachment[] = []
  const errors: string[] = []
  for (const file of Array.from(incoming)) {
    const image = file.type.startsWith('image/') || (!file.type && /\.(png|jpe?g|webp|gif|avif|bmp|heic|heif)$/i.test(file.name))
    const supported = image || /^(audio|video|text)\//.test(file.type)
      || /^application\/(pdf|json|msword|vnd\.|zip)/.test(file.type)
      || /\.(txt|md|csv|tsx?|jsx?|py|docx?|pptx?|xlsx?)$/i.test(file.name)
    if (!file.size || file.size > 25 * 1024 * 1024) { errors.push(`${file.name}: ${file.size ? '25 MB limit' : 'empty file'}`); continue }
    if (imagesOnly ? !image : !supported) { errors.push(`${file.name}: unsupported ${imagesOnly ? 'image' : 'file'} format`); continue }
    if (accepted.length >= slots) { errors.push('Maximum 10 attachments per message.'); break }
    try {
      const attachment: Attachment = {
        id: id(), name: file.name, type: file.type || (image ? 'image/unknown' : ''),
        size: file.size, url: URL.createObjectURL(file), status: 'ready',
      }
      sourceFiles.set(attachment, file)
      accepted.push(attachment)
    } catch { errors.push(`${file.name}: could not prepare this file`) }
  }
  return { accepted, errors }
}
