import { randomUUID } from 'node:crypto'
import { Router, json } from 'express'
import { z } from 'zod'
import { skillCommand, invokedSkill } from '../shared/skill-command.mjs'
import { ChatError } from './completion.mjs'

const validText = s => s.isWellFormed() && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(s)
const name = z.string().trim().min(1).max(80).refine(s => validText(s) && !!skillCommand(s) && !/[\r\n\t]/.test(s))
const content = z.string().trim().min(1).max(12000).refine(validText)
const revision = z.uuid().nullable()
const mutation = z.discriminatedUnion('type', [
  z.strictObject({ revision, type: z.literal('add'), name, content }),
  z.strictObject({ revision, type: z.literal('edit'), id: z.uuid(), name, content }),
  z.strictObject({ revision, type: z.literal('delete'), id: z.uuid() }),
])

async function snapshot(sql, user) {
  const [row] = await sql`SELECT revision, entries FROM fathom_app.account_skills WHERE user_id=${user}`
  return row ?? { revision: null, entries: [] }
}

export function skillsRouter(sql) {
  const router = Router()
  router.use((req, res, next) => {
    res.set('Cache-Control', 'private, no-store')
    if (!req.accountId) return res.sendStatus(401)
    next()
  })
  router.get('/', async (req, res) => res.json(await snapshot(sql, req.accountId)))
  router.post('/', json({ limit: '80kb' }), async (req, res) => {
    const parsed = mutation.safeParse(req.body)
    if (!parsed.success) return res.status(400).json({ error: 'Give your skill a name containing a letter or number, and 1–12,000 characters of plain text.' })
    const change = parsed.data, user = req.accountId
    const current = await snapshot(sql, user)
    const conflict = () => res.status(409).json({ error: 'Skills changed on another device. Review the latest list and try again.' })
    if (current.revision !== change.revision) return conflict()
    if (change.id && !current.entries.some(item => item.id === change.id)) return res.status(404).json({ error: 'Skill not found.' })
    const command = change.type === 'delete' ? '' : skillCommand(change.name)
    if (command && current.entries.some(item => item.command === command && item.id !== change.id)) return res.status(422).json({ error: 'That slash command is already used. Choose a different name.' })
    let entries = current.entries
    const now = Date.now()
    if (change.type === 'add') entries = [{ id: randomUUID(), version: randomUUID(), name: change.name, command, content: change.content, created: now, updated: now }, ...entries]
    else if (change.type === 'edit') entries = entries.map(item => item.id === change.id ? { ...item, version: randomUUID(), name: change.name, command, content: change.content, updated: now } : item)
    else entries = entries.filter(item => item.id !== change.id)
    const next = randomUUID(), data = JSON.stringify(entries)
    if (entries.length > 30 || Buffer.byteLength(data) > 300000) return res.status(422).json({ error: 'Account skill limit reached. Keep up to 30 skills and 300 KB total.' })
    const rows = current.revision
      ? await sql`UPDATE fathom_app.account_skills SET revision=${next}, entries=${data}::jsonb WHERE user_id=${user} AND revision=${current.revision} RETURNING revision`
      : await sql`INSERT INTO fathom_app.account_skills(user_id,revision,entries) VALUES (${user},${next},${data}::jsonb) ON CONFLICT DO NOTHING RETURNING revision`
    if (!rows.length) return conflict()
    res.json({ revision: next, entries })
  })
  return router
}

export async function resolveSkill(sql, user, prompt) {
  const command = invokedSkill(prompt)
  if (!command) return undefined
  const [row] = await sql`SELECT item.value AS skill FROM fathom_app.account_skills stored
    CROSS JOIN LATERAL jsonb_array_elements(stored.entries) AS item(value)
    WHERE stored.user_id=${user} AND item.value->>'command'=${command} LIMIT 1`
  const match = row?.skill
  if (!match) throw new ChatError('Skill not found. Review Explore → Skills, or remove the slash command.')
  return match
}
