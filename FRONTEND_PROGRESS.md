# Fathom Chat frontend progress

## Current stage

Frontend implementation with automated checks passing. Landing page preserved; `/app` is a browser-local demonstration with no inference, account or backend connection. A live visual browser pass remains blocked by this environment.

## Implemented

- [x] Audit React/Vite landing page, reuse Fathom mark, Manrope/mono typography, dark violet palette, soft borders and motion restraint.
- [x] Chat route and responsive shell with mobile drawer, collapsible desktop navigation, history, project and library links.
- [x] Empty and active conversation states; auto-growing composer, keyboard sending, message edits with branch indicator, mock streaming, stop, retry and regenerate.
- [x] Explicit mock adapter separate from UI; versioned browser-local state; temporary chats excluded from persistence.
- [x] History search, pin, archive/restore, rename, clear, delete; share dialog with transcript copy and JSON export.
- [x] Model metadata and selector, reasoning preference, tool descriptions and future-connection status.
- [x] Attachment drop/paste/picker with 10-file and 25 MB validation; previews for browser-supported image, PDF, audio, video and text; reload state clearly indicates file bytes unavailable.
- [x] Voice mode with browser microphone permission request, reactive visualization, mute, pause, cleanup, local speech synthesis sample and truthful transcript state; distinct browser dictation and voice-note recorder where available.
- [x] Local example artifact workspace with preview/source, safe sandboxed HTML, Markdown, code, table, chart, diagram and data examples, copy/download/save/fullscreen and editable local version number. Replies can be saved as local notes.
- [x] Project create/rename/delete, instructions, file references, conversation association and future memory preference.
- [x] Library search and filter, settings for appearance, keyboard, personalization, voice, notifications and privacy; local export and clear data.
- [x] Command palette and direct navigation to nested routes; Vercel rewrite for app route reloads; no provider keys stored in browser persistence.
- [x] Dedicated `/login` and `/signup` frontend pages with input validation, password visibility, clear backend-unavailable messaging and a guest route into the local chat. No credentials are sent or stored.

## Remaining frontend polish / known limits

- [ ] Complete live browser QA for the chat workspace and small Android widths. Desktop login/signup routes were visually reviewed on the Vercel branch preview; direct navigation and route reload worked there.
- [ ] Add a proper artifact version history/diff; the current editor increments a version number but does not retain older versions.
- [ ] Add citation chips after real, verified sources are available. Code blocks now have language-aware highlighting and copy controls.
- [ ] Verify keyboard navigation and WCAG 2.2 AA contrast with rendered screens. Native settings dialogs and custom voice/file overlays trap and restore focus.
- [ ] Add a lint script; this repo currently uses strict TypeScript/build checks and interaction tests.
- [ ] Audit rendering performance for very long histories and large local-storage payloads.

## Verification

- `npm ci`: passed.
- `npm run build`: passed with Vite large-chunk advisory.
- `npm run test`: six interaction and persistence tests passed (chat, branch/stop, project association, file validation, temporary state, account form).
- Browser QA: local Playwright could not launch because `/usr/lib/chromium/chromium` is absent. Browser download returned HTTP 403. The cloud browser could not connect to the local Vite server, but the Vercel branch preview loaded `/login` and `/signup` and desktop screenshots showed the account pages without visible layout issues. Mobile widths and the chat workspace still need live visual review.
- GitHub publication: the `feat/fathom-chat-interface` branch is published after the Fathom-core GitHub App installation was enabled. Its tree matches the local source exactly. Direct push to `main` was rejected by automatic approval review; changes are proposed through the feature branch.
- Repository issue/PR audit: local `gh` CLI is not authenticated; no issue/PR assumptions made.

## Routes

`/` landing page · `/login` sign-in preview · `/signup` account creation preview · `/app` new chat · `/app/temporary` temporary chat · `/app/chat/:id` conversation · `/app/history` history · `/app/projects` projects · `/app/projects/:id` project overview · `/app/library` library · `/app/settings` settings.

## Architectural decisions

The frontend uses typed domain records, a separate `mockStream` adapter, and a versioned localStorage document for nonsecret data. File object URLs are valid only while the browser tab remains open; metadata alone survives reload. Features requiring inference, account identity, tools, OAuth, cloud sync or scheduled execution are described as future capabilities and never simulated as completed external work.
