import { skillsRouter } from './skills.mjs'
import { projectRouter } from './projects.mjs'
import { memoryRouter } from './memory.mjs';
import { httpSecurityHeaders, apiNoStore } from './http-headers.mjs'
import { speechRouter } from './speech.mjs'
import { documentRouter, sweepDocuments } from './documents.mjs';
import { imageStore } from './images.mjs';
import { accessSync, constants } from 'node:fs';
import { accountMiddleware } from './auth.mjs';
import { chatRouter } from './chats.mjs';
import { searchEndpoint } from './web.mjs';
import { providerRouter } from './providers.mjs';
import express from 'express';
import { neon } from '@neondatabase/serverless';
import { createRemoteJWKSet } from 'jose';
import { z } from 'zod';
import { resolve } from 'node:path';

const required = ['DATABASE_URL', 'NEON_AUTH_BASE_URL', 'NEON_AUTH_JWKS_URL'];
for (const key of required) if (!process.env[key]) throw new Error('Missing environment variable: ' + key);
const authUrl = new URL(process.env.NEON_AUTH_BASE_URL);
const jwksUrl = new URL(process.env.NEON_AUTH_JWKS_URL);
if (authUrl.protocol !== 'https:' || jwksUrl.origin !== authUrl.origin) throw new Error('Invalid Neon Auth configuration');
const sql = neon(process.env.DATABASE_URL);
const jwks = createRemoteJWKSet(jwksUrl);
const app = express();
app.disable('x-powered-by');
app.use(httpSecurityHeaders);
app.use('/api', apiNoStore);


