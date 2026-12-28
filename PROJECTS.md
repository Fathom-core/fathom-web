# Phase 9 · Projects

## Configuration

Apply [008-projects.sql](migrations/008-projects.sql) as the Neon schema owner after 001–007, before running the new backend. The migration adds the private projects table, nullable account-bound project keys, indexes and a deletion trigger. It leaves existing conversation content in place. Use the existing private [document storage and extraction setup](DOCUMENTS.md) and [memory service](MEMORY.md). No new Render variables, search service or paid embedding calls are required.

If the runtime role is separate from the schema owner, retain its existing schema, conversation, document and deletion queue privileges. Grant project access only to that backend role. For a role named `fathom_runtime` use

```sql
GRANT SELECT, INSERT, UPDATE, DELETE ON fathom_app.projects TO fathom_runtime;
```

The backend needs table-level access to the new columns on conversations and documents. Keep public clients off these tables. The health check reads the projects table.

## Using projects

- Create a project from the sidebar or the conversation's **Move to project** dialog. Open **Projects** to see pinned, active and archived projects. Edit the name, description, instructions or memory setting and save changes. Archiving hides the project from the sidebar and pauses new turns until restored.
- Start a new chat in a project or choose an existing conversation. Moving a chat preserves its visible history and direct attachments. The original project's shared files stay in that project. Choose **None** to unlink a conversation.
- The signed-in owner is the sole member. The database uses the authenticated account and project ID together for membership and foreign keys. There is no invitation or sharing system. Browser-only projects remain local. Earlier local project tags on synced conversations do not grant access to server projects. Reassign those chats from the conversation menu.
- The first history page includes projects and file metadata. Opening the app, refocusing, reconnecting and visible project pages every 30 seconds refresh from Neon. Project and conversation revisions prevent stale edits from silently overwriting other devices. If an edit conflicts, review the refreshed version before saving again.

## Context and retention

Each account can create up to 100 projects. Each accepts six private files up to 4 MiB each. Upload uses the existing document endpoint and claims a staged object with a revision-checked project update. An interrupted batch can save earlier files. Unclaimed uploads expire through the existing 24-hour sweep. Open a file or citation to preview the extracted evidence and request a short-lived download.

Text and transcribed voice turns use only the active conversation, the owner's project and eligible account memory. Memory starts off for each project and requires both switches. Project instructions are limited to 4,000 characters and included at user priority. File selection ranks keyword and filename matches, takes up to three files for targeted questions and allows all six for explicit comparisons or summaries. The existing excerpt budget and verifiable document references apply. Lexical selection can miss paraphrases. Other project conversations are never searched.

Web and image generation requests skip project instructions, project files and recall. Direct chat attachments retain the existing web restrictions. Prior project-assisted answers can quote private material. They remain visible, but are omitted from model history when the project revision changes, the chat moves or the project is deleted. This conservative rule can reduce continuity after settings changes.

Deleting a project unlinks conversations, rotates their revisions and cascades deletion of project document records. Stop or finish active chat requests first. Removing a file invalidates new previews and downloads and queues private R2 deletion through the existing retry worker. Previously signed links may remain valid until expiry or object removal. Deletion cannot retract provider requests or erase text already in saved transcripts.

## Verification

Use Node 24 and run `node scripts/check-lock-integrity.mjs`, `npm ci`, `npm test`, `npm run build` and `node --check server/index.mjs`. The tests use isolated PGlite, separate signed sessions, mocked model responses and an in-memory object store.
