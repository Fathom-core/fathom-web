# Apollo 1.0 — shared-model pilot
The signed-in general-key catalog is separate from personal BYOK. It presents
Apollo 1.0 as a compact text-only model; image upload and generation remain
unsupported and the server enforces that distinction.

Disabled by default. Before activation:
- Apply migration 015 and grant SELECT, INSERT, UPDATE on
  fathom_app.apollo_monthly_usage to the runtime DB role.
- Confirm Modal's $0 overage spend limit and one GPU container maximum.
- Provision a separate proxy credential for this integration, and store only
  in Render's secret environment. Do not reuse or export a user's BYOK token.
- Configure a server-owned, restricted OpenAI key as APOLLO_MODERATION_KEY.
  The free moderation endpoint independently checks bounded user context and
  generated text before delivery. Disclose this additional processor to users
  before activation; do not send account IDs, images, or credentials. Fail
  closed if the moderation service cannot return a valid decision.
- Set APOLLO_MONTHLY_REQUEST_LIMIT to a deliberately bounded global allowance.
- Complete staging review, including independent public-use content safety
  checks, authentication, opt-out, quota, interruption, output handling, and
  a live model smoke. The public protocol is separate and does not promise
  unrestricted responses or override appropriate safeguards.
- Only then set APOLLO_ENABLED=true. Disable it immediately to remove the
  catalog entry and halt new shared requests. No paid or BYOK fallback.

The global count is atomic and durable across restarts; every reservation
(including failed/aborted upstream requests) counts. The single-process lease
limits concurrent inference; this deployment assumes one Render instance.
No user prompts or credentials are stored in the quota table. Quota is a
request cap, not a dollar-price estimate; Modal must enforce the spend cap.
