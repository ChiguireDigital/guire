-- Playground cross-device deletions (Worker 1.5.36): tombstones for cleared GOTY ballots, removed
-- favorites, and deleted tier lists / OST battles. A device that still has an older local copy pulls
-- these tombstones on its next Playground load and deletes it instead of re-uploading it.
CREATE TABLE IF NOT EXISTS playground_deletes (
  steamid TEXT NOT NULL,
  kind TEXT NOT NULL,
  ref TEXT NOT NULL,
  deleted_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (steamid, kind, ref)
);
CREATE INDEX IF NOT EXISTS idx_playground_deletes_user ON playground_deletes(steamid, deleted_at);
