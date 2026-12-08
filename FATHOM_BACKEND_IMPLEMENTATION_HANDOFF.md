# Fathom Chat — Backend Implementation Handoff

## Purpose and scope

This document is the backend-facing map of the **current Fathom Chat web interface**. It identifies what each visible feature does today, what production behavior is still missing, and how the future services need to exchange information. It describes outcomes and contracts rather than choosing a framework, database, AI provider, or deployment topology for the backend team.

The repository currently contains a React/Vite frontend. `/app` is a local demonstration: `src/chat/mock.ts` streams a scripted answer; `src/chat/domain.ts` saves most state under `fathom-chat-v1` in browser `localStorage`. The login/signup forms do not submit credentials. File object URLs expire with the tab; no file bytes, model requests, tool actions, voice audio, or user data reach a Fathom server. The landing page's Chat/Cloud/Desktop/CLI experiences are product previews, not evidence of operational services.

This is an inventory of **backend work**, not a claim that any backend endpoint exists. Preserve the landing-page design and the current interaction patterns as the frontend is connected. `BACKEND_INTEGRATION.md` contains earlier illustrative API proposals; this document is the fuller feature and workflow handoff. The frontend remains a source of truth for labels and behavior until a product decision changes them.

### Source audit

| Frontend area | Current source | Backend connection needed |
| --- | --- | --- |
| Login/signup | `src/chat/AuthPage.tsx` | Identity, sessions, account lifecycle |
| Workspace shell, sidebar, composer, chat, history, projects, settings | `src/chat/ChatApp.tsx` | Authenticated data, generation, search, file and tool workflows |
| Conversation menu | `src/chat/ChatActionsMenu.tsx` | Scoped mutations, share/export, durable history |
| Attachments, voice, artifacts | `src/chat/Media.tsx` | Object storage, processing, voice sessions, artifact revisions |
| Explore Images/Memory | `src/chat/ExplorePages.tsx` | Generated media catalog, consented memory service |
| Types, examples, browser persistence | `src/chat/domain.ts` | Durable user-owned records and migration |
| Scripted answer stream | `src/chat/mock.ts` | Real model orchestration and event stream |
| Landing concept demos | `src/App.tsx`, `src/Demo.tsx`, `src/ProductPreview.tsx` | Separate future product tracks, if activated |

## How the system fits together

```mermaid
flowchart TD
  A["Web client and account"] --> B["Identity and permissions"]
  B --> C["Conversations and projects"]
  C --> D["Model orchestration"]
  D --> E["Tools and connected services"]
  D --> F["Artifacts, citations and images"]
  C --> G["Files and voice media"]
  C --> H["Memory and search"]
  F --> H
```

The browser should receive user-scoped records and ordered response events. The server owns identity, resource authorization, model/tool execution, secrets, file bytes, durable history, and auditability. A conversation ties together its selected model, reasoning preference, project context, user messages, attachments, tool decisions, assistant response events, citations, artifacts, and optional memory. A project's instructions and files affect a response only when the user has selected that project and those materials are authorized for use.

### End-to-end journeys to preserve

1. **Account to workspace:** signup/login establishes a session; the client loads the profile, preferences, projects, recent chats, and Explore summaries. A guest import, if offered, happens only after explicit review. Logout removes access to private records and media.
2. **Project chat with a file:** the user chooses a project and attaches a file; upload and validation produce a durable file reference; the message and response request identify the project, model, tools, and file. Authorization resolves allowed project instructions/files and consented memory. Ordered response events produce text, source citations, tools, artifacts, or images. The same results appear after refresh in chat, history, project, library, and Explore as appropriate.
3. **Edit or regenerate:** an earlier message remains in history while a new branch or response candidate is created; feedback and artifacts remain tied to the candidate that produced them. A second device can select the correct branch.
4. **Voice turn:** a permitted voice session yields transcript and model/audio events, then a normal conversation turn. Stopping or leaving the overlay ends media transport and any active work according to the user's choice.
5. **Forget or delete:** removing a memory, file, image, chat, project, share, or account updates its related views, indexes, access grants, and future model context. A revoked item must not remain reachable through an old preview URL or search result.

