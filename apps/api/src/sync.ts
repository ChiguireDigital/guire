import { db, get, all, run, tx, nowSec, todayInTz, dateInTz, effectiveTz, cacheGet, cacheSet } from './db.ts';
import { syncCloudPlaytime, syncCloudCollection, syncCloudGoals, syncCloudLists, syncCloudSessions, hasCloudSync } from './cloud.ts';
import { syncCloudSnapshots } from './snapshots.ts';
import { recordCollectionTombstone, migrateLegacyOwnedCustomHours } from './collection.ts';
import { getLocalSteamContext, getLocalOnlySteamApps, getSteamInstallState, isSuspiciousLastPlayed, markBusyRun } from './localsteam.ts';
import type { LocalAppPlaytime, LocalFamilyGroup } from './localsteam.ts';
import { ensureGameArt, queueGameArt } from './art.ts';
import { ensurePrices, getUserPricing } from './prices.ts';
import {
  getPlayerSummaries, getOwnedGames, getRecentlyPlayed, getBadges, getFriendList,
  getPlayerAchievementsResult, getSchemaForGame, getGlobalAchievementPercentages, getAppDetails, getGameAchievements,
  getStoreItems, mapLimit, sleep,
} from './steam.ts';
import type { SteamGameAchievements } from './steam.ts';

// One per-user lock coordinates every path that reads or writes user_games, play_events or
// achievements: full sync, light sync and the immediate refresh when a game closes. Callers never
// block an HTTP request on it: light/close work is skipped when the user is busy, and a full sync
// requested while a light sync runs is queued once and starts right after it.
const syncBusy = new Set<number>();
const fullRunning = new Set<number>();
const fullQueued = new Set<number>();
const lastLightPrices = new Map<number, number>();

// Games that just closed (from the session tracker): their achievements are refreshed on the next light sync.
const pendingClosedAchievements = new Map<number, Set<number>>();

const closedRefreshInFlight = new Set<string>();

function tryLockUser(userId: number): boolean {
  if (syncBusy.has(userId)) return false;
  syncBusy.add(userId);
  return true;
}

function releaseUserLock(userId: number): void {
  if (!syncBusy.has(userId)) return;
  // Hand the lock straight to a queued full sync so no light sync can slip in between.
  if (fullQueued.delete(userId)) {
    fullRunning.add(userId);
    void executeFullSync(userId);
    return;
  }
  syncBusy.delete(userId);
}

async function executeFullSync(userId: number): Promise<void> {
  try {
    const current = get('SELECT id FROM users WHERE id = ?', userId);
    if (!current) return;
    await runSync(userId);
    run('UPDATE users SET sync_status = ?, sync_progress = 100, sync_message = ?, sync_error = NULL, last_sync_at = ? WHERE id = ?', 'done', 'Ready', nowSec(), userId);
  } catch (e: any) {
    const msg = String(e?.message || e);
    if (msg === 'PRIVATE_PROFILE') {
      run('UPDATE users SET is_private = 1, sync_status = ?, sync_progress = 0, sync_message = ?, sync_error = ? WHERE id = ?', 'error', 'Private profile', 'Your profile or game details are private. Set them to public on Steam and try again.', userId);
    } else {
      console.error('[sync] error', msg);
      run('UPDATE users SET sync_status = ?, sync_progress = 0, sync_message = ?, sync_error = ? WHERE id = ?', 'error', 'Sync error', 'Could not complete sync: ' + msg, userId);
    }
  } finally {
    fullRunning.delete(userId);
    releaseUserLock(userId);
  }
}

function queueOrStartFullSync(userId: number): boolean {
  const user = get('SELECT id, is_demo FROM users WHERE id = ?', userId) as any;
  if (!user || Number(user.is_demo)) return false;
  if (fullRunning.has(userId) || fullQueued.has(userId)) return false;
  run('UPDATE users SET sync_status = ?, sync_progress = 0, sync_message = ?, sync_error = NULL WHERE id = ?', 'running', 'Starting sync…', userId);
  if (!tryLockUser(userId)) {
    fullQueued.add(userId);
    return true;
  }
  fullRunning.add(userId);
  void executeFullSync(userId);
  return true;
}

/** Marks a game that just closed and tries an immediate achievements refresh (1 Steam call; next light sync is the fallback). */
export function noteClosedGame(userId: number, appid: number): void {
  const id = Number(userId);
  const a = Number(appid);
  if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(a) || a <= 0 || a >= 900000000) return;
  let set = pendingClosedAchievements.get(id);
  if (!set) { set = new Set(); pendingClosedAchievements.set(id, set); }
  set.add(a);
  void refreshClosedGameNow(id, a).catch(() => {});
}

/** Immediate refresh when a game closes so its unlocks show up right away; the pending queue remains as retry fallback. */
async function refreshClosedGameNow(userId: number, appid: number): Promise<void> {
  const key = `${userId}:${appid}`;
  if (closedRefreshInFlight.has(key)) return;
  // A full or light sync is running: keep the appid queued for the next light sync instead of racing it.
  if (!tryLockUser(userId)) return;
  closedRefreshInFlight.add(key);
  try {
    const user = get('SELECT * FROM users WHERE id = ?', userId);
    if (!user || user.is_demo) return;
    const ug = get('SELECT has_stats FROM user_games WHERE user_id = ? AND appid = ?', userId, appid) as any;
    if (!ug || !Number(ug.has_stats)) return;
    const ok = await syncPlayerAchievements(userId, String(user.steamid64), appid, { refreshCatalog: false });
    if (ok) pendingClosedAchievements.get(userId)?.delete(appid);
  } catch (e) {
    console.warn('[sync] close refresh', e);
  } finally {
    closedRefreshInFlight.delete(key);
    releaseUserLock(userId);
  }
}

function setSync(userId: number, status: string, progress: number, message: string, error: string | null = null) {
  run('UPDATE users SET sync_status = ?, sync_progress = ?, sync_message = ?, sync_error = ? WHERE id = ?', status, progress, message, error, userId);
}

/** Attribute a playtime delta to the day the game was last played (effective user time zone), not the sync day. */
export function eventDateFor(g: any, today: string, now: number, tz: string = effectiveTz()): string {
  const lp = Math.max(0, Math.trunc(Number(g?.rtime_last_played || 0)));
  if (lp >= 946684800 && lp <= now + 300) {
    const d = dateInTz(tz, new Date(lp * 1000));
    if (d <= today) return d;
  }
  return today;
}

/**
 * Records a positive playtime delta for one game and day. The table is unique on (user, appid, date)
 * and the upsert adds to the day total, so even an unexpected duplicate writer cannot double count
 * by overwriting: the stored value is always the sum of detected deltas for that day.
 */
function recordPlayEvent(userId: number, appid: number, date: string, delta: number): void {
  if (delta <= 0) return;
  run(
    `INSERT INTO play_events (user_id, appid, date, minutes_delta) VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id, appid, date) DO UPDATE SET minutes_delta = play_events.minutes_delta + excluded.minutes_delta`,
    userId, appid, date, delta
  );
}

export function isSyncRunning(userId: number) {
  return fullRunning.has(userId) || fullQueued.has(userId);
}

export function startSync(userId: number) {
  return queueOrStartFullSync(Number(userId));
}

/** Drops in-memory per-user sync state after an account is deleted. */
export function forgetSyncUser(userId: number, steamid?: string): void {
  const id = Number(userId);
  fullQueued.delete(id);
  lastLightPrices.delete(id);
  pendingClosedAchievements.delete(id);
  for (const key of [...closedRefreshInFlight]) {
    if (key.startsWith(`${id}:`)) closedRefreshInFlight.delete(key);
  }
  if (steamid) familyLibCache.delete(String(steamid));
  detailRefreshRunning.delete(id);
  lastDetailRefresh.delete(id);
}

function upsertGameRow(appid: number, name: string, icon?: string | null) {
  run(
    `INSERT INTO games (appid, name, icon_url) VALUES (?, ?, ?)
     ON CONFLICT(appid) DO UPDATE SET name = excluded.name, icon_url = COALESCE(games.icon_url, excluded.icon_url)`,
    appid, name, icon || null
  );
}

function ownedIconUrl(g: any): string | null {
  if (!g?.img_icon_url) return null;
  return `https://media.steampowered.com/steamcommunity/public/images/apps/${Number(g.appid)}/${g.img_icon_url}.jpg`;
}

type LocalPlaytimeMerge = {
  games: any[];
  local: Map<number, LocalAppPlaytime> | null;
  hiddenNow: boolean;
  skipDeltas: boolean;
  skipLocalEvents: boolean;
  pendingBaseline: boolean;
  zeroBaselineNow: boolean;
};

