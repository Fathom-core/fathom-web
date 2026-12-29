# Phase 5 · Images in chat

In Settings, connect a provider or refresh its models. Image generation & editing is on by default in Tools & resources and may be disabled account-wide. In a signed-in chat select a verified image model from the normal model dropdown and send a prompt. Attach one image for an edit or use **Edit image** on an earlier result in that chat. **Download** saves the original result. Explore → Images shows saved results and templates, which use the same model dropdown. Switch to a text model to resume text chat, analysis or web search. The selected model is saved with the conversation, not as a global default. Temporary chats do not store image-generation results.

## Server setup

1. Use Node 24 and `npm ci` with optional dependencies enabled for the Sharp binary. Keep the existing Neon Auth, database and provider encryption configuration.
2. Apply [005-images.sql](migrations/005-images.sql) to Neon after 001–004. Grant the backend role schema usage and SELECT, INSERT and DELETE on `fathom_app.images`. Keep this schema inaccessible to browser roles.
3. Create a dedicated private S3-compatible bucket. Block public access, enable encryption at rest and use a server-only key with HeadBucket access (ListBucket on AWS) plus GetObject, PutObject and DeleteObject on `images/*`. No browser CORS or public URLs are required.
4. Configure the following server variables and restart the server when ready to release. Never use a VITE prefix.

| Variable | Value |
| --- | --- |
| IMAGE_BUCKET_URL | HTTPS bucket root, e.g. `https://example-bucket.s3.eu-west-1.amazonaws.com` or `https://ACCOUNT.r2.cloudflarestorage.com/BUCKET`. Use the correct region endpoint without redirects. |
| IMAGE_REGION | Signing region, e.g. `eu-west-1` or `auto` for R2 |
| IMAGE_ACCESS_KEY_ID | Storage access key ID |
| IMAGE_SECRET_ACCESS_KEY | Matching storage secret |

The server checks the metadata table and bucket HEAD before provider submission. This cannot prove write permission. Verify PUT, GET and DELETE with a non-sensitive fixture before enabling paid use. Missing configuration leaves chat and Web usable.

## Provider contract

- [Google Gemini](https://ai.google.dev/gemini-api/docs/image-generation) uses listed Gemini image and Nano Banana models with generateContent. The request includes a prompt and optional inline reference. The first non-thinking inline image is used.
- [OpenAI Images](https://developers.openai.com/api/docs/guides/image-generation) uses listed GPT Image models. Generation uses JSON at `/images/generations`. Edits use multipart at `/images/edits`.
- The original EvoMap API Management gateway advertises Gemini 2.5 Flash Image, 3 Pro Image and 3.1 Flash Image and provides a Chat Completions request draft. Fathom sends text-only generation requests to `/chat/completions` using that documented request shape, accepting inline image data in structured completion messages or Markdown data URIs. Live response verification is pending; no remote image URLs are fetched, and reference image editing is not enabled for this route.
- Other OpenAI-compatible connections must explicitly list each route in the model's `supported_endpoints` array, with or without the /v1 prefix. They must accept the same request shape and return inline `data[0].b64_json`. URL-only results and unverified routes are unsupported. Refresh older catalogs. Image input alone never enables editing.
- Only the selected connection receives the current prompt and optional reference. No prior transcript, automatic retries, paid probes or fallback models. Stop aborts local work and the upstream request where possible. The provider may still charge after cancellation, timeout or storage failure. Check usage before manually resubmitting.

## Troubleshooting discovered but unavailable image models

Image capability metadata describes a model, not an API transport. Unverified routes remain disabled in the ordinary model dropdown. Reconnect the same provider in Settings → API keys & usage to refresh its catalog. For EvoMap, the documented API Management gateway is distinct from TokenHub; only the listed Gemini image family uses the chat-completions generation adapter. A real response is needed to verify the exact output format; do not silently retry or route to other providers.

## Data and verification

New edit uploads reuse the chat JPEG preparation limit of 108,000 bytes and are transient. Editing a saved result uses its original bytes. Results must be still PNG, JPEG or WebP, at most 16 MiB and 25 megapixels. The existing text-chat attachment path is unchanged.

Neon stores account, chat, result ID, model reference, MIME type, size and timestamp. The transcript contains the prompt, operation and result ID. Authenticated reads check both account ownership and a live message reference. Object keys follow `images/<account UUID>/<chat UUID>/<request UUID>`. No bucket credentials, signed links or image data are returned in chat events.

Deleting, clearing or branching away from results removes access and attempts object cleanup. Reconcile bucket inventory against live message references after account deletion, interrupted writes or cleanup failures. Allow at least a day for in-flight writes before removing confirmed orphans. Configure retention for noncurrent versions if using bucket versioning.

Run `npm test` and `npm run build`. Tests use mocked providers and storage, signed test accounts and PGlite. No live credits, production database or bucket are required.

## Apollo Vision private pilot

A separate server-owned model, Apollo Vision, can call Cloudflare Workers AI FLUX.1 Schnell. This is a capped private pilot, not a public offering or a promise of unrestricted outputs. It uses one four-step text-to-image request to the fixed Cloudflare endpoint, validates the returned raster, and reuses account-private image storage. No reference editing, text inference, retries or paid route fallback. Cloudflare receives the current prompt; other chat content is not sent. The provider's policy applies.

Before enabling:
- Verify the Cloudflare Workers Free plan and available quota. Use a dedicated account-scoped Workers AI Read/Edit token, separate from R2.
- Apply migration 016-flux-pilot.sql and grant the runtime only SELECT/INSERT/UPDATE on the daily counter.
- Supply server-only CF_WORKERS_AI_ACCOUNT_ID and CF_WORKERS_AI_TOKEN; never put these in the client bundle.
- Set FATHOM_IMAGE_PILOT_USER_IDS to explicitly approved account UUIDs (1–5), FATHOM_IMAGE_PILOT_DAILY_LIMIT to 1–173 globally (default 1; private pilot only, based on the published four-step 1024×1024 pricing estimate). Apply migration 019 before raising the cap above 10, and FATHOM_IMAGE_PILOT_ENABLED=true only for that private pilot. The user’s Apollo Vision preference and image generation permission still apply.
- Verify one benign request, latency, actual neuron usage, storage privacy, and close the pilot after testing. For public access see the separate [release gates](PROVIDERS.md#public-release-gates).
