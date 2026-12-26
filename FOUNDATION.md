# Fathom Phase 1: foundation

## Implemented
- Dedicated Neon PostgreSQL database and managed Neon Better Auth.
- Existing signup/sign-in pages, session restoration, logout and verification/reset-code UI.
- Server-authenticated account preferences with strict validation, per-user database queries, and a separate database runtime role. The server validates the signature, issuer, audience, subject and expiry of Neon JWTs.
- Account-scoped browser-local chats; guest storage remains separate. There is no automatic import or upload of old conversations.
- Portable Node web server serves the unchanged Vite frontend and JSON API. No Oracle or new Vercel backend is required.

## Start locally
1. Create a dedicated Neon project with Managed Better Auth, and apply `migrations/001-account-preferences.sql` as its owner.
2. Grant a dedicated read/write role access to the `fathom_app` schema only; use its URL, not an administrative role, for runtime.
3. Copy `.env.example` to `.env` and fill in the three private runtime variables. The database password must never enter a frontend environment variable, commit, or browser bundle.
4. Run `npm ci && npm run build && npm run start:local`. Open the configured port. `npm run dev` remains a frontend-only preview; use the real server for authentication testing.

## Deploy to Render (second account)
Use the Git repository and the free Node web service described in `render.yaml`. Select the intended second Render workspace, not another account. The build command is `npm ci && npm run build`, start command `npm start`, and health check `/api/health`. No Render database or paid add-on is needed. Supply the environment variables directly through Render's secret configuration. Do **not** use `npm run preview` as a production backend.
After Render assigns its HTTPS origin, add that exact origin (scheme + hostname, no trailing slash) to the dedicated Neon Auth trusted domains. Test login on that origin before publishing a link.

## Contract
- GET /api/config: public auth service URL; no secret.
- GET /api/health: minimal database readiness.
- GET /api/account: signed-in user's preferences, if any.
- PUT /api/account/settings: validated full preference object; the user ID comes solely from the verified bearer token.
- Invalid/missing token: 401. Invalid settings: 400. Auth/API responses are not cached.

JWTs expire in approximately 15 minutes. Signing out ends the managed session; an already-issued JWT may remain valid until expiration. No provider keys are accepted in Phase 1.

## Scope and acceptance
Phase 2 will implement BYOK and model discovery. Chat inference, chat history sync, projects, uploaded file storage, memory, media, voice, artifacts and agent tools are later phases. Cloud/IDE/Desktop/CLI remain out of scope. Existing demo content explicitly indicates that it is not connected to AI.
The Vercel frontend remains a standalone preview until a real deployment is connected. Browser-local data does not migrate between hostnames or accounts. Use the existing local export before changing origins if wanted.

Manual production checks: sign-up, email verification code, sign-in, sign-out, password reset code, refresh/session restoration, save preferences, fresh browser sign-in, second account isolation, missing/invalid token rejection, desktop/mobile layouts. Shared development SMTP is suitable for testing; configure custom SMTP before public production use.
