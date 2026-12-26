CREATE SCHEMA IF NOT EXISTS fathom_app;
CREATE TABLE IF NOT EXISTS fathom_app.user_preferences (
 user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
 preferences jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(preferences) = 'object'),
 updated_at timestamptz NOT NULL DEFAULT now()
);
