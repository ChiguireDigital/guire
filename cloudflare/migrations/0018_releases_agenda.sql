-- Lanzamientos "Mi agenda" shared across devices (Worker 1.5.44): one row per (steamid, game).
-- Live entries have added_at > 0 and removed_at = 0; removals keep a tombstone (removed_at > 0)
-- so another device with an older local copy cannot resurrect a deleted game. Last write wins
-- per game by updated_at.
CREATE TABLE IF NOT EXISTS releases_agenda (
  steamid TEXT NOT NULL,
  game_id TEXT NOT NULL,
  added_at INTEGER NOT NULL DEFAULT 0,
  removed_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (steamid, game_id)
);
CREATE INDEX IF NOT EXISTS idx_releases_agenda_user ON releases_agenda(steamid, updated_at);