## 1. Identity, accounts, and session boundaries

**Visible now:** `/login` and `/signup` display email/password forms, display name on signup, password visibility, local validation, and a guest link into `/app`. The forms deliberately report that no account was created or signed in. The sidebar has a Log in / Sign up link and a local “Fathom explorer” profile label.

**Production behavior needed:**

- Account creation, email ownership verification, login, logout, session refresh, password reset/recovery, account profile updates, and account deletion. Any social sign-in or additional identity method is a product decision, not a current frontend promise.
- An authenticated account identity returned to the client, with authorization checked on every conversation, project, file, artifact, image, memory, share, task, and connection. Never treat a client-supplied owner or project ID as proof of access.
- Session expiration and revocation across devices, sign-in error states, abuse controls, and a safe account deletion/export path. The UI will need real pending/success/error states and authenticated route handling.
- A decision on the existing guest/local data: retain a clearly separated guest preview, optionally offer an **explicit** import into an account after sign-in, and avoid silently uploading local chats or manual memories. Duplicate imports must not create duplicate records.
- Distinguish account preferences from device-only preferences. Server-side credentials and provider keys must never enter browser persistence.

**Connection:** identity gates the data services below; the web client loads its user profile and scoped workspace after a valid session. Logout clears the authenticated view and revokes access to private media URLs. Account deletion flows through conversations, project references, generated media, memory, connections, shares, and retained backups according to a published retention policy.

## 2. Durable workspace data and migration from the local demo

**Visible now:** `State` in `domain.ts` contains conversations, projects, artifacts, manually saved memories, generated-image records, and settings. `saveState` writes non-temporary conversations to `localStorage`; `loadState` strips file object URLs and marks attachments missing on reload. Example artifacts are seeded for the demo. There is no cloud synchronization or cross-device conflict handling.

| Current frontend record | Fields the UI currently reads or writes | Production interpretation |
| --- | --- | --- |
| `Conversation` | `id`, `title`, `messages`, `updated`, `pinned`, `archived`, `projectId`, `model`, `reasoning`, `tools`, `temporary` | Scoped chat metadata plus paged messages; temporary policy separate from durable history |
| `Message` | `id`, `role`, `text`, `at`, `attachments`, `citations`, `state`, `feedback`, `branch`, `artifactId` | Turns and response versions with durable lineage, status, provenance, and references |
| `Attachment` | `id`, `name`, `type`, `size`, ephemeral `url`, `status` | Durable file ID, processing/access state and authorized preview; browser `blob:` URL is never a server reference |
| `Project` | `id`, `name`, `description`, `instructions`, `memory`, `files` | Project metadata, scoped context policy, file links and associated chats |
| `Artifact` | `id`, `title`, `kind`, `content`, `version`, `saved`, `revisions` | Versioned generated or user-edited resource with source message/project provenance |
| `MemoryEntry` | `id`, `content`, `created` | User-owned fact plus missing production scope, consent, provenance and revision/deletion metadata |
| `GeneratedImage` | `id`, `prompt`, `url`, `created` | Real generated-media job/output plus missing model, status, ownership and lineage metadata |
| `Preferences` | appearance, reduced motion, send key, default model/reasoning, instructions, name, voice, volume, notifications, favorite models | Split account-synced preferences from device-only controls; never store secrets here |

**Production behavior needed:**

- User-scoped durable records with stable opaque IDs, creation/update timestamps, ownership, version or revision fields, pagination, and deletion/retention semantics. The domain types are a UI starting point, not a complete storage schema.
- A frontend data adapter that replaces `mockStream` and local authoritative storage with authenticated reads, writes, and streams. Keep local state only for drafts, UI preferences, temporary previews, and explicitly chosen offline behavior.
- Deterministic loading, empty, pending, failed, retry, and permission-denied states for each route. A user opening a nested `/app/...` URL must recover the correct server resource or a truthful unavailable state.
- Explicit migration rules for locally created conversations, projects, notes/artifacts, memories, and settings. Treat the seven seeded `sample-*` artifacts as **examples**, not automatically imported user content. Preserve branch lineage and avoid duplicate migration on retry.
- Concurrency rules for edits on multiple devices, including server ordering and conflict feedback for messages, project metadata, memory, and artifact revisions.

