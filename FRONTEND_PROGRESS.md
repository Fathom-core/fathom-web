# Fathom Chat frontend progress

## Current stage

Frontend implementation in progress. Landing page preserved; `/app` is a browser-local demonstration with no inference, account or backend connection. This checklist tracks the requested scope honestly.

## Implemented

- [x] Audit React/Vite landing page, reuse Fathom mark, Manrope/mono typography, dark violet palette, soft borders and motion restraint.
- [x] Chat route and responsive shell with mobile drawer, collapsible desktop navigation, history, project and library links.
- [x] Empty and active conversation states; auto-growing composer, keyboard sending, message edits with branch indicator, mock streaming, stop, retry and regenerate.
- [x] Explicit mock adapter separate from UI; versioned browser-local state; temporary chats excluded from persistence.
- [x] History search, pin, archive/restore, rename, clear, delete; share dialog with transcript copy and JSON export.
- [x] Model metadata and selector, reasoning preference, tool descriptions and future-connection status.
- [x] Attachment drop/paste/picker with 10-file and 25 MB validation; previews for browser-supported image, PDF, audio, video and text; reload state clearly indicates file bytes unavailable.
- [x] Voice mode with browser microphone permission request, reactive visualization, mute, pause, cleanup and truthful transcript state; distinct browser dictation button where available.
- [x] Local example artifact workspace with preview/source, safe sandboxed HTML, Markdown and data examples, copy/download/save/fullscreen.
- [x] Project create/rename/delete, instructions, file references, conversation association and future memory preference.
- [x] Library search and filter, settings for appearance, keyboard, personalization, voice, notifications and privacy; local export and clear data.
- [x] Command palette and direct navigation to nested routes; no provider keys stored in browser persistence.

## Remaining frontend polish / known limits

- [ ] Complete browser QA for desktop and small Android widths; fix findings and confirm direct route reload.
- [ ] Add richer artifact examples for code/table/chart/diagram and version navigation.
- [ ] Add code syntax highlighting and citation chips when verified sample output exists.
- [ ] Add voice note recording to attachments and actionable processing states; current voice mode visualizes input only.
- [ ] Improve modal focus restoration and keyboard navigation review; verify WCAG 2.2 AA contrast.
- [ ] Add automated interaction tests and a lint script; this repo currently has only a TypeScript/build script.
- [ ] Audit rendering performance for very long histories and large local-storage payloads.

## Verification

- `npm ci`: passed.
- `npm run build`: passed with Vite large-chunk advisory. Browser QA pending.
- Repository issue/PR audit: local `gh` CLI is not authenticated; no issue/PR assumptions made.

## Routes

`/` landing page · `/app` new chat · `/app/temporary` temporary chat · `/app/chat/:id` conversation · `/app/history` history · `/app/projects` projects · `/app/projects/:id` project overview · `/app/library` library · `/app/settings` settings.

## Architectural decisions

The frontend uses typed domain records, a separate `mockStream` adapter, and a versioned localStorage document for nonsecret data. File object URLs are valid only while the browser tab remains open; metadata alone survives reload. Features requiring inference, account identity, tools, OAuth, cloud sync or scheduled execution are described as future capabilities and never simulated as completed external work.
