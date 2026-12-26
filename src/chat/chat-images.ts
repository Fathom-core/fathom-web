import type { Attachment } from './domain'
import { voiceAttachmentSource } from './voice-attachments'

export const MAX_CHAT_IMAGES = 3
const MAX_DATA_URL = 144000
export type ChatImage = { id: string; name: string; type: 'image/jpeg'; size: number; url: string }

// Re-encode real pixels (not arbitrary URLs or SVG markup). Bound the stored
// attachment to the existing account-scoped conversation storage budget.
export async function prepareImage(attachment: Attachment): Promise<ChatImage> {
  if (attachment.type === 'image/jpeg' && attachment.url?.startsWith('data:image/jpeg;base64,') && attachment.url.length <= MAX_DATA_URL) return { id: attachment.id, name: attachment.name, type: 'image/jpeg', size: attachment.size, url: attachment.url }
  const file = voiceAttachmentSource(attachment)
  if (!file || !/^image\/(jpeg|png|webp|gif|avif|bmp|heic|heif)$/i.test(file.type || '')) throw new Error('Choose a supported image (PNG, JPEG or WebP).')
  const image = await createImageBitmap(file)
  try {
    if (!image.width || !image.height || image.width * image.height > 40000000) throw new Error('Image resolution is too large.')
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Image processing is unavailable in this browser.')
    for (const maxSide of [1280, 1024, 800, 640]) {
      const scale = Math.min(1, maxSide / Math.max(image.width, image.height))
      canvas.width = Math.max(1, Math.round(image.width * scale))
      canvas.height = Math.max(1, Math.round(image.height * scale))
      context.fillStyle = '#fff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      for (const quality of [.86, .72, .55]) {
        const url = canvas.toDataURL('image/jpeg', quality)
        if (url.startsWith('data:image/jpeg;base64,') && url.length <= MAX_DATA_URL) {
          const payload = url.split(',')[1]
          const size = Math.floor(payload.length * 3 / 4) - (payload.endsWith('==') ? 2 : payload.endsWith('=') ? 1 : 0)
          return { id: attachment.id, name: attachment.name.slice(0, 180), type: 'image/jpeg', size, url }
        }
      }
    }
    throw new Error('Image is too detailed to fit. Crop it and try again.')
  } finally { image.close() }
}
