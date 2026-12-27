-- Playground Tier Lists (Worker 1.5.32): personal tier lists created in Playground,
-- stored as a JSON snapshot (name, tiers, games, placements), synced across devices.
CREATE TABLE IF NOT EXISTS playground_tierlists (
  steamid TEXT NOT NULL,
  uid TEXT NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (steamid, uid)
);
CREATE INDEX IF NOT EXISTS idx_playground_tierlists_user ON playground_tierlists(steamid, updated_at DESC);
