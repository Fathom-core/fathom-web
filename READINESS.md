# Phase 11 readiness review

Base main at d7d2df764bf537552cdfa3e94bfb99e5aeb3df39. This is an isolated acceptance run. No live API keys, production database, production bucket, deployment or metered inference were used.

**Release decision — hold for staging.** Verified means the specified check ran locally with the dependencies described here. Partial means local coverage exists but an external dependency or platform remains untested. Blocked means no live check was attempted.

## Coverage and remaining acceptance work

| Journey | Status | Evidence and remaining work |
| --- | --- | --- |
| Authentication and persistent sessions | Partial | Signed EdDSA tokens, subject, issuer, audience, expiry, account removal, stale-session and tab-switch tests passed. Exercise real Neon sign-up, sign-in, renewal, sign-out and recovery on two devices. |
| Profile and settings | Partial | UI tests cover name, theme, avatar, removal and typed account deletion. PGlite tests cover avatar normalization, deletion cascades and stale JWTs. Confirm hosted profile changes and deletion with disposable accounts. |
| Keys, discovery, defaults, model selection and usage | Partial | Fixtures cover key ambiguity, credentials at rest, ownership, provider-specific capability filters, disconnected models, defaults, no paid fallback and reported token counters. Chromium switched models. Confirm current catalogs and reconcile real usage only with authorization. |
| Chat lifecycle | Verified | Mocked UTF-8 provider streams, edits, regeneration, stop, simultaneous sends, replay receipts, disconnect, quota, interrupted final write, expired lease, history and draft recovery. No implicit retry of inference. |
| Public search and citations | Partial | Web and icon suites cover automatic lookup, explicit lookup, private context exclusion, citation ownership, tool limits, redirection, DNS pinning, unsafe targets, credential filtering and untrusted page text. Confirm live result quality and provider-specific tool behavior. |
| Image generation and editing | Partial | Mocked image endpoints, upload and multipart contract, scoped download, cancellation, persisted edits and failed private storage. Check actual formats, provider limits and bucket behavior with authorized test accounts. |
| Document analysis and references | Verified | Local Python extraction, PDF page numbers and OCR, Office data, headings, code, JSON, malformed uploads, chunk retrieval, signed-link lifetime, citations and deletion. Browser opened a two-page fixture and changed pages. |
| Voice | Partial | Mock microphone, recorder, recognition, synthesis and speech API tests cover editable dictation, live text, natural pauses, interruption, mute, cancellation, echo, autoplay and spoken output. Browser opened and exited voice mode. |
| Memory, projects, skills and instructions | Verified | Signed sessions, project file context, membership and moves, explicit memory import, edit, deletion and disabling, slash commands and untrusted context boundaries. No live cross-device network test. |
| Artifacts and interactive canvas | Verified | Structured validation, create, edit, regenerate, restore, download, deletion and cross-project denial. Office archive contents checked. QuickJS tested with missing host globals and runaway execution. Chromium clicked the sandboxed prototype with remote assets blocked. |
| Temporary chat | Verified | Separate temporary route, replay prevention, isolation from account context and history, image inputs, route exit, draft and transcript reset on simulated pagehide. Test real OS suspension and browser back-forward cache eligibility separately. |
| Library and tool permissions | Verified | Library grouping, owner-specific removal, project files, artifact pin/rename controls and server-side checks for disabled resources. Owners can still manage saved resources after disabling generation. |
| Hosted identity, R2, Render, Neon, Vercel and paid providers | Blocked | Requires a separate authorized staging run. Validate migrations, cold starts, proxy streaming, DNS, bucket ACLs, deletion retries, signed links and provider quotas. Never use production user content for QA. |
| Hardware and browser compatibility | Blocked | Use Android Chrome, iOS Safari and desktop Firefox/WebKit. Exercise microphone permission denial, Bluetooth route changes, noisy rooms, interruption, background/foreground, soft keyboard and screen-reader navigation. |

## Reproduction and evidence

Use Node 24 with the locked dependencies and the document tooling in the Dockerfile.

```sh
npm ci
node scripts/check-lock-integrity.mjs
npm test
npx tsc -b --force
npm run build
node --check server/index.mjs
npm audit
```

For responsive QA, install Python Playwright (tested with 1.62.0) and its Chromium binary in an isolated test environment or set CHROMIUM_PATH to a compatible browser. Start the built app with `npx vite preview --host 127.0.0.1 --port 5240` and run `python3 scripts/readiness.py` in another terminal. This script intercepts the local SDK factory and API calls, blocks external destinations and saves fixture screenshots under .qa. If the compiled SDK initialization changes, update the fixture interception. No application test flag or production mock route is installed.

Run `python3 scripts/journey.py` with the same browser setup after building. It starts a separate loopback server, applies the SQL migrations to disposable PGlite and serves the built assets. It substitutes the identity SDK and account profile response. Signed credentials pass through the actual authentication middleware. Requests use the application routers with isolated object storage, a mock catalog, streamed model fixtures and locally generated PNGs. The script does not require Vite preview or cloud credentials.

