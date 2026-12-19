-- The help center's articles, and the trigger that tells AI App Server
-- which row changed. PostgreSQL runs this when its container first starts.
CREATE TABLE articles (
  id         int PRIMARY KEY,
  title      text NOT NULL,
  body       text NOT NULL,
  published  bool NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO articles (id, title, body) VALUES
  (1, 'Returns', 'You can return an item within 30 days of delivery. Use the label in the box.'),
  (2, 'Shipping', 'Orders ship within two working days. Express delivery arrives the next day.'),
  (3, 'Warranty', 'Every device has a two-year warranty. Keep your receipt.');

-- Sends the changed row's id on the channel the app listens on
-- (changes: { listen: kb_changed } in ai-app.yaml).
CREATE FUNCTION kb_notify() RETURNS trigger AS $$
BEGIN
  PERFORM pg_notify('kb_changed', COALESCE(NEW.id, OLD.id)::text);
  RETURN NULL;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER kb_changed AFTER INSERT OR UPDATE OR DELETE ON articles
  FOR EACH ROW EXECUTE FUNCTION kb_notify();
