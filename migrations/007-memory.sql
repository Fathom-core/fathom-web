-- One bounded list per account. Revision changes atomically with the list and recall setting.
CREATE TABLE IF NOT EXISTS fathom_app.account_memory (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  revision uuid NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  entries jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(entries) = 'array' AND jsonb_array_length(entries) <= 100)
);
REVOKE ALL ON fathom_app.account_memory FROM PUBLIC;
