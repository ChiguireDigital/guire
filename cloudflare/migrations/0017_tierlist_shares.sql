-- Playground Tier List sharing (Worker 1.5.38): one unlisted share code per tier list.
-- The row stores a canonical snapshot of the tier list (data: { name, tiers, games, placements, order })
-- refreshed whenever the owner saves the list; deleting the list revokes its code.
CREATE TABLE IF NOT EXISTS playground_tierlist_shares (
  code TEXT PRIMARY KEY,
  steamid TEXT NOT NULL,
  uid TEXT NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_playground_tierlist_shares_owner ON playground_tierlist_shares(steamid, uid);
