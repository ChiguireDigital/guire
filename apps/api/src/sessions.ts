import { all, get, run, nowSec } from './db.ts';
import { getNowPlayingInfo } from './widgetinfo.ts';

/**
 * Local play-session tracker. The desktop tray writes now-playing.json every 5 s; this poller
 * closes the open session when the game stops and starts a new one when another game opens.
 */
let activeUserId: number | null = null;
let started = false;

export function setActiveTrackerUser(userId: number | null): void {
  activeUserId = userId;
}

function closeOpenSessions(userId: number, now: number) {
  const open = all(
    'SELECT id, started_at FROM desktop_sessions WHERE user_id = ? AND ended_at IS NULL',
    userId
  );
  for (const s of open) {
    const mins = Math.max(1, Math.round((now - Number(s.started_at || now)) / 60));
    run('UPDATE desktop_sessions SET ended_at = ?, minutes = ? WHERE id = ?', now, mins, Number(s.id));
  }
}

function tick() {
  try {
    const now = nowSec();
    const game = getNowPlayingInfo();
    if (!activeUserId) return;
    const userId = activeUserId;
    const open: any = get(
      'SELECT * FROM desktop_sessions WHERE user_id = ? AND ended_at IS NULL ORDER BY started_at DESC LIMIT 1',
      userId
    );
    if (!game) {
      if (open) closeOpenSessions(userId, now);
      return;
    }
    const appid = Number(game.appid);
    const startedAt = Number(game.startedAt) > 0 && Number(game.startedAt) <= now + 5
      ? Math.floor(Number(game.startedAt))
      : Number(open?.started_at || now);
    if (open && Number(open.appid) === appid) {
      if (open.game_name !== game.name) run('UPDATE desktop_sessions SET game_name = ? WHERE id = ?', game.name, Number(open.id));
      return;
    }
    if (open) {
      const mins = Math.max(1, Math.round((now - Number(open.started_at || now)) / 60));
      run('UPDATE desktop_sessions SET ended_at = ?, minutes = ? WHERE id = ?', now, mins, Number(open.id));
    }
    const existing = get(
      'SELECT id FROM desktop_sessions WHERE user_id = ? AND appid = ? AND started_at = ?',
      userId, appid, startedAt
    );
    if (!existing) {
      run(
        'INSERT INTO desktop_sessions (user_id, appid, game_name, started_at, ended_at, minutes, source) VALUES (?, ?, ?, ?, NULL, NULL, ?)',
        userId, appid, game.name, startedAt, 'desktop'
      );
    }
  } catch (e) {
    console.warn('[sessions] tick failed', e);
  }
}

export function startSessionTracker(): void {
  if (started) return;
  started = true;
  // Close sessions left open by a previous crash/exit; keep them bounded to 1 minute.
  try {
    run('UPDATE desktop_sessions SET ended_at = started_at + 60, minutes = 1 WHERE ended_at IS NULL');
  } catch { /* noop */ }
  setInterval(tick, 10000);
}
