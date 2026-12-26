import { all, get, run, nowSec } from './db.ts';
import { getNowPlayingInfo } from './widgetinfo.ts';
import { getCloudSync, kickCloudSessionsSync, pushCloudPresence } from './cloud.ts';
import { noteClosedGame } from './sync.ts';
import { getInstalledSteamGames, isLauncherHelperApp, isSteamAppBusy, markBusyRun } from './localsteam.ts';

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

/** Clears tracker state for a deleted account so no further sessions or presence are reported for it. */
export function forgetSessionUser(userId: number): void {
  const id = Number(userId);
  if (activeUserId === id) activeUserId = null;
  if (cloudBeat && cloudBeat.userId === id) cloudBeat = null;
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
    let game = getNowPlayingInfo();
    if (!activeUserId) return;
    const userId = activeUserId;
    const open: any = get(
      'SELECT * FROM desktop_sessions WHERE user_id = ? AND ended_at IS NULL ORDER BY started_at DESC LIMIT 1',
      userId
    );
    // A game that is downloading/updating (Steam briefly reports it as RunningAppID) is not being
    // played: do not open a session, and remember the moment so its last-played timestamp can be ignored.
    if (game && isSteamAppBusy(game.appid)) {
      markBusyRun(game.appid, now);
      game = null;
    }
    if (!game) {
      if (open) {
        const closed = closeOpenSessions(userId, now);
        for (const s of closed) {
          reportEnded(userId, Number(s.appid), s.game_name || `App ${s.appid}`, Number(s.started_at), Number(s.ended_at), Number(s.minutes));
          noteClosedGame(userId, Number(s.appid));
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
      noteClosedGame(userId, Number(open.appid));
      kickCloudSessionsSync(userId);
    }
    const existing: any = get(
      'SELECT id, started_at, ended_at, updated_at FROM desktop_sessions WHERE user_id = ? AND appid = ? AND started_at = ? ORDER BY id LIMIT 1',
      userId, appid, startedAt
    );
    if (!existing) {
      run(
        'INSERT INTO desktop_sessions (user_id, appid, game_name, started_at, ended_at, minutes, source, updated_at) VALUES (?, ?, ?, ?, NULL, NULL, ?, ?)',
        userId, appid, game.name, startedAt, 'desktop', now
      );
    } else if (existing.ended_at != null) {
      // The same run (appid + start time) already exists closed — for example when an older build or a
      // restart capped the open session to 1 minute while the game kept running. Reopen that row and
      // keep tracking the live session instead of silently ignoring the rest of the game session.
      const updatedAt = Math.max(now, Number(existing.updated_at || 0) + 1);
      run(
        'UPDATE desktop_sessions SET ended_at = NULL, minutes = NULL, game_name = ?, updated_at = ? WHERE id = ? AND user_id = ?',
        game.name, updatedAt, Number(existing.id), userId
      );
    }
    reportActive(userId, appid, game.name, startedAt);
  } catch (e) {
    console.warn('[sessions] tick failed', e);
  }
}

/**
 * Repairs historical sessions recorded under a launcher helper app (for example EA's EALink
 * appid 1182480 while EA SPORTS FC 27 actually ran as appid 4080220). Steam updates the real
 * game's manifest LastPlayed when the game exits, so a helper session whose end timestamp is
 * within 5 minutes of exactly one installed game's LastPlayed can be reassigned safely.
 */
function repairLauncherHelperSessions(): void {
  try {
    const rows = all(
      "SELECT id, user_id, appid, game_name, ended_at, updated_at FROM desktop_sessions WHERE ended_at IS NOT NULL AND (appid IN (1182480) OR lower(game_name) = 'ealink')"
    ) as any[];
    const helpers = rows.filter((r) => isLauncherHelperApp(r.appid, r.game_name));
    if (!helpers.length) return;
    const installed = getInstalledSteamGames().filter((g) => g.appid > 0 && g.lastPlayed > 0 && !isLauncherHelperApp(g.appid, g.name));
    if (!installed.length) return;
    const kicked = new Set<number>();
    for (const s of helpers) {
      const ended = Number(s.ended_at || 0);
      if (ended <= 0) continue;
      let best: typeof installed[number] | null = null;
      let bestDiff = Infinity;
      let tie = false;
      for (const g of installed) {
        const diff = Math.abs(g.lastPlayed - ended);
        if (diff > 300) continue;
        if (diff < bestDiff) { best = g; bestDiff = diff; tie = false; }
        else if (diff === bestDiff) tie = true;
      }
      if (!best || tie) continue;
      const updatedAt = Math.max(nowSec(), Number(s.updated_at || 0) + 1);
      run(
        'UPDATE desktop_sessions SET appid = ?, game_name = ?, updated_at = ? WHERE id = ? AND user_id = ?',
        best.appid, best.name, updatedAt, Number(s.id), Number(s.user_id)
      );
      kicked.add(Number(s.user_id));
      console.log(`[sessions] repaired launcher helper session ${s.id}: ${s.appid}/${s.game_name} -> ${best.appid}/${best.name}`);
    }
    for (const uid of kicked) kickCloudSessionsSync(uid);
  } catch (e) {
    console.warn('[sessions] launcher helper repair failed', e);
  }
}

export function startSessionTracker(): void {
  if (started) return;
  started = true;
  try {
    repairLauncherHelperSessions();
    const now = nowSec();
    // If the app restarted while the same game kept running, the desktop shell preserves the
    // original session start in now-playing.json. Resume that open session instead of cutting it
    // to 1 minute (which used to lose the rest of the play session after an update/restart).
    const current: any = getNowPlayingInfo();
    const runningStart = Number(current?.startedAt || 0) > 0 && Number(current.startedAt) <= now + 5
      ? Math.floor(Number(current.startedAt))
      : 0;
    const openRows = all('SELECT id, user_id, appid, game_name, started_at FROM desktop_sessions WHERE ended_at IS NULL');
    const kicked = new Set<number>();
    for (const s of openRows as any[]) {
      const userId = Number(s.user_id);
      const appid = Number(s.appid || 0);
      const startedAt = Number(s.started_at || now);
      if (current && runningStart > 0 && appid === Number(current.appid) && runningStart >= startedAt - 5) {
        // Same running game: keep it open (apply a pending sleep shift if the shell moved the start).
        const effectiveStart = Math.max(startedAt, runningStart);
        run(
          'UPDATE desktop_sessions SET started_at = ?, game_name = ?, updated_at = MAX(COALESCE(updated_at, 0), ?) WHERE id = ? AND ended_at IS NULL',
          effectiveStart, String(current.name || s.game_name || `App ${appid}`), Math.max(now, effectiveStart), Number(s.id)
        );
        continue;
      }
      // Stale open session left by a crash/exit with no matching running game: keep it bounded to 1 minute.
      run(
        'UPDATE desktop_sessions SET ended_at = started_at + 60, minutes = 1, updated_at = MAX(COALESCE(updated_at, 0), started_at + 61) WHERE id = ? AND ended_at IS NULL',
        Number(s.id)
      );
      kicked.add(userId);
    }
    for (const uid of kicked) kickCloudSessionsSync(uid);
  } catch { /* noop */ }
  setInterval(tick, 2500);
}
