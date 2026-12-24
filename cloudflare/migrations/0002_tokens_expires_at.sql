-- Worker 1.5.24 (#7): tokens.expires_at was added manually to production before migrations existed.
-- Fresh databases get it from schema.sql / 0001_initial + this migration. The local migrate.mjs
-- runner treats "duplicate column name" as already applied so production-like databases are safe.
ALTER TABLE tokens ADD COLUMN expires_at INTEGER;
