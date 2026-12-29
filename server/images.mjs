import { AwsClient } from 'aws4fetch'
import sharp from 'sharp'
import { ChatError, postBytes, clodResponseIdentity } from './completion.mjs'
import { reportedTokens, tokenParts } from './provider-usage.mjs'
import { fluxProvider, fluxModelId } from './flux-pilot.mjs'
import { evomapImageChat } from '../shared/chat-models.mjs'

const limit = 16 * 1024 * 1024
const storageError = () => new ChatError('Private image storage unavailable. Check the bucket and database configuration.', 503)

export function imageStore(env = process.env) {
  const { IMAGE_BUCKET_URL: bucket, IMAGE_REGION: region, IMAGE_ACCESS_KEY_ID: accessKeyId,
    IMAGE_SECRET_ACCESS_KEY: secretAccessKey } = env
  if (!bucket || !region || !accessKeyId || !secretAccessKey) throw storageError()
  if (!URL.canParse(bucket)) throw storageError()
  const url = new URL(bucket)
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw storageError()
  const client = new AwsClient({ service: 's3', region, accessKeyId, secretAccessKey, retries: 0 })
  return async (method, key, signal, body, mime, filename) => {
    try {
      if (method === 'SIGN') {
        const download = new URL(bucket.replace(/\/$/, '') + '/' + key)
        download.searchParams.set('X-Amz-Expires', '60')
        return (await client.sign(download.href, { method:'GET', aws:{signQuery:true} })).url
      }
      const request = await client.sign(bucket.replace(/\/$/, '') + '/' + key, {
        method, body, headers: mime ? { 'Content-Type': mime, ...(key.startsWith('documents/') ? { 'Content-Disposition': 'attachment; filename*=UTF-8\'\'' + encodeURIComponent(filename || 'download') } : {}) } : {}, redirect: 'error',
      })
      const result = await fetch(request, { signal, redirect: 'error' })
      if (!result.ok) throw storageError()
      if (method === 'GET') return await bounded(result.body, limit)
    } catch { throw storageError() }
  }
}

async function bounded(stream, max) {
  let size = 0
  const chunks = []
  for await (const chunk of stream) {
    if ((size += chunk.length) > max) throw new ChatError('Image exceeds the size limit.')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

async function validate(bytes) {
  try {
    if (!bytes.length || bytes.length > limit) throw new Error()
    const raster = bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ||
      (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) ||
      (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP')
    if (!raster) throw new Error()
    const decoder = sharp(bytes, { limitInputPixels: 25000000, failOn: 'warning' })
    const { format, pages } = await decoder.metadata()
    if (!['png', 'jpeg', 'webp'].includes(format) || pages > 1) throw new Error()
    await decoder.clone().resize(1, 1).toBuffer()
    return { bytes, mime: 'image/' + format }
  } catch { throw new ChatError('Invalid or oversized image. Use a still PNG, JPEG or WebP.') }
}

// Accept structured inline image parts from an OpenAI-compatible multimodal
// completion, never URLs that would require a second network request.
function inlineCompletionImage(result) {
  const message = result.choices?.[0]?.message
  const parts = [
    ...(Array.isArray(message?.images) ? message.images : []),
    ...(Array.isArray(message?.content) ? message.content : []),
  ]
  for (const part of parts) {
    if (part?.type !== 'image_url' || typeof part.image_url?.url !== 'string') continue
    const match = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(part.image_url.url)
    if (match) return match[1]
  }
  // Some gateway translators represent generated inline images in Markdown.
  // Only decode an embedded data URI; never follow an arbitrary remote URL.
  if (typeof message?.content === 'string') {
    const match = /!\[[^\]\r\n]{0,256}\]\(data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})\)/.exec(message.content)
    if (match) return match[1]
  }
  return undefined
}

