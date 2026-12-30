# Phase 2 provider engine

## Enable on Render

1. Apply [002-provider-engine.sql](migrations/002-provider-engine.sql) to the Phase 1 Neon database after migration 001. Use the backend role or give that role SELECT, INSERT and UPDATE access. Keep the fathom_app schema private.
2. Generate 32 random bytes once with `openssl rand -base64 32` in a trusted terminal. Save the single-line result as **PROVIDER_ENCRYPTION_KEY** in the Render web service's secret environment settings. Keep a protected backup. Changing this key without re-encrypting existing records requires users to replace their keys. Never put this value in Vercel, source control or a VITE_ variable.
3. Deploy the backend and frontend from the same revision. Existing Neon Auth variables and Vercel forwarding stay unchanged. The health endpoint checks the Phase 1 database only. Provider setup errors leave sign-in and account settings usable.
4. Sign in, open Settings → Providers & connections, paste a key and confirm its destination. Reconnect refreshes the last verified catalog. Replace validates a new key before overwriting the old one. Remove deletes the stored connection and prunes its preferences. Revoke the credential at the issuing service if needed.

## Catalog contracts

| Provider | Documented API | Keyless check |
| --- | --- | --- |
| Google Gemini | [Models](https://ai.google.dev/api/models) and [key header](https://ai.google.dev/gemini-api/docs/api-key), GET generativelanguage.googleapis.com/v1beta/models with x-goog-api-key and page tokens | 403 |
| Groq | [Active models](https://console.groq.com/docs/models), GET api.groq.com/openai/v1/models | 401 |
| OpenRouter | [User catalog](https://openrouter.ai/docs/api_reference/models), GET openrouter.ai/api/v1/models/user | 401 |
| EvoMap (API Management) | [EvoMap model providers](https://evomap.ai/pt/evox/docs/30-models-and-providers), GET api.evomap.ai/v1/models | Requires user verification |
| EvoMap (TokenHub) | [TokenHub list models](https://tokenhub.evomap.ai/docs/list-models), GET tokenhub.evomap.ai/v1/models | 401 |
| AgentRouter | [OpenAI-compatible base](https://github.com/agentrouter-org/docs/blob/main/en/kilocode.md), GET agentrouter.org/v1/models using the OpenAI contract | 401 unauthorized client. Client eligibility and authenticated discovery remain unverified. |
| Free AI | [FreeAI.com](https://www.freeai.com/docs), GET www.freeai.com/api/v1/models | 401 |
| Venice AI | [Key validation](https://docs.venice.ai/guides/getting-started/generating-api-key), GET api.venice.ai/api/v1/api_keys/rate_limits; [text catalog](https://docs.venice.ai/api-reference/endpoint/models/list), GET /models?type=text | Catalog public; no inference used |
| OpenAI | [List models](https://developers.openai.com/api/reference/resources/models/methods/list), GET api.openai.com/v1/models | 401 |
| Custom | Same OpenAI bearer and data[].id contract at a user-specified public HTTPS base plus /models. Must reject an invalid token with 401 or 403. | Simulated only |

All except Gemini use bearer authentication. AgentRouter documents the compatible base but does not explicitly guarantee model listing for every client. FreeAI here means www.freeai.com. Never use credentials issued by another similarly named site. Only distinctive Groq, OpenRouter, EvoMap and OpenAI project/service signatures auto-select. Generic sk- and Google Cloud keys require a choice. EvoMap keys share a prefix across both gateways, so users explicitly choose the issuing console; no automatic cross-gateway fallback. No key is sent while typing or tried across providers.

Model names fall back to exact IDs. Only provider-supplied methods, modalities, parameters, capabilities and token limits are shown. A listed model may serve a different task or need additional permissions or credit. Discovery never executes inference. Failed refreshes leave the last successful snapshot intact. The picker and settings persist favorites and defaults automatically using per-connection references. The Phase 1 preference fields are ignored for model selection.

## Storage and checks

The existing account middleware authenticates GET and POST /api/providers. Neon stores one revision-checked JSONB snapshot per account. AES-256-GCM binds each secret to its owner, connection, provider and endpoint with a fresh 96-bit nonce. Responses contain masked suffixes and selected metadata. Disable request body capture in proxies and monitoring. The custom destination must be trusted by the user. The backend rejects private and special-use addresses, pins DNS results, checks TLS, refuses redirects and bounds response sizes. Limits are 20 connections, 5,000 models per connection, 100 favorites and 3 MB per account.

Run `npm ci`, `npm test`, `npm run build` and `node --check server/index.mjs` on Node 24. Vitest runs migrations in local PGlite, exercises the HTTP router with simulated account identities, and uses synthetic keys and provider responses. UI tests use simulated sessions. A separate Chromium check used simulated API responses at 320, 360, 390 and 430 CSS pixels.

The HTTP results above are unauthenticated probes only. No live valid credentials were available. Before enabling a provider in production, verify a disposable valid key and an invalid key from Render, compare IDs against the issuer's catalog, reload after favoriting and selecting a default, check a second account, rotate the key and delete the connection. Do not share keys in issues or CI output.

### Model catalog details

The chat picker uses the authenticated catalog from every connection, including custom API endpoints. It shows the provider name, derived use-case tags, image input and **native image generation** independently. Provider modality arrays (including typed descriptors), supported features and fixed-vocabulary tags derived from provider descriptions are used first. Known model-family fallbacks are documented in the shared profile module; an unreported capability remains Unknown. No raw model description is stored or treated as an instruction. For existing connections use Refresh models in Settings to retrieve newly normalized metadata. OpenRouter requests the authenticated catalog with `output_modalities=all`.

Native image generators are searchable in the catalog. Select a supported one separately in [Image mode](IMAGES.md). Discovery never makes paid probes.

Reference: [OpenRouter model catalog](https://openrouter.ai/docs/api_reference/models), [Gemini models](https://ai.google.dev/gemini-api/docs/models), [GLM-5.1](https://docs.z.ai/guides/llm/glm-5.1), [Claude model overview](https://platform.claude.com/docs/en/models/overview), [OpenAI GPT-5](https://developers.openai.com/api/docs/models/gpt-5), [Groq supported models](https://console.groq.com/docs/models), [Alibaba text and vision models](https://www.alibabacloud.com/help/en/model-studio/text-generation-model), [DeepSeek vision](https://api-docs.deepseek.com/guides/vision/), [Mistral vision](https://docs.mistral.ai/inference/conversations/vision).

### Venice AI

Paste an inference-only key and select Venice AI. The authenticated rate-limit endpoint validates it without inference. Text catalog metadata supplies tool, vision and reasoning flags. If Venice reports inference access is unavailable, models remain visible but disabled until reconnecting after funding or adjusting the key limit. The provider enforces model privacy permissions and billing. No model generation or billing changes are part of discovery.

### Malibu and Kitani (personal API connections)

Select the matching provider after pasting your inference API key in settings. Malibu uses its authenticated model catalog; Kitani publishes a public catalog, so connecting retrieves models but does **not** verify the key or free allowance. Your own chat request establishes whether inference works. Discovery does not perform paid inference. No provider failover is configured.

Free allowances are limited, account-wide, and may change. Monitor provider balances and usage, avoid sending confidential prompts to volunteer/community routes, and do not enable shared public access until the provider confirms eligibility and terms for the intended application. See [Malibu API docs](https://malibu.tech/docs/api/models) and [Kitani free tier](https://kitani.ai/docs/free-tier).

### Personal provider selections

Personal API keys retain every individual model returned by their gateway.
Temporary personal group IDs from the initial rollout are preserved in saved
defaults and existing chats, labelled retired, and never submitted for
inference. Choose an individual model explicitly to continue; history,
connection keys and existing default values are not silently switched.

### CLōD (personal BYOK)

Paste a CLōD API key from https://app.clod.io/ into Providers. Recognized
`clod_` keys connect only to the official `https://api.clod.io/v1` gateway.
Fathom verifies an authenticated models response and checks that invalid
bearer keys are refused. The separate public
[model catalog](https://app.clod.io/models.json) supplies names and free flags;
no API key is sent to the public catalog. Missing metadata means pricing
unknown, not free. Key/model permission remains subject to the provider.
Individual authenticated catalog IDs are preserved, not grouped.

[CLōD Free usage](https://app.clod.io/docs/free-usage) documents a shared team
allowance of 50 text requests and 200,000 tokens/day, and per-request thresholds
of 8,000 input / 2,000 max-output tokens. Free allowance labels are not a
guarantee of zero cost; team eligibility and remaining quota are not visible
to an ordinary API key. Media or larger requests may be billed. Fathom caps
free-labeled text requests conservatively and never auto-selects a metered or
unknown CLōD model. For no-spend tests, create a **$0 sandbox API key** and
disable any project-level fallback routing. The sandbox provider budget, not
Fathom's token estimate, enforces zero billed usage. See
[Keys and usage](https://app.clod.io/docs/keys-and-usage).

CLōD chat uses its documented OpenAI-compatible streaming endpoint. Image
creation is exposed only for catalog-declared text-to-image models; native
editing requires the authenticated catalog's explicit `image_edit` capability.
Image requests ask for one 1024×1024 inline result with strict parameters; if
the route cannot return inline data or rejects the parameters, no retry or
URL fetch occurs. This is verified with mocked compatible responses, not a
paid live generation. Video, audio, music, embedding and other media models
are listed as unavailable for current chat/image workflows.

Fathom never sends an alternative model or retries a denial. CLōD project
routing may be configured to select fallback models independently; Fathom
rejects responses identifying a different or unknown fallback model. The
header may explicitly identify the requested model, which is accepted. A
false-like header (false, 0, none, null) requires matching response model
metadata; contradictory model metadata is rejected. Disable such routing
and use the sandbox key before testing free-only usage. CLōD may retain
generated media and prompt data according to its project settings:
[privacy documentation](https://app.clod.io/docs/privacy-and-retention).

### API keys and usage settings

The dashboard is at `/app/settings/providers`. General model preferences live in the existing account registry with revision checks. Each defaults to on unless the account previously opted out of shared models. The older shared-keys command still sets all preferences. New entries in `server/general-models.mjs` need their own validated route and quota check. Clients receive display metadata only.

New chats use the selected eligible default. A disabled or removed choice falls back only to an available built-in text assistant. When none is available the user chooses explicitly. This includes BYOK plans with potentially billable overages. Image-only defaults enter image mode. Temporary text chat requires a text model. Existing chats retain their saved model and cannot send to a disabled route. Reload to pick up changes from another device.

#### Database and counting

Apply migrations as the schema owner before deploying the API. Check existing tables first, especially if using the Apollo pilot from PR #104. No backfill, key replacement or credential rotation is required. Grant the runtime role SELECT, INSERT and UPDATE on these tables.

| Migration | Table in fathom_app | Purpose |
| --- | --- | --- |
| Existing 012 | provider_usage | Lifetime totals for current personal keys |
| 015 | apollo_monthly_usage | Shared monthly text reservations, identical to PR #104 |
| Existing 016 | flux_pilot_daily | Shared daily image reservations across both access modes |
| 017 | model_activity | Daily UTC aggregates by account, source, provider and model |

`GET /api/providers/usage` retains lifetime counts of accepted upstream chat, image and speech requests, plus reported total tokens. Reconnecting preserves the counter identity. Replacement starts a new key counter. Removed keys cannot be inspected. Browser speech and external requests are excluded.

`GET /api/providers/usage?days=7` adds daily and per-model summaries. The other supported windows are 30 and 90 days, including today in UTC. Counts cover HTTP 200 chat rounds (including tool continuations) and validated images, including edits, before storage. Blocked public images are excluded. Activity begins with the upgrade and survives key changes. Old totals lack dates and cannot populate the chart. Input and output are independently nullable, including when the provider only reports a combined total. A zero report counts as reported. Missing reports and failed accounting writes can understate totals. No balances, costs or token estimates are calculated. Failed accounting never triggers another inference.

The daily table contains aggregate metadata only, including for temporary chat. It has no credentials, keys, message content or conversation IDs. Account deletion cascades. The API limits visibility to 90 days. Older rows stay until account deletion unless the operator applies a separate retention policy.

#### Built-in models

Apollo 1.0 is available to signed-in accounts with a dedicated server-side `APOLLO_MODAL_KEY` for the fixed Modal endpoint. It is the default when the account has no saved selection. Explicit model preferences and opt-outs are respected. Set `APOLLO_ENABLED=false` to disable the text route.

Apollo 1.0 sends its text context to Modal and streams the response. Fathom limits concurrent requests to one on its single backend instance. Modal plan limits and spending settings apply separately. The text route does not use the legacy monthly usage counter. Keep the additive database tables for rollback.

Public Apollo Vision uses Cloudflare FLUX.1 Schnell and checks the prompt and generated image before storage using the restricted server-side `APOLLO_MODERATION_KEY`. Configure the Workers AI account ID, scoped token, and daily quota as described in [IMAGES.md](IMAGES.md). Verify free plan capacity, image safety, cancellation, and private storage before setting the public Vision switches. The image quota is reserved before inference.

Local evidence uses mocked providers and disposable PGlite. Run `npm test`, `npx tsc -b --force` and `npm run build`. Screenshots in `.github/qa/usage` show synthetic fixture activity and simulated route availability exclusively for visual testing.

### Apollo X

Apollo X is a selectable built-in text model backed by GLM 5.3. It keeps the existing default model and works with Fathom’s search, page reading and chat resources. Its provider requests use a server-side `APOLLO_X_EVOMAP_KEY`. Set it in Render after confirming the key permits this shared use and that its plan or spending configuration cannot bill overage. Apollo X has no application-level provider fallback. Personal EvoMap connections remain separate.

The default upstream model and provider are `evomap-glm-5.3` and `evomap_gateway`. Check the key's model catalog before activation. To switch Apollo X, set `APOLLO_X_EVOMAP_MODEL` to the exact ID of a text-output model in your key's EvoMap catalog and redeploy. The app verifies a replacement against that authenticated catalog and leaves Apollo X unavailable if the ID is absent. Set `APOLLO_X_EVOMAP_PROVIDER=evomap` for TokenHub. Apollo X's visible name and account preferences stay the same. Image input is available when EvoMap explicitly reports it for the chosen model. Image analysis goes directly to that model in the same chat request. The starter context budget is 8K. Server-side lookup works without native function support. Set `APOLLO_X_NATIVE_TOOLS_VERIFIED=true` only after the exact gateway, credential and model pass a structured tool call and tool result round trip. Also set `APOLLO_X_NATIVE_TOOLS_VERIFIED_MODEL` to that ID for a replacement.
