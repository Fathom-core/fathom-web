# Proposed backend integration contracts

These are **proposals**, not implemented APIs. The current app uses `src/chat/mock.ts` and browser-local `src/chat/domain.ts` persistence. A backend adapter should replace those boundaries without changing presentation components.

## Shared conventions

Use authenticated HTTPS requests under `/api/v1`; return `{ data, error, requestId }` with a stable error code and a retryable flag. Idempotency keys should accompany create/send actions. IDs are opaque strings; timestamps are ISO 8601. Paginate conversations, messages, projects, artifacts and files with cursors. An authorization check must include owner, project membership and capability permission for every resource.

## Suggested resources

| Resource | Proposed operations | Notes |
| --- | --- | --- |
| Identity | `GET /me`, session start/end, account deletion | Authentication and OAuth handled server-side; never expose provider tokens. |
| Conversations | list/create/get/patch/delete, archive, pin, share/export | Explicit temporary chat retention policy and revocable share links. |
| Messages | page/create/edit/branch/regenerate, feedback | Preserve branch lineage and attachment references; edits do not erase prior branches. |
| Models | `GET /models`, capabilities, availability, user favorites | Server owns provider status, context limits and permission gates. |
| Tools | `GET /tools`, permission grants, execution request/status/cancel | Human approval for sensitive actions; audit log; no unverified result claims. |
| Files | init multipart upload, finalize, signed preview/download/delete | MIME sniff, size limits, scanning, ownership and expiry. Do not persist object URLs. |
| Voice | session create, audio transport, transcript and TTS events, close | Consent and retention controls; device capability and permission failure states. |
| Artifacts | list/get/version/create/save/delete | Sanitize and sandbox untrusted content; version diffs and immutable revisions. |
| Projects | CRUD, conversations, files, instructions and memory policy | Scope access by project; memory requires explicit consent and provenance. |
| Settings | GET/PATCH account preferences, model/voice defaults | Secrets in secure server vault, never localStorage. |
| Connections | provider credentials, OAuth apps, MCP discovery/grants/revoke | Server-managed secrets, scoped tokens, expiry and revocation. |
| Tasks | schedule/list/pause/cancel, agent task events | Report permission, schedule timezone, retries and failure state. |

## Streaming proposal

`POST /conversations/:id/responses` accepts `messageId`, `modelId`, `reasoningMode`, `toolIds`, `projectId`, `idempotencyKey`. Stream over SSE (or equivalent) with ordered `eventId`, `responseId`, `messageId` and event types: `response.started`, `text.delta`, `status.changed`, `reasoning.summary`, `tool.permission_requested`, `tool.started`, `tool.progress`, `tool.completed`, `citation.added`, `artifact.created`, `response.completed`, `response.cancelled`, `response.failed`. Persist server-side checkpoints; reconnect from `Last-Event-ID` without duplicate text. `POST /responses/:id/cancel` should terminate generation and return final state. Retry should branch or reference the prior response. Never transmit private chain of thought; only user-visible summary/status.

## Errors and security

Cover unauthenticated, forbidden, unavailable model, unsupported tool, insufficient permission, upload rejected, quota, offline/network loss, timeout, cancelled and upstream failure. Expose a human-readable message and retry guidance. Backend must rate-limit, validate inputs, restrict uploads, sanitize outputs, provide CSP and sandbox isolation, and record auditable permission decisions. Research citations should include URL, title and retrieval time. The mock adapter currently supplies no external facts or tool execution.