// Read only bounded error data and return fixed diagnostics rather than raw
// provider content, which may contain prompts, tokens or private URLs.
async function evomapImageError(response, status) {
  let detail = ''
  try {
    const raw = await bounded(response, 16384)
    const parsed = JSON.parse(raw.toString())
    const e = parsed?.error ?? parsed
    detail = [e?.code, e?.type, e?.param, e?.message, typeof e === 'string' ? e : '']
      .filter(v => typeof v === 'string').join(' ').slice(0, 4096)
  } catch {}
  finally { response.destroy() }
  const convert = message => new ChatError('EvoMap image request failed (HTTP ' + status + '): ' + message)
  if (/max[_ -]?(?:output[_ -]?)?tokens|output[_ -]?limit/i.test(detail)) return convert('provider rejected the output-token limit.')
  if (/modalit(?:y|ies)|response[_ -]?format|image[_ -]?output|unsupported[_ -]?parameter|unknown[_ -]?parameter/i.test(detail)) return convert('provider rejected the image request format or output modality.')
  if (/insufficient[_ -]?quota|quota[_ -]?exceeded|credit|billing|balance|budget/i.test(detail) || status === 402) return convert('provider quota or credits unavailable.')
  if (/model[_ -]?not[_ -]?found|unsupported[_ -]?model|no[_ -]?available[_ -]?channel|no[_ -]?available[_ -]?provider|channel[_ -]?unavailable|upstream[_ -]?unavailable/i.test(detail)) return convert('the selected model or upstream channel is unavailable.')
  if (/permission|unauthori[sz]|model[_ -]?not[_ -]?allowed|forbidden/i.test(detail) || [401,403].includes(status)) return convert('provider denied access. Check model permissions and key.')
  if (status === 429) return convert('provider rate limit reached.')
  if (/safety|content[_ -]?filter|blocked[_ -]?prompt/i.test(detail)) return convert('provider content safety restriction.')
  if ([404,405].includes(status)) return convert('the provider endpoint is unavailable.')
  return convert(status >= 500 ? 'the provider returned an upstream server error. No automatic retry was made.' : 'the provider rejected this request.')
}

