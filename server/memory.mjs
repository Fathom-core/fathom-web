import { randomUUID } from 'node:crypto'
import { Router, json } from 'express'
import { z } from 'zod'

const content = z.string().trim().min(1).max(500)
  .refine(s => s.isWellFormed() && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(s))
const revision = z.uuid().nullable()
const mutation = z.discriminatedUnion('type', [
  z.strictObject({ revision, type: z.literal('add'), content }),
  z.strictObject({ revision, type: z.literal('import'), confirmed: z.literal(true), items: z.array(content).min(1).max(20) }),
  z.strictObject({ revision, type: z.literal('edit'), id: z.uuid(), content }),
  z.strictObject({ revision, type: z.literal('delete'), id: z.uuid() }),
  z.strictObject({ revision, type: z.literal('clear') }),
  z.strictObject({ revision, type: z.literal('recall'), enabled: z.boolean() }),
])

async function snapshot(sql, user) {
  const [row] = await sql`SELECT revision, enabled, entries FROM fathom_app.account_memory WHERE user_id=${user}`
  return row ?? { revision: null, enabled: false, entries: [] }
}

export function memoryRouter(sql) {
  const router = Router()
  router.use((req, res, next) => {
    res.set('Cache-Control', 'private, no-store')
    if (!req.accountId) return res.sendStatus(401)
    next()
  })
  router.get('/', async (req, res) => res.json(await snapshot(sql, req.accountId)))
  router.post('/', json({ limit: '48kb' }), async (req, res) => {
    const parsed = mutation.safeParse(req.body)
    if (!parsed.success) return res.status(400).json({ error: 'Check your memory. Use 1–500 characters per entry.' })
    const change = parsed.data, user = req.accountId
    const current = await snapshot(sql, user)
    const conflict = () => res.status(409).json({ error: 'Memory changed elsewhere. Review the latest list and try again.' })
    if (current.revision !== change.revision) return conflict()
    let { entries, enabled } = current
    if (change.id && !entries.some(m => m.id === change.id)) return res.sendStatus(404)
    switch (change.type) {
      case 'add':
      case 'import': {
        const items = change.items ?? [change.content]
        const existing = new Set(entries.map(m => m.content))
        const fresh = [...new Set(items)].filter(s => !existing.has(s))
        entries = [...fresh.map(content => ({ id: randomUUID(), version: randomUUID(), created: Date.now(), content })), ...entries]
        break
      }
      case 'edit':
        entries = entries.map(m => m.id === change.id ? { ...m, version: randomUUID(), content: change.content } : m)
        break
      case 'delete': entries = entries.filter(m => m.id !== change.id); break
      case 'clear': entries = []; break
      case 'recall': enabled = change.enabled; break
    }
    if (entries.length > 100) return res.status(422).json({ error: 'Account limit reached. Keep up to 100 memories.' })
    const next = randomUUID(), data = JSON.stringify(entries)
    const rows = current.revision
      ? await sql`UPDATE fathom_app.account_memory SET revision=${next}, enabled=${enabled}, entries=${data}::jsonb
          WHERE user_id=${user} AND revision=${current.revision} RETURNING revision`
      : await sql`INSERT INTO fathom_app.account_memory(user_id, revision, enabled, entries)
          VALUES (${user}, ${next}, ${enabled}, ${data}::jsonb) ON CONFLICT DO NOTHING RETURNING revision`
    if (!rows.length) return conflict()
    res.json({ revision: next, enabled, entries })
  })
  return router
}

const stop = new Set('a am an and are as at be can could did do does for from give have how i in is it like me my of on or please should tell that the this to want was what when where which who why will with would you your remember about know'.split(' '))
function terms(text) {
  const words = text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}+#]+/gu) ?? []
  const result = new Set(words.filter(word => word.length > 1 && !stop.has(word)))
  if (['live', 'location', 'city', 'based', 'hometown'].some(word => result.has(word))) result.add('location')
  if (['answers','answer','responses','response','explain','explanations','replies'].some(word => result.has(word))) result.add('response')
  if (result.has('favourite')) result.add('favorite')
  // Avoid matching arbitrary preferences when the question names a specific topic.
  if (result.size > 1) {
    result.delete('favorite')
    result.delete('favourite')
    result.delete('prefer')
  }
  return result
}

export async function recall(sql, user, prompt) {
  const query = terms(prompt)
  if (!query.size) return []
  const [row] = await sql`SELECT entries FROM fathom_app.account_memory WHERE user_id=${user} AND enabled`
  const entries = row?.entries ?? []
  return entries.map(entry => {
    const tokens = terms(entry.content)
    const score = [...tokens].reduce((n, token) => n + Number(query.has(token)), 0)
    return { entry, score }
  }).filter(match => match.score).sort((a, b) => b.score - a.score)
    .slice(0, 3).map(match => match.entry)
}