**Connection:** account data loads the sidebar, history, project overview, library, Explore, settings, and current chat. A mutation should update the relevant lists and detail view without relying on a full-page refresh. Temporary-chat rules are separate from durable-chat rules.

## 3. Conversations, messages, branches, and response lifecycle

**Visible now:** users can start a chat, choose a suggested prompt, type, send with keyboard shortcuts, see a scripted response arrive in pieces, stop it, retry/regenerate, edit an earlier user message into a branch, give helpful/not-helpful feedback, and jump to the latest message. A conversation has title, model, reasoning mode, selected tools, optional project, pin/archive flags, and a `temporary` flag. The mock response does not use user instructions, project files, memories, or real models.

**Production behavior needed:**

- Create/list/load/rename/delete conversations; page messages; retain message role, content, timestamps, attachments, tool events, citations, artifact links, status, and feedback. Define permanent deletion versus recoverable retention.
- Create a user turn and an assistant response atomically or through an idempotent request. Never duplicate a message or bill twice when the browser retries after a lost connection.
- Stream ordered events for start, text deltas, status, citations, tool permission and progress, artifact/media creation, completion, failure, and cancellation. Persist a final response and enough checkpoints to reconnect without duplicating text. Expose stable response/message IDs and event ordering.
- Stop must cancel the underlying model and tool work, not merely stop displaying text. A stopped or failed response remains distinguishable from a completed response; retry/resume policy must be explicit.
- Editing an earlier user turn creates an identifiable branch and preserves the previous path and its responses. Regeneration creates a new candidate tied to the same context rather than erasing the original. The client needs branch navigation once multiple branches exist.
- Feedback is stored against the correct response version and may feed quality review only under the user's applicable privacy settings.
- Temporary chats must not be added to durable history, search, project memory, training, or ordinary backups. The current UI changes from `/app/temporary` to a chat URL after sending but excludes that record from `localStorage`; a server version needs a consistent session-scoped lifespan and clear destruction policy.
- The browser should show truthful pending, offline, model unavailable, quota, and upstream failure states; no scripted “success” should appear after a failed real request.

**Connection:** the response service receives authorized conversation context, selected model/reasoning/tools, project scope, eligible attachments, and consented memories. It returns events that update messages, citations, artifact links, images, and the sidebar/history timestamp. Response text must be escaped/rendered safely by the client.

## 4. Model registry, inference, and provider credentials

**Visible now:** the model menu lists `Fathom Preview`, an open-model concept, and a custom-endpoint concept. The latter two are disabled. Users can favorite model entries and choose Fast/Balanced/Deep reasoning; settings hold default model and reasoning. No model or provider is connected.

**Production behavior needed:**

- A model catalog exposing actual availability, provider, capabilities (for example vision, tools, reasoning, voice), limits, context length, and any user/account eligibility. Unavailable choices should explain why. Favorites/defaults belong to the user and synchronize across devices if the product promises that.
- An inference gateway/orchestrator that routes each response to an available model, applies relevant context and policy, records request/response status and usage, and handles streaming, cancellation, timeout, retry, and provider failures.
- Secure configuration for platform-hosted models, self-hosted/open models, and any bring-your-own-key or endpoint option. Store provider credentials server-side with encryption, scope, validation, rotation, revocation, and masked display. A provider connection may discover its available models; the selector should reflect actual access rather than hardcoded promises.
- Define what Fast/Balanced/Deep means per model. Unsupported modes should be disabled or mapped transparently. Do not expose private chain of thought; only deliberately user-visible reasoning summaries/status if supported.
- Per-user/project limits, abuse controls, usage accounting, and clear handling when a model is down or a key runs out of quota. Billing or paid plans are **not** specified by the current UI and require a separate product decision.

**Connection:** model capabilities determine which tools, file types, image/voice features, and reasoning modes are enabled in the composer. Settings choose defaults; a conversation can override them. The selected model and provider status influence response events and error text.

