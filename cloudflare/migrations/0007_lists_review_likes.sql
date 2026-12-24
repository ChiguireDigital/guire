-- Worker 1.5.25: custom synchronized lists (#next) and review likes (public reviews + likes list).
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
