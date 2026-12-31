-- Issue #76: retention index for the OST song cache purged by the daily cron.
CREATE INDEX IF NOT EXISTS idx_ost_song_cache_fetched ON ost_song_cache(fetched_at);
