-- The account in the composite key is the sole member and owner.
CREATE TABLE IF NOT EXISTS fathom_app.projects (
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  revision uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  description text NOT NULL DEFAULT '' CHECK (length(description)<=500),
  instructions text NOT NULL DEFAULT '' CHECK (length(instructions)<=4000),
  memory boolean NOT NULL DEFAULT false,
  archived boolean NOT NULL DEFAULT false,
  pinned boolean NOT NULL DEFAULT false,
  PRIMARY KEY(user_id,id)
);
REVOKE ALL ON fathom_app.projects FROM PUBLIC;
ALTER TABLE fathom_app.documents ADD COLUMN IF NOT EXISTS project_id uuid
  CHECK (project_id IS NULL OR chat_id IS NULL);
ALTER TABLE fathom_app.conversations ADD COLUMN IF NOT EXISTS project_id uuid;
CREATE INDEX IF NOT EXISTS documents_project ON fathom_app.documents(user_id,project_id);
CREATE INDEX IF NOT EXISTS chats_project ON fathom_app.conversations(user_id,project_id);
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conname='document_project_owner' AND conrelid='fathom_app.documents'::regclass) THEN
    ALTER TABLE fathom_app.documents ADD CONSTRAINT document_project_owner
      FOREIGN KEY(user_id,project_id) REFERENCES fathom_app.projects(user_id,id) ON DELETE CASCADE;
    ALTER TABLE fathom_app.conversations ADD CONSTRAINT chat_project_owner
      FOREIGN KEY(user_id,project_id) REFERENCES fathom_app.projects(user_id,id);
  END IF;
END $$;

-- Rotate both revision copies so a stale device cannot undo the unlink.
CREATE OR REPLACE FUNCTION fathom_app.detach_project() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT FROM fathom_app.conversations WHERE user_id=OLD.user_id AND project_id=OLD.id AND active_request IS NOT NULL)
    THEN RAISE EXCEPTION 'Project busy' USING ERRCODE='P9001'; END IF;
  WITH changed AS (SELECT id,gen_random_uuid() AS rev FROM fathom_app.conversations
    WHERE user_id=OLD.user_id AND project_id=OLD.id)
  UPDATE fathom_app.conversations c SET project_id=NULL, revision=changed.rev,
    document=jsonb_set(c.document-'projectId','{revision}',to_jsonb(changed.rev))
    FROM changed WHERE c.user_id=OLD.user_id AND c.id=changed.id AND c.project_id=OLD.id AND c.active_request IS NULL;
  RETURN OLD;
END $$;
CREATE OR REPLACE TRIGGER detach_project BEFORE DELETE ON fathom_app.projects
FOR EACH ROW EXECUTE FUNCTION fathom_app.detach_project();
