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

## Core-chat acceptance matrix (desktop and mobile)

Use the existing isolated regression suite before opening a signed-in browser. These tests intentionally exercise a mocked account, transport and provider, and the server tests separately cover signed tokens, SQL ownership and provider boundaries. They do not contact real models, create live accounts, or use production credentials.

```sh
npm test -- src/chat/chat.test.tsx src/chat/chat-draft-privacy.test.tsx src/chat/account-lifecycle.test.tsx src/chat/voice.test.tsx src/chat/frontend-quality.test.tsx src/chat/frontend-followup.test.tsx server/chats.test.mjs server/auth-boundaries.test.mjs
```

For browser acceptance, use the reviewed build in an **isolated staging deployment with its own test database, account service and mock model transport**. Do not provision resources or enter real provider keys for this checklist. If no such deployment is available, run the automated tests above and mark the signed-in browser rows blocked; the production smoke script remains safe. Never point synthetic accounts at the production database.

Open separate disposable browser profiles for test account A and test account B. Use a desktop Chromium viewport (1440 × 900), then a mobile viewport (390 × 844, touch and mobile layout). Confirm the actual Android keyboard and microphone separately on hardware; emulation alone cannot prove either works. Inspect console errors and the Network pane, but record only route names, status codes and timings, not authorization headers or private response bodies.

| Journey | Action | Required result |
| --- | --- | --- |
| Draft navigation | Type `QA draft A` in a new chat; leave to Settings, return, reload; then open a different conversation. | Same route restores its unsent draft; another conversation does not inherit it; no model request was sent. |
| Temporary and cleared drafts | Type a temporary-chat draft, leave it, revisit. In ordinary chats, clear local data from Settings and confirm only after checking the warning. | Temporary draft does not reappear. Clearing removes local drafts for that account, including the visible composer, without erasing server history. |
| Send and loading | Prepare a mock response that delays its acknowledgement. Enter `QA single turn`; press Enter again immediately. On touch, use the Send button. | Input clears immediately, user message appears once, exactly one animated waiting indicator (not duplicated “Preparing” text), exactly one turn request. The selected default is usable without manually picking a model. |
| Stop | Start a mock response that emits one partial delta and then pauses. Click Stop. | No further streaming text arrives; partial response stays readable, composer is usable again, and no automatic provider retry occurs. |
| Provider failure | Have the mock transport reject a turn before acknowledgement, then restore it and resend deliberately. | An understandable error is visible, unsent input is restored, no false assistant success or duplicate user message, and no unrequested retry. |
| Stream persistence | Complete a mock response; reload the conversation and inspect the latest response. With a history fixture longer than 40 messages, open the chat from the sidebar. | Saved result survives refresh; newest messages appear immediately, with older messages loaded on demand. |
| Account isolation | In the isolated account service, switch from A to B in another tab while A's chat is open. Return focus to the old tab. Retry only after the changed-account screen appears. | A's private UI is hidden; no request under B's token is made through A's mounted session; B's chat list and local drafts contain no A markers. Opening A's synthetic chat ID as B is denied or not found. |
| Empty composer voice control | Clear the message input, open Voice mode, deny microphone permission, toggle speaker mute, end the session. | Voice dialog opens and closes without deleting chat state. Denial gives a useful message, microphone remains off, speaker control is independent, and no inference or automatic reconnect follows denial. |
| Native microphone and speech (hardware only) | With no-cost test transport and consent, speak two sentences, pause briefly between them, stop dictation; then try natural-pause voice turn and cancel. | Live words accumulate in the input, no duplicate segments, transcript stays editable, animation follows active listening, natural pause ends a voice turn without a Finish button, canceled/empty utterances never send, and ending releases the mic. |
| Mobile layout | Repeat the Send, Stop, error, draft and voice rows with the software keyboard shown. Open navigation/model picker and rotate once. | Input and primary controls remain reachable, no horizontal page overflow, dialog can be closed, and the keyboard doesn't hide the only action. |

Use synthetic strings/files only, clean up fixtures in the isolated environment, and close the disposable browser profiles. Mark each row `passed`, `failed`, or `blocked` alongside the exact build SHA, viewport/device and concise evidence. A mocked pass validates UI behavior against that contract, not a real provider's latency, streaming, permissions or audio quality.

### Verification limitations

The automated suite is a DOM/HTTP simulation, not a physical browser/device test. A headless browser needs a writable temporary profile and artifact directory. When execution is read-only, document the unavailable browser test and do not report visual, touch, keyboard, or live microphone behavior as passed. Browser launch failure is not evidence of an application regression. Run the matrix in a writable isolated checkout or staging browser when available.
