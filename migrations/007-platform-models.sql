-- Shared provider quotas are global per platform provider account, not per
-- individual Fathom user, key or model. No credentials or user data stored.
CREATE TABLE IF NOT EXISTS fathom_app.platform_model_usage (
  provider text PRIMARY KEY CHECK (provider IN ('kitani','malibu')),
  day_key date NOT NULL,
  day_count integer NOT NULL CHECK (day_count BETWEEN 1 AND 200),
  minute_key timestamptz NOT NULL,
  minute_count integer NOT NULL CHECK (minute_count BETWEEN 1 AND 20)
);
REVOKE ALL ON fathom_app.platform_model_usage FROM PUBLIC;
