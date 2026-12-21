import { all, get, run, nowSec } from './db.ts';
import { getNowPlayingInfo } from './widgetinfo.ts';
import { getCloudSync, kickCloudSessionsSync, pushCloudPresence } from './cloud.ts';

/**
 * Local play-session tracker. The desktop tray writes now-playing.json every 5 s; this poller
 * closes the open session when the game stops and starts a new one when another game opens.
 * It also mirrors the active session / finished session to Güire Cloud so friends can see
 * "playing now" and recent sessions on their Home screen.
 */
let activeUserId: number | null = null;
let started = false;
let cloudBeat: { userId: number; appid: number; startedAt: number; at: number } | null = null;

export function setActiveTrackerUser(userId: number | null): void {
  activeUserId = userId;
}

function reportActive(userId: number, appid: number, gameName: string, startedAt: number) {
  const now = nowSec();
  if (cloudBeat && cloudBeat.userId === userId && cloudBeat.appid === appid && cloudBeat.startedAt === startedAt && now - cloudBeat.at < 25) return;
  if (!getCloudSync(userId)) return;
  cloudBeat = { userId, appid, startedAt, at: now };
  void pushCloudPresence(userId, { active: true, appid, gameName, startedAt });
}

function reportEnded(userId: number, appid: number, gameName: string, startedAt: number, endedAt: number, minutes: number) {
  cloudBeat = null;
  if (!getCloudSync(userId)) return;
  void pushCloudPresence(userId, { active: false, appid, gameName, startedAt, endedAt, minutes });
}

function closeOpenSessions(userId: number, now: number): any[] {
  const open = all(
    'SELECT id, appid, game_name, started_at, updated_at FROM desktop_sessions WHERE user_id = ? AND ended_at IS NULL',
    userId
  );
  const closed: any[] = [];
  for (const s of open) {
    const mins = Math.max(1, Math.round((now - Number(s.started_at || now)) / 60));
    const updatedAt = Math.max(now, Number(s.started_at || now) + 1, Number(s.updated_at || 0) + 1);
    run('UPDATE desktop_sessions SET ended_at = ?, minutes = ?, updated_at = ? WHERE id = ?', now, mins, updatedAt, Number(s.id));
    closed.push({ ...s, minutes: mins, ended_at: now, updated_at: updatedAt });
  }
  if (closed.length > 0) kickCloudSessionsSync(userId);
  return closed;
}

export function tickSessionsNow(): void {
  tick();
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
      if (open) {
        const closed = closeOpenSessions(userId, now);
        for (const s of closed) {
          reportEnded(userId, Number(s.appid), s.game_name || `App ${s.appid}`, Number(s.started_at), Number(s.ended_at), Number(s.minutes));
        }
      }
      return;
    }
    const appid = Number(game.appid);
    const reportedStart = Number(game.startedAt) > 0 && Number(game.startedAt) <= now + 5
      ? Math.floor(Number(game.startedAt))
      : 0;
    const startedAt = reportedStart || Number(open?.started_at || now);
    if (open && Number(open.appid) === appid) {
      let effectiveStart = Number(open.started_at || startedAt);
      // The desktop shell shifts the session start forward after the PC sleeps/resumes
      // (published in now-playing.json). Apply that shift to the open session so sleep time
      // is not counted in desktop_sessions, "playing now" minutes or cloud presence.
      if (reportedStart && reportedStart > effectiveStart) {
        effectiveStart = reportedStart;
        run('UPDATE desktop_sessions SET started_at = ?, game_name = ?, updated_at = MAX(updated_at, ?) WHERE id = ?', effectiveStart, game.name, effectiveStart, Number(open.id));
      } else if (open.game_name !== game.name) {
        run('UPDATE desktop_sessions SET game_name = ?, updated_at = MAX(updated_at, ?) WHERE id = ?', game.name, now, Number(open.id));
      }
      reportActive(userId, appid, game.name, effectiveStart);
      return;
    }
    if (open) {
      const mins = Math.max(1, Math.round((now - Number(open.started_at || now)) / 60));
      const updatedAt = Math.max(now, Number(open.started_at || now) + 1, Number(open.updated_at || 0) + 1);
      run('UPDATE desktop_sessions SET ended_at = ?, minutes = ?, updated_at = ? WHERE id = ?', now, mins, updatedAt, Number(open.id));
      reportEnded(userId, Number(open.appid), open.game_name || `App ${open.appid}`, Number(open.started_at || now), now, mins);
      kickCloudSessionsSync(userId);
    }
    const existing = get(
      'SELECT id, started_at FROM desktop_sessions WHERE user_id = ? AND appid = ? AND started_at = ?',
      userId, appid, startedAt
    );
    if (!existing) {
      run(
        'INSERT INTO desktop_sessions (user_id, appid, game_name, started_at, ended_at, minutes, source, updated_at) VALUES (?, ?, ?, ?, NULL, NULL, ?, ?)',
        userId, appid, game.name, startedAt, 'desktop', now
      );
    }
    reportActive(userId, appid, game.name, startedAt);
  } catch (e) {
    console.warn('[sessions] tick failed', e);
  }
}

export function startSessionTracker(): void {
  if (started) return;
  started = true;
  // Close sessions left open by a previous crash/exit; keep them bounded to 1 minute.
  try {
    const staleUsers = all('SELECT DISTINCT user_id FROM desktop_sessions WHERE ended_at IS NULL');
    run('UPDATE desktop_sessions SET ended_at = started_at + 60, minutes = 1, updated_at = MAX(updated_at, started_at + 61) WHERE ended_at IS NULL');
    for (const row of staleUsers) kickCloudSessionsSync(Number((row as any).user_id));
  } catch { /* noop */ }
  setInterval(tick, 2500);
}