/**
 * Steam returns playtime_forever = 0 for all games when the account has enabled
 * "Always keep my total playtime private". The Steam client does store the real hours
 * from this PC in localconfig.vdf: we use them as a fallback without overwriting API values.
 * Also, if the library was stored with 0 h everywhere and hours now appear (for example when
 * making total playtime public), that first appearance is a baseline, not hours played today.
 */
function mergeLocalPlaytime(
  user: any,
  owned: any[],
  prevInfo: { hadRows: boolean; prevTotal: number },
  local: Map<number, LocalAppPlaytime> | null,
  sessionLast: Map<number, number> | null = null
): LocalPlaytimeMerge {
  const apiTotal = owned.reduce((s, g) => s + Math.max(0, Math.trunc(Number(g.playtime_forever || 0))), 0);
  let localTotal = 0;
  let localUsed = 0;
  // Steam's localconfig LastPlayed is the freshest "last played" (the Web API rtime_last_played
  // lags behind for days on some games, so it cannot be the only source). Downloads/updates bump
  // both too, so applyLastPlayedGuards() drops timestamps that belong to install activity.
  const useLocalLast = true;
  const games = owned.map((g) => {
    const loc = local?.get(Number(g.appid));
    const sessLast = Number(sessionLast?.get(Number(g.appid)) || 0);
    if (!loc) {
      if (!sessLast) return g;
      const apiLastOnly = Math.max(0, Math.trunc(Number(g.rtime_last_played || 0)));
      return { ...g, rtime_last_played: Math.max(apiLastOnly, sessLast) };
    }
    localTotal += loc.minutes;
    const apiMinutes = Math.max(0, Math.trunc(Number(g.playtime_forever || 0)));
    const apiLast = Math.max(0, Math.trunc(Number(g.rtime_last_played || 0)));
    if (loc.minutes > apiMinutes) localUsed++;
    return {
      ...g,
      playtime_forever: Math.max(apiMinutes, loc.minutes),
      playtime_2weeks: Math.max(Math.max(0, Math.trunc(Number(g.playtime_2weeks || 0))), loc.twoWeeks),
      rtime_last_played: useLocalLast ? Math.max(apiLast, loc.lastPlayed, sessLast) : Math.max(apiLast, sessLast),
    };
  });
  const effectiveTotal = games.reduce((s, g) => s + Math.max(0, Math.trunc(Number(g.playtime_forever || 0))), 0);
  const wasHidden = !!user.playtime_hidden;
  const alreadyPending = !!user.playtime_baseline_pending;
  const hiddenNow = apiTotal === 0 && owned.length > 0 && (localTotal > 0 || wasHidden);
  const recoveredNow = hiddenNow && !wasHidden;
  const wasZeroBaseline = !!user.playtime_zero_baseline || (prevInfo.hadRows && prevInfo.prevTotal === 0);
  const zeroBaselineJump = effectiveTotal > 0 && owned.length > 0 && wasZeroBaseline;
  // The first upload after recovering hidden hours (or from a zeroed library) only sets the baseline.
  // Pending retries already start from the recovered totals, so local events are only skipped during the transition.
  const pendingBaseline = alreadyPending || (hiddenNow && recoveredNow) || zeroBaselineJump;
  const skipLocalEvents = recoveredNow || zeroBaselineJump;
  const zeroBaselineNow = effectiveTotal === 0 && owned.length > 0;
  if (recoveredNow || zeroBaselineJump) {
    console.log(`[sync] playtime baseline recovered (${localUsed} local games, ${localTotal} local min, ${apiTotal} API min); no events for today`);
  }
  return {
    games, local, hiddenNow, skipDeltas: pendingBaseline, skipLocalEvents, pendingBaseline, zeroBaselineNow,
  };
}

// ---------- family library (Steam Families) ----------
// GetOwnedGames only returns games purchased by the account. Games shared by the
// other family group members are discovered by reading the group in localconfig.vdf and querying
// each member's public library. The current user's hours in those games come from their own
// localconfig.vdf (the owner's hours are never used).
const familyLibCache = new Map<string, { at: number; games: any[] }>();
const FAMILY_LIB_TTL = 600; // 10 min: a family member's library changes rarely

type FamilyLibraryResult = { games: any[]; complete: boolean };

async function getFamilyLibrary(selfSteamId: string, family: LocalFamilyGroup | null, fresh = false): Promise<FamilyLibraryResult> {
  const members = (family?.members || []).filter((m) => m.steamid64 !== selfSteamId);
  if (!members.length) return { games: [], complete: true };
  const now = Math.floor(Date.now() / 1000);
  const byApp = new Map<number, any>();
  let complete = true;
  for (const m of members) {
    const cached = familyLibCache.get(m.steamid64);
    let list: any[] | null = null;
    if (!fresh && cached && now - cached.at < FAMILY_LIB_TTL) {
      list = cached.games;
    } else {
      const fetched = await getOwnedGames(m.steamid64, false);
      if (fetched) {
        list = fetched
          .map((g: any) => ({
            appid: Number(g.appid),
            name: String(g.name || ''),
            img_icon_url: g.img_icon_url || null,
            has_community_visible_stats: !!g.has_community_visible_stats,
          }))
          .filter((g: any) => Number.isInteger(g.appid) && g.appid > 0 && g.appid < 900000000);
        familyLibCache.set(m.steamid64, { at: now, games: list });
      } else if (cached) {
        // Temporary API failure: keep the last good list so we do not empty the library.
        list = cached.games;
      } else {
        complete = false;
        console.warn('[sync] family library unavailable for', m.steamid64.slice(-4));
      }
    }
    if (!list) continue;
    for (const g of list) {
      const appid = Number(g.appid);
      if (appid && !byApp.has(appid)) byApp.set(appid, g);
    }
  }
  return { games: [...byApp.values()], complete };
}

function buildFamilyGames(familyGames: any[], ownedIds: Set<number>, local: Map<number, LocalAppPlaytime> | null, sessionLast: Map<number, number> | null = null): any[] {
  const out: any[] = [];
  for (const g of familyGames) {
    const appid = Number(g.appid);
    if (!Number.isInteger(appid) || appid <= 0 || ownedIds.has(appid)) continue;
    const loc = local?.get(appid);
    const sessLast = Number(sessionLast?.get(appid) || 0);
    out.push({
      appid,
      name: String(g.name || `App ${appid}`),
      img_icon_url: g.img_icon_url || null,
      playtime_forever: loc?.minutes || 0,
      playtime_2weeks: loc?.twoWeeks || 0,
      rtime_last_played: Math.max(Number(loc?.lastPlayed || 0), sessLast),
      has_community_visible_stats: !!g.has_community_visible_stats,
      is_family: true,
    });
  }
  return out;
}

/** Last real (≥ 90 s) session end tracked by Güire per app; brief flickers are ignored. */
function trackedSessionLastPlayed(userId: number): Map<number, number> {
  const out = new Map<number, number>();
  try {
    const rows = all(
      `SELECT appid, MAX(COALESCE(ended_at, started_at + COALESCE(minutes, 1) * 60)) AS last
       FROM desktop_sessions
       WHERE user_id = ? AND appid > 0 AND (ended_at IS NULL OR ended_at - started_at >= 90)
       GROUP BY appid`,
      userId
    ) as any[];
    for (const r of rows) {
      const appid = Number(r.appid);
      const last = Number(r.last || 0);
      if (appid > 0 && last > 0) out.set(appid, last);
    }
  } catch { /* no sessions table yet */ }
  return out;
}

/** Heals download/install noise: downloads, updates and first-run applets do not count as "last played". */
function applyLastPlayedGuards(games: any[]): void {
  const install = getSteamInstallState();
  for (const g of games) {
    const appid = Number(g.appid);
    const info = install.get(appid) || null;
    // Remember the whole window in which Steam had this app downloading/updating (so timestamps it
    // stamped during that time stay ignored even after the download finishes).
    if (info && !info.idle) markBusyRun(appid);
    const rt = Number(g.rtime_last_played || 0);
    if (!rt) continue;
    if (isSuspiciousLastPlayed(appid, rt, Number(g.playtime_forever || 0))) g.rtime_last_played = 0;
  }
}

// Store-resolved names for local-only Steam apps (private/family-shared) absent from the games table.
// Resolved names are persisted by the sync upsert; unknown/skipped ids are cached too, so the store
// is not queried again on every light sync.
const localOnlyStoreNames = new Map<number, { name: string | null; at: number }>();
const LOCAL_ONLY_STORE_TTL = 12 * 60 * 60 * 1000;

type BuiltLibrary = {
  merge: LocalPlaytimeMerge;
  games: any[];
  familyGames: any[];
  familyComplete: boolean;
};