## 5. Tools, permissions, and external actions

**Visible now:** the Tools control lists Web search, Deep research, Image generation, Data analysis, Code execution, Extended planning, Agent tasks, Scheduled tasks, and Connected apps/MCP. A choice can be stored on a conversation, but the UI labels tool activity “not run.” The attachment sheet's Web search entry opens this capability list. No external action occurs.

**Production behavior needed:**

| Capability | Missing operational behavior | Result returned to chat |
| --- | --- | --- |
| Web search | Search provider, fetch/verify sources, respect access and freshness | Source-backed answer with title, URL, retrieval time and citations |
| Deep research | Multi-step research plan, source collection, progress, review, cancellation | Traceable report and sources, not an invented completion |
| Image generation/editing | Authorized media model, prompt/reference inputs, job state, file storage | Generated image record, preview and gallery entry |
| Data analysis | Parse eligible uploads; isolated analysis environment and resource limits | Tables/charts/code or findings with artifact links |
| Code execution | Isolated sandbox, language/runtime limits, network/file permissions | Logs, status, outputs and artifacts |
| Extended planning | Structured plan lifecycle and optional user approval before actions | Versioned plan/progress rather than a generic text claim |
| Agent tasks | Scoped jobs, progress, human review and stop/retry controls | Task status, actions, outputs and audit trail |
| Scheduled tasks | Schedule with timezone, next run, pause/cancel, failure notification | Schedule and run history |
| Connected apps/MCP | Connection discovery, OAuth or token scope, tool catalogs, grants and revocation | Permissioned actions with provenance and failures |

- Tool availability must be based on the selected model, account permissions, connection health, and any project restrictions. Selecting a tool in the UI is **not** permission to perform an unrelated sensitive action.
- Sensitive/irreversible operations need explicit, scoped authorization and an auditable approval/result trail. Tool inputs, output size, network reach, credentials, timeouts, and retries need controls. External content is untrusted data, not higher-priority instructions.
- Tool execution events should distinguish requested, awaiting permission, running, completed, failed, and cancelled. A tool result can feed the model response only after verification and authorization.
- Dedicated scheduling/agent-management screens and consent flows are not yet present; completing those capabilities also requires frontend work. Do not present these tool labels as already-operational integrations.

## 6. Attachments, uploads, processing, and previews

**Visible now:** paperclip opens Camera/Photos/Files/Record video choices; drag-and-drop, paste, and picker add up to ten files at 25 MB each. Image, PDF, audio, video, and text previews use browser object URLs. The UI keeps only metadata after reload and reports “reattach to preview.” Project files use a separate picker. The image preview has “Draft an image edit request,” which only fills the composer.

**Production behavior needed:**

- Authenticated upload initiation, transfer/finalization, progress, validation, cancellation, error recovery, storage, and deletion. Enforce type/size/count/account quotas on the server, inspect actual content rather than trusting extensions or `Content-Type`, and scan or isolate malicious files.
- Durable attachment IDs and ownership with references from messages and projects. Secure short-lived preview/download access; media bytes must remain available after refresh on authorized devices. Deleting or unlinking must respect other references and retention rules.
- Type-specific derivatives: image dimensions/thumbnails and optional vision input, PDF/text extraction, document parsing, audio/video metadata and transcripts where enabled. Preserve original and processing status; reject unsupported or unsafe material with an actionable reason.
- Camera and recording remain browser/device capture choices. Their captured files enter the same upload pipeline. The backend must not assume capture happened just because the UI option was selected.
- Define which file contents may be sent to a selected model or tool, with project scope and consent. A file uploaded to a project should not automatically become accessible to every conversation outside it.
- Generated images and artifact downloads are separate outputs from user uploads; record provenance and authorization for each.

**Connection:** a user can attach files while composing; the send path waits for eligible upload readiness or gives a recoverable pending state. The message stores server attachment references, not object URLs. A chat reply may cite, analyze, or transform files only when the model/tool supports it.

## 7. Dictation, voice conversation, and audio output

