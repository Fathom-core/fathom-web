import { z } from 'zod'
import { ChatError, contextFor, routeModel } from './completion.mjs'

const validText = max => z.string().max(max).refine(value => value.isWellFormed() && !value.includes('\0'))
const safeText = max => validText(max).refine(value => !!value.trim())
// Same bounded, inlined JPEG format as normal chat. Nothing is uploaded to
// object storage: bytes are validated and passed directly to a vision model.
const image = z.strictObject({
  id: z.uuid(),
  name: z.string().min(1).max(180).refine(v => v.isWellFormed() && !v.includes('\0')),
  type: z.literal('image/jpeg'),
  size: z.number().int().min(4).max(108000),
  url: z.string().max(144000).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/),
}).refine(v => {
  const encoded = v.url.slice('data:image/jpeg;base64,'.length)
  const bytes = Buffer.from(encoded, 'base64')
  return bytes.length === v.size && bytes.toString('base64') === encoded &&
    bytes[0] === 255 && bytes[1] === 216 && bytes.at(-2) === 255 && bytes.at(-1) === 217
}, 'Invalid JPEG image')
const attachments = z.array(image).max(3).optional()
const nonEmpty = message => !!(message.text.trim() || message.attachments?.length)
const temporaryTurn = z.strictObject({
  requestId: z.uuid(),
  model: z.string().regex(/^[\w-]{43}$/),
  reasoning: z.enum(['Fast', 'Balanced', 'Deep']),
  text: validText(32000),
  attachments,
  history: z.array(z.discriminatedUnion('role', [
    z.strictObject({role: z.literal('user'), text: validText(32000), attachments}).refine(nonEmpty),
    z.strictObject({role: z.literal('assistant'), text: safeText(64000)}),
  ])).max(40).refine(history => history.length % 2 === 0 && history.every((message, index) => message.role === (index % 2 ? 'assistant' : 'user'))),
}).refine(nonEmpty)

// The browser holds the transcript for this view only. The server retains
// a non-content receipt to avoid duplicate charges, plus aggregate provider
// usage counters without chat content.
export function temporaryChatHandler(sql, generate) {
  const active = new Set()
  return async (req, res) => {
    const user = req.accountId
    if (!user) return res.sendStatus(401)
    const parsed = temporaryTurn.safeParse(req.body)
    if (!parsed.success || Buffer.byteLength(JSON.stringify(req.body)) > 490000)
      throw new ChatError('Invalid temporary chat request. Shorten the message, remove images or start a new temporary chat.', 400)
    const { requestId, model, reasoning, text, history, attachments: images } = parsed.data
    if (active.has(user) || active.size >= 8) throw new ChatError('Another temporary response is running. Wait or stop it before trying again.', 429)
    active.add(user)
    const controller = new AbortController()
    const abort = () => controller.abort()
    res.once('close', abort)
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(120000)])
    try {
      const route = await routeModel(sql, user, model, undefined, { requestId })
      // Never request saved memory, project instructions, account instructions,
      // file retrieval, web tools, or storage in this isolated path.
      if (route.resources?.imageAnalysis === false && (images?.length || history.some(message=>message.attachments?.length)))
        throw new ChatError('Image analysis is disabled in Tools & resources.')
      route.instructions = ''
      route.reasoning = reasoning
      const context = contextFor(route, [...history, { role: 'user', text, attachments: images }])
      if (res.destroyed || signal.aborted) return
      const receipt = await sql`INSERT INTO fathom_app.generation_receipts(user_id, request_id)
        VALUES (${user}, ${requestId}) ON CONFLICT DO NOTHING RETURNING request_id`
      if (!receipt.length) throw new ChatError('This temporary request was already submitted. Do not retry automatically.', 409)
      if (res.destroyed || signal.aborted) return
      res.set({ 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' })
      const emit = event => { if (!res.destroyed) res.write(JSON.stringify(event) + '\n') }
      emit({ started: true, truncated: context.truncated })
      const heartbeat = setInterval(() => emit({ ping: true }), 8000)
      let bytes = 0
      try {
        for await (const delta of generate(route, context, signal)) {
          signal.throwIfAborted()
          if (typeof delta !== 'string' || !delta.isWellFormed()) throw new ChatError('Unexpected temporary response.')
          bytes += Buffer.byteLength(JSON.stringify(delta)) - 2
          if (bytes > 160000) throw new ChatError('Response reached the text size limit.')
          emit({ delta })
        }
        signal.throwIfAborted()
        emit({ done: true })
      } catch (error) {
        if (!controller.signal.aborted) emit({ error: signal.aborted ? 'The provider timed out. Check usage before retrying.' : error instanceof ChatError ? error.message : 'Temporary response interrupted. Check provider usage before retrying.' })
      } finally {
        clearInterval(heartbeat)
        res.end()
      }
    } finally {
      active.delete(user)
      res.off('close', abort)
    }
  }
}