/** Combined library: owned games (API + local hours) + games shared by the family. */
async function buildLibrary(
  user: any,
  ownedRaw: any[],
  prevInfo: { hadRows: boolean; prevTotal: number },
  opts: { freshFamily?: boolean } = {}
): Promise<BuiltLibrary> {
  const ctx = getLocalSteamContext(String(user.steamid64));
  const sessionLast = trackedSessionLastPlayed(Number(user.id));
  const merge = mergeLocalPlaytime(user, ownedRaw, prevInfo, ctx.playtime, sessionLast);
  const ownedIds = new Set<number>(merge.games.map((g: any) => Number(g.appid)));
  const family = await getFamilyLibrary(String(user.steamid64), ctx.family, !!opts.freshFamily);
  // Steam's GetOwnedGames omits games marked private in Steam, and family members with private game
  // details hide their shared games from the Web API. This account's local Steam data still knows
  // recently cached and played apps, so merge those as shared entries (resolving names from known
  // game rows or the Steam store) to keep them visible in Mis juegos.
  const familyIds = new Set<number>(family.games.map((g: any) => Number(g.appid)));
  const localOnly = getLocalOnlySteamApps(String(user.steamid64));
  const extraIds = [...localOnly.keys()].filter((id) => !ownedIds.has(id) && !familyIds.has(id)).slice(0, 600);
  let localShared: any[] = [];
  if (extraIds.length) {
    const names = new Map<number, string>();
    for (const id of extraIds) { const nm = localOnly.get(id)?.name; if (nm) names.set(id, nm); }
    for (let i = 0; i < extraIds.length; i += 200) {
      const chunk = extraIds.slice(i, i + 200);
      const rows = all(`SELECT appid, name FROM games WHERE appid IN (${chunk.map(() => '?').join(',')}) AND name NOT LIKE 'App %'`, ...chunk) as any[];
      for (const r of rows) { const id = Number(r.appid); if (!names.has(id) && r.name) names.set(id, String(r.name)); }
    }
    const missing = extraIds.filter((id) => !names.has(id));
    const nowMs = Date.now();
    const toLookup: number[] = [];
    for (const id of missing) {
      const hit = localOnlyStoreNames.get(id);
      if (hit && nowMs - hit.at < LOCAL_ONLY_STORE_TTL) {
        if (hit.name) names.set(id, hit.name);
        continue;
      }
      toLookup.push(id);
    }
    if (toLookup.length) {
      const items = await getStoreItems(toLookup.slice(0, 200), { assets: false, basic: true, country: 'PE' }).catch(() => null);
      if (items) {
        for (const id of toLookup.slice(0, 200)) {
          const item = items.get(id);
          // Store type: 0/absent = game; skip demos (1), tools/software (6), betas (12)…
          const kind = Number((item as any)?.type ?? 0);
          const nm = item && (!kind) ? String((item as any)?.name || '').replace(/\s+/g, ' ').trim() : '';
          if (nm) names.set(id, nm);
          localOnlyStoreNames.set(id, { name: nm || null, at: nowMs });
        }
      }
    }
    localShared = extraIds.filter((id) => names.has(id)).map((id) => ({
      appid: id, name: names.get(id), img_icon_url: null, has_community_visible_stats: false, is_family: true,
    }));
  }
  const familyGames = buildFamilyGames([...family.games, ...localShared], ownedIds, ctx.playtime, sessionLast);
  applyLastPlayedGuards(merge.games);
  applyLastPlayedGuards(familyGames);
  return {
    merge,
    games: [...merge.games.map((g: any) => ({ ...g, is_family: false })), ...familyGames],
    familyGames,
    // If localconfig.vdf could not be read (locked, missing), nothing is pruned: saved data is kept.
    familyComplete: family.complete && ctx.configOk,
  };
}

/**
 * Set of paid appids (owned games that are not free-to-play). An empty paid list is valid data
 * (account with only free games); only when the request failed (`freshPaid == null`) do we reuse
 * the cached list or the classification stored by the previous sync.
 */
function resolvePaidIds(userId: number, steamid: string, freshPaid: any[] | null | undefined): Set<number> {
  if (Array.isArray(freshPaid)) {
    // freshPaid is the GetOwnedGames list (game objects with appid); cached/DB fallbacks store plain appids.
    const list = freshPaid.map((x: any) => Number(x && typeof x === 'object' ? x.appid : x)).filter((n) => Number.isInteger(n) && n > 0);
    try {
      // Do not recreate a user-bound cache key if the account was deleted while this sync was in flight.
      if (get('SELECT 1 AS x FROM users WHERE id = ?', userId)) cacheSet(`paidids:v1:${steamid}`, list);
    } catch { /* noop */ }
    return new Set(list);
  }
  const cached = cacheGet(`paidids:v1:${steamid}`, 30 * 86400);
  if (Array.isArray(cached)) return new Set(cached.map((x: any) => Number(x)).filter((n: number) => n > 0));
  return new Set(all('SELECT appid FROM user_games WHERE user_id = ? AND is_free = 0', userId).map((r: any) => Number(r.appid)));
}

/**
 * Deletes games that are no longer in the Steam library (refunded, removed from the account) and
 * keeps any personal note/review/rating as an external collection entry so nothing is lost.
 */
function pruneRemovedGames(userId: number, ownedIds: Set<number>, familyIds: Set<number>, familyComplete: boolean): void {
  const rows = all('SELECT appid, is_family, playtime_forever FROM user_games WHERE user_id = ?', userId);
  for (const r of rows) {
    const appid = Number(r.appid);
    if (ownedIds.has(appid)) continue;
    if (Number(r.is_family || 0) === 1) {
      if (familyComplete && !familyIds.has(appid)) {
        run('DELETE FROM user_games WHERE user_id = ? AND appid = ?', userId, appid);
      }
      continue;
    }
    // Keep the personal data of an owned game removed from Steam as an external entry. If an
    // external copy already exists (schema v4), merge any missing personal fields into it instead of colliding.
    const sid = String(appid);
    const ownedRow = get("SELECT * FROM collection_entries WHERE user_id = ? AND source = 'steam' AND source_id = ? AND external = 0", userId, sid) as any;
    if (ownedRow) {
      const copyRow = get("SELECT * FROM collection_entries WHERE user_id = ? AND source = 'steam' AND source_id = ? AND external = 1", userId, sid) as any;
      const tombstoneAt = Math.max(nowSec(), Number(ownedRow.updated_at || 0) + 1);
      // The external copy keeps a fixed total: freeze any growing custom hours at today's value and clear the offset.
      const steamHours = Math.round((Number(r.playtime_forever || 0) / 60) * 10) / 10;
      const ownedHours = ownedRow.hours_offset != null
        ? Math.max(0, Math.round((steamHours + Number(ownedRow.hours_offset)) * 10) / 10)
        : (ownedRow.hours != null ? Number(ownedRow.hours) : null);
      if (!copyRow) {
        run(
          "UPDATE collection_entries SET external = 1, hours = ?, hours_offset = NULL, updated_at = MAX(updated_at, ?) WHERE user_id = ? AND source = 'steam' AND source_id = ? AND external = 0",
          ownedHours, tombstoneAt, userId, sid
        );
        recordCollectionTombstone(userId, 'steam', sid, false, tombstoneAt);
      } else {
        const notes = [copyRow.notes, ownedRow.notes].map((x) => String(x || '').trim()).filter(Boolean)
          .filter((x, i, arr) => arr.indexOf(x) === i).join('\n\n').slice(0, 2000);
        const review = String(copyRow.review || '').trim() ? copyRow.review : ownedRow.review;
        const rating = copyRow.rating != null ? copyRow.rating : ownedRow.rating;
        const status = copyRow.status && copyRow.status !== 'played' ? copyRow.status : (ownedRow.status || copyRow.status || 'played');
        const completedDate = copyRow.completed_date || ownedRow.completed_date || null;
        const completedMonthOnly = copyRow.completed_date ? copyRow.completed_month_only : (ownedRow.completed_date ? ownedRow.completed_month_only : 0);
        const copyStamp = Math.max(tombstoneAt, Number(copyRow.updated_at || 0) + 1);
        run(
          "UPDATE collection_entries SET notes = ?, review = ?, rating = ?, status = ?, completed_date = ?, completed_month_only = ?, hours = COALESCE(hours, ?), hours_offset = NULL, updated_at = MAX(updated_at, ?) WHERE user_id = ? AND source = 'steam' AND source_id = ? AND external = 1",
          notes, review || '', rating, status, completedDate, completedMonthOnly ? 1 : 0, ownedHours, copyStamp, userId, sid
        );
        run("DELETE FROM collection_entries WHERE user_id = ? AND source = 'steam' AND source_id = ? AND external = 0", userId, sid);
        recordCollectionTombstone(userId, 'steam', sid, false, copyStamp);
      }
    }
    run('DELETE FROM user_games WHERE user_id = ? AND appid = ?', userId, appid);
  }
}

