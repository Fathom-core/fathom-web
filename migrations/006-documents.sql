CREATE TABLE IF NOT EXISTS fathom_app.documents (
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  id uuid NOT NULL,
  chat_id uuid,
  name text NOT NULL,
  bytes integer NOT NULL CHECK (bytes BETWEEN 1 AND 4194304),
  chunks jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id,id),
  FOREIGN KEY(user_id,chat_id) REFERENCES fathom_app.conversations(user_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS documents_chat ON fathom_app.documents(user_id,chat_id);
CREATE TABLE IF NOT EXISTS fathom_app.document_deletions (
  user_id uuid NOT NULL, id uuid NOT NULL, PRIMARY KEY(user_id,id)
);
REVOKE ALL ON fathom_app.documents, fathom_app.document_deletions FROM PUBLIC;

CREATE OR REPLACE FUNCTION fathom_app.queue_document_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO fathom_app.document_deletions VALUES (OLD.user_id,OLD.id) ON CONFLICT DO NOTHING;
  RETURN OLD;
END $$;
CREATE OR REPLACE TRIGGER queue_document_delete AFTER DELETE ON fathom_app.documents
FOR EACH ROW EXECUTE FUNCTION fathom_app.queue_document_delete();

-- Claim staged uploads in the same transaction that reserves a generation.
CREATE OR REPLACE FUNCTION fathom_app.link_documents() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE ids uuid[];
BEGIN
  SELECT array_agg(DISTINCT (d->>'id')::uuid) INTO ids
  FROM jsonb_array_elements(NEW.document->'messages') m,
       jsonb_array_elements(m->'documents') d;
  IF ids IS NOT NULL THEN
    UPDATE fathom_app.documents SET chat_id=NEW.id
      WHERE user_id=NEW.user_id AND id=ANY(ids) AND chat_id IS NULL;
    IF (SELECT count(*) FROM fathom_app.documents WHERE user_id=NEW.user_id
        AND chat_id=NEW.id AND id=ANY(ids)) <> cardinality(ids) THEN
      RAISE EXCEPTION 'Attachment unavailable';
    END IF;
  END IF;
  DELETE FROM fathom_app.documents WHERE user_id=NEW.user_id AND chat_id=NEW.id
    AND (ids IS NULL OR NOT(id=ANY(ids)));
  RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER link_documents AFTER INSERT OR UPDATE OF revision ON fathom_app.conversations
FOR EACH ROW EXECUTE FUNCTION fathom_app.link_documents();