**Visible now:** the composer has one microphone for browser speech recognition/dictation. The empty composer action opens a separate voice-mode overlay with microphone permission, input visualization, mute/pause/end, a browser speech-synthesis sample, and a transcript placeholder. No speech is sent to a Fathom model and no AI voice response or durable transcript exists.

**Production behavior needed:**

- Decide whether dictation remains browser-provided or uses a Fathom transcription service; show the user's actual processing and privacy path. Handle unsupported browsers, permission denial, language choice, partial/final transcripts, cancellation, and insertion into the draft without accidentally sending.
- For live voice mode: authenticated session creation, microphone audio transport, turn detection or push-to-talk behavior, transcription, model response streaming, speech synthesis, playback, interruption/barge-in, mute/pause/resume/end, reconnection, and resource cleanup.
- Record only consented transcript/audio. Define separate retention and delete controls for raw audio, transcripts, and voice sessions; respect temporary chats and project/memory boundaries. Unsupported devices need a usable text fallback.
- Settings currently expose preferred voice and volume; connect these to available server voices and client playback. The current “browser default” sample is not an AI voice conversation.

**Connection:** a finalized voice turn can become a conversation message with the same IDs, response lifecycle, files/citations/artifacts, and authorization as typed chat. Voice and text must not diverge into incompatible histories.

## 8. Artifacts, notes, previews, and version history

**Visible now:** the library contains seeded Markdown, HTML, code, data, table, chart, and diagram examples. Users can preview/source, copy, download, expand, edit, compare older local revisions, restore as a new version, save/unsave, and save a reply as a local note. HTML runs in a sandboxed iframe. These examples were not model-generated.

**Production behavior needed:**

- Durable artifact records with owner, project/conversation/message provenance, kind, title, immutable revisions, timestamps, saved/library status, and deletion/restore policy. Editing or restoring creates a new revision; concurrent edits need conflict handling.
- An assistant response or tool can emit an artifact-creation event only after its content is stored successfully. Message links and library cards must resolve to the same authorized artifact across devices.
- Safe rendering and download for untrusted generated HTML, code, Markdown, tables/charts, and any future types. Keep executable content isolated; apply appropriate sanitization, content-security boundaries, and file download headers. A preview must not inherit account credentials or unrestricted network access.
- Copies/downloads may remain browser actions after authenticated retrieval; sharing an artifact externally requires a separate scoped share decision.
- Seeded `sample-*` artifacts should remain labeled as samples or be removed from a real user's library; they must not be mistaken for the user's generated work.

## 9. Projects, context, and project files

**Visible now:** users can create, rename, delete, and view projects; associate chats; set instructions; add local project file references; toggle a “project memory” preference. New chats can start inside a project, and the chat menu can add or remove a conversation from one. Neither project instructions nor memory affect the scripted reply.

**Production behavior needed:**

- User-owned projects with description, instructions, files, linked conversations/artifacts, and a clear memory policy. Project deletion must define whether chats/files are unlinked, retained, or deleted; the current UI unlinks conversations.
- Resolve project context for a response only from authorized project resources and the current conversation. Enforce ownership/membership on every cross-reference, including “Add to project” and attachment previews.
- Persist changes across devices and surface version/conflict state. Any collaboration, member roles, or sharing across accounts is future product scope; the current frontend assumes personal projects.
- Make project memory meaningful only after the memory service has consent, provenance, retrieval rules, and a way to revoke/forget it.

**Connection:** the project ID influences chat creation, tool access, eligible files, instructions, artifacts, search filters, and possibly memory. A conversation moved to another project should not silently carry old project's private context into future responses.

## 10. History, search, organization, and conversation actions

**Visible now:** sidebar Recent, History, global search, command palette, and top-right chat menu operate on browser state. Users can pin, archive/restore, rename, outline, find within a chat, inspect attached files, clear, delete, share/export, and assign a project. On an empty chat the menu explains that actions need a conversation.

**Production behavior needed:**

