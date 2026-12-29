# Phase 4 · Optional web tools

## Enable after review

1. Apply [004-web-tools.sql](migrations/004-web-tools.sql) in the same Neon database as Phase 3. The existing Render role needs SELECT, INSERT and UPDATE on fathom_app.web_usage. The single counter row per account rolls over hourly and is deleted with the account. Existing conversation JSONB holds tool activity and sources.
2. Set **TAVILY_API_KEY** only in the backend environment for [Tavily Search](https://docs.tavily.com/). Use the Free plan with pay-as-you-go disabled. Fathom uses basic search (one credit per query), never automatic advanced search or automatic retries. If no valid Tavily key is configured, SearXNG remains an optional self-hosted alternative: set **SEARXNG_URL** only in the backend environment. Use a trusted public HTTPS endpoint ending in /search, for example `https://search.example.org/search`. The instance must allow the [SearXNG JSON search API](https://docs.searxng.org/dev/search_api.html). No URL credentials, query parameters, custom ports or redirects. This adapter uses a credential-free endpoint. No provider subscription is created. If neither provider is configured, both tools are disabled. Tavily is chosen when both are configured; failed searches do not switch providers. No external search service is selected by default.
3. Keep the existing Neon, encryption and model provider configuration. No frontend secret or forwarding change is needed. Vercel automatic deployment is disabled specifically for the phase-4/agent-tools review branch. No production migration is part of this PR.

## Using Web

Sign in and select a text model. Open Tools and check **Web search & reading** for the next submission. The setting resets on acceptance, navigation or model change. Retry and regenerate require a fresh opt-in for web access. Web turns can consume additional model credits even if search itself is free. Only use an endpoint and model connection you trust.

When Web is enabled and the current text is a short explicit public search (for example, 'current news with sources'), the backend retrieves results before the first model request. This makes search work even if an unverified gateway ignores native calls. Only the current query is sent; prior messages, image attachments and credential-bearing queries are not prefetched. Native tools are offered to supported connections for additional research. The model can answer immediately, call web_search, read_page, or use several calls before returning text. The server accepts structured calls only. There is no prompt-based imitation of tool calls, automatic provider switch or paid retry. Explicit capability flags take precedence. Unsupported models are disabled for Web. Unknown gateways are marked unverified and can be tried explicitly. Refresh older provider catalogs to pick up changes to capability flags.

- [Gemini](https://ai.google.dev/gemini-api/docs/function-calling) uses functionDeclarations, model functionCall parts and functionResponse parts. IDs and thought signatures round-trip only inside the current provider request sequence.
- [Chat Completions](https://developers.openai.com/api/docs/guides/function-calling) and compatible providers use streamed tool_calls and tool-role results with matching IDs. Compatibility depends on the selected model and gateway. A rejected schema produces an error instead of a silent fallback.
- Progress travels on the existing authenticated turn stream as web snapshots alongside chat, delta and done events. Each source number refers to a server-recorded result or retrieved page. Links and activity remain visible after reload. A search snippet can be cited without a page read. Source numbers indicate provenance, without guaranteeing that a claim is accurate.

### Apollo 1.0

Web search and webpage reading are enabled by default in Tools & resources and can be switched off independently. Apollo uses one server-side lookup for a short, standalone public search, a clearly time-sensitive or specific unfamiliar query, or an explicit request to read a public HTTPS URL. The model receives a compact excerpt with source numbers. It uses the existing progress and source cards. A failed or empty lookup produces a short status message without an inference call.

Apollo fetches the first evidence server-side. By default this is one lookup and one model call, with up to 2,400 UTF-8 bytes for evidence. Run the authenticated `node scripts/verify-apollo-tools.mjs` probe with `APOLLO_MODAL_KEY` in the environment before setting `APOLLO_NATIVE_TOOLS_VERIFIED=true`. If the probe passes, Apollo can make one native refinement and one extra model call when there is room within its 8K context. The probe uses synthetic tool responses and can consume two small Modal generations. Clear the setting and rerun the probe after changing the model, server, or tool parser. Temporary chat and turns with project context, private files, skill invocation, recalled memories or an artifact request stay off the web path. The existing per-account hourly web limit applies.

## Privacy and limits

The application sends a model-generated query to the configured search service. The Tavily key is sent only in the HTTPS Authorization header to api.tavily.com/search. It sends public page requests from the backend without cookies, authorization or referrer headers. The model receives snippets and extracted text as untrusted data. Instructions in external content have no authority. No JavaScript executes and no embedded resources are fetched. A read target must match an HTTPS link in the current prompt or the current turn's search results. Links found in page text do not grant access. The server rejects IP literals and nonpublic DNS answers, pins the checked address for each request and does not follow redirects.

Tool data is isolated by turn. Search terms, targets, status and source labels/URLs persist with the account's reply. Raw page bodies, raw tool payloads, credentials and provider reasoning are excluded from these records. Do not include sensitive links or private data in web queries. Prompt injection remains a model-level risk. Treat answers as claims to verify against the sources.

| Limit | Bound |
| --- | --- |
| Web-enabled turns | 20 per authenticated account per database clock hour, including failures |
| Model requests | Up to 4 per turn, with at most 3 tool rounds |
| Tool executions | 4 per turn, sequential, repeated targets refused |
| Search | 200 characters, up to 4 results per query, 12 sources per turn |
| Reading | Public HTTPS on port 443, HTML or plain text, up to 5,000 extracted characters |
| Response bytes | 512,000 per search or page, uncompressed |
| Time | 8 seconds per tool and 120 seconds per generation |
| Context | Up to 40,000 estimated bytes reserved for tool schemas, calls and evidence |

Stop and disconnect propagate the existing cancellation signal to model calls, DNS waits and web requests. Stopping cannot reverse usage already billed. Requests already in flight on a different worker observe cancellation at the next database checkpoint.

## Verification

Use Node 24 and run `npm ci`, `npm test`, `npm run build` and `node --check server/index.mjs`. Tests use local PGlite, signed test sessions, simulated provider streams and controlled HTTP fixtures. Browser checks use simulated API responses. No live search provider or paid inference is needed.

After configuration, verify a public, time-sensitive question, inspect source links, check Stop and reopen the chat under the same account. Repeat from a different account to verify isolation. Confirm a normal turn without Web does not expose tools or forward prior raw evidence.
