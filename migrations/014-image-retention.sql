-- A clear, branch edit or interrupted finalization can remove the last
-- reference without deleting the conversation. Run in the same transaction
-- as that change. Migration 010 queues each removed key for private cleanup.
CREATE OR REPLACE FUNCTION fathom_app.prune_chat_images() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  DELETE FROM fathom_app.images i
   WHERE i.user_id=NEW.user_id AND i.chat_id=NEW.id
     AND i.id IS DISTINCT FROM NEW.active_request
     AND NOT EXISTS (
       SELECT FROM jsonb_array_elements(NEW.document->'messages') m
       WHERE m->>'imageId'=i.id::text
     );
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION fathom_app.prune_chat_images() FROM PUBLIC;
CREATE OR REPLACE TRIGGER prune_chat_images
AFTER UPDATE OF revision,active_request ON fathom_app.conversations
FOR EACH ROW EXECUTE FUNCTION fathom_app.prune_chat_images();
