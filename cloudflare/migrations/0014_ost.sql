-- Playground Guerra de OSTs (Worker 1.5.33): full-auto YouTube OST battles.
-- playground_ost stores each 16/32-song knockout tournament as a JSON snapshot
-- (games, songs, picks), synced across devices like versus brackets.
CREATE TABLE IF NOT EXISTS playground_ost (
  steamid TEXT NOT NULL,
  uid TEXT NOT NULL,
  size INTEGER NOT NULL DEFAULT 16,
  data TEXT NOT NULL DEFAULT '{}',
  champion TEXT,
  completed INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (steamid, uid)
);
CREATE INDEX IF NOT EXISTS idx_playground_ost_user ON playground_ost(steamid, updated_at DESC);

-- Shared cache of YouTube search candidates per game (game_key -> JSON list of songs).
CREATE TABLE IF NOT EXISTS ost_song_cache (
  game_key TEXT PRIMARY KEY,
  data TEXT NOT NULL DEFAULT '[]',
  fetched_at INTEGER NOT NULL DEFAULT 0
);
