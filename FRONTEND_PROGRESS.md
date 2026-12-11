# Fathom Chat frontend progress

## Current stage

Frontend implementation complete for the browser-local demonstration. Landing page preserved; `/app` has no inference, account or backend connection. Desktop deployment and local mobile viewport checks passed.

## Implemented

- [x] Audit React/Vite landing page, reuse Fathom mark, Manrope/mono typography, dark violet palette, soft borders and motion restraint.
- [x] Chat route and responsive shell with mobile drawer, collapsible desktop navigation, history, project and library links.
- [x] Empty and active conversation states; auto-growing composer, keyboard sending, message edits with branch indicator, mock streaming, stop, retry and regenerate.
- [x] Explicit mock adapter separate from UI; versioned browser-local state; temporary chats excluded from persistence.
- [x] History search, pin, archive/restore, rename, clear, delete; share dialog with transcript copy and JSON export.
- [x] Model metadata and selector, reasoning preference, tool descriptions and future-connection status.
- [x] Attachment drop/paste/picker with 10-file and 25 MB validation; previews for browser-supported image, PDF, audio, video and text; reload state clearly indicates file bytes unavailable.
- [x] Voice mode with browser microphone permission request, reactive visualization, mute, pause, cleanup, local speech synthesis sample and truthful transcript state; single browser dictation control and context-sensitive voice entry point.
- [x] Local example artifact workspace with preview/source, safe sandboxed HTML, Markdown, code, table, chart, diagram and data examples, copy/download/save/fullscreen and editable source with retained revision history, comparison and restore. Replies can be saved as local notes.
- [x] Project create/rename/delete, instructions, file references, conversation association and future memory preference.
- [x] Library search and filter, settings for appearance, keyboard, personalization, voice, notifications and privacy; local export and clear data.
- [x] Command palette and direct navigation to nested routes; Vercel rewrite for app route reloads; no provider keys stored in browser persistence.
- [x] Dedicated `/login` and `/signup` frontend pages with input validation, password visibility, clear backend-unavailable messaging and a guest route into the local chat. No credentials are sent or stored.
- [x] Composer refinement: one browser dictation microphone, voice mode in the right-hand action when text and attachments are empty, and Send when content is present. Attachment control opens a mobile choice sheet for camera, photos, files and device video capture, plus project and tool entry points.
- [x] Distinct waveform icon for voice mode; animated isometric SVG on the right side of login/signup with no pointer tracking and a reduced-motion fallback. The visual panel is shorter and account form behavior remains frontend-only.
- [x] New chats show a simple time-aware greeting with the locally saved display name, without a promotional headline or suggested prompts.
- [x] Top-right conversation menu beside New Chat, with share/export, pin, rename, outline, project assignment, uploaded files, find in chat, archive, clear and delete. Before a chat starts, the menu explains when actions become available; sidebar retains global search and Ctrl/⌘ K retains the command palette.
- [x] Centered animated Fathom loading splash replaces the plain text lazy-loading fallback, with reduced-motion support.
- [x] Expandable Explore navigation with Images and Memory pages. Images shows a truthful empty gallery until generation is connected. Memory lists only manually saved facts, locally stored profile fields and activity; entries can be added, edited, deleted or cleared. Older browser state loads with empty collections.

## Verification and backend handoff

- `npm ci`, `npm run build`, and `npm run test` passed; eleven interaction and persistence tests cover chat, branching, project association, file validation, temporary state, account forms, artifact revisions, conversation actions, Explore, memory and state migration.
- The Vercel branch preview was reviewed at desktop size: chat sends a clearly labeled simulated reply, and a direct nested route reload retains the conversation. Login and signup were visually reviewed.
- Local Chromium viewport checks at 320, 360, 390, 768, 1024 and 1440 px for `/app`, `/login` and `/signup` found no horizontal page overflow or browser errors. A welcome-screen spacing issue at 320 px was fixed. The mobile chat send, reload, and settings navigation were exercised.
- The composer choice sheet was checked at 360 px with no horizontal overflow or page errors; the empty voice action and text-to-Send transition worked. Eight automated tests pass after the composer refinement.
- Login at 1440 and 390 px and signup at 1024 px were visually reviewed after the SVG update; no horizontal overflow or page errors. The scene animates at rest and does not follow the pointer.
- Mobile greeting and composer checked at 320, 344 and 390 px with no horizontal overflow or page errors.
- Top-right actions menu checked at 344 px with an active chat: options and project picker work, no horizontal overflow or page errors.
- Explore Images and Memory routes were checked at 344 and 1280 px: no horizontal overflow or page errors; a manually saved memory persisted across reload. The loader was inspected during a deliberately delayed chat-module load and disappeared when the route finished loading.
- Explicit source chips render for messages that include real HTTP(S) citations. The mock adapter supplies no invented citations. Search and connected tools await backend services.
- Remaining integration: real authentication, inference, source verification, uploads and durable cloud sync. These are intentionally absent from this frontend-only milestone; see `BACKEND_INTEGRATION.md`.
- Large Vite chunks from the landing's Three.js scene and rich chat libraries remain a future performance optimization. Browser localStorage quotas limit very large histories. Strict TypeScript build and the test suite are the current code gates; a dedicated lint rule set and a formal WCAG audit are future quality work.

