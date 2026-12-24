-- Worker 1.5.24 (#3, #30): indexes used by scheduled retention purges and challenge duplicate checks.
CREATE INDEX IF NOT EXISTS idx_igdb_cache_expires ON igdb_cache(expires_at);
CREATE INDEX IF NOT EXISTS idx_collection_deleted_updated ON collection_entries(deleted, updated_at);
CREATE INDEX IF NOT EXISTS idx_goals_deleted_updated ON goals(deleted, updated_at);
CREATE INDEX IF NOT EXISTS idx_presence_updated ON presence(updated_at);
CREATE INDEX IF NOT EXISTS idx_recent_sessions_updated ON recent_sessions(updated_at);
CREATE INDEX IF NOT EXISTS idx_challenges_dup ON challenges(from_steamid, to_steamid, appid, status);
