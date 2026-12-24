-- Worker 1.5.24 (#2): per-account daily sync quota (UTC day): requests and rows written.
CREATE TABLE IF NOT EXISTS sync_quota (
  steamid TEXT NOT NULL,
  day TEXT NOT NULL,
  requests INTEGER NOT NULL DEFAULT 0,
  rows_written INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (steamid, day)
);
CREATE INDEX IF NOT EXISTS idx_sync_quota_day ON sync_quota(day);