- The baseline passed 284 tests. The final run passed all 294 tests across 37 suites without skips. TypeScript, production build, lockfile and server syntax checks passed. Vite warned about large chunks and dependency annotations. The dependency audit returned zero reported vulnerabilities across 494 dependencies. An audit is a point-in-time registry check.
- The signed API harness exercised 325 fixture conversations including 50 with 600 messages. It alternated two sessions and checked response size, pagination, completeness and another account. No measurement of live Neon latency or capacity was made.
- The Chromium 158 run used 300 conversations across six mock pages and 600 messages in the current chat. At 360, 390, 768, 1024 and 1440 pixels wide with reduced motion it checked the initial 40-message window, expansion to 80, long code, document preview, model picker, canvas, focus return, voice dialog, regular drafts, keyboard behavior, temporary navigation, pinning, rename and downloaded file bytes. The script checks horizontal overflow in selected containers. These are emulated viewports.
- The browser-to-database run passed on Chromium at 1440 and 390 pixels with two signed sessions for the owner and a different account. It checked an uploaded TXT file, citation identity, denial to a different account, deletion and absence of the quoted value on the next turn. It created and edited a Markdown artifact, restored it on the second session, compared downloaded bytes and confirmed all three versions were inaccessible after deletion. It also checked temporary history and draft isolation after navigation, image creation, reference editing and two distinct PNG downloads. These fixtures verify the application pipeline. They do not measure model quality.
- [Mobile canvas](.github/qa/phase11/canvas-360.png) and [desktop canvas](.github/qa/phase11/canvas-1440.png) show synthetic fixture data.

## Reproduced failures and changes

- After deleting a file, a new provider request still replayed assistant answers quoting document text or describing an image. Tests reproduced both cases against the full outgoing request. Removing a chat file now excludes the affected exchange and all subsequent existing exchanges from future model context because a follow-up can repeat the same material. Earlier and new turns remain usable. The visible transcript stays intact. Delete the conversation to remove those messages. Legacy replies with deleted document citations are filtered, but old image deletions that left no provenance cannot be reliably identified retroactively.
- During an image GET, a second session cleared the chat and the bucket rejected deletion. Before the fix the read returned 200 and cleanup left the object behind. The read now rechecks membership after storage returns. A database trigger removes obsolete metadata and queues the key in the transaction that clears or branches the conversation. The regression expects 404 and eventual cleanup.
- Image and document PUTs could outlive a process that stopped before metadata was committed. The backend now reserves the exact object key first in the existing cleanup queue and clears that reservation in the metadata statement. A simulated worker outage leaves only abandoned keys eligible for retry. A successful upload is preserved.
- Four unauthenticated malformed JSON requests reached body parsing first. Provider and account settings now authenticate before parsing. The API matrix checks 35 private method/path combinations for 401 and no-store without touching the database. The authorization tests exercise ownership separately. These checks do not constitute an independent penetration test.
- Temporary route unmount already cleared data. Simulated browser page caching retained a transcript and draft without unmounting. Page exit now synchronously replaces the temporary session and aborts its work. Tab changes alone preserve it.
- Stream bursts now coalesce after the first delta and flush on disconnect. Concurrent focus and visibility events share the history read. Superseded reads are aborted. Library indexing runs on the library route only. HTML parsing loads on demand and an excessive legacy preview falls back to source access. The ChatApp JS chunk dropped from 579.00 kB to 411.27 kB in the final build. The initial history sync still retrieves every page.
- Canvas keyboard focus enters the panel, returns to its opener on close and stays within full-screen controls. Escape closes the focused panel. The resize separator exposes its range.

## Before any deployment

1. Back up the staging database. Apply the existing migrations through 013, then [014-image-retention.sql](migrations/014-image-retention.sql) as the schema owner. The new trigger relies on the image deletion queue from 010. It handles future chat changes. Review previously orphaned objects separately against metadata before removing anything.
2. Confirm the backend role has SELECT, INSERT, UPDATE and DELETE on fathom_app.artifact_cleanup and the existing permissions on images, documents, conversations and deletion queues. The Phase 10 cleanup queue now also holds one-hour reservations for private document and image uploads. No new service or secrets are required. Use private R2 with GET, PUT and DELETE permissions. Keep the cleanup timer active and monitor queue age. Already issued document URLs can remain usable for up to 60 seconds or until object removal.
3. Test deployment health and full integration in staging. Restart a worker during upload and generation, confirm private reads fail after deletion, let cleanup run, and check the second session after reconnect. Measure peak RSS, cold starts, long-history transfer and latency through the actual proxy. The isolated tests do not establish hosted resource headroom.
4. Roll back application code if needed. Keep the additive trigger and cleanup tables available to drain queued work. Do not delete bucket prefixes during rollback.
