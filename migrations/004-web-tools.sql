-- One atomic usage counter per account, shared across Render instances.
CREATE TABLE IF NOT EXISTS fathom_app.web_usage (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  window_start timestamptz NOT NULL,
  turns integer NOT NULL CHECK (turns BETWEEN 1 AND 20)
);
REVOKE ALL ON fathom_app.web_usage FROM PUBLIC;
