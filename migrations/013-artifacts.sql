CREATE TABLE IF NOT EXISTS fathom_app.artifacts (
  user_id uuid NOT NULL, id uuid NOT NULL, chat_id uuid NOT NULL, project_id uuid,
  title text NOT NULL CHECK(length(title) BETWEEN 1 AND 120),
  snippet text NOT NULL, format text NOT NULL, version integer NOT NULL CHECK(version BETWEEN 1 AND 100),
  pinned boolean NOT NULL DEFAULT false, updated timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id,id),
  FOREIGN KEY(user_id,chat_id) REFERENCES fathom_app.conversations(user_id,id) ON DELETE CASCADE,
  FOREIGN KEY(user_id,project_id) REFERENCES fathom_app.projects(user_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS artifacts_chat ON fathom_app.artifacts(user_id,chat_id);
CREATE TABLE IF NOT EXISTS fathom_app.artifact_versions (
  user_id uuid NOT NULL, artifact_id uuid NOT NULL, version integer NOT NULL,
  message_id uuid, source text, object_key text, created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id,artifact_id,version),
  FOREIGN KEY(user_id,artifact_id) REFERENCES fathom_app.artifacts(user_id,id) ON DELETE CASCADE,
  CHECK ((source IS NULL) <> (object_key IS NULL))
);
CREATE TABLE IF NOT EXISTS fathom_app.artifact_cleanup (
  object_key text PRIMARY KEY, due timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON fathom_app.artifacts,fathom_app.artifact_versions,fathom_app.artifact_cleanup FROM PUBLIC;
-- Account deletion cascades from Neon Auth, whose role cannot write app tables.
CREATE OR REPLACE FUNCTION fathom_app.queue_artifact_delete() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF OLD.object_key IS NOT NULL THEN
    INSERT INTO fathom_app.artifact_cleanup(object_key) VALUES(OLD.object_key) ON CONFLICT DO NOTHING;
  END IF;
  RETURN OLD;
END $$;
REVOKE EXECUTE ON FUNCTION fathom_app.queue_artifact_delete() FROM PUBLIC;
CREATE OR REPLACE TRIGGER queue_artifact_delete AFTER DELETE ON fathom_app.artifact_versions
FOR EACH ROW EXECUTE FUNCTION fathom_app.queue_artifact_delete();
