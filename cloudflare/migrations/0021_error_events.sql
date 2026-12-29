-- Operational error telemetry (web 0.4.32 / cloud 1.5.46): client and server failures for alerting.
-- Stores minimal technical data (message, stack, route, version, UA, optional SteamID); 30-day retention.
CREATE TABLE IF NOT EXISTS error_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,
  kind TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  message TEXT NOT NULL,
  stack TEXT,
  route TEXT,
  status INTEGER,
  app_version TEXT,
  user_agent TEXT,
  steamid TEXT,
  created_at INTEGER NOT NULL,
  created_day TEXT NOT NULL,
  alerted_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_error_events_created ON error_events(created_at);
CREATE INDEX IF NOT EXISTS idx_error_events_fp ON error_events(fingerprint, alerted_at);
