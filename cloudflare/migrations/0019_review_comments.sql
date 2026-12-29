-- Review comments (Worker 1.5.45): flat comments on Steam and catalog reviews.
-- target_type/target_id/review_steamid identify the review (same target keys as review_likes).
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
