-- Editable profile biography + social links (Worker 1.5.55).
-- bio: short plain-text biography (<= 300 chars); links: JSON array of { label, url } (<= 6, http/https).
CREATE TABLE IF NOT EXISTS profile_about (
  steamid TEXT PRIMARY KEY,
  bio TEXT NOT NULL DEFAULT '',
  links TEXT NOT NULL DEFAULT '[]',
  updated_at INTEGER NOT NULL DEFAULT 0
);
