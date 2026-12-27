-- Playground (Worker 1.5.30): personal GOTY ballots, favorite game of each year,
-- knockout versus brackets and community suggestions for new retos.
CREATE TABLE IF NOT EXISTS playground_goty (
  steamid TEXT NOT NULL,
  year INTEGER NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (steamid, year)
);

CREATE TABLE IF NOT EXISTS playground_favorites (
  steamid TEXT NOT NULL,
  year INTEGER NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (steamid, year)
);

CREATE TABLE IF NOT EXISTS playground_versus (
  steamid TEXT NOT NULL,
  uid TEXT NOT NULL,
  size INTEGER NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  champion TEXT,
  completed INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (steamid, uid)
);
CREATE INDEX IF NOT EXISTS idx_playground_versus_user ON playground_versus(steamid, updated_at DESC);

CREATE TABLE IF NOT EXISTS playground_suggestions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  steamid TEXT NOT NULL,
  author_name TEXT,
  author_avatar TEXT,
  message TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_playground_suggestions_created ON playground_suggestions(created_at DESC, id DESC);
