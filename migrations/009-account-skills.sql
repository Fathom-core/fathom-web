-- A bounded private list with optimistic concurrency, following account_memory.
-- Grant only SELECT, INSERT and UPDATE to the application runtime role.
CREATE TABLE IF NOT EXISTS fathom_app.account_skills (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  revision uuid NOT NULL,
  entries jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(entries) = 'array' AND jsonb_array_length(entries) <= 30
      AND octet_length(entries::text) <= 400000)
);
REVOKE ALL ON fathom_app.account_skills FROM PUBLIC;
