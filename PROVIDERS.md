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

### Personal model groups

With a connected personal Kitani or Malibu key, Fathom adds an optional
**Kitani AI** or **Malibu AI** model entry. Each is scoped to its own connection;
individual model entries, defaults and favorites are preserved. The Kitani group
includes the three listed Qwen routes only when present in the provider catalog.
The Malibu group includes the exact `glm-5.3-flash-free` route only when listed;
the separately available GLM route is never selected automatically.

Fathom chooses one eligible member before sending a request, using its reported
capabilities and catalog availability. It records the actual selected model in
the reply. No retries after a quota, access, policy, or other upstream failure;
the gateway's policy and account limits continue to apply. Free eligibility
depends on the account and provider, and Fathom does not promise that a displayed
route has quota left. These personal groups do not share keys with other users.
Set `FATHOM_MODEL_GROUPS=off` to hide and disable the groups. No new migration or
shared credit pool is required.

### Optional platform-managed free preview (disabled by default)

This is separate from the personal encrypted connections. Signed-in users can
access it without a personal API key when an operator explicitly enables it.
No personal key is reused, copied or shared. The API lists only enabled free
group entries; the group selects one eligible member per account, without
retrying denials or following a paid alternative. Final replies record the
actual provider model. Initial preview supports text and ordinary chat only
(no image input/generation or Web tools); prompts are processed by external
providers and users should avoid confidential content.

**Before activation:** Apply `migrations/006-platform-models.sql` to Neon and
grant the existing runtime role SELECT, INSERT and UPDATE on
`fathom_app.platform_model_usage`. Obtain written provider authorization
specifically for a public third-party application using a shared free allowance.
Do not assume personal free-tier terms permit this. Independently confirm a
dedicated provider account and API key has a provider-enforced hard zero-dollar
spending limit, verified free-text eligibility, and no automatic credit or paid
fallback. If such a guarantee cannot be obtained, leave the provider disabled.
The authorization environment variable is an operator attestation, not a grant
from the provider or a replacement for its enforceable billing controls.
Use separate, dedicated keys in Render backend environment variables, never
Vercel frontend variables or a personal key from Neon.

- Global: `FATHOM_PLATFORM_MODELS=on` (omitted/off disables all shared models).
- Kitani: `FATHOM_PLATFORM_KITANI_API_KEY` and
  `FATHOM_PLATFORM_KITANI_AUTHORIZATION=approved-zero-spend`.
- Malibu: `FATHOM_PLATFORM_MALIBU_API_KEY` and
  `FATHOM_PLATFORM_MALIBU_AUTHORIZATION=approved-zero-spend`.

[Kitani Free tier](https://kitani.ai/docs/free-tier) documents 200 requests per
UTC day/account and 20 per minute. Kitani's shared route is restricted to the
three agreed Qwen IDs while listed in its live public catalog; its regular IDs
do not themselves prove price or key eligibility, so verified zero-spend
provider controls are mandatory. Requests also set a zero output-price ceiling.
[Malibu Daily FREE Models](https://malibu.tech/docs/getting-started/daily-free-models)
documents 25 requests/day for verified Test Drive accounts and no paid fallback
on strict `-free` routes. Malibu requires the exact `glm-5.3-flash-free` route
and authenticated `free_access` metadata indicating Test Drive/verified account;
missing metadata hides the alias. The paid-alternative route is never called.
A catalog's eligibility indication is not proof that quota remains.

Fathom reserves each upstream attempt under one atomic, durable provider counter
before any inference. Kitani: 190/day and 10 per fixed minute shared, 5/day per
signed-in Fathom account. Malibu: 20/day and 2/minute shared, 2/day/account.
Daily limits reset at midnight UTC. A failed or cancelled attempt consumes its
reservation conservatively; no automatic retry, quota bypass, or key rotation.
Provider limits still apply independently. Limits intentionally leave headroom.
The database stores only bounded per-provider counters and daily account counts,
no keys/prompts. Removing the global/per-provider flags immediately hides the
group on next catalog load and rejects future requests; existing chats and
personal connections remain. Do not enable publicly until provider permission,
billing control verification, migration, and explicit production smoke-test
approval are obtained.

The provider permission request can be adapted for each vendor (do not send
without operator approval):

> We operate Fathom (https://fathom-core.vercel.app), a public AI chat app.
> We would like to offer signed-in users a limited, no-charge text chat preview
> using one dedicated Fathom API account and server-side key for your provider.
> Users would not receive the key, create additional provider accounts, or
> bypass your policies. Only the documented free model IDs would be used,
> with per-user and account-wide limits below your published quota and no
> retries on denial or paid fallback. Does your free-tier agreement explicitly
> permit this shared third-party usage? Please confirm the approved models,
> required account/key settings and any additional restrictions, including
> whether you can enforce a hard zero-dollar spend cap for the dedicated key
> without removing free eligibility. We will leave the integration disabled
> until we receive written permission and verify the billing controls.

The selector states both per-Fathom-account daily limit and the total daily
shared pool, not a guaranteed per-user allocation. If the shared pool fills,
no extra provider request is sent even if a person's own counter has room.
The migration is additive and does not alter any existing table. If it has
not been applied or runtime grants are missing, the server returns a free
usage service unavailable error and sends no inference request.
