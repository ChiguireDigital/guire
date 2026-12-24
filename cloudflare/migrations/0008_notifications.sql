-- Worker 1.5.26: in-app notification center (challenges + likes on reviews).
-- One row per event and recipient; event_key makes event inserts idempotent.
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

-- Backfill existing challenges/replies so the notification box already has history.
INSERT OR IGNORE INTO notifications (user_steamid, event_key, type, actor_steamid, challenge_id, meta, created_at, read_at)
SELECT to_steamid, 'ch_new:' || id, 'challenge_new', from_steamid, id,
       json_object('gameName', game_name, 'targetName', COALESCE(target_name, ''), 'targetType', target_type,
                   'message', COALESCE(message, ''), 'hasScreenshot', 0),
       created_at, CASE WHEN target_seen = 1 THEN created_at ELSE NULL END
FROM challenges;

INSERT OR IGNORE INTO notifications (user_steamid, event_key, type, actor_steamid, challenge_id, meta, created_at, read_at)
SELECT CASE WHEN r.from_steamid = c.to_steamid THEN c.from_steamid ELSE c.to_steamid END,
       'ch_reply:' || r.id, 'challenge_reply', r.from_steamid, c.id,
       json_object('gameName', c.game_name, 'targetName', COALESCE(c.target_name, ''), 'targetType', c.target_type,
                   'message', COALESCE(r.message, ''), 'hasScreenshot', CASE WHEN r.screenshot_b64 IS NOT NULL THEN 1 ELSE 0 END),
       r.created_at,
       CASE WHEN (CASE WHEN r.from_steamid = c.to_steamid THEN c.from_steamid ELSE c.to_steamid END) = c.from_steamid
            THEN CASE WHEN c.creator_seen_reply = 1 THEN r.created_at ELSE NULL END
            ELSE CASE WHEN c.target_seen = 1 THEN r.created_at ELSE NULL END END
FROM challenge_replies r JOIN challenges c ON c.id = r.challenge_id
WHERE NOT (c.status = 'declined' AND r.from_steamid = c.to_steamid
           AND r.id = (SELECT MAX(r2.id) FROM challenge_replies r2 WHERE r2.challenge_id = c.id));

INSERT OR IGNORE INTO notifications (user_steamid, event_key, type, actor_steamid, challenge_id, meta, created_at, read_at)
SELECT c.from_steamid, 'ch_declined:' || c.id, 'challenge_declined', c.to_steamid, c.id,
       json_object('gameName', c.game_name, 'targetName', COALESCE(c.target_name, ''), 'targetType', c.target_type,
                   'message', COALESCE((SELECT r.message FROM challenge_replies r WHERE r.challenge_id = c.id ORDER BY r.id DESC LIMIT 1), ''),
                   'hasScreenshot', CASE WHEN (SELECT r.screenshot_b64 FROM challenge_replies r WHERE r.challenge_id = c.id ORDER BY r.id DESC LIMIT 1) IS NOT NULL THEN 1 ELSE 0 END),
       COALESCE((SELECT MAX(r.created_at) FROM challenge_replies r WHERE r.challenge_id = c.id), c.created_at),
       CASE WHEN c.creator_seen_reply = 1 THEN COALESCE((SELECT MAX(r.created_at) FROM challenge_replies r WHERE r.challenge_id = c.id), c.created_at) ELSE NULL END
FROM challenges c WHERE c.status = 'declined';

INSERT OR IGNORE INTO notifications (user_steamid, event_key, type, actor_steamid, challenge_id, meta, created_at, read_at)
SELECT c.from_steamid, 'ch_completed:' || c.id, 'challenge_completed', c.to_steamid, c.id,
       json_object('gameName', c.game_name, 'targetName', COALESCE(c.target_name, ''), 'targetType', c.target_type,
                   'message', '', 'hasScreenshot', 0),
       COALESCE(c.completed_at, c.created_at),
       CASE WHEN c.creator_seen_reply = 1 THEN COALESCE(c.completed_at, c.created_at) ELSE NULL END
FROM challenges c WHERE c.status = 'completed' AND c.completed_at IS NOT NULL;

-- Existing review likes start as read; only new likes after the upgrade notify.
INSERT OR IGNORE INTO notifications (user_steamid, event_key, type, actor_steamid, review_target_type, review_target_id, review_steamid, meta, created_at, read_at)
SELECT review_steamid, 'like:' || target_type || ':' || target_id || ':' || review_steamid || ':' || liker_steamid,
       'review_like', liker_steamid, target_type, target_id, review_steamid, NULL, created_at, created_at
FROM review_likes WHERE review_steamid <> liker_steamid;
