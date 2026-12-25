-- Güire Web v1 (Worker guire-web): browser sessions, OpenID states, Steam response cache and game art cache.
-- Additive only; existing desktop/tables are untouched.
CREATE TABLE IF NOT EXISTS web_sessions (
  token_hash TEXT PRIMARY KEY,
  steamid TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_web_sessions_steamid ON web_sessions(steamid);
CREATE INDEX IF NOT EXISTS idx_web_sessions_expires ON web_sessions(expires_at);

CREATE TABLE IF NOT EXISTS web_auth_states (
  state_hash TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS web_cache (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_web_cache_expires ON web_cache(expires_at);

CREATE TABLE IF NOT EXISTS web_art (
  appid INTEGER PRIMARY KEY,
  name TEXT,
  cover TEXT,
  card TEXT,
  hero TEXT,
  header TEXT,
  summary TEXT,
  review_label TEXT,
  review_pct INTEGER,
  review_count INTEGER,
  fetched_at INTEGER NOT NULL
);
