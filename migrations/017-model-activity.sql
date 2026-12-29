-- UTC aggregates only. No prompts, responses, key identifiers or per-turn records.
CREATE TABLE IF NOT EXISTS fathom_app.model_activity (
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  day date NOT NULL,
  source text NOT NULL CHECK (source IN ('personal','fathom')),
  provider text NOT NULL,
  model text NOT NULL,
  chats bigint NOT NULL DEFAULT 0,
  images bigint NOT NULL DEFAULT 0,
  input_tokens bigint,
  output_tokens bigint,
  input_reports bigint NOT NULL DEFAULT 0,
  output_reports bigint NOT NULL DEFAULT 0,
  PRIMARY KEY(user_id,day,source,provider,model)
);
REVOKE ALL ON fathom_app.model_activity FROM PUBLIC;
