-- Aggregate counters only. No prompts, response content, tokens themselves,
-- secrets, model IDs, individual conversation IDs or request receipts.
CREATE TABLE IF NOT EXISTS fathom_app.provider_usage (
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  key_usage_id uuid NOT NULL,
  chat_requests bigint NOT NULL DEFAULT 0 CHECK (chat_requests >= 0),
  image_requests bigint NOT NULL DEFAULT 0 CHECK (image_requests >= 0),
  speech_requests bigint NOT NULL DEFAULT 0 CHECK (speech_requests >= 0),
  token_reports bigint NOT NULL DEFAULT 0 CHECK (token_reports >= 0),
  reported_tokens bigint NOT NULL DEFAULT 0 CHECK (reported_tokens >= 0),
  PRIMARY KEY (user_id, key_usage_id)
);
REVOKE ALL ON fathom_app.provider_usage FROM PUBLIC;
