# Phase 3 · Text chat and history

## Rollout

1. Use the existing [Neon account setup](FOUNDATION.md) and [provider configuration](PROVIDERS.md). Apply [003-text-chat.sql](migrations/003-text-chat.sql) as schema owner after migrations 001 and 002. The existing Render database role needs schema usage, SELECT/INSERT/UPDATE/DELETE on fathom_app.conversations, SELECT/INSERT on fathom_app.generation_receipts and its existing reads on preferences and provider accounts. Keep these tables private.
2. Preserve DATABASE_URL, NEON_AUTH_BASE_URL, NEON_AUTH_JWKS_URL and the exact current PROVIDER_ENCRYPTION_KEY on Render. No additional environment variables or services are needed. Keep body and authorization-header logging disabled.
3. Deploy the Node 24 backend on Render and the matching frontend on Vercel. The existing vercel.json forwards /api/* to Render. No frontend credentials are required. The health probe checks the account database. Verify /api/chats separately after sign-in.
4. A local production-like start uses `npm ci && npm run build && npm run start:local` with a private .env file. For automated checks use `npm test` and `node --check server/index.mjs`. There is no lint script.

## Request lifecycle

GET /api/chats returns account-owned documents and a cursor for the next page. The browser reads history on sign-in, reopen, reconnect and return to a visible tab. PATCH and DELETE /api/chats/:id require the latest revision. PATCH accepts title, pin, archive, clear, local project association and the model reference. Existing device-only demo transcripts stay separate from account history.

POST /api/chats/:id/turn accepts a fresh request UUID, current revision (null on creation), a connection-specific model reference and a send, edit or regenerate action. The backend checks the signed Neon session and reads the user's registry. Clients cannot supply a destination, key, prior assistant turns or system message. Switching providers sends the included conversation context and saved account instructions to the newly selected provider. It never forwards a different provider's key.

An account-scoped request receipt and conditional database write reserve the turn before inference. Replayed UUIDs and stale revisions cannot initiate a second generation. A receipt persists after deletion and contains only the owner and request UUID. Deleting the account cascades to both tables. A rejected or interrupted request is never automatically retried. Explicit Retry or Regenerate replaces the last assistant turn and may incur another provider charge. Editing replaces the selected prompt and later turns.

The response is newline-delimited JSON with an initial saved conversation, text deltas, optional heartbeat frames and a final saved reply. POST /api/chats/:id/stop and browser disconnects cancel upstream work on the running instance. A second instance can invalidate the active database reservation. Cancellation cannot reverse usage already billed. Partial replies are checkpointed during generation. A two-minute upstream timeout and a 150-second database lease allow an interrupted turn to recover on history refresh after a crash. No request is replayed on recovery.

## Provider contracts

| Connection | Streaming format |
| --- | --- |
| [Gemini](https://ai.google.dev/api/generate-content) | streamGenerateContent with alt=sse, systemInstruction and user/model contents |
| [Groq](https://console.groq.com/docs/text-chat), [OpenAI](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create) | Chat Completions SSE with max_completion_tokens |
| [OpenRouter](https://openrouter.ai/docs/api/reference/streaming), [FreeAI](https://www.freeai.com/docs), [AgentRouter](https://github.com/agentrouter-org/docs/blob/main/en/codex.md) | OpenAI-compatible Chat Completions SSE at the configured Phase 2 base |
| [EvoMap TokenHub](https://tokenhub.evomap.ai/docs/chat-completions) | https://tokenhub.evomap.ai/v1/chat/completions |
| [EvoMap API Management](https://evomap.ai/pt/evox/docs/30-models-and-providers) | https://api.evomap.ai/v1/chat/completions using the Phase 2 compatible gateway. The older documentation URL was unavailable on direct recheck. Live compatibility is pending. |
| Custom | Validated public HTTPS base plus /chat/completions. Requires bearer authentication and OpenAI-compatible text streaming. DNS is checked and pinned per request. Redirects are never followed. |

Discovery does not guarantee inference entitlement. Known non-text capabilities are rejected before submission. Provider responses determine support when capabilities are missing. Errors are mapped to safe messages. Raw upstream error bodies and credentials are never included in chat documents.

## System instructions

Render loads the uncensored [system_protocol.txt](server/system_protocol.txt) and the separate [censored_protocol.txt](server/censored_protocol.txt) at startup. Apollo 1.0 and Apollo X use the shared system protocol. A personal API key uses its saved prompt mode for every model attached to that connection. New keys and existing keys without a saved mode use the uncensored system protocol. The owner can switch any personal key to the censored prompt in API Keys & Usage, including while connecting it. The setting persists across devices and survives reconnecting or replacing the key. Both files are required at startup, and changes take effect on redeployment. No database migration is needed.

The backend reserves space for the full protocol, optional saved preferences and current prompt before selecting older turns. If these cannot fit, the request fails before inference. Gemini receives separate systemInstruction parts. Chat Completions receives a single system message with the protocol first and an optional labeled, JSON-quoted preferences section. The core and any trusted backend tool instructions precede user-supplied preferences. Provider restrictions still apply.

The backend reconstructs the complete native system envelope on every inference request, including retries, model changes and successive web tool rounds. The system prefix cannot be trimmed, supplied by the client or replaced by tool results. A provider that rejects the system instruction is not retried with a downgraded or missing protocol. A model can still misunderstand or disregard instructions; this enforces the request format and application-controlled priority, not guaranteed model compliance. It is never inserted into the conversation document. History and any future summaries remain ordinary context. There is no automatic summarization in Phase 3.

Recent completed pairs and the current prompt enter conversation context. Incomplete pairs are skipped. The budget uses a conservative UTF-8 byte estimate, reported context limits where available and a 96,000-byte fallback. Older omitted turns are identified in the UI. Output requests are capped at 4,096 tokens. Providers can impose lower limits. Requests also have the existing 48 KB JSON body limit, a 32,000-character prompt limit and bounded per-chat storage. Start a new conversation when the storage limit is reached.

## Verification

Tests use signed local JWTs, PGlite with all migrations, synthetic encrypted keys and controlled upstream streams. Browser checks use simulated sign-in and provider output. No live paid calls or production database changes are part of these checks.

Live verification remains pending. With an authorized test account, send a short neutral message through the canonical Vercel site, check that text arrives before completion, ask a context-dependent follow-up and reopen the URL on another signed-in device. Verify the other account cannot read it. Confirm stop, explicit regeneration, pin, rename, archive, restore and delete. Validate each EvoMap connection against its own issuing gateway.

Phase 4 adds optional [web search and webpage reading](WEB_TOOLS.md). Phase 5 adds [image generation and reference edits](IMAGES.md). Phase 7 adds [voice interaction](VOICE_BACKEND_INTEGRATION.md). Other agent tools, memory and temporary chat remain unavailable.

### Chat interaction and image input

- Without a selected model, the UI uses the first eligible connected text model (or an available favorite). An explicit saved default and the conversation's selected model take precedence. No model is called until the user submits a message.
- Unsent text is retained in device-local storage per account and chat route. Temporary chat drafts are not persisted. Accepted messages are removed from the draft; transcripts remain server-side.
- The transcript displays the most recent 40 messages at first, with an explicit earlier-message control. Opening a conversation jumps directly to its latest message before paint rather than animating through the full history.
- Up to three images per turn are decoded and resized in the browser to bounded JPEG attachments, persisted in the account-scoped conversation document, and sent to a compatible model using Gemini inline data or OpenAI-compatible image content. Image bytes are compressed, not original-resolution storage. The existing conversation storage cap still applies; separate object storage and paginated server history are future upgrades.
- Model catalogs vary: known text-only models reject images before a generation request; unknown modality support depends on the provider. See [document analysis](DOCUMENTS.md) for non-image files. Video analysis remains unavailable.