const preferences = z.strictObject({
  appearance: z.enum(['dark', 'light', 'system']),
  reducedMotion: z.boolean(),
  sendKey: z.enum(['enter', 'ctrl']),
  defaultModel: z.string().max(160),
  reasoning: z.enum(['Fast', 'Balanced', 'Deep']),
  instructions: z.string().max(12000),
  name: z.string().trim().max(80),
  recognition: z.string().max(64).optional(), synthesis: z.string().max(64).optional(),
  voice: z.string().max(160),
  volume: z.number().int().min(0).max(100),
  notifications: z.boolean(),
  webSearch: z.boolean().optional(), webRead: z.boolean().optional(),
  favoriteModels: z.array(z.string().max(160)).max(100),
});
const requireAccount = accountMiddleware(authUrl, jwks);
function documentToolsReady() {
  try {
    for (const path of ['/usr/bin/python3','/usr/bin/pdfinfo','/usr/bin/pdftotext','/usr/bin/pdftoppm','/usr/bin/tesseract'])
      accessSync(path, constants.X_OK);
    imageStore(); // configuration only; not a remote R2 proof
    return true;
  } catch { return false; }
}
async function documentReadiness() {
  if (!documentToolsReady()) return false;
  try {
    const [check] = await sql`SELECT
      has_table_privilege(current_user, to_regclass('fathom_app.documents'), 'SELECT') AND
      has_table_privilege(current_user, to_regclass('fathom_app.documents'), 'INSERT') AND
      has_table_privilege(current_user, to_regclass('fathom_app.documents'), 'UPDATE') AND
      has_table_privilege(current_user, to_regclass('fathom_app.documents'), 'DELETE') AND
      has_table_privilege(current_user, to_regclass('fathom_app.document_deletions'), 'SELECT') AND
      has_table_privilege(current_user, to_regclass('fathom_app.document_deletions'), 'INSERT') AND
      has_table_privilege(current_user, to_regclass('fathom_app.document_deletions'), 'DELETE') AS ready`;
    return check?.ready === true;
  } catch { return false; }
}
app.get('/api/config', (_req, res) => res.json({ authUrl: authUrl.href, authEnabled: true, skills: true, phase: 9, webAvailable: !!searchEndpoint(), explicitWebSearch: true, newsSearch: true, sourceIcons: true, chatImages: true, imageOnlyTurns: true, modelCatalogProfiles: true, veniceProvider: true, malibuProvider: true, kitaniProvider: true, clodProvider: true, malibuLatencyTuning: true, modelGroups: false, personalModelGroups: false }));
app.get('/api/health', async (_req, res) => {
  try {
    await sql`select 1 from fathom_app.user_preferences limit 1`;
    await sql`select revision from fathom_app.account_memory limit 1`;
    await sql`SELECT id FROM fathom_app.projects LIMIT 1`;
    await sql`SELECT revision FROM fathom_app.account_skills LIMIT 1`;
    const documentsReady = await documentReadiness();
    const ready = process.env.DOCUMENT_RUNTIME_REQUIRED !== '1' || documentsReady;
    res.status(ready ? 200 : 503).json({ status: ready ? 'ok' : 'unavailable', database: true, documentsReady, skills: true, phase: 9, webAvailable: !!searchEndpoint(), explicitWebSearch: true, newsSearch: true, sourceIcons: true, chatImages: true, imageOnlyTurns: true, modelCatalogProfiles: true, veniceProvider: true, malibuProvider: true, kitaniProvider: true, clodProvider: true, malibuLatencyTuning: true, modelGroups: false, personalModelGroups: false }); }
  catch { res.status(503).json({ status: 'unavailable', database: false }); }
});
app.use('/api/documents', requireAccount, documentRouter(sql));
setInterval(() => sweepDocuments(sql).catch(() => console.warn('Document cleanup pending.')), 300000).unref();
app.use('/api/speech', requireAccount, speechRouter(sql));
app.use('/api/projects', requireAccount, express.json({limit:'32kb'}), projectRouter(sql));
app.use('/api/memory', requireAccount, memoryRouter(sql));
app.use('/api/skills', requireAccount, skillsRouter(sql));
app.use('/api/chats', requireAccount, express.json({ limit: '512kb' }), chatRouter(sql));
app.use(express.json({ limit: '48kb' }));
app.use('/api/providers', requireAccount, providerRouter(sql));
app.get('/api/account', requireAccount, async (req, res) => {
  const rows = await sql`select preferences, updated_at from fathom_app.user_preferences where user_id = ${req.accountId}`;
  res.json({ userId: req.accountId, preferences: rows[0]?.preferences ?? null, updatedAt: rows[0]?.updated_at ?? null });
});
app.put('/api/account/settings', requireAccount, async (req, res) => {
  const validation = preferences.safeParse(req.body);
  if (!validation.success) return res.status(400).json({ error: 'Invalid account preferences.' });
  const rows = await sql`insert into fathom_app.user_preferences AS prefs(user_id, preferences)
    values (${req.accountId}, ${JSON.stringify(validation.data)}::jsonb)
    on conflict(user_id) do update set preferences = jsonb_strip_nulls(jsonb_build_object('webSearch',prefs.preferences->'webSearch','webRead',prefs.preferences->'webRead')) || excluded.preferences, updated_at = now()
    returning preferences, updated_at`;
  res.json({ preferences: rows[0].preferences, updatedAt: rows[0].updated_at });
});
app.patch('/api/account/web-settings', requireAccount, async (req,res) => {
  const validation=z.strictObject({webSearch:z.boolean(),webRead:z.boolean()}).safeParse(req.body)
  if(!validation.success)return res.status(400).json({error:'Invalid web settings.'})
  const rows=await sql`INSERT INTO fathom_app.user_preferences AS prefs(user_id,preferences) VALUES(${req.accountId},${JSON.stringify(validation.data)}::jsonb)
    ON CONFLICT(user_id) DO UPDATE SET preferences=prefs.preferences || excluded.preferences,updated_at=now()
    RETURNING preferences->'webSearch' AS "webSearch",preferences->'webRead' AS "webRead"`
  res.json(rows[0])
});
app.use('/api', (_req, res) => res.status(404).json({ error: 'API route not found.' }));
app.use(express.static(resolve('dist'), { index: false }));
app.get(/^(?:\/|\/login\/?|\/signup\/?|\/app(?:\/.*)?|\/cloud(?:\/.*)?)$/, (_req, res) => res.sendFile(resolve('dist/index.html')));
app.use((_req, res) => res.sendStatus(404));
app.use((err, _req, res, _next) => {
  if (err.status === 400 || err.status === 413) return res.status(err.status).json({ error: 'Invalid request.' });
  console.error('Request failed:', err.code || err.name);
  res.status(503).json({ error: 'Account service temporarily unavailable.' });
});
app.listen(Number(process.env.PORT || 8080), '0.0.0.0', () => console.log('Fathom foundation listening'));
