-- Güire Cloud · D1 schema (guire-sync database)
CREATE TABLE IF NOT EXISTS users (
  steamid TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);

-- Only the SHA-256 of the sync token is stored (never the token in plaintext)
CREATE TABLE IF NOT EXISTS tokens (
  token TEXT PRIMARY KEY,
  steamid TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER,
  app_version TEXT,
  platform TEXT,
  last_seen_at INTEGER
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

-- Sampled daily usage for the Workers Paid 30-day summary (UTC day): requests, D1 rows read/written, observed DB size
CREATE TABLE IF NOT EXISTS usage_daily (
  day TEXT PRIMARY KEY,
  requests INTEGER NOT NULL DEFAULT 0,
  rows_read INTEGER NOT NULL DEFAULT 0,
  rows_written INTEGER NOT NULL DEFAULT 0,
  db_size INTEGER NOT NULL DEFAULT 0
);
-- Existing databases created before Worker 1.5.8 need a one-time ALTER TABLE for rows_read/rows_written/db_size (already applied to production guire-sync).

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

-- Social layer 1.3.0: friend reviews, challenges with screenshot replies, presence & friends' sessions
CREATE TABLE IF NOT EXISTS reviews (
  steamid TEXT NOT NULL,
  appid INTEGER NOT NULL,
  rating REAL NOT NULL,
  text TEXT NOT NULL DEFAULT '',
  author_name TEXT,
  author_avatar TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (steamid, appid)
);
CREATE INDEX IF NOT EXISTS idx_reviews_appid ON reviews(appid, updated_at);

CREATE TABLE IF NOT EXISTS challenges (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_steamid TEXT NOT NULL,
  to_steamid TEXT NOT NULL,
  appid INTEGER NOT NULL,
  game_name TEXT NOT NULL,
  game_cover TEXT,
  game_header TEXT,
  game_icon TEXT,
  target_type TEXT NOT NULL,
  target_apiname TEXT,
  target_name TEXT,
  target_icon TEXT,
  target_description TEXT,
  target_global_percent REAL,
  message TEXT NOT NULL DEFAULT '',
  from_name TEXT,
  from_avatar TEXT,
  to_name TEXT,
  to_avatar TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  created_at INTEGER NOT NULL,
  completed_at INTEGER,
  target_seen INTEGER NOT NULL DEFAULT 0,
  creator_seen_reply INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_challenges_to ON challenges(to_steamid, created_at);
CREATE INDEX IF NOT EXISTS idx_challenges_from ON challenges(from_steamid, created_at);

CREATE TABLE IF NOT EXISTS challenge_replies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  challenge_id INTEGER NOT NULL,
  from_steamid TEXT NOT NULL,
  from_name TEXT,
  from_avatar TEXT,
  message TEXT NOT NULL DEFAULT '',
  screenshot_mime TEXT,
  screenshot_b64 TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_challenge_replies_challenge ON challenge_replies(challenge_id, created_at);

CREATE TABLE IF NOT EXISTS presence (
  steamid TEXT PRIMARY KEY,
  active INTEGER NOT NULL DEFAULT 0,
  appid INTEGER,
  game_name TEXT,
  started_at INTEGER,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS social_sessions (
  steamid TEXT NOT NULL,
  appid INTEGER NOT NULL,
  started_at INTEGER NOT NULL,
  game_name TEXT,
  ended_at INTEGER NOT NULL,
  minutes INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (steamid, appid, started_at)
);
CREATE INDEX IF NOT EXISTS idx_social_sessions_ended ON social_sessions(ended_at);

-- Global catalog cache 1.4.0: IGDB search/popular results (TTL) so repeated queries do not spend Twitch rate limits
CREATE TABLE IF NOT EXISTS igdb_cache (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

-- External game reviews 1.4.1: social reviews for catalog games without a Steam appid (e.g. igdb:1020)
CREATE TABLE IF NOT EXISTS game_reviews (
  steamid TEXT NOT NULL,
  game_key TEXT NOT NULL,
  game_name TEXT,
  game_cover TEXT,
  game_header TEXT,
  platform TEXT,
  rating REAL NOT NULL,
  text TEXT NOT NULL DEFAULT '',
  author_name TEXT,
  author_avatar TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (steamid, game_key)
);
CREATE INDEX IF NOT EXISTS idx_game_reviews_key ON game_reviews(game_key, updated_at);
-- Existing databases created before Worker 1.5.10 need: ALTER TABLE game_reviews ADD COLUMN platform TEXT;

-- Social profiles & reviews feed (Worker 1.5.9): per-user saved cover framing + read indexes
CREATE INDEX IF NOT EXISTS idx_reviews_steamid_updated ON reviews(steamid, updated_at);
CREATE INDEX IF NOT EXISTS idx_reviews_updated ON reviews(updated_at);
CREATE INDEX IF NOT EXISTS idx_game_reviews_steamid_updated ON game_reviews(steamid, updated_at);
CREATE INDEX IF NOT EXISTS idx_game_reviews_updated ON game_reviews(updated_at);
CREATE TABLE IF NOT EXISTS profile_covers (
  steamid TEXT PRIMARY KEY,
  cover_url TEXT NOT NULL,
  zoom REAL NOT NULL DEFAULT 1,
  offset_x REAL NOT NULL DEFAULT 0,
  offset_y REAL NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
-- Top 5 favorite games (Worker 1.5.17): one JSON list + all-time favorite per profile, synced across devices.
CREATE TABLE IF NOT EXISTS profile_favorites (
  steamid TEXT PRIMARY KEY,
  data TEXT NOT NULL DEFAULT '[]',
  favorite_key TEXT,
  updated_at INTEGER NOT NULL DEFAULT 0
);

-- Editable profile biography + social links (Worker 1.5.55): short bio and up to 6 label/url links.
CREATE TABLE IF NOT EXISTS profile_about (
  steamid TEXT PRIMARY KEY,
  bio TEXT NOT NULL DEFAULT '',
  links TEXT NOT NULL DEFAULT '[]',
  updated_at INTEGER NOT NULL DEFAULT 0
);

-- Personal collection sync (Worker 1.5.11): personal library and external games across devices.
-- deleted = 1 rows are tombstones so deletions propagate without resurrecting stale entries.
-- hours_offset (Worker 1.5.23): extra hours added to current Steam playtime for owned Steam games
-- with custom hours (null = not custom or external entry with fixed hours).
CREATE TABLE IF NOT EXISTS collection_entries (
  steamid TEXT NOT NULL,
  source TEXT NOT NULL,
  source_id TEXT NOT NULL,
  external INTEGER NOT NULL DEFAULT 1,
  steam_appid INTEGER,
  igdb_id INTEGER,
  name TEXT NOT NULL DEFAULT '',
  cover_url TEXT,
  header_url TEXT,
  icon_url TEXT,
  release_year INTEGER,
  genres TEXT NOT NULL DEFAULT '[]',
  platforms TEXT NOT NULL DEFAULT '[]',
  summary TEXT NOT NULL DEFAULT '',
  source_url TEXT,
  status TEXT NOT NULL DEFAULT 'played',
  rating REAL,
  review TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  platform TEXT,
  hours REAL,
  hours_offset REAL,
  completed_date TEXT,
  completed_month_only INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (steamid, source, source_id, external)
);
CREATE INDEX IF NOT EXISTS idx_collection_steamid_updated ON collection_entries(steamid, updated_at);

-- Goals sync (Worker 1.5.19): user goals with LWW timestamps and tombstones across devices.
-- deleted = 1 rows are tombstones so deletions propagate without resurrecting stale goals.
CREATE TABLE IF NOT EXISTS goals (
  steamid TEXT NOT NULL,
  uid TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  start_date TEXT NOT NULL DEFAULT '',
  end_date TEXT NOT NULL DEFAULT '',
  target_count INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0,
  deleted INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (steamid, uid)
);
CREATE INDEX IF NOT EXISTS idx_goals_steamid_updated ON goals(steamid, updated_at);

-- Recent completed desktop play sessions sync (Worker 1.5.19): LWW by updated_at per (steamid, appid, started_at).
CREATE TABLE IF NOT EXISTS recent_sessions (
  steamid TEXT NOT NULL,
  appid INTEGER NOT NULL,
  started_at INTEGER NOT NULL,
  game_name TEXT NOT NULL DEFAULT '',
  ended_at INTEGER NOT NULL DEFAULT 0,
  minutes INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'desktop',
  updated_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (steamid, appid, started_at)
);
CREATE INDEX IF NOT EXISTS idx_recent_sessions_steamid_started ON recent_sessions(steamid, started_at DESC);

-- Worker 1.5.24 hardening (migrations 0003-0006):
-- Durable fixed-window rate limits shared across isolates (key = scope:identity:bucket).
CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rate_limits_updated ON rate_limits(updated_at);

-- Per-account daily sync quota (UTC day): requests and rows written across /sync/*.
CREATE TABLE IF NOT EXISTS sync_quota (
  steamid TEXT NOT NULL,
  day TEXT NOT NULL,
  requests INTEGER NOT NULL DEFAULT 0,
  rows_written INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (steamid, day)
);
CREATE INDEX IF NOT EXISTS idx_sync_quota_day ON sync_quota(day);

-- Progressive admin login lockout per IP (no passwords are stored here).
CREATE TABLE IF NOT EXISTS admin_login_locks (
  key TEXT PRIMARY KEY,
  failures INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

-- Retention / purge indexes (scheduled cleanup in worker.js).
CREATE INDEX IF NOT EXISTS idx_igdb_cache_expires ON igdb_cache(expires_at);
CREATE INDEX IF NOT EXISTS idx_collection_deleted_updated ON collection_entries(deleted, updated_at);
CREATE INDEX IF NOT EXISTS idx_goals_deleted_updated ON goals(deleted, updated_at);
CREATE INDEX IF NOT EXISTS idx_presence_updated ON presence(updated_at);
CREATE INDEX IF NOT EXISTS idx_recent_sessions_updated ON recent_sessions(updated_at);
CREATE INDEX IF NOT EXISTS idx_challenges_dup ON challenges(from_steamid, to_steamid, appid, status);

-- Custom user lists (Worker 1.5.25): personalized game lists synced across devices with LWW + tombstones.
-- items holds a JSON array of normalized game snapshots (source/sourceId/external/name/art).
CREATE TABLE IF NOT EXISTS user_lists (
  steamid TEXT NOT NULL,
  uid TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  items TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0,
  deleted INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (steamid, uid)
);
CREATE INDEX IF NOT EXISTS idx_user_lists_deleted_updated ON user_lists(deleted, updated_at);

-- Review likes (Worker 1.5.25): one row per (target, review author, liker). target_type = steam | gameKey.
CREATE TABLE IF NOT EXISTS review_likes (
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  review_steamid TEXT NOT NULL,
  liker_steamid TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (target_type, target_id, review_steamid, liker_steamid)
);
CREATE INDEX IF NOT EXISTS idx_review_likes_target ON review_likes(review_steamid, target_type, target_id);
CREATE INDEX IF NOT EXISTS idx_review_likes_liker ON review_likes(liker_steamid);

-- In-app notifications (Worker 1.5.26): challenges + likes on reviews, one row per event/recipient.
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_steamid TEXT NOT NULL,
  event_key TEXT NOT NULL,
  type TEXT NOT NULL,
  actor_steamid TEXT NOT NULL,
  challenge_id INTEGER,
  review_target_type TEXT,
  review_target_id TEXT,
  review_steamid TEXT,
  meta TEXT,
  created_at INTEGER NOT NULL,
  read_at INTEGER,
  UNIQUE(user_steamid, event_key)
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_steamid, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_unread ON notifications(user_steamid, read_at);
CREATE INDEX IF NOT EXISTS idx_notifications_challenge ON notifications(challenge_id);

-- Güire Web v1 (Worker guire-web): browser sessions, OpenID states, Steam cache and game art cache (migration 0009_web).
CREATE TABLE IF NOT EXISTS web_sessions (
  token_hash TEXT PRIMARY KEY,
  steamid TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  platform TEXT,
  user_agent TEXT,
  app_version TEXT,
  last_seen_at INTEGER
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
  review_score INTEGER,
  fetched_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS library_snapshots (
  steamid TEXT PRIMARY KEY,
  hash TEXT NOT NULL,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS achievement_state (
  steamid TEXT NOT NULL,
  appid INTEGER NOT NULL,
  hash TEXT NOT NULL,
  total INTEGER NOT NULL DEFAULT 0,
  earned INTEGER NOT NULL DEFAULT 0,
  last_unlock INTEGER,
  next_json TEXT,
  unlocks_json TEXT NOT NULL DEFAULT '[]',
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (steamid, appid)
);

-- Playground (Worker 1.5.30): personal GOTY ballots, favorite game of each year,
-- knockout versus brackets and community suggestions for new retos.
CREATE TABLE IF NOT EXISTS playground_goty (
  steamid TEXT NOT NULL,
  year INTEGER NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (steamid, year)
);

CREATE TABLE IF NOT EXISTS playground_favorites (
  steamid TEXT NOT NULL,
  year INTEGER NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (steamid, year)
);

-- Playground "GOTYs" reto (Worker 1.5.37): same 5 categories as Personal GOTY, but games are
-- restricted to those released in the selected year.
CREATE TABLE IF NOT EXISTS playground_gotys (
  steamid TEXT NOT NULL,
  year INTEGER NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (steamid, year)
);

CREATE TABLE IF NOT EXISTS playground_versus (
  steamid TEXT NOT NULL,
  uid TEXT NOT NULL,
  size INTEGER NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  champion TEXT,
  completed INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (steamid, uid)
);
CREATE INDEX IF NOT EXISTS idx_playground_versus_user ON playground_versus(steamid, updated_at DESC);

CREATE TABLE IF NOT EXISTS playground_suggestions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  steamid TEXT NOT NULL,
  author_name TEXT,
  author_avatar TEXT,
  message TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_playground_suggestions_created ON playground_suggestions(created_at DESC, id DESC);

-- Playground Tier Lists (Worker 1.5.32): personal tier lists created in Playground,
-- stored as a JSON snapshot (name, tiers, games, placements), synced across devices.
CREATE TABLE IF NOT EXISTS playground_tierlists (
  steamid TEXT NOT NULL,
  uid TEXT NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (steamid, uid)
);
CREATE INDEX IF NOT EXISTS idx_playground_tierlists_user ON playground_tierlists(steamid, updated_at DESC);

-- Playground Guerra de OSTs (Worker 1.5.33): full-auto YouTube OST battles.
CREATE TABLE IF NOT EXISTS playground_ost (
  steamid TEXT NOT NULL,
  uid TEXT NOT NULL,
  size INTEGER NOT NULL DEFAULT 16,
  data TEXT NOT NULL DEFAULT '{}',
  champion TEXT,
  completed INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (steamid, uid)
);
CREATE INDEX IF NOT EXISTS idx_playground_ost_user ON playground_ost(steamid, updated_at DESC);
CREATE TABLE IF NOT EXISTS ost_song_cache (
  game_key TEXT PRIMARY KEY,
  data TEXT NOT NULL DEFAULT '[]',
  fetched_at INTEGER NOT NULL DEFAULT 0
);
-- Issue #76: daily retention purge of old soundtrack cache rows.
CREATE INDEX IF NOT EXISTS idx_ost_song_cache_fetched ON ost_song_cache(fetched_at);

-- Playground cross-device deletions (Worker 1.5.36): cleared GOTY ballots, removed favorites and
-- deleted tier lists / OST battles. Tombstones stop another device with an older local copy from
-- resurrecting a deletion.
CREATE TABLE IF NOT EXISTS playground_deletes (
  steamid TEXT NOT NULL,
  kind TEXT NOT NULL,
  ref TEXT NOT NULL,
  deleted_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (steamid, kind, ref)
);
CREATE INDEX IF NOT EXISTS idx_playground_deletes_user ON playground_deletes(steamid, deleted_at);

-- Playground Tier List sharing (Worker 1.5.38): one unlisted share code per tier list.
CREATE TABLE IF NOT EXISTS playground_tierlist_shares (
  code TEXT PRIMARY KEY,
  steamid TEXT NOT NULL,
  uid TEXT NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_playground_tierlist_shares_owner ON playground_tierlist_shares(steamid, uid);

-- Lanzamientos "Mi agenda" shared across devices (Worker 1.5.44): per-game rows with LWW
-- timestamps and removal tombstones (see migrations/0018_releases_agenda.sql).
CREATE TABLE IF NOT EXISTS releases_agenda (
  steamid TEXT NOT NULL,
  game_id TEXT NOT NULL,
  added_at INTEGER NOT NULL DEFAULT 0,
  removed_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (steamid, game_id)
);
CREATE INDEX IF NOT EXISTS idx_releases_agenda_user ON releases_agenda(steamid, updated_at);

-- Review comments (Worker 1.5.45): flat comments on Steam and catalog reviews.
CREATE TABLE IF NOT EXISTS review_comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  review_steamid TEXT NOT NULL,
  steamid TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_review_comments_target ON review_comments(target_type, target_id, review_steamid, id);
CREATE INDEX IF NOT EXISTS idx_review_comments_author ON review_comments(steamid);

-- Libro de Reclamaciones Virtual (migration 0020): public legal claim sheets.
CREATE TABLE IF NOT EXISTS legal_claims (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  claim_type TEXT NOT NULL,
  consumer_name TEXT NOT NULL,
  doc_type TEXT NOT NULL,
  doc_number TEXT NOT NULL,
  consumer_email TEXT NOT NULL,
  consumer_phone TEXT NOT NULL,
  consumer_address TEXT NOT NULL,
  is_minor INTEGER NOT NULL DEFAULT 0,
  rep_name TEXT,
  rep_doc_number TEXT,
  rep_email TEXT,
  rep_phone TEXT,
  rep_address TEXT,
  service TEXT NOT NULL,
  amount TEXT NOT NULL,
  detail TEXT NOT NULL,
  request_text TEXT NOT NULL,
  accepted_terms INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  created_local TEXT NOT NULL,
  email_status TEXT NOT NULL DEFAULT 'pending',
  email_message_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_legal_claims_created ON legal_claims(created_at);

-- Operational error telemetry (migration 0021): client/server error events for alerting.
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
