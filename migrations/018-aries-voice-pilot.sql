-- Global UTC daily ceiling for the private Aries voice trial.
-- Reserve before provider calls, including errors and interrupted requests.
CREATE TABLE IF NOT EXISTS fathom_app.aries_pilot_daily (
  day date PRIMARY KEY,
  reserved_bytes integer NOT NULL CHECK (reserved_bytes BETWEEN 1 AND 1000)
);
REVOKE ALL ON fathom_app.aries_pilot_daily FROM PUBLIC;
-- Grant only SELECT, INSERT, UPDATE to the verified runtime role during migration.