## Routes

`/` landing page · `/login` sign-in preview · `/signup` account creation preview · `/app` new chat · `/app/temporary` temporary chat · `/app/chat/:id` conversation · `/app/history` history · `/app/projects` projects · `/app/projects/:id` project overview · `/app/explore/images` generated image gallery · `/app/explore/memory` local memory overview · `/app/library` library · `/app/settings` settings.

## Architectural decisions

The frontend uses typed domain records, a separate `mockStream` adapter, and a versioned localStorage document for nonsecret data. File object URLs are valid only while the browser tab remains open; metadata alone survives reload. Features requiring inference, account identity, tools, OAuth, cloud sync or scheduled execution are described as future capabilities and never simulated as completed external work.

## Fathom Cloud frontend (current milestone)

- [x] Separate `/cloud` overview and `/cloud/workspaces/:id` interface in this repository, linked from landing Cloud tab and Chat sidebar; dedicated responsive design that follows Fathom's typography, violet palette, restrained motion and brand mark.
- [x] Browser-local workspace creation from scratch or recorded GitHub URL (explicitly not connected), recent workspace cards, mobile navigation, editor, file creation/deletion, local search and change indicators.
- [x] Saved HTML/CSS browser preview with refresh and separate local tab; simulated terminal, activity and agent request panel with clear execution-unavailable messaging.
- [x] Extended `FATHOM_BACKEND_IMPLEMENTATION_HANDOFF.md` with every visible Cloud control, shared data contracts, end-to-end workflow and production acceptance criteria.
- [ ] Backend integration: account permissions, repository authorization/clone, durable filesystem, isolated runtime, PTY/agent execution, Git review, authenticated live preview and cross-device persistence. None of these are implemented in the local frontend preview.

Cloud routes: `/cloud` overview · `/cloud/workspaces/:id` workspace. Local data key: `fathom-cloud-preview-v1`. The browser editor supports text only; localStorage is limited, and the preview intentionally displays saved HTML/CSS rather than executing a development server. A full code editor and real repository tree are backend integration work.

Cloud verification: strict TypeScript/Vite build passes; the full test suite has 13 passing tests, including workspace creation, saving the preview source and explicit no-execution behavior. Chromium checks at 1440, 390 and 320 px created a workspace, edited/saved HTML and verified its iframe preview, with no horizontal document overflow or page errors. Mobile browser checks caught and fixed an overlapping agent panel and a hero illustration blocking the Create button.

### Cloud workspace layout refinement

- [x] Central agent conversation now owns the workspace body. Code, Browser, Terminal and Activity toggle a single optional inspector on the right; mobile opens one full-screen inspector and returns to chat on close.
- [x] Code inspector retains local explorer, search, changes and editor; Browser inspector retains the saved-site preview and offers a point-and-note annotation flow, numbered pins, and a local contextual chat turn. Agent browser status honestly states that no browser agent is connected.
- [x] Browser-local conversation threads and annotations are scoped to a workspace and persist after refresh. The backend handoff maps inspector coordination, browser capture/annotation context and agent browser events to future services.
- [x] Chromium flow at 1440, 390 and 320 px covered create, chat prompt, code edit/save, browser preview and annotation with no browser errors or horizontal page overflow. Build and 15 tests pass.

### Chat polish and profile navigation

- [x] Login/signup illustration stays fixed on hover and fits a shorter right panel; its internal ambient motion remains.
- [x] Platform-wide slim violet scrollbar; attachment picker has one scrolling content area, including on short mobile viewports.
- [x] New chat displays only a personalized greeting. Sidebar bottom has one profile entry leading to Settings, where local preferences, login/signup links and the unavailable sign-out state are grouped.
- [x] Chromium checks at 1440, 390 and 320 px found no page overflow or errors; at 390×480 the attachment sheet itself did not scroll while its content did. Desktop SVG transform was unchanged after pointer movement.
- [x] Strict TypeScript production build and all 16 frontend tests passed after these refinements.