- Paginated recent/history views with pin and archive flags, accurate message counts/timestamps, rename, clear and delete. Every mutation needs user-scoped permission, predictable undo/retention behavior, and consistent sidebar/history updates.
- Search across authorized conversation titles and message content; scoped find-in-chat and outline navigation. Include sensible filters for archived and project chats, pagination, excerpts, and indexed-data deletion. Never leak temporary chats or another user's text through results.
- Keep keyboard navigation and direct links functional when a result is loaded from the server rather than local state. Distinguish missing, deleted, and forbidden resources.
- Message feedback, branch changes, and regenerated candidates must update the appropriate historical record rather than only the latest visible text.

## 11. Sharing, export, and privacy controls

**Visible now:** “Share or export” offers JSON download and transcript copy. There is no public link. Settings export all browser-local data (without file bytes) and clear it locally. Conversation actions can clear or delete one chat.

**Production behavior needed:**

- Authenticated export of the user's selected chat or account data, with a defined format and inclusion policy for files, artifacts, images, memories, revisions, and metadata. Large exports may need a background job and expiring download access.
- If public or invite-based sharing is introduced: explicit creation, audience/permission, expiry, revocation, and clear exclusion of private project files, secrets, unrelated memories, and temporary chats. Shared views must be independently authorized and safe to render.
- Distinguish “clear from this browser,” “delete from account,” “remove from history,” and account deletion. Propagate deletions to search indexes, media references, shares, and derived memory according to documented retention.
- Audit access to exported/shared private data and prevent an old share URL from surviving revocation.

## 12. Explore Images and generated media

**Visible now:** `/app/explore/images` shows an empty gallery; `generatedImages` has `id`, `prompt`, `url`, and `created`, but there is no generator and no produced image. The “Image generation” tool is a future capability. A draft image edit request does not edit anything.

**Production behavior needed:**

- Image generation/edit jobs with model and capability checks, prompt/reference file validation, progress/cancellation/failure, output moderation or policy decisions, and storage of the resulting media and thumbnails.
- A user-scoped generated-image catalog with prompt, creation time, source response/conversation/project, generation status, variations/edits, and deletion rules. The gallery must show real produced outputs only, paginate them, and reopen authorized previews after refresh.
- An image generated in chat should emit a response event, appear in the message and Explore gallery, and be downloadable only by its authorized owner or deliberate share audience. Removing an image must resolve references consistently.
- Provenance for any edited or derived image, including which user upload was used, without exposing private source files to other users.

## 13. Explore Memory and personalization

**Visible now:** `/app/explore/memory` lets users manually add/edit/delete/clear facts. It displays locally saved display name, custom instructions, project names, and recent conversation titles/counts. No automatic fact extraction, retrieval, model personalization, cross-device sync, or AI learning occurs. The project memory toggle is only a preference.

**Production behavior needed:**

- User-owned memory records with explicit origin (manually added, user-approved extraction, project-derived), scope (account/project/conversation), consent, timestamps, edit history, and deletion. Never present an inferred fact as something the user explicitly entered.
- Define when, whether, and how a conversation can suggest new memories. The user needs a review/approval path before persistent inference if that is the product policy. Support correction, disable/pause, forget, export, and deletion of derived indexes.
- Retrieval of only relevant, authorized, consented memories for a response. Avoid cross-project leakage and prevent temporary chats from creating durable memory. Custom instructions and display name are separate from inferred memories.
- Surface what memory was used for a response when feasible; stale or deleted memory must stop influencing future turns. Changes should synchronize across devices after sign-in.

**Connection:** memory retrieval occurs before model generation and returns scoped context to the response orchestrator. The Memory page reads the same authoritative records and provenance. Neither the local UI list nor an activity count is proof that a model has used memory.

## 14. Settings, notifications, and account-level connections

**Visible now:** settings include appearance/system theme, reduced motion, display name, default model/reasoning, send shortcut, custom instructions, preferred voice, volume, notification preference, disabled provider/connected-app buttons, local export, and clear data.

**Production behavior needed:**

