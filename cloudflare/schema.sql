-- Güire Cloud · D1 schema (guire-sync database)
CREATE TABLE IF NOT EXISTS users (
  steamid TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);

-- Only the SHA-256 of the sync token is stored (never the token in plaintext)
CREATE TABLE IF NOT EXISTS tokens (
  token TEXT PRIMARY KEY,
  steamid TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tokens_steamid ON tokens(steamid);

-- Last known total minutes per game for the account (canonical across devices)
CREATE TABLE IF NOT EXISTS playtime_state (
  steamid TEXT NOT NULL,
  appid INTEGER NOT NULL,
  playtime INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (steamid, appid)
);

-- Minutes played per day and game (aggregated; one row per steamid/appid/date)
CREATE TABLE IF NOT EXISTS play_events (
  steamid TEXT NOT NULL,
  appid INTEGER NOT NULL,
  date TEXT NOT NULL,
  minutes_delta INTEGER NOT NULL,
  PRIMARY KEY (steamid, appid, date)
);
CREATE INDEX IF NOT EXISTS idx_events_steamid_date ON play_events(steamid, date);

CREATE TABLE IF NOT EXISTS meta (
  k TEXT PRIMARY KEY,
  v TEXT
);

-- Daily Worker requests (free plan meter; UTC day)
CREATE TABLE IF NOT EXISTS usage_daily (
  day TEXT PRIMARY KEY,
  requests INTEGER NOT NULL DEFAULT 0
);

-- Public configuration (for example k='donations' with JSON of support methods)
CREATE TABLE IF NOT EXISTS config (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL
);

-- Problem reports sent from the app (text + optional screenshot)
CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at INTEGER NOT NULL,
  app_version TEXT,
  steamid TEXT,
  page TEXT,
  message TEXT NOT NULL,
  screenshot_mime TEXT,
  screenshot_b64 TEXT,
  status TEXT NOT NULL DEFAULT 'new',
  resolved_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_feedback_created_at ON feedback(created_at);
