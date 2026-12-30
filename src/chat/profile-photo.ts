// Fast local preview is separate from the server-confirmed profile image.
// Preserve the original for PNG/WebP: the server rejects animated pictures.
export type PhotoUpdate = { busy: boolean; preview?: string; message: string; failed?: boolean }

export function profilePhotoAccepted(file: File) {
  const supported = file.type && file.type !== 'application/octet-stream'
    ? ['image/png','image/jpeg','image/webp'].includes(file.type)
    : /\.(png|jpe?g|webp)$/i.test(file.name)
  return !!supported && file.size > 0 && file.size <= 4 * 1024 * 1024
}

function boundedJpeg(bytes: Uint8Array) {
  if (bytes[0] !== 255 || bytes[1] !== 216) return false
  // Check a conventional JPEG SOF marker before allocating a decoded bitmap.
  for (let offset = 2; offset + 4 < bytes.length;) {
    if (bytes[offset++] !== 255) return false
    while (bytes[offset] === 255) offset++
    const marker = bytes[offset++]
    const size = bytes[offset] * 256 + bytes[offset+1]
    if (size < 2 || offset+size > bytes.length) return false
    if ([0xc0,0xc1,0xc2].includes(marker)) {
      if (size < 8) return false
      const height = bytes[offset+3]*256 + bytes[offset+4]
      const width = bytes[offset+5]*256 + bytes[offset+6]
      return width > 0 && height > 0 && width * height <= 16000000
    }
    if (marker === 0xda || marker === 0xd9) return false
    offset += size
  }
  return false
}

export async function prepareProfilePhoto(file: File): Promise<Blob> {
  // Camera JPEGs are often several MiB even though the stored avatar is 256px.
  // Resize only JPEGs with a genuine JPEG signature and a bounded decoded size.
  // Fail open to the original for browsers without bitmap/canvas support;
  // the existing server-side validation/normalization remains authoritative.
  if (file.size <= 128 * 1024 || file.type !== 'image/jpeg' || typeof createImageBitmap !== 'function') return file
  let bitmap: ImageBitmap | undefined
  try {
    const bytes = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer())
    if (!boundedJpeg(bytes)) return file
    bitmap = await createImageBitmap(file)
    if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > 16000000) return file
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 512
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    const side = Math.min(bitmap.width, bitmap.height)
    ctx.drawImage(bitmap, (bitmap.width-side)/2, (bitmap.height-side)/2, side, side, 0, 0, 512, 512)
    const compressed = await new Promise<Blob|null>(resolve => canvas.toBlob(resolve, 'image/jpeg', .85))
    return compressed && compressed.type === 'image/jpeg' && compressed.size && compressed.size < file.size ? compressed : file
  } catch { return file }
  finally { bitmap?.close() }
}
