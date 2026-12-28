import { z } from 'zod'
import { ChatError, contextFor, routeModel } from './completion.mjs'

const safeText = max => z.string().max(max).refine(value => value.isWellFormed() && !value.includes('\0') && !!value.trim())
const temporaryTurn = z.strictObject({
  requestId: z.uuid(),
  model: z.string().regex(/^[\w-]{43}$/),
  reasoning: z.enum(['Fast', 'Balanced', 'Deep']),
  text: safeText(32000),
  history: z.array(z.strictObject({
    role: z.enum(['user', 'assistant']),
    text: safeText(64000),
  })).max(40).refine(history => history.length % 2 === 0 && history.every((message, index) => message.role === (index % 2 ? 'assistant' : 'user'))),
})

// The browser holds the transcript for this view only. The server retains
// a non-content receipt to avoid duplicate charges, plus aggregate provider
// usage counters without chat content.
export function temporaryChatHandler(sql, generate) {
  const active = new Set()
  return async (req, res) => {
    const user = req.accountId
    if (!user) return res.sendStatus(401)
    const parsed = temporaryTurn.safeParse(req.body)
    if (!parsed.success || Buffer.byteLength(JSON.stringify(req.body)) > 400000)
      throw new ChatError('Invalid temporary chat request. Shorten the message or start a new temporary chat.', 400)
    const { requestId, model, reasoning, text, history } = parsed.data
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
      route.instructions = ''
      route.reasoning = reasoning
      const context = contextFor(route, [...history, { role: 'user', text }])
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
