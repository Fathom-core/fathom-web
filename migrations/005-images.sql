CREATE TABLE IF NOT EXISTS fathom_app.images (
  user_id uuid NOT NULL,
  chat_id uuid NOT NULL,
  id uuid NOT NULL,
  model_ref text NOT NULL,
  mime text NOT NULL CHECK (mime IN ('image/png','image/jpeg','image/webp')),
  bytes integer NOT NULL CHECK (bytes BETWEEN 1 AND 16777216),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, chat_id, id),
  FOREIGN KEY (user_id, chat_id) REFERENCES fathom_app.conversations(user_id,id) ON DELETE CASCADE
);
REVOKE ALL ON fathom_app.images FROM PUBLIC;
