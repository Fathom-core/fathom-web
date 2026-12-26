-- One versioned snapshot per account. Connections and model preferences change atomically.
CREATE TABLE IF NOT EXISTS fathom_app.provider_accounts (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  revision uuid NOT NULL,
  registry jsonb NOT NULL CHECK (jsonb_typeof(registry) = 'object'),
  updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON fathom_app.provider_accounts FROM PUBLIC;