async function syncPlaytimeToCloud(userId: number, steamid: string, opts: { skipDeltas: boolean; pendingBaseline: boolean }): Promise<void> {
  const linked = hasCloudSync(userId);
  const ok = await syncCloudPlaytime(userId, steamid, { skipDeltas: opts.skipDeltas }).catch(() => false);
  if (opts.pendingBaseline && (!linked || ok)) {
    run('UPDATE users SET playtime_baseline_pending = 0 WHERE id = ?', userId);
  }
}

const ACH_STEAM_LANG: Record<string, string> = { en: 'english', es: 'spanish', pt: 'portuguese', fr: 'french', de: 'german' };
const achLocaleInFlight = new Map<string, Promise<void>>();

function achIconAbs(appid: number, v: any): string | null {
  if (!v) return null;
  const s = String(v).trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  if (s.startsWith('//')) return `https:${s}`;
  return `https://media.steampowered.com/steamcommunity/public/images/apps/${appid}/${s}`;
}

/** Ensures the achievement names/descriptions for a language exist (fetched on demand and cached). */
export async function ensureAchLocale(appid: number, lang: string): Promise<void> {
  const code = ACH_STEAM_LANG[lang] ? lang : 'en';
  const key = `${appid}:${code}`;
  const pending = achLocaleInFlight.get(key);
  if (pending) return pending;
  const task = (async () => {
    try {
      const has: any = get('SELECT COUNT(*) AS c FROM achievements_i18n WHERE appid = ? AND lang = ?', appid, code);
      if (Number(has?.c || 0) > 0) return;
      const marker = `achloc:${appid}:${code}`;
      const cached = cacheGet(marker, 30 * 86400);
      if (cached) return;
      const schema = await getSchemaForGame(appid, ACH_STEAM_LANG[code] || 'english');
      if (schema.length) {
        tx(() => {
          for (const a of schema) {
            if (!a?.name) continue;
            run(
              `INSERT INTO achievements_i18n (appid, apiname, lang, display_name, description)
               VALUES (?, ?, ?, ?, ?)
               ON CONFLICT(appid, apiname, lang) DO UPDATE SET display_name = excluded.display_name, description = excluded.description`,
              appid, a.name, code, a.displayName || a.name, a.description || ''
            );
          }
        });
      }
      cacheSet(marker, { fetchedAt: nowSec(), count: schema.length });
    } catch (e) {
      console.warn('[sync] ach locale', appid, code, e);
    }
  })();
  achLocaleInFlight.set(key, task);
  try { await task; } finally { achLocaleInFlight.delete(key); }
}

const achGroupsInFlight = new Map<string, Promise<void>>();

function upsertAchievementGroups(appid: number, data: SteamGameAchievements, canonicalNames: boolean): void {
  const groups = [...data.groups];
  // Group 0 is the implicit base-game set; keep a row even for games without named sets so
  // "group structure already synced" can be checked without hitting Steam on every detail view.
  if (!groups.some((g) => g.groupId === 0)) {
    groups.unshift({ groupId: 0, name: '', dlcAppid: 0, archived: false, order: 0 });
  }
  for (const g of groups) {
    // Steam only exposes group names localized in the requested language. The English request is
    // the canonical/original set name (for example "Sea of Sorrow", "The Boglands") and is what we
    // display in every UI locale; localized fetches never overwrite an existing canonical name.
    run(
      `INSERT INTO achievement_groups (appid, group_id, name, dlc_appid, archived, sort_order)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(appid, group_id) DO UPDATE SET
         dlc_appid = excluded.dlc_appid,
         archived = excluded.archived,
         sort_order = excluded.sort_order,
         name = CASE
           WHEN ? = 1 AND excluded.name <> '' THEN excluded.name
           WHEN COALESCE(achievement_groups.name, '') = '' THEN excluded.name
           ELSE achievement_groups.name END`,
      appid, g.groupId, g.name, g.dlcAppid, g.archived ? 1 : 0, g.order, canonicalNames ? 1 : 0
    );
  }
}

/**
 * Applies GetGameAchievements data to the local DB: upserts Steam Achievement Sets groups +
 * localized group names and achievement translations for `code`, maps every catalog achievement
 * to its group, and drops catalog rows Steam no longer returns. With replaceCatalog (English full
 * sync) it also upserts names/descriptions/icons/global percentages into the catalog.
 */
function applyGameAchievements(appid: number, data: SteamGameAchievements, code: string, replaceCatalog: boolean, canonicalNames = code === 'en'): void {
  const list = data.achievements;
  const keep = new Set(list.map((a) => a.apiname));
  tx(() => {
    upsertAchievementGroups(appid, data, canonicalNames);
    for (const a of list) {
      run(
        `INSERT INTO achievements_i18n (appid, apiname, lang, display_name, description) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(appid, apiname, lang) DO UPDATE SET display_name = excluded.display_name, description = excluded.description`,
        appid, a.apiname, code, a.displayName || a.apiname, a.description || ''
      );
      if (replaceCatalog) {
        run(
          `INSERT INTO achievements_catalog (appid, apiname, display_name, description, hidden, icon_url, icongray_url, global_percent, group_id, archived)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(appid, apiname) DO UPDATE SET display_name = excluded.display_name, description = excluded.description,
             hidden = excluded.hidden, icon_url = excluded.icon_url, icongray_url = excluded.icongray_url,
             global_percent = COALESCE(excluded.global_percent, achievements_catalog.global_percent),
             group_id = excluded.group_id, archived = excluded.archived`,
          appid, a.apiname, a.displayName || a.apiname, a.description || '', a.hidden ? 1 : 0,
          achIconAbs(appid, a.icon), achIconAbs(appid, a.iconGray), a.globalPercent, a.groupId, a.archived ? 1 : 0
        );
      } else {
        run('UPDATE achievements_catalog SET group_id = ?, archived = ? WHERE appid = ? AND apiname = ?', a.groupId, a.archived ? 1 : 0, appid, a.apiname);
      }
    }
    if (keep.size > 0) {
      const existing = all('SELECT apiname FROM achievements_catalog WHERE appid = ?', appid);
      for (const row of existing) {
        if (!keep.has(String(row.apiname))) run('DELETE FROM achievements_catalog WHERE appid = ? AND apiname = ?', appid, row.apiname);
      }
    }
  });
}

/**
 * On-demand sync for the game detail page: ensures Steam Achievement Sets structure, canonical
 * (English/original) set names and localized achievement texts exist. The canonical English group
 * names are downloaded once per game and never overwritten by localized Steam responses.
 */
export async function ensureAchGroups(appid: number, lang: string): Promise<void> {
  const code = ACH_STEAM_LANG[lang] ? lang : 'en';
  const key = `${appid}:${code}`;
  const pending = achGroupsInFlight.get(key);
  if (pending) return pending;
  const task = (async () => {
    try {
      const canonKey = `achgrpcanon:v1:${appid}`;
      const canonDone = !!cacheGet(canonKey, 365 * 86400);
      const hasI18n = Number((get('SELECT COUNT(*) AS c FROM achievements_i18n WHERE appid = ? AND lang = ?', appid, code) as any)?.c || 0) > 0;
      const hasGroups = Number((get('SELECT COUNT(*) AS c FROM achievement_groups WHERE appid = ?', appid) as any)?.c || 0) > 0;
      const marker = cacheGet(`achgrp:v1:${appid}:${code}`, 30 * 86400);
      const needsLocalized = !(hasGroups && (hasI18n || marker));
      let canonicalFetchedForEnglish = false;
      if (!canonDone) {
        const enData = await getGameAchievements(appid, 'english');
        if (enData) {
          applyGameAchievements(appid, enData, 'en', false, true);
          cacheSet(canonKey, { fetchedAt: nowSec() });
          if (code === 'en') {
            cacheSet(`achgrp:v1:${appid}:en`, { fetchedAt: nowSec(), count: enData.achievements.length });
            canonicalFetchedForEnglish = true;
          }
        }
      }
      if (!needsLocalized) return;
      if (code === 'en' && canonicalFetchedForEnglish) return;
      const data = await getGameAchievements(appid, ACH_STEAM_LANG[code] || 'english');
      if (!data) return;
      applyGameAchievements(appid, data, code, false, code === 'en');
      if (code === 'en') cacheSet(canonKey, { fetchedAt: nowSec() });
      cacheSet(`achgrp:v1:${appid}:${code}`, { fetchedAt: nowSec(), count: data.achievements.length });
    } catch (e) {
      console.warn('[sync] ach groups', appid, code, e);
    }
  })();
  achGroupsInFlight.set(key, task);
  try { await task; } finally { achGroupsInFlight.delete(key); }
}

