-- Worker 1.5.24 (#28): progressive admin login lockout per IP (no passwords stored).
CREATE TABLE IF NOT EXISTS admin_login_locks (
  key TEXT PRIMARY KEY,
  failures INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
