-- Adds link history. Run once on databases made before 2026-12-11.
CREATE TABLE IF NOT EXISTS link_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  link_id TEXT NOT NULL REFERENCES links(id),
  url TEXT NOT NULL,
  set_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS link_history_link ON link_history (link_id, set_at);
-- start each existing link's history with its current page
INSERT INTO link_history (link_id, url, set_at)
  SELECT id, url, created_at FROM links WHERE id NOT IN (SELECT link_id FROM link_history);
