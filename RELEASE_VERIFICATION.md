# Release smoke test and verification checklist

Run this **after** CI passes and both deployments are ready. No credentials, paid inference, storage writes, account changes or new cloud resources are needed.

```sh
node --check scripts/smoke-deployment.mjs
node scripts/smoke-deployment.mjs
# To require an integrated Phase 8 or later backend (after its approved migration):
node scripts/smoke-deployment.mjs 8
```

Use Node 24, as in the project. The script only issues a small, sequential set of public GET requests to the canonical Vercel URL and the Render backend. It checks:

- HTTP 200 JSON health, database and document readiness, expected feature flags and a minimum API phase.
- Public configuration agrees with health (without logging configuration values).
- Account, provider, chat, document, speech and private image API paths return the exact unauthenticated 401 envelope, with no account data or cacheable private response. Memory is included when Phase 8 is detected.
- A deep-linked chat route serves the HTML application shell rather than a 404.
- Vercel proxy and Render report the same API phase.

A cold Render service may take up to 90 seconds for the health request; the script deliberately does not retry. A failed check exits nonzero without exposing response bodies. The check does **not** attest the frontend's exact revision, successful login, real microphone hardware, or a successful real model response.

## Before any deployment

```sh
npm ci
npm test
npm run build
node --check server/index.mjs
```

Existing isolated/mocked tests cover account-scoped provider discovery and preferences (`server/providers.test.mjs`), authenticated conversation lifecycle, encrypted BYOK, cancellation/retry, web/image/speech paths and document binding (`server/chats.test.mjs`), web HTTP safety (`server/web-http.test.mjs`), image storage boundaries (`server/images.test.mjs`), document extraction (`server/documents.test.mjs`), and the React chat, providers and voice UI (`src/chat/*.test.tsx`). The CI document-runtime job also checks OCR at the free container limits with networking disabled. Run those tests rather than spending live credits.

For schema changes, independently review the exact migration and runtime privileges, test with an isolated database, and require the authorized migration before backend deployment. Do not assume a green frontend build means the live backend schema is ready.

## After the public smoke passes

1. Compare actual live commit SHAs from Render and Vercel dashboards to reviewed release references. A health phase is a compatibility signal, not a commit attestation. Check CI of both refs.
2. Open Fathom in a test browser. Confirm normal sign-in and authenticated sidebar, new chat, model picker and settings layout using a test account or the existing authorized session. Never inspect unrelated account keys or chat history. No paid provider request is required for this check.
3. Check attachment controls, image and document status/preview UI, and voice UI launch/exit without starting a generation. Document extraction should only be exercised with a disposable synthetic file if authorized; clean it up.
4. For physical Android voice testing, with consent, dictate a few sentences and verify evolving transcript, stop/cancel/send, then verify the selected browser's device speaker test and natural pause in voice mode. Sending to a real model requires explicit no-cost authorization; local/mocked tests cover automated turnaround without paid inference.
5. After the approved Phase 8 migration, check Memory with a harmless synthetic fact across separate signed-in devices; disable/delete it and show that it stops appearing in fresh context. Use isolated accounts for cross-account checks. Verify actual provider recall only when a selected no-cost model is approved. Apply the same ownership and isolation checks to future projects and files.

Record exact deployment references, smoke and CI outcomes, and separately distinguish unverified end-to-end behaviors. Never claim physical-device audio or model inference was tested if the browser or a selected provider blocked it.
