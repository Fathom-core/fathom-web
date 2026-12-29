-- Widen only existing CHECK constraints, preserving counters and permissions.
-- The server independently retains the lower public release ceiling for Vision.
ALTER TABLE fathom_app.flux_pilot_daily DROP CONSTRAINT IF EXISTS flux_pilot_daily_reserved_check,
  ADD CONSTRAINT flux_pilot_daily_reserved_check CHECK (reserved BETWEEN 1 AND 173);
ALTER TABLE fathom_app.aries_pilot_daily DROP CONSTRAINT IF EXISTS aries_pilot_daily_reserved_bytes_check,
  ADD CONSTRAINT aries_pilot_daily_reserved_bytes_check CHECK (reserved_bytes BETWEEN 1 AND 3666);