export async function ensureAchCatalog(appid: number) {
  const marker = `achcat:v2:${appid}`;
  const cached = cacheGet(marker, 30 * 86400);
  if (cached) {
    if (!cached.count) return; // the game has no achievements (already checked)
    const existing: any = get('SELECT COUNT(*) AS c FROM achievements_catalog WHERE appid = ?', appid);
    if (Number(existing?.c || 0) > 0) return;
    // The cache said there were achievements but they are missing from the table: download again
  }
  const modern = await getGameAchievements(appid, 'english').catch(() => null);
  if (modern) {
    applyGameAchievements(appid, modern, 'en', true);
    cacheSet(marker, { fetchedAt: nowSec(), count: modern.achievements.length });
    cacheSet(`achgrpcanon:v1:${appid}`, { fetchedAt: nowSec() });
    return;
  }
  // Legacy fallback if the newer Web API is unavailable: schema + global percentages only.
  // Groups will be fetched on demand by ensureAchGroups() when the detail page opens.
  const [schema, globals] = await Promise.all([getSchemaForGame(appid, 'english'), getGlobalAchievementPercentages(appid)]);
  if (schema.length) {
    tx(() => {
      for (const a of schema) {
        // GetSchemaForGame may return absolute URLs or just the hash; normalize both cases
        const icon = achIconAbs(appid, a.icon);
        const icongray = achIconAbs(appid, a.icongray);
        run(
          `INSERT INTO achievements_catalog (appid, apiname, display_name, description, hidden, icon_url, icongray_url, global_percent)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(appid, apiname) DO UPDATE SET display_name = excluded.display_name, description = excluded.description, hidden = excluded.hidden, icon_url = excluded.icon_url, icongray_url = excluded.icongray_url, global_percent = COALESCE(excluded.global_percent, achievements_catalog.global_percent)`,
          appid, a.name, a.displayName || a.name, a.description || '', a.hidden ? 1 : 0, icon, icongray, globals[a.name] ?? null
        );
      }
    });
    tx(() => {
      for (const a of schema) {
        if (!a?.name) continue;
        run(
          `INSERT INTO achievements_i18n (appid, apiname, lang, display_name, description)
           VALUES (?, ?, 'en', ?, ?)
           ON CONFLICT(appid, apiname, lang) DO UPDATE SET display_name = excluded.display_name, description = excluded.description`,
          appid, a.name, a.displayName || a.name, a.description || ''
        );
      }
    });
  }
  cacheSet(marker, { fetchedAt: nowSec(), count: schema.length });
}

const FRIENDS_SYNC_LIMIT = 1000;
/** Steam presence (playing / online / away / offline) is considered live for this many seconds. */
export const FRIENDS_PRESENCE_TTL = 60;

