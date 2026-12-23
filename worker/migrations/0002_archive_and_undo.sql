-- Adds archive and undo-able delete. Run once on databases made before 2026-12-11.
ALTER TABLE links ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;
ALTER TABLE links ADD COLUMN deleted_at INTEGER;
