-- Apply after 001 and 002. The runtime role needs SELECT/INSERT/UPDATE/DELETE
-- on conversations and SELECT/INSERT on generation_receipts.
CREATE TABLE IF NOT EXISTS fathom_app.conversations (
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  id uuid NOT NULL,
  revision uuid NOT NULL,
  document jsonb NOT NULL CHECK (jsonb_typeof(document) = 'object'),
  active_request uuid,
  lease_until timestamptz,
  PRIMARY KEY (user_id, id),
  CHECK ((active_request IS NULL) = (lease_until IS NULL))
);
-- Keep only an opaque replay guard after deleting a chat. No content or keys.
CREATE TABLE IF NOT EXISTS fathom_app.generation_receipts (
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  PRIMARY KEY (user_id, request_id)
);
REVOKE ALL ON fathom_app.conversations, fathom_app.generation_receipts FROM PUBLIC;
