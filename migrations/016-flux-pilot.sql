-- Account-wide private pilot quota. Reservations count even on provider error.
CREATE TABLE IF NOT EXISTS fathom_app.flux_pilot_daily (
  day date PRIMARY KEY,
  reserved integer NOT NULL CHECK (reserved BETWEEN 1 AND 10)
);
REVOKE ALL ON fathom_app.flux_pilot_daily FROM PUBLIC;
-- Grant SELECT, INSERT, UPDATE (no DELETE) to the deployed runtime role.