- Persist user-scoped defaults and personalization while leaving inherently device-specific controls (for example reduced motion, input shortcut, browser audio volume) appropriately local or explicitly synchronized by user choice.
- Provider account and model connection management: validate endpoint/credential, show health and available models, rotate/revoke secrets, and keep sensitive values server-side. Connected apps and MCP need OAuth/token scopes, tool discovery, permission grants, expiry, and disconnect handling.
- A real notification system only when there is something to notify about: task completions, failures, scheduled runs, or account/security events. Respect consent and channel preferences; do not treat the current toggle as evidence that notifications are delivered.
- Server-side account export/deletion and privacy settings as described above. Settings and memory/project policy must affect future model context rather than only changing displayed values.

## 15. Tasks, scheduling, and other product promises

The current Chat frontend exposes Agent tasks and Scheduled tasks **as tool descriptions**, without a task dashboard, schedule editor, run history, or approval screen. A production implementation would need those frontend surfaces as well as the backend job lifecycle, permission scope, timezone, retries, notification, audit, and cancellation described in section 5. Do not silently mark them complete because a model can mention a plan.

The landing page describes Fathom Cloud, Desktop, and CLI through illustrative interactions. Their real repository integration, isolated cloud execution, IDE/terminal automation, and cross-product context are separate product tracks. If built, they should share identity, model registry, permissions, project references, and audited agent protocols with Chat, while keeping each environment's files and execution boundary explicit. None is required to turn the **current Chat-only interface** into a real chat service unless the product scope expands.

## 16. Cross-cutting production requirements

- **Contracts:** versioned, documented request/response and stream schemas; stable IDs; pagination; ISO timestamps; explicit capability/availability fields; structured errors with retry guidance and request IDs. An API name or transport in `BACKEND_INTEGRATION.md` is illustrative, not mandatory.
- **Authorization:** ownership and project scope on reads, mutations, files, search, events, exports, and generated media. Validate server-side even when the UI hides an action.
- **Secrets and untrusted input:** encrypted server-side credentials, scoped tool grants, input validation, prompt-injection boundaries for retrieved pages/files/tool output, safe HTML/artifact isolation, appropriate CSP, and private media access.
- **Reliability:** idempotent sends/uploads/jobs, ordered stream reconnect, timeout/cancel semantics, backpressure, quotas/rate limits, and visible offline/retry behavior. The local demo's offline banner cannot stand in for offline inference.
- **Observability:** request/response IDs, model/tool latency, failure reasons, upload/processing states, cost/usage metrics, and auditable approval decisions without logging raw secrets or unnecessary private content.
- **Retention and deletion:** explicit policies for conversations, temporary sessions, raw voice, uploads, generated images, artifacts, memory, indexes, exports, shares, and backups. Account deletion needs a coherent end-to-end outcome.
- **Testing:** contract tests for the frontend adapter, ownership/isolation tests, stream retry/cancel and branch tests, upload validation and signed-access tests, provider/tool failure tests, memory consent/deletion tests, and browser checks for authenticated and error states. Test with the real backend before removing “local preview” notices.

## 17. Suggested dependency order and handoff checks

This order describes dependencies, not a mandated sprint plan:

1. Establish identity/session and user-scoped persistence, then connect profile/settings and a migration/guest policy.
2. Connect conversation/message CRUD and ordered model response streaming, including stop, retry, regenerate, branches, errors, and history/search.
3. Add durable uploads and project context, then artifacts/library and verified citations.
4. Connect the real model registry/provider choices and permissioned tool execution; add image jobs/gallery, voice sessions, memory retrieval, and scheduled/agent task surfaces as their dependencies become ready.
5. Validate export/share/deletion, cross-device behavior, security, observability, and production failure modes end to end.

The backend handoff is complete for a feature when: (a) the frontend action reaches an authorized service, (b) a refresh or second device shows the correct persisted result where persistence is promised, (c) error/cancel/permission states are honest and recoverable, (d) related surfaces agree on the same record, and (e) demo labels or unavailable controls are updated only after a real implementation passes integration tests.

## Explicit non-goals of this document

No backend is implemented here. The document does not choose a framework, database, cloud vendor, model provider, payment system, or public sharing policy. Future features added to the UI will require their own audit and an update to this handoff before they are considered production-ready.
