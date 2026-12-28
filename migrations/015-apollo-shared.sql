-- No personal keys, user records, prompts or responses are stored here.
CREATE TABLE IF NOT EXISTS fathom_app.apollo_monthly_usage (
  month date PRIMARY KEY,
  requests integer NOT NULL CHECK (requests > 0)
);
REVOKE ALL ON fathom_app.apollo_monthly_usage FROM PUBLIC;
