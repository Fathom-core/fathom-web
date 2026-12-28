# Phase 8 · Account memory

## Configuration

Apply [007-memory.sql](migrations/007-memory.sql) as the Neon schema owner after migrations 001–006 and before running this backend. The migration adds one table. It leaves existing accounts and conversations untouched. If the server uses a separate database role, grant it `USAGE` on `fathom_app` and `SELECT, INSERT, UPDATE` on `fathom_app.account_memory`. Keep the table private to the backend. Deleting the Neon Auth user cascades to that account’s memory row.

Render uses the existing Node 24 service, `DATABASE_URL`, Neon Auth configuration and provider settings. No additional environment variables, external services, embedding indexes or paid calls are required for memory retrieval. The health endpoint checks table access. The UI uses the existing same-origin API proxy.

## User controls

- Open **Explore → Memory** to manage account entries. Recall starts off. **Use memory in chats** allows Fathom to send relevant entries to the selected chat provider. Turning it off keeps the list.
- An explicit phrase such as “Remember that I prefer tea” can show an editable suggestion under your message. The suggestion comes from a local text match. Only **Confirm save** writes it to memory. The original message remains part of normal chat history.
- **Preview browser memories** shows guest entries on this browser and any legacy entries stored locally for the current account. Nothing is preselected. **Import selected** copies up to 20 entries per batch and keeps the local originals. Other signed-in accounts' local stores are excluded. On shared devices, review ownership before importing.
- Expand **Memories used** under an answer to inspect exactly which versions were supplied. Edited or removed versions are marked unavailable. This indicates context supplied to the model, without claiming the model relied on every entry.

## Data flow and privacy

The authenticated `/api/memory` endpoint reads the verified account ID from middleware. GET returns a private, uncached snapshot. POST accepts a strict action with the last observed revision. The server compares revisions on write, including the first insert. A competing write returns HTTP 409 and the UI refreshes before another attempt. Visible lists refresh on focus, reconnect and every 30 seconds. Each account can hold 100 entries of up to 500 characters. The request body limit is 48 KiB.

Text and transcribed voice use the same chat endpoint. For each eligible request the server looks up enabled entries, ranks Unicode keyword overlap with the latest prompt and includes at most three matching entries within the remaining byte budget. Lexical matching can miss paraphrases. Content is JSON-quoted, labeled untrusted and appended to the user turn only in the outgoing chat request. The provider system protocol is unchanged. Conversation metadata contains opaque entry IDs and versions.

Web and generated-image requests skip memory. Previous answers can repeat recalled facts, so a pair that used memory is omitted from later model context unless all its versions are still selected. This may reduce continuity on follow-up questions. Read-aloud and voice mode require a browser voice reporting on-device synthesis for these replies. If none is available the reply stays in chat and playback explains why. Transcription gets only microphone audio.

Edits, deletion, clearing and disabling affect subsequent retrieval. They cannot retract requests already sent, erase the words of existing chats or remove local originals. Content you type, dictate or paste into a new request is still part of that request. Remove a conversation separately to remove its transcript.

## Verification

Run `npm ci`, `npm test`, `npm run build` and `node --check server/index.mjs`. Server tests use local PostgreSQL via PGlite, signed sessions and mocked upstreams. Browser tests simulate microphone recognition and local speech. No production database, real provider credits or physical microphones are needed.