export async function requestImage(route, prompt, source, signal, send = postBytes) {
  if (route.provider === fluxProvider) {
    if (source || route.model.id !== fluxModelId) throw new ChatError('Apollo Vision only supports text-to-image generation.')
    if (!/^https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\/[0-9a-f]{32}\/ai\/run$/i.test(route.base)) throw new ChatError('Apollo Vision is not configured.')
    if (!prompt.trim() || prompt.length>2048) throw new ChatError('Apollo Vision supports prompts up to 2,048 characters.')
    signal.throwIfAborted()
    const response = await send(new URL(route.base+'/'+fluxModelId), {Authorization:'Bearer '+route.credential(),'Content-Type':'application/json'}, JSON.stringify({prompt,steps:4}), signal)
    if (response.statusCode!==200) {
      const status=response.statusCode
      response.destroy()
      throw new ChatError([401,403].includes(status) ? 'Apollo Vision provider refused access.' : [402,429].includes(status) ? 'Apollo Vision free allowance or rate limit reached.' : 'Apollo Vision provider returned HTTP '+status+'. No retry was made.')
    }
    const raw=await bounded(response,24*1024*1024)
    let result
    try { result=JSON.parse(raw.toString()) } catch { throw new ChatError('Apollo Vision provider returned invalid JSON.') }
    const encoded=result?.result?.image
    if(result?.success!==true || typeof encoded!=='string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw new ChatError('Apollo Vision returned no inline image.')
    return validate(Buffer.from(encoded,'base64'))
  }
  const google = route.provider === 'gemini'
  const evoCatalog = evomapImageChat(route.model, route.provider)
  const endpoints = route.model.capabilities || []
  if (evoCatalog && source && !endpoints.includes('Endpoint: /images/edits')) throw new ChatError('EvoMap reference image editing is not verified.')
  const evo = evoCatalog && !source && !endpoints.includes('Endpoint: /images/generations')
  const model = route.model.id
  const key = route.credential()
  const headers = google ? { 'x-goog-api-key': key } : { Authorization: 'Bearer ' + key }
  const clod = route.provider === 'clod'
  if (clod) headers['X-Clod-Strict'] = 'true'
  const path = google ? '/models/' + model + ':generateContent' : evo ? '/chat/completions' : source ? '/images/edits' : '/images/generations'
  let body
  if (google) {
    const parts = [{ text: prompt }]
    if (source) parts.push({ inlineData: { mimeType: source.mime, data: source.bytes.toString('base64') } })
    body = JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'] } })
  } else if (evo) {
    body = JSON.stringify({ model, messages: [{ role: 'system', content: 'You are a precise, helpful assistant. Keep the answer concise.' }, { role: 'user', content: prompt }], temperature: 0.7, max_tokens: 2048 })
  } else if (source) {
    const form = new FormData()
    form.set('model', model)
    form.set('prompt', prompt)
    if (clod) {
      form.set('n','1')
      form.set('size','1024x1024')
      form.set('response_format','b64_json')
    }
    form.set('image', new Blob([source.bytes], { type: source.mime }), 'reference.' + source.mime.split('/')[1])
    const encoded = new Response(form)
    headers['Content-Type'] = encoded.headers.get('content-type')
    body = Buffer.from(await encoded.arrayBuffer())
  } else body = JSON.stringify({ model, prompt, n: 1, ...(clod ? {size:'1024x1024',response_format:'b64_json'} : {}) })
  headers['Content-Type'] ??= 'application/json'
  signal.throwIfAborted()
  const response = await send(new URL(route.base + path), headers, body, signal)
  const status = response.statusCode
  if (status !== 200) {
    if (evo) throw await evomapImageError(response, status)
    response.destroy()
    throw new ChatError([401, 403].includes(status) ? 'Image provider denied access. Check model permissions and key.'
      : [402, 429].includes(status) ? 'Image provider quota or rate limit reached.'
      : [404, 405].includes(status) ? 'Image endpoint unavailable on this connection.'
      : 'Image request failed (HTTP ' + status + '). Check model, prompt and reference.')
  }
  let tokens, parts, generated = false
  try {
    let identity
    if (clod) {
      try { identity = clodResponseIdentity(response.headers, model) }
      catch (error) { response.destroy(); throw error }
    }
    const raw = await bounded(response, 24 * 1024 * 1024)
    let result
    try { result = JSON.parse(raw.toString()) }
    catch { throw new ChatError('The image endpoint returned an invalid response.') }
    tokens = reportedTokens(result)
    parts = tokenParts(result)
    identity?.check(result.model)
    identity?.requireVerified()
    const data = google ? result.candidates?.[0]?.content?.parts?.find(p => !p.thought && p.inlineData?.data)?.inlineData.data
      : evo ? inlineCompletionImage(result) : result.data?.[0]?.b64_json
    if (typeof data !== 'string') throw new ChatError('No image returned. Check content restrictions and inline image support.')
    const image = await validate(Buffer.from(data, 'base64'))
    generated = true
    return image
  } finally { await route.recordUsage?.('image', tokens, {...parts,generated}) }
}

export const objectKey = (user, chat, id) => 'images/' + user + '/' + chat + '/' + id

export async function readImage(sql, store, user, chat, id, signal) {
  const [row] = await sql`SELECT mime, bytes FROM fathom_app.images i
    WHERE user_id=${user} AND chat_id=${chat} AND id=${id}
    AND EXISTS (SELECT 1 FROM fathom_app.conversations c, jsonb_array_elements(c.document->'messages') m
      WHERE c.user_id=i.user_id AND c.id=i.chat_id AND m->>'imageId'=i.id::text)`
  if (!row) throw new ChatError('Image unavailable.', 404)
  const bytes = await store('GET', objectKey(user, chat, id), signal)
  if (bytes.length !== row.bytes) throw storageError()
  return { bytes, mime: row.mime }
}

export async function prepareImageJob(sql, store, user, chat, action, signal) {
  try {
    await sql`SELECT id FROM fathom_app.images LIMIT 0`
    await store('HEAD', '', signal)
  } catch { throw storageError() }
  if (action.referenceId) return readImage(sql, store, user, chat, action.referenceId, signal)
  if (action.reference) return validate(Buffer.from(action.reference.url.split(',')[1], 'base64'))
}

export async function saveImage(sql, store, user, chat, reply, result, signal) {
  const key = objectKey(user, chat, reply.id)
  try {
    await store('PUT', key, signal, result.bytes, result.mime)
    signal.throwIfAborted()
    const rows = await sql`INSERT INTO fathom_app.images(user_id,chat_id,id,model_ref,mime,bytes)
      SELECT user_id,id,active_request,${reply.model},${result.mime},${result.bytes.length}
      FROM fathom_app.conversations WHERE user_id=${user} AND id=${chat} AND active_request=${reply.id} RETURNING id`
    if (!rows.length) throw storageError()
    signal.throwIfAborted()
    reply.imageId = reply.id
  } catch {
    // A rejected or racing storage write can leave an object even if its
    // metadata was never inserted (for instance, account deletion mid-turn).
    // Preserve the exact cleanup key if the object store is unavailable.
    await store('DELETE', key, AbortSignal.timeout(10000)).catch(async () => {
      await sql`INSERT INTO fathom_app.image_deletions(user_id,chat_id,id)
        VALUES(${user},${chat},${reply.id}) ON CONFLICT DO NOTHING`.catch(()=>{})
    })
    await sql`DELETE FROM fathom_app.images WHERE user_id=${user} AND chat_id=${chat} AND id=${reply.id}`.catch(() => {})
    throw storageError()
  }
}
