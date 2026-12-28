-- Apply before deploying profile management. Avatar bytes are re-encoded to a
-- small WebP by the account API, and never sent to model providers.
CREATE TABLE IF NOT EXISTS fathom_app.account_profiles (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  image text NOT NULL CHECK (length(image) <= 131072 AND image ~ '^data:image/webp;base64,[A-Za-z0-9+/]+={0,2}$'),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS fathom_app.image_deletions (
  user_id uuid NOT NULL, chat_id uuid NOT NULL, id uuid NOT NULL,
  PRIMARY KEY(user_id,chat_id,id)
);
REVOKE ALL ON fathom_app.account_profiles, fathom_app.image_deletions FROM PUBLIC;

-- Auth deletes identity-owned rows via cascading foreign keys. Queue storage
-- cleanup transactionally, even if the identity service has no app-table rights.
-- Queue tables intentionally lack auth FKs so cleanup survives account deletion.
CREATE OR REPLACE FUNCTION fathom_app.queue_image_delete() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  INSERT INTO fathom_app.image_deletions(user_id,chat_id,id)
    VALUES(OLD.user_id,OLD.chat_id,OLD.id) ON CONFLICT DO NOTHING;
  RETURN OLD;
END $$;
REVOKE EXECUTE ON FUNCTION fathom_app.queue_image_delete() FROM PUBLIC;
CREATE OR REPLACE TRIGGER queue_image_delete AFTER DELETE ON fathom_app.images
FOR EACH ROW EXECUTE FUNCTION fathom_app.queue_image_delete();

-- These existing trigger bodies are account-bound and fully qualified. Allow
-- them to operate during an identity-service cascade without exposing app rows.
ALTER FUNCTION fathom_app.queue_document_delete() SECURITY DEFINER;
ALTER FUNCTION fathom_app.queue_document_delete() SET search_path=pg_catalog;
ALTER FUNCTION fathom_app.detach_project() SECURITY DEFINER;
ALTER FUNCTION fathom_app.detach_project() SET search_path=pg_catalog;
REVOKE EXECUTE ON FUNCTION fathom_app.queue_document_delete() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION fathom_app.detach_project() FROM PUBLIC;

-- Runtime grants (deployment operator, actual role names):
-- GRANT SELECT, INSERT, UPDATE, DELETE ON fathom_app.account_profiles TO fathom_runtime;
-- GRANT SELECT, INSERT, DELETE ON fathom_app.image_deletions TO fathom_runtime;

-- A signed JWT can survive identity deletion until expiry. Restrict lookup to
-- a single UUID, expose no auth row data, and reject deleted identities on API access.
CREATE OR REPLACE FUNCTION fathom_app.account_exists(target uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog
AS $$ SELECT EXISTS(SELECT FROM neon_auth."user" WHERE id=target) $$;
REVOKE EXECUTE ON FUNCTION fathom_app.account_exists(uuid) FROM PUBLIC;
-- GRANT EXECUTE ON FUNCTION fathom_app.account_exists(uuid) TO fathom_runtime;
