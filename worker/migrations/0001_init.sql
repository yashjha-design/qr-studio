-- First setup. Safe to run on a database made with schema.sql (everything is IF NOT EXISTS).
CREATE TABLE IF NOT EXISTS links (
  id TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  name TEXT,
  created_at INTEGER NOT NULL,
  archived INTEGER NOT NULL DEFAULT 0,
  deleted_at INTEGER
);

CREATE TABLE IF NOT EXISTS scans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  link_id TEXT NOT NULL REFERENCES links(id),
  at INTEGER NOT NULL,
  country TEXT,
  device TEXT
);

CREATE TABLE IF NOT EXISTS link_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  link_id TEXT NOT NULL REFERENCES links(id),
  url TEXT NOT NULL,
  set_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS link_history_link ON link_history (link_id, set_at);
CREATE INDEX IF NOT EXISTS scans_link_at ON scans (link_id, at);
