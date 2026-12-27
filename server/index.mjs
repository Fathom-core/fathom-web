import { documentRouter, sweepDocuments } from './documents.mjs';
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
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  res.set('X-Content-Type-Options', 'nosniff');
  next();
});


const preferences = z.strictObject({
  appearance: z.enum(['dark', 'light', 'system']),
  reducedMotion: z.boolean(),
  sendKey: z.enum(['enter', 'ctrl']),
  defaultModel: z.string().max(160),
  reasoning: z.enum(['Fast', 'Balanced', 'Deep']),
  instructions: z.string().max(12000),
  name: z.string().trim().max(80),
  voice: z.string().max(160),
  volume: z.number().int().min(0).max(100),
  notifications: z.boolean(),
  favoriteModels: z.array(z.string().max(160)).max(100),
});
const requireAccount = accountMiddleware(authUrl, jwks);
app.get('/api/config', (_req, res) => res.json({ authUrl: authUrl.href, authEnabled: true, phase: 6, webAvailable: !!searchEndpoint(), explicitWebSearch: true, newsSearch: true, sourceIcons: true, chatImages: true, imageOnlyTurns: true, modelCatalogProfiles: true, veniceProvider: true, malibuProvider: true, kitaniProvider: true, malibuLatencyTuning: true, modelGroups: process.env.FATHOM_MODEL_GROUPS !== 'off' }));
app.get('/api/health', async (_req, res) => {
  try { await sql`select 1 from fathom_app.user_preferences limit 1`; res.json({ status: 'ok', database: true, phase: 6, webAvailable: !!searchEndpoint(), explicitWebSearch: true, newsSearch: true, sourceIcons: true, chatImages: true, imageOnlyTurns: true, modelCatalogProfiles: true, veniceProvider: true, malibuProvider: true, kitaniProvider: true, malibuLatencyTuning: true, modelGroups: process.env.FATHOM_MODEL_GROUPS !== 'off' }); }
  catch { res.status(503).json({ status: 'unavailable', database: false }); }
});
app.use('/api/documents', requireAccount, documentRouter(sql));
setInterval(() => sweepDocuments(sql).catch(() => console.warn('Document cleanup pending.')), 300000).unref();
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
  const rows = await sql`insert into fathom_app.user_preferences(user_id, preferences)
    values (${req.accountId}, ${JSON.stringify(validation.data)}::jsonb)
    on conflict(user_id) do update set preferences = excluded.preferences, updated_at = now()
    returning preferences, updated_at`;
  res.json({ preferences: rows[0].preferences, updatedAt: rows[0].updated_at });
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
