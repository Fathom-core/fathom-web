-- Shared provider quotas are per platform provider account, not per key/model.
-- Hooks are disabled until separately authorized; this table stores no secrets.
CREATE TABLE IF NOT EXISTS fathom_app.platform_model_usage (
  provider text PRIMARY KEY CHECK (provider IN ('kitani','malibu')),
  day_key date NOT NULL,
  day_count integer NOT NULL CHECK (day_count BETWEEN 1 AND 200),
  minute_key timestamptz NOT NULL,
  minute_count integer NOT NULL CHECK (minute_count BETWEEN 1 AND 20),
  users jsonb NOT NULL CHECK (jsonb_typeof(users)='object')
);
REVOKE ALL ON fathom_app.platform_model_usage FROM PUBLIC;