/** Reloads the Steam friend list for a user. Returns false when Steam still reports it as private/unavailable. */
export async function refreshFriends(user: any): Promise<boolean> {
  try {
    const steamid = String(user.steamid64);
    const fl = await getFriendList(steamid);
    if (!fl) {
      // Remember transient failures briefly so lightSync does not retry every tick on a private list.
      try { if (get('SELECT 1 AS x FROM users WHERE id = ?', Number(user.id))) cacheSet(`friendsSyncFail:${user.id}`, { at: nowSec() }); } catch { /* noop */ }
      return false;
    }
    // Keep a high protective cap (Steam's own friend list is well below this) so accounts with
    // more than 150 friends no longer lose friends from the local roster and challenge picker.
    const ids = fl.slice(0, FRIENDS_SYNC_LIMIT).map((f: any) => String(f.steamid));
    const sinceBy = new Map<string, number>();
    for (const f of fl) sinceBy.set(String(f.steamid), Number(f.friend_since || 0));
    const summaries = ids.length ? await getPlayerSummaries(ids) : [];
    const byId = new Map<string, any>();
    for (const s of summaries) byId.set(String(s.steamid), s);
    tx(() => {
      run('DELETE FROM friends WHERE user_id = ?', Number(user.id));
      for (const id of ids) {
        const s = byId.get(id);
        run(
          `INSERT OR REPLACE INTO friends
             (user_id, friend_steamid, persona_name, avatar_url, friend_since, profile_url, persona_state, game_id, game_name, last_logoff, visibility)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          Number(user.id), id, s?.personaname || `Steam ${id.slice(-4)}`, s?.avatarfull || null, sinceBy.get(id) || null,
          s?.profileurl || null, s ? (Number(s.personastate ?? 0) || 0) : null,
          s?.gameid ? String(s.gameid) : null, s?.gameextrainfo || null,
          Number(s?.lastlogoff) > 0 ? Number(s.lastlogoff) : null,
          s ? (Number(s.communityvisibilitystate ?? 0) || 0) : null
        );
      }
    });
    if (get('SELECT 1 AS x FROM users WHERE id = ?', Number(user.id))) {
      cacheSet(`friendsSync:${user.id}`, { syncedAt: nowSec(), count: ids.length });
      cacheSet(`friendsPresence:${user.id}`, { at: nowSec() });
      cacheSet(`friendsSyncFail:${user.id}`, null);
    }
    return true;
  } catch (e) {
    console.warn('[friends] refresh failed (private?)', e);
    try { if (get('SELECT 1 AS x FROM users WHERE id = ?', Number(user.id))) cacheSet(`friendsSyncFail:${user.id}`, { at: nowSec() }); } catch { /* noop */ }
    return false;
  }
}

/**
 * Live presence refresh: re-reads Steam player summaries for the cached roster and updates
 * persona/avatar + presence columns (state, current game, last logoff, visibility) without
 * re-downloading the friend list. Cheap enough to run once per minute while Amigos is open.
 */
export async function refreshFriendsPresence(user: any): Promise<boolean> {
  try {
    const uid = Number(user.id);
    const rows = all('SELECT friend_steamid FROM friends WHERE user_id = ?', uid);
    const ids = rows.map((r: any) => String(r.friend_steamid));
    if (!ids.length) return false;
    const summaries = await getPlayerSummaries(ids);
    if (!summaries.length) return false;
    tx(() => {
      for (const s of summaries) {
        run(
          `UPDATE friends SET persona_name = COALESCE(?, persona_name), avatar_url = COALESCE(?, avatar_url),
             profile_url = COALESCE(?, profile_url), persona_state = ?, game_id = ?, game_name = ?, last_logoff = ?,
             visibility = COALESCE(?, visibility)
           WHERE user_id = ? AND friend_steamid = ?`,
          s.personaname || null, s.avatarfull || null, s.profileurl || null,
          Number(s.personastate ?? 0) || 0, s.gameid ? String(s.gameid) : null, s.gameextrainfo || null,
          Number(s.lastlogoff) > 0 ? Number(s.lastlogoff) : null,
          s.communityvisibilitystate != null ? (Number(s.communityvisibilitystate) || 0) : null,
          uid, String(s.steamid)
        );
      }
    });
    if (get('SELECT 1 AS x FROM users WHERE id = ?', uid)) cacheSet(`friendsPresence:${uid}`, { at: nowSec() });
    return true;
  } catch (e) {
    console.warn('[friends] presence refresh failed', e);
    return false;
  }
}

const detailRefreshRunning = new Set<number>();
const lastDetailRefresh = new Map<number, number>();

/** Fetches Steam metadata (genres, categories, description, images) in English for one game. */
async function enrichGameDetails(appid: number, now: number): Promise<void> {
  try {
    const d = await getAppDetails(appid, 'US', 'english');
    if (!d) {
      run("UPDATE games SET details_fetched_at = ?, details_lang = 'english' WHERE appid = ?", now, appid);
      return;
    }
    const hero = d.background_raw && d.background_raw !== d.background && !/\/images\/storepagebackground\//.test(d.background_raw) ? d.background_raw : null;
    run(
      `UPDATE games SET header_image = COALESCE(?, header_image), hero_image = COALESCE(hero_image, ?), art_fetched_at = ?, genres = ?, categories = ?, release_date = ?, short_description = ?, achievements_total = COALESCE(?, achievements_total), details_fetched_at = ?, details_lang = 'english' WHERE appid = ?`,
      d.header_image || null, hero, now,
      JSON.stringify((d.genres || []).map((x: any) => x.description)),
      JSON.stringify((d.categories || []).map((x: any) => x.description).slice(0, 10)),
      d.release_date?.date || null,
      d.short_description || null,
      d.achievements?.total ?? null,
      now, appid
    );
  } catch (e) { console.warn('[sync] appdetails', appid, e); }
}

/**
 * Existing installations stored metadata in Spanish before 0.16.0. Light sync quietly refreshes a
 * small batch of stale rows (top playtime first, max 15 every 5 minutes) so they move to English
 * without waiting for a manual full sync. It only writes shared `games` metadata (never user_games,
 * play_events or achievements), so it stays outside the per-user sync lock and never delays playtime.
 */
function queueStaleDetailRefresh(userId: number): void {
  const nowMs = Date.now();
  if (detailRefreshRunning.has(userId)) return;
  if (nowMs - (lastDetailRefresh.get(userId) || 0) < 5 * 60 * 1000) return;
  lastDetailRefresh.set(userId, nowMs);
  detailRefreshRunning.add(userId);
  void (async () => {
    try {
      const rows = all(
        `SELECT ug.appid FROM user_games ug JOIN games g ON g.appid = ug.appid
         WHERE ug.user_id = ? AND g.is_demo = 0 AND (g.details_lang IS NULL OR g.details_lang != 'english')
         ORDER BY ug.playtime_forever DESC LIMIT 15`, userId
      );
      if (!rows.length) return;
      const now = nowSec();
      await mapLimit(rows.map((r: any) => Number(r.appid)), 2, (appid: number) => enrichGameDetails(appid, now));
    } catch (e) { console.warn('[details] refresh', e); }
    finally { detailRefreshRunning.delete(userId); }
  })();
}

const achReadyInFlight = new Map<string, Promise<void>>();

/**
 * On-demand repair for games outside the initial full-sync top 100: build the achievement catalog
 * when missing and fetch the player's unlocked achievements once. This keeps game details accurate
 * for every game in a large library instead of only the most played.
 */
export async function ensureGameAchievementsReady(userId: number, steamid: string, appid: number): Promise<void> {
  const key = `${userId}:${appid}`;
  const pending = achReadyInFlight.get(key);
  if (pending) return pending;
  const task = (async () => {
    try {
      const catalogCount = Number((get('SELECT COUNT(*) AS c FROM achievements_catalog WHERE appid = ?', appid) as any)?.c || 0);
      if (catalogCount === 0) await ensureAchCatalog(appid);
      const total = Number((get('SELECT COUNT(*) AS c FROM achievements_catalog WHERE appid = ?', appid) as any)?.c || 0);
      if (total <= 0) return;
      const st: any = get('SELECT total, earned, skipped_reason FROM game_sync_state WHERE user_id = ? AND appid = ?', userId, appid);
      // A skipped row (private game details / legacy marker) is retried every time the detail opens,
      // so changing Steam privacy to Public is picked up without a full manual sync.
      if (!st || Number(st.total || 0) !== total || !!st.skipped_reason) {
        await syncPlayerAchievements(userId, steamid, appid, { markSkipped: true, refreshCatalog: false });
      }
    } catch (e) {
      console.warn('[sync] achievements ready', appid, e);
    }
  })();
  achReadyInFlight.set(key, task);
  try { await task; } finally { achReadyInFlight.delete(key); }
}

/**
 * Refreshes one game's unlocked achievements and its game_sync_state row.
 * Uses the local achievement catalog when present; 1 Steam call (GetPlayerAchievements) per game.
 */
async function syncPlayerAchievements(userId: number, steamid: string, appid: number, opts: { markSkipped?: boolean; refreshCatalog?: boolean } = {}): Promise<boolean> {
  const cachedCount = Number((get('SELECT COUNT(*) AS c FROM achievements_catalog WHERE appid = ?', appid) as any)?.c || 0);
  if (opts.refreshCatalog !== false || cachedCount === 0) await ensureAchCatalog(appid);
  const totalRow = get('SELECT COUNT(*) AS c FROM achievements_catalog WHERE appid = ?', appid) as any;
  const total = Number(totalRow?.c || 0);
  if (total <= 0) return false;
  const result = await getPlayerAchievementsResult(steamid, appid);
  if (!result.ok) {
    // Steam hides achievements (403 "Profile is not public" / private game details) or reports no
    // stats. Do not leave stale earned counts/unlocks or pretend the catalog is 0% unlocked: mark
    // the row as private so the UI can explain how to make them public. Transient errors keep the
    // previous data and are retried later.
    if (opts.markSkipped && (result.reason === 'private' || result.reason === 'no_stats')) {
      const reason = result.reason === 'private' ? 'private' : 'no_stats';
      tx(() => {
        run('DELETE FROM user_achievements WHERE user_id = ? AND appid = ?', userId, appid);
        run(
          `INSERT INTO game_sync_state (user_id, appid, synced_at, total, earned, skipped_reason) VALUES (?, ?, ?, ?, 0, ?)
           ON CONFLICT(user_id, appid) DO UPDATE SET synced_at = excluded.synced_at, total = excluded.total, earned = 0, skipped_reason = excluded.skipped_reason`,
          userId, appid, nowSec(), total, reason
        );
      });
    }
    return false;
  }
  const player = result.achievements || [];
  const earned = player.filter((a: any) => Number(a.achieved) === 1);
  tx(() => {
    run('DELETE FROM user_achievements WHERE user_id = ? AND appid = ?', userId, appid);
    for (const a of earned) {
      run('INSERT OR IGNORE INTO user_achievements (user_id, appid, apiname, unlocktime) VALUES (?, ?, ?, ?)',
        userId, appid, a.apiname, Number(a.unlocktime || 0));
    }
    run(
      `INSERT INTO game_sync_state (user_id, appid, synced_at, total, earned, skipped_reason) VALUES (?, ?, ?, ?, ?, NULL)
       ON CONFLICT(user_id, appid) DO UPDATE SET synced_at = excluded.synced_at, total = excluded.total, earned = excluded.earned, skipped_reason = NULL`,
      userId, appid, nowSec(), total, earned.length
    );
  });
  return true;
}

async function runSync(userId: number) {
  const user = get('SELECT * FROM users WHERE id = ?', userId)!;
  const steamid = String(user.steamid64);

  // 1. Profile
  setSync(userId, 'running', 3, 'Connecting to Steam…');
  const profiles = await getPlayerSummaries([steamid]);
  const p = profiles[0];
  if (!p) throw new Error('Steam profile not found.');
  run(
    `UPDATE users SET persona_name = ?, avatar_url = ?, profile_url = ?, country = ?, account_created = ?, visibility_state = ? WHERE id = ?`,
    p.personaname || user.persona_name, p.avatarfull || null, p.profileurl || null, p.loccountrycode || null, p.timecreated || null, p.communityvisibilitystate ?? null, userId
  );

  // 2. Library (with and without free games played, to separate "free played" from account count)
  setSync(userId, 'running', 10, 'Reading your library…');
  const [ownedRaw, ownedPaid] = await Promise.all([getOwnedGames(steamid, true), getOwnedGames(steamid, false)]);
  if (!ownedRaw) throw new Error('PRIVATE_PROFILE');
  const paidIds = resolvePaidIds(userId, steamid, ownedPaid);
  const prevRows = all('SELECT appid, playtime_forever FROM user_games WHERE user_id = ?', userId);
  const prev = new Map<number, number>();
  let prevTotal = 0;
  for (const r of prevRows) { const m = Number(r.playtime_forever || 0); prev.set(Number(r.appid), m); prevTotal += m; }
  const built = await buildLibrary(user, ownedRaw, { hadRows: prevRows.length > 0, prevTotal }, { freshFamily: true });
  const merge = built.merge;
  const owned = built.games;
  const local = merge.local;
  for (const g of built.familyGames) paidIds.add(Number(g.appid));
  run(
    'UPDATE users SET is_private = 0, playtime_hidden = ?, playtime_baseline_pending = ?, playtime_zero_baseline = ? WHERE id = ?',
    merge.hiddenNow ? 1 : 0, merge.pendingBaseline ? 1 : 0, merge.zeroBaselineNow ? 1 : 0, userId
  );

  const tz = effectiveTz();
  const today = todayInTz(tz);
  const now = nowSec();

  tx(() => {
    for (const g of owned) {
      const appid = Number(g.appid);
      upsertGameRow(appid, String(g.name || `App ${appid}`), ownedIconUrl(g));
      run(
        `INSERT INTO user_games (user_id, appid, playtime_forever, playtime_2weeks, playtime_windows, playtime_mac, playtime_linux, playtime_deck, rtime_last_played, has_stats, is_free, is_family, first_seen_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id, appid) DO UPDATE SET
           playtime_forever = MAX(COALESCE(user_games.playtime_forever, 0), COALESCE(excluded.playtime_forever, 0)),
           playtime_windows = excluded.playtime_windows,
           playtime_mac = excluded.playtime_mac,
           playtime_linux = excluded.playtime_linux,
           playtime_deck = excluded.playtime_deck,
           rtime_last_played = excluded.rtime_last_played,
           has_stats = excluded.has_stats,
           is_free = excluded.is_free,
           is_family = excluded.is_family`,
        userId, appid,
        Number(g.playtime_forever || 0),
        Number(g.playtime_2weeks || 0),
        Number(g.playtime_windows_forever || 0),
        Number(g.playtime_mac_forever || 0),
        Number(g.playtime_linux_forever || 0),
        Number(g.playtime_deck_forever || 0),
        Number(g.rtime_last_played || 0),
        g.has_community_visible_stats ? 1 : 0,
        paidIds.has(appid) ? 0 : 1,
        g.is_family ? 1 : 0,
        now
      );
      const before = prev.get(appid);
      const after = Number(g.playtime_forever || 0);
      // before === undefined (new game, e.g. shared in family): local hours are a baseline, not today's event.
      if (before !== undefined && after > before && !merge.skipLocalEvents) {
        const eventDate = eventDateFor(g, today, now, tz);
        recordPlayEvent(userId, appid, eventDate, after - before);
      }
    }
    // Remove refunded/removed owned games and stale family games (keeps personal notes as external entries).
    pruneRemovedGames(
      userId,
      new Set<number>(merge.games.map((g: any) => Number(g.appid))),
      new Set<number>(built.familyGames.map((g: any) => Number(g.appid))),
      built.familyComplete
    );
  });
  migrateLegacyOwnedCustomHours(userId);

  // 3. Recent (2-week window): API and, if Steam hides hours, localconfig.vdf fallback
  try {
    const recent = await getRecentlyPlayed(steamid);
    const recentMap = new Map<number, number>();
    for (const g of recent) recentMap.set(Number(g.appid), Math.max(0, Math.trunc(Number(g.playtime_2weeks || 0))));
    const ids = new Map<number, number>();
    for (const [appid, value] of recentMap) if (value > 0) ids.set(appid, value);
    if (local) {
      for (const [appid, loc] of local) {
        const value = Math.max(recentMap.get(appid) || 0, loc.twoWeeks);
        if (value > 0) ids.set(appid, value);
      }
    }
    tx(() => {
      run('UPDATE user_games SET playtime_2weeks = 0 WHERE user_id = ?', userId);
      for (const [appid, value] of ids) {
        run('UPDATE user_games SET playtime_2weeks = ? WHERE user_id = ? AND appid = ?', value, userId, appid);
      }
    });
  } catch (e) { console.warn('[sync] recent', e); }

  // 4. Badges / level
  setSync(userId, 'running', 20, 'Checking badges and friends…');
  try {
    const b = await getBadges(steamid);
    if (b) {
      tx(() => {
        run('DELETE FROM badges WHERE user_id = ?', userId);
        for (const badge of b.badges || []) {
          run('INSERT OR REPLACE INTO badges (user_id, badgeid, level, xp, completion_time, scarcity) VALUES (?, ?, ?, ?, ?, ?)',
            userId, Number(badge.badgeid), Number(badge.level || 0), Number(badge.xp || 0), badge.completion_time ? Number(badge.completion_time) : null, badge.scarcity ? Number(badge.scarcity) : null);
        }
      });
      if (b.player_level) run('UPDATE users SET steam_level = ?, steam_xp = ? WHERE id = ?', Number(b.player_level), Number(b.player_xp || 0), userId);
    }
  } catch (e) { console.warn('[sync] badges', e); }

  // 5. Friends
  await refreshFriends(user);

  // 6. Achievements
  const statGames = owned
    .filter((g: any) => g.has_community_visible_stats)
    .sort((a: any, b: any) => Number(b.playtime_forever || 0) - Number(a.playtime_forever || 0))
    .slice(0, 100);
  setSync(userId, 'running', 28, `Syncing achievements (0/${statGames.length})…`);

  let doneCount = 0;
  await mapLimit(statGames, 4, async (g: any) => {
    const appid = Number(g.appid);
    try {
      await syncPlayerAchievements(userId, steamid, appid, { markSkipped: true });
    } catch (e) {
      console.warn('[sync] achievements', appid, e);
    }
    doneCount++;
    if (doneCount % 3 === 0 || doneCount === statGames.length) {
      const pct = 28 + Math.round((doneCount / Math.max(1, statGames.length)) * 40);
      setSync(userId, 'running', pct, `Syncing achievements (${doneCount}/${statGames.length})…`);
    }
  });

  // 7. Catalog: genres, description, and cover art (top 60 by hours only; metadata with neutral US store)
  const freshCutoff = now - 7 * 86400;
  const topForCatalog = [...owned]
    .sort((a: any, b: any) => Number(b.playtime_forever || 0) - Number(a.playtime_forever || 0))
    .slice(0, 60);
  const toEnrich = topForCatalog.filter((g: any) => {
    const row = get('SELECT details_fetched_at, details_lang FROM games WHERE appid = ?', Number(g.appid)) as any;
    return !row || row.details_lang !== 'english' || !row.details_fetched_at || Number(row.details_fetched_at) < freshCutoff;
  });
  setSync(userId, 'running', 70, `Updating genres and details (${toEnrich.length} games)…`);
  await mapLimit(toEnrich, 3, async (g: any) => {
    const appid = Number(g.appid);
    // Metadata (genres, description, images) is fetched in English (neutral store, no country dependency)
    // so players with any UI language get consistent Steam labels; prices are handled separately.
    await enrichGameDetails(appid, now);
  });

  // 7b. Official art for the whole library (StoreBrowse in batches: vertical cover and lightweight hero)
  try {
    await ensureGameArt(owned.map((g: any) => Number(g.appid)));
  } catch (e) { console.warn('[sync] art', e); }

  // 7c. Store prices in the user's currency/region (StoreBrowse in batches; global USD fallback)
  setSync(userId, 'running', 88, 'Updating store prices…');
  try {
    const pricingUser = get('SELECT * FROM users WHERE id = ?', userId);
    await ensurePrices(pricingUser, owned.map((g: any) => Number(g.appid)));
  } catch (e) { console.warn('[sync] prices', e); }

  // 8. Daily snapshot
  setSync(userId, 'running', 94, 'Saving your daily snapshot…');
  const pricing = getUserPricing(userId);
  const totals = get('SELECT COALESCE(SUM(playtime_forever), 0) AS minutes, COUNT(*) AS games FROM user_games WHERE user_id = ?', userId) as any;
  const achCount = get('SELECT COUNT(*) AS c FROM user_achievements WHERE user_id = ?', userId) as any;
  const valueRow = get(
    `SELECT COALESCE(SUM(gp.price_cents), 0) AS v FROM user_games ug
     JOIN game_prices gp ON gp.appid = ug.appid AND gp.country = ?
     WHERE ug.user_id = ? AND ug.is_family = 0 AND gp.price_cents IS NOT NULL AND gp.price_cents > 0`,
    pricing.country, userId
  ) as any;
  run(
    `INSERT INTO snapshots (user_id, date, total_minutes, game_count, achievements_unlocked, library_value_cents)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, date) DO UPDATE SET total_minutes = excluded.total_minutes, game_count = excluded.game_count, achievements_unlocked = excluded.achievements_unlocked, library_value_cents = excluded.library_value_cents`,
    userId, today, Number(totals.minutes || 0), Number(totals.games || 0), Number(achCount?.c || 0), Number(valueRow?.v || 0)
  );

  // 9. Cloud: canonical totals, play events and personal collection shared across devices
  setSync(userId, 'running', 97, 'Syncing with the cloud…');
  await syncPlaytimeToCloud(userId, steamid, merge);
  await syncCloudCollection(userId).catch(() => false);
  await syncCloudGoals(userId).catch(() => false);
  await syncCloudLists(userId).catch(() => false);
  await syncCloudSessions(userId).catch(() => false);
  await syncCloudSnapshots(userId).catch(() => false);
  await sleep(50);
}

/** Light, frequent sync: playtime, daily events, and snapshot. Does not touch achievements or catalog. */
export async function lightSync(userId: number): Promise<boolean> {
  const user = get('SELECT * FROM users WHERE id = ?', userId);
  if (!user || user.is_demo) return false;
  if (fullRunning.has(userId) || fullQueued.has(userId)) return false; // a full sync is running or queued
  if (!tryLockUser(userId)) return false; // another light sync (or a close refresh) is in progress
  const steamid = String(user.steamid64);
  try {
    const cachedPaid = cacheGet(`paidids:v1:${steamid}`, 2 * 3600);
    const hasCachedPaid = Array.isArray(cachedPaid);
    const [ownedRaw, ownedPaid] = await Promise.all([
      getOwnedGames(steamid, true),
      hasCachedPaid ? Promise.resolve(null) : getOwnedGames(steamid, false),
    ]);
    if (!ownedRaw) return false;
    const paidIds = resolvePaidIds(userId, steamid, hasCachedPaid ? null : ownedPaid);
    const prevRows = all('SELECT appid, playtime_forever FROM user_games WHERE user_id = ?', userId);
    const prev = new Map<number, number>();
    let prevTotal = 0;
    for (const r of prevRows) { const m = Number(r.playtime_forever || 0); prev.set(Number(r.appid), m); prevTotal += m; }
    const built = await buildLibrary(user, ownedRaw, { hadRows: prevRows.length > 0, prevTotal }, { freshFamily: false });
    const merge = built.merge;
    const owned = built.games;
    for (const g of built.familyGames) paidIds.add(Number(g.appid));
    const tz = effectiveTz();
    const today = todayInTz(tz);
    const now = nowSec();
    const changedAppids = new Map<number, number>();
    tx(() => {
      for (const g of owned) {
        const appid = Number(g.appid);
        upsertGameRow(appid, String(g.name || `App ${appid}`), ownedIconUrl(g));
        run(
          `INSERT INTO user_games (user_id, appid, playtime_forever, playtime_2weeks, playtime_windows, playtime_mac, playtime_linux, playtime_deck, rtime_last_played, has_stats, is_free, is_family, first_seen_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(user_id, appid) DO UPDATE SET
             playtime_forever = MAX(COALESCE(user_games.playtime_forever, 0), COALESCE(excluded.playtime_forever, 0)),
             playtime_windows = excluded.playtime_windows,
             playtime_mac = excluded.playtime_mac,
             playtime_linux = excluded.playtime_linux,
             playtime_deck = excluded.playtime_deck,
             rtime_last_played = excluded.rtime_last_played,
             has_stats = excluded.has_stats,
             is_free = excluded.is_free,
             is_family = excluded.is_family`,
          userId, appid,
          Number(g.playtime_forever || 0),
          Number(g.playtime_2weeks || 0),
          Number(g.playtime_windows_forever || 0),
          Number(g.playtime_mac_forever || 0),
          Number(g.playtime_linux_forever || 0),
          Number(g.playtime_deck_forever || 0),
          Number(g.rtime_last_played || 0),
          g.has_community_visible_stats ? 1 : 0,
          paidIds.has(appid) ? 0 : 1,
          g.is_family ? 1 : 0,
          now
        );
        const before = prev.get(appid);
        const after = Number(g.playtime_forever || 0);
        if (before !== undefined && after > before && !merge.skipLocalEvents) {
          const eventDate = eventDateFor(g, today, now, tz);
          recordPlayEvent(userId, appid, eventDate, after - before);
          changedAppids.set(appid, after - before);
        }
      }
      pruneRemovedGames(
        userId,
        new Set<number>(merge.games.map((g: any) => Number(g.appid))),
        new Set<number>(built.familyGames.map((g: any) => Number(g.appid))),
        built.familyComplete
      );
    });
    migrateLegacyOwnedCustomHours(userId);
    run(
      'UPDATE users SET playtime_hidden = ?, playtime_baseline_pending = ?, playtime_zero_baseline = ? WHERE id = ?',
      merge.hiddenNow ? 1 : 0, merge.pendingBaseline ? 1 : 0, merge.zeroBaselineNow ? 1 : 0, userId
    );
    // Official art in the background: does not delay playtime sync or block the UI.
    queueGameArt(owned.map((g: any) => Number(g.appid)));
    // Store prices: only queries missing/old entries, and at most every 10 minutes during light sync.
    if (Date.now() - (lastLightPrices.get(userId) || 0) > 10 * 60 * 1000) {
      try {
        const pricingUser = get('SELECT * FROM users WHERE id = ?', userId);
        await ensurePrices(pricingUser, owned.map((g: any) => Number(g.appid)));
        lastLightPrices.set(userId, Date.now());
      } catch (e) { console.warn('[lightsync] prices', e); }
    }
    // Achievements: games with new hours (skipping ones just refreshed on close) + pending closed games.
    const pendingClosed = pendingClosedAchievements.get(userId);
    const refreshIds = new Set<number>();
    if (pendingClosed) {
      for (const appid of pendingClosed) if (!closedRefreshInFlight.has(`${userId}:${appid}`)) refreshIds.add(appid);
      pendingClosed.clear();
    }
    for (const [appid] of [...changedAppids.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)) {
      if (closedRefreshInFlight.has(`${userId}:${appid}`)) continue;
      const state = get('SELECT synced_at FROM game_sync_state WHERE user_id = ? AND appid = ?', userId, appid) as any;
      if (state && now - Number(state.synced_at || 0) < 120) continue; // already refreshed when the game closed
      refreshIds.add(appid);
    }
    if (refreshIds.size > 0) {
      const statsByAppid = new Map<number, boolean>();
      for (const g of owned) statsByAppid.set(Number(g.appid), !!g.has_community_visible_stats);
      const toRefresh = [...refreshIds].filter((appid) => statsByAppid.get(appid) === true);
      if (toRefresh.length > 0) {
        await mapLimit(toRefresh, 3, async (appid) => {
          try { await syncPlayerAchievements(userId, steamid, appid, { refreshCatalog: false }); } catch (e) { console.warn('[lightsync] achievements', appid, e); }
        });
      }
    }
    const pricing = getUserPricing(userId);
    const totals = get('SELECT COALESCE(SUM(playtime_forever), 0) AS minutes, COUNT(*) AS games FROM user_games WHERE user_id = ?', userId) as any;
    const achCount = get('SELECT COUNT(*) AS c FROM user_achievements WHERE user_id = ?', userId) as any;
    const valueRow = get(
      `SELECT COALESCE(SUM(gp.price_cents), 0) AS v FROM user_games ug
       JOIN game_prices gp ON gp.appid = ug.appid AND gp.country = ?
       WHERE ug.user_id = ? AND ug.is_family = 0 AND gp.price_cents IS NOT NULL AND gp.price_cents > 0`,
      pricing.country, userId
    ) as any;
    run(
      `INSERT INTO snapshots (user_id, date, total_minutes, game_count, achievements_unlocked, library_value_cents)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, date) DO UPDATE SET total_minutes = excluded.total_minutes, game_count = excluded.game_count, achievements_unlocked = excluded.achievements_unlocked, library_value_cents = excluded.library_value_cents`,
      userId, today, Number(totals.minutes || 0), Number(totals.games || 0), Number(achCount?.c || 0), Number(valueRow?.v || 0)
    );
    // Cloud: merges playtime deltas, personal collection, goals and recent sessions with other devices.
    await syncPlaytimeToCloud(userId, steamid, merge);
    await syncCloudCollection(userId).catch(() => false);
    await syncCloudGoals(userId).catch(() => false);
    await syncCloudLists(userId).catch(() => false);
    await syncCloudSessions(userId).catch(() => false);
  await syncCloudSnapshots(userId).catch(() => false);
    run('UPDATE users SET is_private = 0 WHERE id = ?', userId);
    // Refresh the friends list at most every 2 hours even if Amigos is never opened, so an ended
    // friendship stops showing up in compare/social data. Failures back off for 15 minutes.
    if (!cacheGet(`friendsSync:${userId}`, 2 * 3600) && !cacheGet(`friendsSyncFail:${userId}`, 15 * 60)) {
      await refreshFriends(user).catch(() => false);
    }
    // Quietly refresh legacy Spanish metadata rows to English (background, does not block this sync).
    queueStaleDetailRefresh(userId);
    return true;
  } catch (e) {
    console.warn('[lightsync]', e);
    return false;
  } finally {
    releaseUserLock(userId);
  }
}

/** Light sync for tests (profile + library + snapshot only) */
export async function quickSync(userId: number) {
  const user = get('SELECT * FROM users WHERE id = ?', userId)!;
  const steamid = String(user.steamid64);
  const ownedRaw = await getOwnedGames(steamid);
  if (!ownedRaw) throw new Error('PRIVATE_PROFILE');
  const prevRows = all('SELECT appid, playtime_forever FROM user_games WHERE user_id = ?', userId);
  let prevTotal = 0;
  for (const r of prevRows) prevTotal += Number(r.playtime_forever || 0);
  const ctx = getLocalSteamContext(steamid);
  const merge = mergeLocalPlaytime(user, ownedRaw, { hadRows: prevRows.length > 0, prevTotal }, ctx.playtime);
  tx(() => {
    for (const g of merge.games) {
      upsertGameRow(Number(g.appid), String(g.name || `App ${g.appid}`), ownedIconUrl(g));
      run(
        `INSERT INTO user_games (user_id, appid, playtime_forever, has_stats, first_seen_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(user_id, appid) DO UPDATE SET
           playtime_forever = MAX(COALESCE(user_games.playtime_forever, 0), COALESCE(excluded.playtime_forever, 0)),
           has_stats = excluded.has_stats`,
        userId, Number(g.appid), Number(g.playtime_forever || 0), g.has_community_visible_stats ? 1 : 0, nowSec()
      );
    }
  });
  migrateLegacyOwnedCustomHours(userId);
  run(
    'UPDATE users SET playtime_hidden = ?, playtime_baseline_pending = ?, playtime_zero_baseline = ? WHERE id = ?',
    merge.hiddenNow ? 1 : 0, merge.pendingBaseline ? 1 : 0, merge.zeroBaselineNow ? 1 : 0, userId
  );
}
