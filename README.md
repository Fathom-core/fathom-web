<div align="center">
  <a href="https://fathom-core.vercel.app/"><img src=".github/readme-banner.svg" alt="Fathom Web project preview" width="900"></a>

# Fathom Web

**Fathom interface and Phase 1 account foundation.**

[![Open live site](https://img.shields.io/badge/Open%20live%20site-5C8DBF?style=for-the-badge&logo=vercel&logoColor=121212)](https://fathom-core.vercel.app/)

</div>

Fathom’s public showcase, browser-local chat interface and Cloud workspace preview.

## At a glance

| Explore | What it does |
| --- | --- |
| **Showcase** | Explore the Fathom ecosystem and its interactive visuals. |
| **Chat** | Try the browser-local conversation interface preview. |
| **Cloud** | Open the chat-first workspace and toggle its inspector. |

## Run locally

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:5173. `npm run build` checks TypeScript and creates the
production bundle. `npm run preview` serves that bundle on port 4173;
`npm run preview -- --port 5173` selects a different port.

Open `/app` for the chat interface. Its conversations, projects, saved artifacts
are stored in this browser; signed-in account preferences can be saved to Neon when the Node backend is configured. File bytes and previews are available
only during the current session; reattach a file after reloading to preview it.
Responses are explicitly simulated by `src/chat/mock.ts`; no message is sent to
an AI service. The typed data and local persistence boundary are in
`src/chat/domain.ts`; screens and interactions are in `src/chat/ChatApp.tsx` and
`src/chat/Media.tsx`. No provider credentials are collected or stored.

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

This is not yet a working AI inference service. Product previews are explicitly illustrative. Inference, cloud execution, desktop downloads and CLI releases remain in development. The configured Phase 1 Node backend provides real accounts and preference persistence.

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
