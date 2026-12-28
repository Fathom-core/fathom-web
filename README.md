<div align="center">
  <a href="https://fathom-core.vercel.app/"><img src=".github/readme-banner.svg" alt="Fathom Web project preview" width="900"></a>

# Fathom Web

**Fathom web, authenticated providers and streaming text chat.**

[![Open live site](https://img.shields.io/badge/Open%20live%20site-5C8DBF?style=for-the-badge&logo=vercel&logoColor=121212)](https://fathom-core.vercel.app/)

</div>

Fathom’s public showcase, account-based text chat and Cloud workspace preview.

## At a glance

| Explore | What it does |
| --- | --- |
| **Showcase** | Explore the Fathom ecosystem and its interactive visuals. |
| **Chat** | Choose a connected model and resume saved text conversations. |
| **[Projects](PROJECTS.md)** | Organize conversations, private files, instructions and memory preferences. |
| **[Artifacts](ARTIFACTS.md)** | Generate files, preview interactive HTML, edit versions and download work from the library. |
| **[Memory](MEMORY.md)** | Save facts across signed-in devices and opt in to relevant text and voice recall. |
| **[Voice](VOICE_BACKEND_INTEGRATION.md)** | Dictate editable messages, hear replies and talk continuously with a connected chat model. |
| **[Documents](DOCUMENTS.md)** | Ask questions across private files and inspect cited pages, lines and sheet cells. |
| **[Images](IMAGES.md)** | Create and edit images in chat using a connected image model and private object storage. |
| **Cloud** | Open the chat-first workspace and toggle its inspector. |

See the [Phase 11 readiness review](READINESS.md) for verification results, remaining staging work and migration 014.

## Run locally

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:5173. `npm run build` checks TypeScript and creates the
production bundle. `npm run preview` serves that bundle on port 4173;
`npm run preview -- --port 5173` selects a different port.

The development server previews the UI. For real chat, configure the Node server
as described in [Providers](PROVIDERS.md) and [Phase 3](CHAT.md). Sign in at
`/app`, connect a provider in Settings and choose a text model. Conversations
sync through Neon. Apply [migration 007](MEMORY.md) for account memory. Apply [migration 008](PROJECTS.md) for synced account projects. Local notes stay on the device.
Apply [migration 013 and the private storage setup](ARTIFACTS.md) before starting the Phase 10 server.
See [Web tools](WEB_TOOLS.md) for the optional search and reading setup.

`/login` and `/signup` connect to managed Neon Auth when served by the configured Node backend. The Vite-only preview remains available without sign-in. See [Phase 1 foundation](FOUNDATION.md) for environment variables, real-server startup and Render deployment.

See `FRONTEND_PROGRESS.md` for the implemented routes, status and remaining QA,
and `BACKEND_INTEGRATION.md` for proposed future API contracts.

## Homepage

- Violet-lit hero with the supplied crowned sculpture, textured typography,
  atmospheric halo, and restrained pointer-responsive 3D movement.
- Scroll choreography, locally bundled fonts, reduced-motion support, and a
  visitor-controlled animation pause.
- Interactive concepts for Chat, Cloud, Desktop, and CLI.
- An agent-workflow illustration, selectable ecosystem map, and accessible FAQ.
- Responsive mobile navigation and native account-information dialogs.

The landing page shows illustrative product previews. Live text chat requires the configured backend and a supported provider.

## Sculpture assets

`model.glb` is the supplied original and is unchanged. The homepage loads
`public/models/fathom-core.glb`, a simplified, meshopt-compressed derivative with
2K WebP textures. `public/models/fathom-core.webp` is an alpha render made from
the original model; it displays immediately and remains visible when WebGL is
unavailable or software-rendered. No external 3D hosting is involved.

`src/Sculpture.tsx` upgrades the immediate poster to WebGL only after an idle
desktop hero, caps pixel density and frame rate, suspends rendering while scrolling
or offscreen, and disposes graphics resources on unmount. `public/textures`
contains the procedural stone and grain textures used in the typography.

## Verification

`npm run build` runs strict TypeScript checks and creates the production bundle.
Browser QA covers desktop/mobile layout, product tabs and their sample controls,
the ecosystem map, FAQs, account dialogs, and motion controls. The development
browser has no working hardware WebGL context, so the rendered fallback is
visually verified here; live 3D lighting still needs a hardware-GPU browser check.

Stack: React, TypeScript, Vite, Three.js, GSAP, and Lucide.
