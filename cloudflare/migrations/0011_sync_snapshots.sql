-- Güire Cloud 1.5.29: desktop → cloud snapshots for 1:1 web parity.
-- The desktop app (canonical sync engine) uploads its library metadata (genres, flags, art,
-- prices, review summaries) and per-game achievement state (totals, unlocked achievements and the
-- suggested next achievement). The web app reads them so Inicio, Mis juegos, Logros and Perfil
-- match the desktop exactly.
CREATE TABLE IF NOT EXISTS library_snapshots (
  steamid TEXT PRIMARY KEY,
  hash TEXT NOT NULL,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS achievement_state (
  steamid TEXT NOT NULL,
  appid INTEGER NOT NULL,
  hash TEXT NOT NULL,
  total INTEGER NOT NULL DEFAULT 0,
  earned INTEGER NOT NULL DEFAULT 0,
  last_unlock INTEGER,
  next_json TEXT,
  unlocks_json TEXT NOT NULL DEFAULT '[]',
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (steamid, appid)
);
