-- Playground "GOTYs" reto (Worker 1.5.37): separate yearly ballots for the release-year-filtered
-- GOTYs game (Personal GOTY stays open to any game the user played that year).
CREATE TABLE IF NOT EXISTS playground_gotys (
  steamid TEXT NOT NULL,
  year INTEGER NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (steamid, year)
);
