ALTER TABLE tokens ADD COLUMN app_version TEXT;
ALTER TABLE tokens ADD COLUMN platform TEXT;
ALTER TABLE tokens ADD COLUMN last_seen_at INTEGER;
ALTER TABLE web_sessions ADD COLUMN platform TEXT;
ALTER TABLE web_sessions ADD COLUMN user_agent TEXT;
ALTER TABLE web_sessions ADD COLUMN app_version TEXT;
ALTER TABLE web_sessions ADD COLUMN last_seen_at INTEGER;
