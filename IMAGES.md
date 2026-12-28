# Phase 5 · Images in chat

In Settings, connect a provider or refresh its models. In a signed-in chat choose **Image**, select a model and enter a prompt. Attach one image for an edit or use **Edit image** on an earlier result in that chat. **Download** saves the original result. Explore → Images shows saved results. Turn Image off to resume text chat, vision analysis or Web. The image choice lasts for the current app session and does not change the chat default.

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
- Other OpenAI-compatible connections must explicitly list each route in the model's `supported_endpoints` array, with or without the /v1 prefix. They must accept the same request shape and return inline `data[0].b64_json`. URL-only results, chat-completions image output and unverified routes are unsupported. Refresh older catalogs. Image input alone never enables editing.
- Only the selected connection receives the current prompt and optional reference. No prior transcript, automatic retries, paid probes or fallback models. Stop aborts local work and the upstream request where possible. The provider may still charge after cancellation, timeout or storage failure. Check usage before manually resubmitting.

## Troubleshooting discovered but unavailable image models

Image capability metadata describes a model, not an API transport. For example, a Gemini image model exposed by the original EvoMap API Management gateway can appear in the catalog with image output support while its image generation endpoint is not advertised. Image mode shows such entries under **Unavailable image models**. Reconnect that same provider in Settings → API keys & usage to refresh its catalog. A direct Google Gemini integration uses a different service and request format; a Google model name alone does not establish that an EvoMap gateway implements that format. EvoMap's [EvoX image-generation guide](https://evomap.ai/evox/docs/features-capabilities-image-generation) describes the plugin, not a model-inference API contract. Do not hard-code or probe a guessed generation endpoint using a live key. To add a new route, obtain the original gateway's documented endpoint and request/response schema, then validate with mock responses before a separately authorized live test.

## Data and verification

New edit uploads reuse the chat JPEG preparation limit of 108,000 bytes and are transient. Editing a saved result uses its original bytes. Results must be still PNG, JPEG or WebP, at most 16 MiB and 25 megapixels. The existing text-chat attachment path is unchanged.

Neon stores account, chat, result ID, model reference, MIME type, size and timestamp. The transcript contains the prompt, operation and result ID. Authenticated reads check both account ownership and a live message reference. Object keys follow `images/<account UUID>/<chat UUID>/<request UUID>`. No bucket credentials, signed links or image data are returned in chat events.

Deleting, clearing or branching away from results removes access and attempts object cleanup. Reconcile bucket inventory against live message references after account deletion, interrupted writes or cleanup failures. Allow at least a day for in-flight writes before removing confirmed orphans. Configure retention for noncurrent versions if using bucket versioning.

Run `npm test` and `npm run build`. Tests use mocked providers and storage, signed test accounts and PGlite. No live credits, production database or bucket are required.
