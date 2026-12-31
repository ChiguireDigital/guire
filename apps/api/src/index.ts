import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { serve } from '@hono/node-server';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { APP_VERSION, BASE_URL, CLOUD_URL, DATA_DIR, HOST, HOST_FORCED_LOOPBACK, PORT, WEB_DIST, TZ } from './env.ts';
import { desktopCloudHeaders } from './clientInfo.ts';
import {
  all, get, run, tx, nowSec, todayLima, todayInTz, dateInTz, effectiveTz, yearInTz, systemTimeZone,
  timezonePreference, setTimezonePreference, clearTimezonePreference,
  cacheGet, cacheSet, pruneAppCache, closeDb, runAutoBackup,
  listBackups, backupsDirectory, createBackup, restoreBackup, validateBackup, hashSessionToken, purgeUserFromBackups,
} from './db.ts';
import { startSync, isSyncRunning, lightSync, ensureAchLocale, ensureAchGroups, ensureGameAchievementsReady, refreshFriends, refreshFriendsPresence, FRIENDS_PRESENCE_TTL, forgetSyncUser } from './sync.ts';
import { queueGameArt } from './art.ts';
import { pricingOfUser, getUserPricing } from './prices.ts';
import { hasEmbeddedWebDist, serveEmbeddedWeb, serveStaticAsset } from './embedded.ts';
import {
  cloudEnabled, deleteCloudAccount, revokeCloudToken, encryptLegacyCloudTokens, getCloudSteamId, getCloudSync, hasCloudSync,
  linkCloudFromOpenId, saveCloudLink,
  getCloudReviews, saveCloudReview, deleteCloudReview, getCloudLive,
  setCloudReviewLike, getCloudReviewLikes, getCloudReviewComments, saveCloudReviewComment, deleteCloudReviewComment, getCloudNotifications, getCloudNotificationsSummary, markCloudNotificationsSeen,
  getCloudChallenges, createCloudChallenge, replyCloudChallenge, markCloudChallengesSeen,
  verifyCloudChallenge, deleteCloudChallenge, fetchCloudChallengeScreenshot,
  getCloudCatalogReviews, saveCloudCatalogReview, deleteCloudCatalogReview,
  ensureCloudCollectionFresh, kickCloudCollectionSync, ensureCloudGoalsFresh, kickCloudGoalsSync, ensureCloudSessionsFresh,
  ensureCloudListsFresh, kickCloudListsSync, syncCloudLists,
  syncCloudCollection, syncCloudGoals, syncCloudSessions, hasSyncMarker, forgetCloudUser,
  searchCloudIgdbUpcoming, getCloudGlobalReviews, getCloudIgdbSteamGame,
} from './cloud.ts';
import {
  getOwnedGames, getPlayerAchievements, getPlayerSummaries, getFriendList, mapLimit, getAppReviewSummary, getAppReviewSummaries, getTradingCards, getAppDetails,
} from './steam.ts';
import {
  decorateCloudReviews, getDemoReviews, saveDemoReview, deleteDemoReview,
  getDemoReviewLikes, setDemoReviewLike,
  enrichFriendSessions, enrichChallenges, getDemoFriendSessions,
  getDemoChallenges, getDemoChallengeSummary, createDemoChallenge, replyDemoChallenge, verifyDemoChallenge,
  seenDemoChallenges, deleteDemoChallenge, getDemoChallengeScreenshot,
  getDemoNotifications, getDemoNotificationSummary, seenDemoNotifications,
  getDemoTradingCards, getDemoCatalogReviews, saveDemoCatalogReview, deleteDemoCatalogReview,
} from './social.ts';
import { getLocalSteamAccounts, getRunningGame, isLauncherHelperApp, isSuspiciousLastPlayed } from './localsteam.ts';
import { ReleasesAgendaError, loadReleasesAgenda, toggleReleasesAgenda } from './releasesAgenda.ts';
import { getNowPlayingInfo } from './widgetinfo.ts';
import { startSessionTracker, setActiveTrackerUser, tickSessionsNow, forgetSessionUser } from './sessions.ts';
import {
  CollectionError, listCollection, getCollectionEntry, mapCollectionRow,
  upsertCollectionEntry, deleteCollectionEntry, searchCatalog, resolveExternalGame,
} from './collection.ts';
import { GoalError, listGoals, createGoal, updateGoal, deleteGoal } from './goals.ts';
import {
  ListError, listLists, getList, createList, updateList, deleteList, addListItem, removeListItem, moveListItem, pickerLibrary,
} from './lists.ts';
import { TransferError, buildCollectionCsv, buildExportJson, previewImport, applyImport } from './transfer.ts';
import { previewReviewImport, searchReviewImportCatalog, applyReviewImport } from './reviewImport.ts';
import { FavoritesError, getFavorites, updateFavorites } from './favorites.ts';
import {
  PlaygroundError, loadPlayground, saveGotyBallot, saveGotysBallot, saveFavoriteYear, saveVersusTournament, saveTierList, deleteTierList, shareTierList, revokeTierListShare, redeemTierListShare, drawOstSongs, getOstSagaCovers, getSagaGames, saveOstTournament, deleteOstTournament, createSuggestion, randomRepertoireGames,
  getPlaygroundScreenshots,
} from './playground.ts';
import {
  ProfileError, getReviewsFeedData, getOwnProfileData, getOwnReviewKeys, getFriendProfileData, saveOwnProfileCover, saveOwnProfileAbout,
  invalidateSocialCaches, forgetSocialUser,
  peekSteamProfileBackground, isSteamProfileBackgroundPending, warmSteamProfileBackgrounds, FRIEND_BG_BATCH,
  steamProfileBackgroundCooldownUntil,
} from './profile.ts';

const app = new Hono();
const COOKIE = 'guire_session';
const OPENID_STATE_COOKIE = 'guire_openid_state';
/** Per-launch handshake value generated by the desktop shell; /api/health only echoes it when set. */
const SIDECAR_NONCE = process.env.GUIRE_NONCE || '';
/** CSRF token for local mutations (issue #68): the launch nonce in desktop, random per process in dev/tests. */
const CSRF_TOKEN = SIDECAR_NONCE || crypto.randomBytes(24).toString('hex');
const DEV_VITE_ORIGINS = new Set(['http://localhost:5173', 'http://127.0.0.1:5173']);
const BACKUP_REAUTH_WINDOW_SEC = 15 * 60;
const LOCAL_HOSTNAMES = new Set(['127.0.0.1', 'localhost', '[::1]']);
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.steamstatic.com https://*.steampowered.com https://*.akamaihd.net https://images.igdb.com https://flagcdn.com https://i.ytimg.com https://*.ytimg.com",
  "font-src 'self' data:",
  "connect-src 'self' ipc: http://ipc.localhost https://ipc.localhost",
  "media-src https://*.steamstatic.com https://*.steampowered.com https://*.akamaihd.net",
  "object-src 'none'",
  "frame-src http://localhost:* https://mapgenie.io https://www.youtube.com https://www.youtube-nocookie.com https://consent.youtube.com",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');
// CSP for the localhost YouTube embed wrapper page (framed by the desktop UI on 127.0.0.1 or localhost).
const EMBED_WRAPPER_CSP = [
  "default-src 'none'",
  "style-src 'unsafe-inline'",
  "frame-src https://www.youtube.com https://www.youtube-nocookie.com",
  "frame-ancestors http://127.0.0.1:* http://localhost:*",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');
const EMBED_WRAPPER_PREFIX = '/api/embed/yt/';

function hostnameOf(value: string): string {
  try { return new URL(value.includes('://') ? value : 'http://' + value).hostname.toLowerCase(); } catch { return ''; }
}
function originOf(value: string): string {
  try { return new URL(value).origin; } catch { return ''; }
}
function constantTimeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  if (ab.length !== bb.length) return false;
  try { return crypto.timingSafeEqual(ab, bb); } catch { return false; }
}
/** In dev (`node --watch` without the desktop nonce) allow the Vite dev server origin too; never in the app. */
function isDevServerMode(): boolean {
  return !SIDECAR_NONCE && process.execArgv.some((a) => a === '--watch' || a.startsWith('--watch='));
}
function allowedLocalOrigins(requestUrl: string): Set<string> {
  const set = new Set<string>();
  const own = originOf(requestUrl);
  if (own) set.add(own);
  if (isDevServerMode()) for (const o of DEV_VITE_ORIGINS) set.add(o);
  return set;
}
function requestHasBody(c: any): boolean {
  const cl = c.req.header('content-length');
  if (cl != null) {
    const n = Number(cl);
    if (Number.isFinite(n)) return n > 0;
  }
  const te = c.req.header('transfer-encoding');
  return !!te && String(te).toLowerCase() !== 'identity';
}
function jsonMediaType(c: any): string {
  return String(c.req.header('content-type') || '').split(';')[0].trim().toLowerCase();
}

/**
 * Stable snake_case error codes (issue #18). `error` stays as the human-readable English message for
 * older clients; every JSON error also carries `code` so the UI can show a localized message.
 */
function errorCodeFor(message: string, status: number): string {
  const m = String(message || '').toLowerCase();
  if (m.includes('not authenticated') || m.includes('unauthorized')) return 'auth_required';
  if (m.includes('request too large')) return 'payload_too_large';
  if (m.includes('too many') || m.includes('rate limit') || m.includes('quota')) return 'rate_limited';
  if (m.includes('cloud account not linked') || m.includes('cloud not linked') || m.includes('not linked')) return 'cloud_unlinked';
  if (m.includes('private')) return 'private_profile';
  if (m.includes('friend not found')) return 'friend_not_found';
  if (m.includes('game not found') || m.includes('no longer in your collection')) return 'not_found';
  if (m.includes('not found')) return 'not_found';
  if (m.includes('already')) return 'conflict';
  if (status === 401) return 'auth_required';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not_found';
  if (status === 409) return 'conflict';
  if (status === 413) return 'payload_too_large';
  if (status === 422) return 'unprocessable';
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'server_error';
  if (status === 400) return 'invalid_input';
  return 'error';
}

async function ensureErrorCode(c: any): Promise<void> {
  const res = c.res as Response | undefined;
  if (!res || res.status < 400) return;
  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('application/json')) return;
  try {
    const body: any = await res.clone().json();
    if (!body || typeof body !== 'object' || Array.isArray(body) || body.code) return;
    const message = String(body.error || body.message || '');
    if (!message) return;
    body.code = errorCodeFor(message, res.status);
    const headers = new Headers(res.headers);
    headers.delete('content-length');
    c.res = new Response(JSON.stringify(body), { status: res.status, statusText: res.statusText, headers });
  } catch { /* non-JSON body: leave untouched */ }
}

// Local server hardening (issue #68): loopback only; exact full-origin allowlist (scheme + host +
// port), mandatory custom CSRF header on every mutation, and JSON Content-Type whenever there is a
// body. SameSite cookies are not isolated by port, so the old hostname-only Origin check allowed a
// page on http://127.0.0.1:<other-port> to send simple text/plain POSTs.
app.use('*', async (c, next) => {
  if (!LOCAL_HOSTNAMES.has(hostnameOf(c.req.header('host') || ''))) {
    return c.json({ error: 'Host not allowed', code: 'host_not_allowed' }, 403);
  }
  const origin = c.req.header('origin') || '';
  const allowedOrigins = allowedLocalOrigins(c.req.url);
  if (origin && !allowedOrigins.has(originOf(origin))) {
    return c.json({ error: 'Origin not allowed', code: 'origin_not_allowed' }, 403);
  }
  const method = c.req.method.toUpperCase();
  const isMutation = method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';
  if (isMutation) {
    if (c.req.header('sec-fetch-site') === 'cross-site') {
      return c.json({ error: 'Origin not allowed', code: 'origin_not_allowed' }, 403);
    }
    if (!origin || !allowedOrigins.has(originOf(origin))) {
      return c.json({ error: 'Origin not allowed', code: 'origin_not_allowed' }, 403);
    }
    const csrf = c.req.header('x-guire-csrf') || '';
    if (!csrf) return c.json({ error: 'Missing CSRF header', code: 'csrf_missing' }, 403);
    if (!constantTimeEqual(csrf, CSRF_TOKEN)) return c.json({ error: 'Invalid CSRF token', code: 'csrf_invalid' }, 403);
    const contentType = jsonMediaType(c);
    if (requestHasBody(c)) {
      if (contentType !== 'application/json') {
        return c.json({ error: 'Content-Type must be application/json', code: 'unsupported_media_type' }, 415);
      }
    } else if (contentType && contentType !== 'application/json') {
      return c.json({ error: 'Content-Type must be application/json', code: 'unsupported_media_type' }, 415);
    }
  }
  await next();
  const pathname = new URL(c.req.url).pathname;
  const isEmbedWrapper = pathname.startsWith(EMBED_WRAPPER_PREFIX);
  c.header('X-Content-Type-Options', 'nosniff');
  if (isEmbedWrapper) {
    // Framed by the desktop UI (127.0.0.1 / localhost); YouTube is embedded inside this page so the
    // player request carries a localhost Referer instead of an IP address.
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    c.header('Cross-Origin-Resource-Policy', 'cross-origin');
    c.header('Content-Security-Policy', EMBED_WRAPPER_CSP);
  } else {
    c.header('Referrer-Policy', 'no-referrer');
    c.header('X-Frame-Options', 'DENY');
    c.header('Cross-Origin-Resource-Policy', 'same-origin');
    c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    c.header('Content-Security-Policy', CSP);
  }
  if (pathname.startsWith('/api/')) c.header('Cache-Control', 'no-store');
  await ensureErrorCode(c);
});
app.use('/api/*', bodyLimit({
  maxSize: 2 * 1024 * 1024,
  onError: (c) => c.json({ error: 'Request too large', code: 'payload_too_large' }, 413),
}));
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FULL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Current calendar year in the effective user time zone. Computed on demand so it is correct after New Year. */
function currentYear(): number { return Number(todayInTz(effectiveTz()).slice(0, 4)); }

// ---------- helpers ----------
function parseJson<T>(s: any, fallback: T): T {
  if (typeof s !== 'string' || !s) return fallback;
  try { return JSON.parse(s) as T; } catch { return fallback; }
}

function createSession(c: any, userId: number) {
  const token = crypto.randomBytes(32).toString('hex');
  const now = nowSec();
  run('DELETE FROM auth_sessions WHERE expires_at <= ?', now);
  // Store only a hash at rest; the browser cookie keeps the raw token (issue #74).
  run('INSERT INTO auth_sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)', hashSessionToken(token), userId, now, now + 30 * 86400);
  setCookie(c, COOKIE, token, { httpOnly: true, sameSite: 'Strict', path: '/', maxAge: 30 * 86400 });
}

function validOpenIdFields(query: Record<string, string>, expectedReturnTo?: string): boolean {
  if (query['openid.ns'] !== 'http://specs.openid.net/auth/2.0') return false;
  if (query['openid.mode'] !== 'id_res') return false;
  if (query['openid.op_endpoint'] !== 'https://steamcommunity.com/openid/login') return false;
  const claimed = query['openid.claimed_id'] || '';
  const identity = query['openid.identity'] || '';
  if (!/^https:\/\/steamcommunity\.com\/openid\/id\/\d{17}$/.test(claimed)) return false;
  if (identity && identity !== claimed) return false;
  if (expectedReturnTo) {
    const ret = query['openid.return_to'] || '';
    if (ret !== expectedReturnTo) return false;
    if (query['openid.realm'] && query['openid.realm'] !== BASE_URL) return false;
  }
  if (!query['openid.sig'] || !query['openid.signed']) return false;
  return true;
}

/** Stable error code for the sync status payload (used by Onboarding instead of comparing Spanish text). */
function syncErrorCode(user: any): string | null {
  if (!user || user.sync_status !== 'error') return null;
  const raw = `${user.sync_message || ''} ${user.sync_error || ''}`;
  if (user.is_private || /private|privad/i.test(raw)) return 'private_profile';
  return 'sync_failed';
}

function currentUser(c: any): any | null {
  const token = getCookie(c, COOKIE);
  if (!token) return null;
  const row = get(
    'SELECT u.* FROM auth_sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires_at > ?',
    hashSessionToken(token), nowSec()
  );
  if (row) setActiveTrackerUser(row.is_demo ? null : Number(row.id));
  return row || null;
}

function safeExternalUrl(value: any): string | null {
  const s = String(value || '').trim();
  return /^https:\/\/[^\s"'<>]+$/i.test(s) && s.length <= 300 ? s : null;
}

function serializeUser(u: any) {
  return {
    id: u.id,
    steamid64: u.steamid64,
    personaName: u.persona_name,
    avatarUrl: u.avatar_url,
    profileUrl: safeExternalUrl(u.profile_url) || (u.steamid64 ? `https://steamcommunity.com/profiles/${u.steamid64}` : null),
    country: u.country,
    accountCreated: u.account_created,
    visibilityState: u.visibility_state,
    isPrivate: !!u.is_private,
    playtimeHidden: !!u.playtime_hidden,
    supporter: !!u.supporter,
    isDemo: !!u.is_demo,
    steamLevel: u.steam_level,
    steamXp: u.steam_xp,
    createdAt: u.created_at,
    lastSyncAt: u.last_sync_at,
    syncStatus: u.sync_status,
    syncProgress: u.sync_progress,
    syncMessage: u.sync_message,
    syncError: u.sync_error,
  };
}

function ageYears(ts: number | null | undefined): number | null {
  if (!ts) return null;
  return Math.floor(((Date.now() / 1000) - ts) / (365.25 * 86400) * 10) / 10;
}

function getMonthlySeries(userId: number, limit = 12) {
  // Hours recorded per period come from play_events (the deltas detected on each sync),
  // so the day, week, month, and year always stay consistent from day one.
  let arr = all(
    `SELECT substr(date, 1, 7) AS month, SUM(minutes_delta) AS minutes
     FROM play_events WHERE user_id = ? AND minutes_delta > 0
     GROUP BY month ORDER BY month`,
    userId
  ).map((r: any) => {
    const month = String(r.month);
    const m = Number(month.slice(5, 7));
    return {
      month,
      label: MONTHS[m - 1],
      fullLabel: `${FULL_MONTHS[m - 1]} ${month.slice(0, 4)}`,
      hours: Math.round((Number(r.minutes) / 60) * 10) / 10,
    };
  });
  if (limit > 0 && arr.length > limit) arr = arr.slice(-limit);
  return arr;
}

// ---------- hour ranges: day / week / month / year ----------
function addDaysStr(dateStr: string, delta: number): string {
  const d = new Date(dateStr + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}
function dateParts(dateStr: string) {
  const d = new Date(dateStr + 'T12:00:00Z');
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), dow: d.getUTCDay() };
}
function shortDay(dateStr: string): string {
  const p = dateParts(dateStr);
  return `${p.d} ${MONTHS[p.m - 1].toLowerCase()}`;
}
function weekStartStr(dateStr: string): string {
  const p = dateParts(dateStr);
  const back = (p.dow + 6) % 7; // Monday = start of week
  return addDaysStr(dateStr, -back);
}
function daysBetweenInclusive(a: string, b: string): number {
  const da = new Date(a + 'T12:00:00Z').getTime();
  const db = new Date(b + 'T12:00:00Z').getTime();
  return Math.floor((db - da) / 86400000) + 1;
}
function round1(n: number) { return Math.round(n * 10) / 10; }

/** Top games played (by recorded minutes) in an inclusive date range */
function topGamesInPeriod(userId: number, start: string, end: string, limit = 5) {
  const rows = all(
    `SELECT e.appid, SUM(e.minutes_delta) AS mins, g.name, g.icon_url, g.cover_image, g.header_image
     FROM play_events e LEFT JOIN games g ON g.appid = e.appid
     WHERE e.user_id = ? AND e.date >= ? AND e.date <= ? AND e.minutes_delta > 0
     GROUP BY e.appid ORDER BY mins DESC LIMIT ?`,
    userId, start, end, limit
  );
  const top = rows[0] ? Number(rows[0].mins) : 0;
  return rows.map((r: any) => ({
    appid: Number(r.appid), name: r.name || `App ${r.appid}`, iconUrl: r.icon_url || null,
    coverImage: r.cover_image || null, headerImage: r.header_image || null,
    hours: round1(Number(r.mins) / 60), pct: top > 0 ? Math.round((Number(r.mins) / top) * 100) : 0,
  }));
}

/** Range stats: best period and average across eligible periods */
function rangeStats(eligible: any[]) {
  if (!eligible.length) return { best: null, average: 0, periods: 0 };
  let best = eligible[0];
  let sum = 0;
  for (const p of eligible) {
    sum += Number(p.hours || 0);
    if (Number(p.hours || 0) > Number(best.hours || 0)) best = p;
  }
  return {
    best: { key: best.key, label: best.label, fullLabel: best.fullLabel || best.label, hours: best.hours },
    average: round1(sum / eligible.length),
    periods: eligible.length,
  };
}

function getHourRanges(userId: number, createdTs: number) {
  const tz = effectiveTz();
  const today = todayInTz(tz);
  const createdDate = dateInTz(tz, new Date(createdTs * 1000));
  const evRows = all('SELECT date, SUM(minutes_delta) AS m FROM play_events WHERE user_id = ? GROUP BY date', userId);
  const ev = new Map<string, number>();
  for (const r of evRows) ev.set(String(r.date), Number(r.m || 0));
  const minutesOn = (dateStr: string) => ev.get(dateStr) || 0;
  const sumRange = (start: string, end: string) => {
    let mins = 0;
    const n = daysBetweenInclusive(start, end);
    for (let k = 0; k < n; k++) mins += minutesOn(addDaysStr(start, k));
    return mins;
  };
  const tp = dateParts(today);

  // Day: last 14 days
  const dayPoints: any[] = [];
  let daySum = 0;
  for (let i = 13; i >= 0; i--) {
    const ds = addDaysStr(today, -i);
    const mins = minutesOn(ds);
    daySum += mins;
    const p = dateParts(ds);
    dayPoints.push({ key: ds, label: shortDay(ds), fullLabel: `${FULL_MONTHS[p.m - 1]} ${p.d}`, hours: round1(mins / 60) });
  }
  const dayWindowStart = addDaysStr(today, -13);
  const dayEligible = dayPoints.filter((p: any) => p.key >= (createdDate > dayWindowStart ? createdDate : dayWindowStart));
  const day = {
    points: dayPoints, hasData: daySum > 0, stats: rangeStats(dayEligible),
    current: {
      label: `Today · ${FULL_MONTHS[tp.m - 1]} ${tp.d}`, hours: round1(minutesOn(today) / 60),
      daysRegistered: 1, daysTotal: 1, periodStart: today, periodEnd: today, partialFromStart: false,
      topGames: topGamesInPeriod(userId, today, today),
    },
  };

  // Week: rolling last 7 days (plus the 11 previous rolling 7-day windows for best/average).
  const weekPoints: any[] = [];
  let weekSum = 0;
  for (let i = 11; i >= 0; i--) {
    const we = addDaysStr(today, -7 * i);
    const ws = addDaysStr(we, -6);
    const mins = sumRange(ws, we);
    weekSum += mins;
    const a = dateParts(ws); const b = dateParts(we);
    weekPoints.push({
      key: ws, label: shortDay(ws),
      fullLabel: `7 days: ${FULL_MONTHS[a.m - 1]} ${a.d} – ${FULL_MONTHS[b.m - 1]} ${b.d}`,
      hours: round1(mins / 60),
    });
  }
  const weekStart = addDaysStr(today, -6);
  const thisWeekMins = sumRange(weekStart, today);
  const wkRegStart = createdDate > weekStart ? createdDate : weekStart;
  const wkDaysReg = createdDate > today ? 0 : Math.min(7, Math.max(0, daysBetweenInclusive(wkRegStart, today)));
  const weekEligible = weekPoints.filter((p: any, idx: number) => createdDate <= today && (idx === weekPoints.length - 1 || p.key >= createdDate));
  const week = {
    points: weekPoints, hasData: weekSum > 0, stats: rangeStats(weekEligible),
    current: {
      label: 'Last 7 days', hours: round1(thisWeekMins / 60), daysRegistered: wkDaysReg, daysTotal: 7,
      periodStart: weekStart, periodEnd: today, partialFromStart: createdDate > weekStart,
      topGames: topGamesInPeriod(userId, weekStart, today),
    },
  };

  // Month: rolling last 30 days (plus the 11 previous rolling 30-day windows for best/average).
  const monthPoints: any[] = [];
  let monthSum = 0;
  for (let i = 11; i >= 0; i--) {
    const me = addDaysStr(today, -30 * i);
    const ms = addDaysStr(me, -29);
    const mins = sumRange(ms, me);
    monthSum += mins;
    const a = dateParts(ms); const b = dateParts(me);
    monthPoints.push({
      key: ms, label: shortDay(ms),
      fullLabel: `30 days: ${FULL_MONTHS[a.m - 1]} ${a.d} – ${FULL_MONTHS[b.m - 1]} ${b.d}`,
      hours: round1(mins / 60),
    });
  }
  const monthStart = addDaysStr(today, -29);
  const thisMonthMins = sumRange(monthStart, today);
  const mRegStart = createdDate > monthStart ? createdDate : monthStart;
  const mDaysReg = createdDate > today ? 0 : Math.min(30, Math.max(0, daysBetweenInclusive(mRegStart, today)));
  const monthEligible = monthPoints.filter((p: any, idx: number) => createdDate <= today && (idx === monthPoints.length - 1 || p.key >= createdDate));
  const month = {
    points: monthPoints, hasData: monthSum > 0, stats: rangeStats(monthEligible),
    current: {
      label: 'Last 30 days', hours: round1(thisMonthMins / 60), daysRegistered: mDaysReg, daysTotal: 30,
      periodStart: monthStart, periodEnd: today, partialFromStart: createdDate > monthStart,
      topGames: topGamesInPeriod(userId, monthStart, today),
    },
  };

  // Year: rolling last 365 days (plus older rolling 365-day windows for best/average).
  const firstEventDate = [...ev.entries()].filter(([, m]) => Number(m) > 0).map(([d]) => d).sort()[0] || createdDate;
  const firstDate = firstEventDate < createdDate ? firstEventDate : createdDate;
  const spanDays = Math.max(1, daysBetweenInclusive(firstDate, today));
  const yearWindows = Math.max(1, Math.ceil(spanDays / 365));
  const yearPoints: any[] = [];
  let yearSum = 0;
  for (let i = yearWindows - 1; i >= 0; i--) {
    const ye = addDaysStr(today, -365 * i);
    const ys = addDaysStr(ye, -364);
    const mins = sumRange(ys, ye);
    yearSum += mins;
    const a = dateParts(ys); const b = dateParts(ye);
    yearPoints.push({
      key: ys, label: String(a.y),
      fullLabel: `365 days: ${FULL_MONTHS[a.m - 1]} ${a.d}, ${a.y} – ${FULL_MONTHS[b.m - 1]} ${b.d}, ${b.y}`,
      hours: round1(mins / 60),
    });
  }
  const yearStart = addDaysStr(today, -364);
  const thisYearMins = sumRange(yearStart, today);
  const yRegStart = createdDate > yearStart ? createdDate : yearStart;
  const yDaysReg = createdDate > today ? 0 : Math.min(365, Math.max(0, daysBetweenInclusive(yRegStart, today)));
  const yearEligible = yearPoints.filter((p: any, idx: number) => createdDate <= today && (idx === yearPoints.length - 1 || p.key >= createdDate));
  const year = {
    points: yearPoints, hasData: yearSum > 0, stats: rangeStats(yearEligible),
    current: {
      label: 'Last 365 days', hours: round1(thisYearMins / 60), daysRegistered: yDaysReg, daysTotal: 365,
      periodStart: yearStart, periodEnd: today, partialFromStart: createdDate > yearStart,
      topGames: topGamesInPeriod(userId, yearStart, today),
    },
  };

  return { day, week, month, year };
}

function getLastPlayedGame(userId: number) {
  const pricing = getUserPricing(userId);
  const totalMin = getKpis(userId).totalMinutes || 1;
  const pm = progressMap(userId);
  const candidates: any[] = all(
    `SELECT ug.appid, ug.playtime_forever, ug.rtime_last_played, ug.is_family, g.name, g.icon_url, g.cover_image, g.card_image, g.header_image, g.hero_image, g.genres
     FROM user_games ug JOIN games g ON g.appid = ug.appid
     WHERE ug.user_id = ? AND ug.rtime_last_played > 0
     ORDER BY ug.rtime_last_played DESC LIMIT 16`, userId
  );
  // Skip timestamps that came from a download/update/first-run applet instead of a real play session.
  const r: any = candidates.find((row) => !isSuspiciousLastPlayed(Number(row.appid), Number(row.rtime_last_played), Number(row.playtime_forever || 0)));
  if (!r) return null;
  return {
    appid: Number(r.appid), name: r.name, isFamily: !!r.is_family,
    iconUrl: r.icon_url, coverImage: r.cover_image || null, cardImage: r.card_image || null,
    headerImage: r.header_image, heroImage: r.hero_image || null,
    genres: parseJson<string[]>(r.genres, []),
    playtimeHours: Math.round((Number(r.playtime_forever) / 60) * 10) / 10,
    sharePct: Math.round((Number(r.playtime_forever) / totalMin) * 100),
    lastPlayed: Number(r.rtime_last_played || 0),
    completion: pm.get(Number(r.appid)) || null,
    priceCurrency: pricing.currency,
  };
}

function getRecentSessions(user: any) {
  const userId = Number(user.id);
  const now = nowSec();
  if (user.is_demo) {
    // Deterministic demo sessions so the Home screen shows the component without a local tracker.
    const rows = all(
      `SELECT ug.appid, ug.playtime_forever, ug.rtime_last_played, g.name, g.icon_url, g.cover_image, g.card_image, g.header_image, g.hero_image
       FROM user_games ug JOIN games g ON g.appid = ug.appid
       WHERE ug.user_id = ? AND ug.rtime_last_played > 0 ORDER BY ug.rtime_last_played DESC LIMIT 6`, userId
    );
    const mins = [48, 92, 37, 74, 55, 26];
    return rows.map((r: any, i: number) => {
      const duration = mins[i % mins.length];
      const ended = Number(r.rtime_last_played || now - i * 86400);
      return {
        id: `demo-${i}`, appid: Number(r.appid), name: r.name, iconUrl: r.icon_url,
        coverImage: r.cover_image || null, cardImage: r.card_image || null, headerImage: r.header_image || null, heroImage: r.hero_image || null,
        playtimeHours: Math.round((Number(r.playtime_forever || 0) / 60) * 10) / 10,
        startedAt: ended - duration * 60, endedAt: ended, minutes: duration, active: false,
      };
    });
  }
  // Recent sessions only list completed plays of at least 5 minutes (filters out card-farming
  // 1-minute bursts); the currently active session stays visible for the "playing now" card.
  const rows = all(
    `SELECT ds.id, ds.appid, ds.game_name, ds.started_at, ds.ended_at, ds.minutes,
            g.name AS g_name, g.icon_url, g.cover_image, g.card_image, g.header_image, g.hero_image,
            ug.playtime_forever AS ug_playtime_forever
     FROM desktop_sessions ds
     LEFT JOIN games g ON g.appid = ds.appid
     LEFT JOIN user_games ug ON ug.user_id = ds.user_id AND ug.appid = ds.appid
     WHERE ds.user_id = ?
       AND (ds.ended_at IS NULL OR COALESCE(ds.minutes, (ds.ended_at - ds.started_at) / 60.0) >= 5)
     ORDER BY ds.started_at DESC LIMIT 8`, userId
  );
  return rows
    .filter((r: any) => !isLauncherHelperApp(r.appid, r.g_name || r.game_name))
    .map((r: any) => {
      const active = r.ended_at == null;
      const minutes = active ? Math.max(1, Math.round((now - Number(r.started_at || now)) / 60)) : Number(r.minutes || Math.max(1, Math.round((Number(r.ended_at || now) - Number(r.started_at || now)) / 60)));
      return {
        id: Number(r.id), appid: Number(r.appid), name: r.g_name || r.game_name || `App ${r.appid}`,
        iconUrl: r.icon_url || null, coverImage: r.cover_image || null, cardImage: r.card_image || null,
        headerImage: r.header_image || null, heroImage: r.hero_image || null,
        playtimeHours: r.ug_playtime_forever != null ? Math.round((Number(r.ug_playtime_forever) / 60) * 10) / 10 : null,
        startedAt: Number(r.started_at || 0), endedAt: r.ended_at == null ? null : Number(r.ended_at), minutes, active,
      };
    });
}

function hasTradingCards(categories: string[]): boolean {
  return (categories || []).some((c) => /cromos de steam|steam trading cards|cartes à échanger|sammelkarten|trading cards/i.test(String(c)));
}

const STEAM_LANG: Record<string, string> = { es: 'spanish', en: 'english', pt: 'portuguese', fr: 'french', de: 'german' };

/** Steam Trading Cards section for game detail (owned + missing cards with images). */
const cardFetches = new Map<string, Promise<any>>();
const TRADING_CARDS_TTL = 6 * 3600;

function tradingCardsCacheKeys(user: any, appid: number, uiLang: string) {
  const steamLang = STEAM_LANG[uiLang] || 'english';
  const cacheKey = `steamcards:${user.steamid64}:${appid}:${steamLang}`;
  return { cacheKey, noneKey: `${cacheKey}:none` };
}

function fetchTradingCards(user: any, appid: number, uiLang: string): Promise<any> {
  const steamLang = STEAM_LANG[uiLang] || 'english';
  const inflightKey = `${user.steamid64}:${appid}:${steamLang}`;
  const prev = cardFetches.get(inflightKey);
  if (prev) return prev;
  const { cacheKey, noneKey } = tradingCardsCacheKeys(user, appid, uiLang);
  const task = (async () => {
    let cards: any = cacheGet(cacheKey, TRADING_CARDS_TTL);
    if (cards) return cards;
    if (cacheGet(noneKey, TRADING_CARDS_TTL)) return null;
    cards = await getTradingCards(String(user.steamid64), appid, steamLang).catch(() => null);
    if (cards) {
      cacheSet(cacheKey, cards);
      try { run('DELETE FROM app_cache WHERE key = ?', noneKey); } catch { /* noop */ }
    } else {
      // Remember games without a card set briefly so detail pages do not re-query Steam on every open.
      cacheSet(noneKey, { none: true });
    }
    return cards || null;
  })().finally(() => { cardFetches.delete(inflightKey); });
  cardFetches.set(inflightKey, task);
  return task;
}

/**
 * Steam Trading Cards section for game detail (owned + missing cards with images).
 * The Steam store does not always list the "Steam Trading Cards" category even when the game has a
 * card set (for example appid 2131650), so a missing category is not treated as "no cards":
 * /api/games/:appid/cards always probes the Steam Community gamecards page (cached positive and
 * negative results) and the detail page asks for it lazily after painting.
 * When `wait` is false (default) only the cache is used; known card games warm it in the background.
 */
async function loadTradingCards(user: any, appid: number, categories: string[], uiLang: string, wait = false) {
  if (user.is_demo) {
    const cards = getDemoTradingCards(appid);
    return { hasCards: !!cards, cards: cards || null };
  }
  const { cacheKey, noneKey } = tradingCardsCacheKeys(user, appid, uiLang);
  const cached: any = cacheGet(cacheKey, TRADING_CARDS_TTL);
  if (cached) return { hasCards: true, cards: cached };
  if (cacheGet(noneKey, TRADING_CARDS_TTL)) return { hasCards: false, cards: null };
  const hint = hasTradingCards(categories);
  if (wait) {
    const cards = await fetchTradingCards(user, appid, uiLang);
    return { hasCards: !!cards, cards: cards || null };
  }
  if (!hint) return { hasCards: false, cards: null };
  void fetchTradingCards(user, appid, uiLang);
  return { hasCards: true, cards: null };
}

// Reviews cache v2: SQLite app_cache envelope { at, data } so game details paint instantly from the
// last known reviews and revalidate in the background (a Worker round-trip is ~350-500 ms).
const REVIEWS_CACHE_TTL_MS = 20000;
const REVIEWS_CACHE_MAX_AGE_SEC = 7 * 86400;
const reviewRefreshInflight = new Map<string, Promise<void>>();
const reviewCacheEpoch = new Map<number, number>();

function readReviewCache(cacheKey: string): { at: number; data: any } | null {
  try {
    const hit = cacheGet(cacheKey, REVIEWS_CACHE_MAX_AGE_SEC) as { at: number; data: any } | null;
    return hit && hit.data !== undefined ? hit : null;
  } catch { return null; }
}

function writeReviewCache(cacheKey: string, data: any): void {
  try { cacheSet(cacheKey, { at: Date.now(), data }); } catch { /* noop */ }
}

/** Writes a review cache entry only if the user still exists and the cache was not purged meanwhile. */
function writeReviewCacheFor(userId: number, epoch: number, cacheKey: string, data: any): void {
  if ((reviewCacheEpoch.get(userId) || 0) !== epoch) return;
  try {
    if (!get('SELECT 1 AS x FROM users WHERE id = ?', userId)) return;
  } catch { return; }
  writeReviewCache(cacheKey, data);
}

function refreshReviewsInBackground(userId: number, epoch: number, cacheKey: string, fetchData: () => Promise<any>): void {
  if (reviewRefreshInflight.has(cacheKey)) return;
  const task = (async () => {
    try {
      const out = await fetchData();
      if (out) writeReviewCacheFor(userId, epoch, cacheKey, out);
    } catch { /* keep the cached reviews */ }
    finally { reviewRefreshInflight.delete(cacheKey); }
  })();
  reviewRefreshInflight.set(cacheKey, task);
}

function reviewsUnlinked() {
  return { linked: false, demo: false, items: [], summary: { count: 0, average: 0 }, myReview: null };
}

/** Friends' reviews for one game + the current user's own review. `fresh` forces a cloud refresh (review mutations). */
async function loadGameReviews(user: any, appid: number, fresh = false) {
  if (user.is_demo) return { linked: true, demo: true, ...getDemoReviews(user, appid) };
  const uid = Number(user.id);
  if (!hasCloudSync(uid)) return reviewsUnlinked();
  const epoch = reviewCacheEpoch.get(uid) || 0;
  const cacheKey = `revcache:v2:${uid}:appid:${appid}`;
  const fetchData = async () => {
    const res = await getCloudReviews(uid, appid);
    if (!res.ok) return { ok: false as const, res };
    return { ok: true as const, out: { linked: true, demo: false, ...decorateCloudReviews(user, res.data) } };
  };
  const hit = readReviewCache(cacheKey);
  if (!fresh && hit) {
    if (Date.now() - hit.at > REVIEWS_CACHE_TTL_MS) {
      refreshReviewsInBackground(uid, epoch, cacheKey, async () => { const r = await fetchData(); return r.ok ? r.out : null; });
    }
    return hit.data;
  }
  const r = await fetchData();
  if (r.ok) {
    writeReviewCacheFor(uid, epoch, cacheKey, r.out);
    return r.out;
  }
  if (hit) return { ...hit.data, stale: true };
  return { linked: !r.res.unlinked, demo: false, items: [], summary: { count: 0, average: 0 }, myReview: null, error: r.res.error || 'cloud_error' };
}

/** Social reviews for an external catalog game without a Steam appid (key: igdb:<id> / steam:<id>). */
async function loadCatalogReviews(user: any, gameKey: string, fresh = false) {
  if (user.is_demo) return { linked: true, demo: true, ...getDemoCatalogReviews(user, gameKey) };
  const uid = Number(user.id);
  if (!hasCloudSync(uid)) return reviewsUnlinked();
  const epoch = reviewCacheEpoch.get(uid) || 0;
  const cacheKey = `revcache:v2:${uid}:game:${gameKey}`;
  const fetchData = async () => {
    const res = await getCloudCatalogReviews(uid, gameKey);
    if (!res.ok) return { ok: false as const, res };
    return { ok: true as const, out: { linked: true, demo: false, ...decorateCloudReviews(user, res.data) } };
  };
  const hit = readReviewCache(cacheKey);
  if (!fresh && hit) {
    if (Date.now() - hit.at > REVIEWS_CACHE_TTL_MS) {
      refreshReviewsInBackground(uid, epoch, cacheKey, async () => { const r = await fetchData(); return r.ok ? r.out : null; });
    }
    return hit.data;
  }
  const r = await fetchData();
  if (r.ok) {
    writeReviewCacheFor(uid, epoch, cacheKey, r.out);
    return r.out;
  }
  if (hit) return { ...hit.data, stale: true };
  return { linked: !r.res.unlinked, demo: false, items: [], summary: { count: 0, average: 0 }, myReview: null, error: r.res.error || 'cloud_error' };
}

function cleanGeneralReviewsPaging(opts: { limit?: any; before?: any } = {}) {
  const ln = Number(opts?.limit);
  const limit = Number.isFinite(ln) ? Math.min(50, Math.max(1, Math.trunc(ln))) : 20;
  const raw = String(opts?.before ?? '').trim();
  const before = /^\d{1,12}(\|\d{17})?$/.test(raw) ? raw : null;
  return { limit, before };
}

/** General (all Güire users) reviews for one Steam or catalog game, with cursor pagination + likes. */
async function loadGeneralReviews(user: any, target: { kind: 'steam'; appid: number } | { kind: 'gameKey'; gameKey: string }, opts: { limit?: any; before?: any } = {}, fresh = false) {
  const { limit, before } = cleanGeneralReviewsPaging(opts);
  if (user.is_demo) {
    const base = target.kind === 'steam' ? getDemoReviews(user, target.appid) : getDemoCatalogReviews(user, target.gameKey);
    return { linked: true, demo: true, scope: 'general', ...base, hasMore: false, nextBefore: null };
  }
  const uid = Number(user.id);
  if (!hasCloudSync(uid)) return { ...reviewsUnlinked(), scope: 'general', hasMore: false, nextBefore: null };
  const epoch = reviewCacheEpoch.get(uid) || 0;
  const cacheKey = target.kind === 'steam'
    ? `revcache:v2:${uid}:appid:${target.appid}:general:${limit}:${before || ''}`
    : `revcache:v2:${uid}:game:${target.gameKey}:general:${limit}:${before || ''}`;
  const fetchData = async () => {
    const res = target.kind === 'steam'
      ? await getCloudReviews(uid, target.appid, { scope: 'general', limit, before })
      : await getCloudCatalogReviews(uid, target.gameKey, { scope: 'general', limit, before });
    if (!res.ok) return { ok: false as const, res };
    return { ok: true as const, out: { linked: true, demo: false, scope: 'general', ...decorateCloudReviews(user, res.data) } };
  };
  const hit = readReviewCache(cacheKey);
  if (!fresh && hit) {
    if (Date.now() - hit.at > REVIEWS_CACHE_TTL_MS) {
      refreshReviewsInBackground(uid, epoch, cacheKey, async () => { const r = await fetchData(); return r.ok ? r.out : null; });
    }
    return hit.data;
  }
  const r = await fetchData();
  if (r.ok) {
    writeReviewCacheFor(uid, epoch, cacheKey, r.out);
    return r.out;
  }
  if (hit) return { ...hit.data, stale: true };
  return {
    linked: !r.res.unlinked, demo: false, scope: 'general',
    items: [], summary: { count: 0, average: 0 }, myReview: null,
    hasMore: false, nextBefore: null, error: r.res.error || 'cloud_error',
  };
}

/** Drops every cached review page for one user after a review mutation (own review, imports, likes). */
function invalidateReviewCaches(userId: number): void {
  const uid = Number(userId);
  reviewCacheEpoch.set(uid, (reviewCacheEpoch.get(uid) || 0) + 1);
  try { run('DELETE FROM app_cache WHERE key LIKE ?', `revcache:v2:${uid}:%`); } catch { /* noop */ }
  for (const key of [...reviewRefreshInflight.keys()]) {
    if (key.startsWith(`revcache:v2:${uid}:`)) reviewRefreshInflight.delete(key);
  }
}

/** Returns cached reviews without blocking (used by lazy detail loads); kicks a background refresh when stale. */
function cachedReviewsFor(user: any, resolved: any): any | null {
  if (user.is_demo) return null;
  const uid = Number(user.id);
  if (!hasCloudSync(uid)) return reviewsUnlinked();
  let cacheKey: string;
  if (resolved.steamAppid) cacheKey = `revcache:v2:${uid}:appid:${resolved.steamAppid}`;
  else {
    const gameKey = resolved.gameKey || (resolved.entry || resolved.game ? catalogKeyForEntry(resolved.entry || resolved.game) : '');
    if (!gameKey) return null;
    cacheKey = `revcache:v2:${uid}:game:${gameKey}`;
  }
  const hit = readReviewCache(cacheKey);
  if (!hit) return null;
  if (Date.now() - hit.at > REVIEWS_CACHE_TTL_MS) {
    if (resolved.steamAppid) void loadGameReviews(user, resolved.steamAppid).catch(() => null);
    else {
      const gameKey = resolved.gameKey || catalogKeyForEntry(resolved.entry || resolved.game);
      void loadCatalogReviews(user, gameKey).catch(() => null);
    }
  }
  return hit.data;
}

/** External games with a Steam appid reuse the appid reviews table (visible from both pages); others use igdb:<id>. */
function catalogKeyForEntry(entry: any): string {
  if (entry.steamAppid) return `steam:${entry.steamAppid}`;
  return entry.source === 'igdb' ? `igdb:${entry.sourceId}` : `steam:${entry.sourceId}`;
}

// In-memory live cache shared by /api/dashboard and /api/live (stale-while-revalidate):
// avoids blocking Home on a Worker round-trip every 4 s per tab.
const liveCache = new Map<number, { at: number; data: any }>();
const liveInflight = new Map<number, Promise<any>>();
// Home polls /api/live every 4 s; refresh the cloud snapshot in the background at most every 12 s
// (served from memory in between). Summary/counts reuse this same snapshot.
const LIVE_REFRESH_MS = 12000;

function cachedLivePayload(userId: number): { at: number; data: any } | null {
  let hit = liveCache.get(userId);
  if (!hit) {
    try {
      const saved = cacheGet(`livecache:v2:${userId}`, 7 * 86400) as { at: number; data: any } | null;
      if (saved?.data) { hit = saved; liveCache.set(userId, saved); }
    } catch { /* noop */ }
  }
  return hit || null;
}

function saveLivePayload(userId: number, payload: any): void {
  const entry = { at: Date.now(), data: payload };
  liveCache.set(userId, entry);
  try { cacheSet(`livecache:v2:${userId}`, entry); } catch { /* cache is best-effort */ }
}

async function refreshLivePayload(user: any): Promise<any | null> {
  const userId = Number(user.id);
  if (!hasCloudSync(userId)) return null;
  const prev = liveInflight.get(userId);
  if (prev) return prev;
  const task = (async () => {
    try {
      const res = await getCloudLive(userId).catch(() => null);
      if (res && res.ok) {
        const fsData = await enrichFriendSessions(userId, res.data?.friendsSessions || {}, initialUiLanguage()).catch(() => ({ active: [], recent: [] }));
        const payload = {
          friendSessions: { linked: true, demo: false, ...fsData },
          unread: res.data?.unread || { incoming: 0, replies: 0, total: 0 },
        };
        saveLivePayload(userId, payload);
        return payload;
      }
      if (res && res.unlinked) {
        const payload = { friendSessions: { linked: false, demo: false, active: [], recent: [] }, unread: { incoming: 0, replies: 0, total: 0 } };
        saveLivePayload(userId, payload);
        return payload;
      }
      return null;
    } finally {
      liveInflight.delete(userId);
    }
  })();
  liveInflight.set(userId, task);
  return task;
}

/**
 * Returns the shared live snapshot (friends' sessions + challenge unread). Serves cached data instantly
 * (memory or last snapshot persisted in SQLite across app restarts) and refreshes in the background once
 * it is older than LIVE_REFRESH_MS; blocks only when this device has never fetched it.
 */
async function getLiveSnapshot(freshUser: any): Promise<any | null> {
  const userId = Number(freshUser.id);
  if (!hasCloudSync(userId)) return null;
  const cached = cachedLivePayload(userId);
  if (cached) {
    if (Date.now() - cached.at > LIVE_REFRESH_MS) void refreshLivePayload(freshUser).catch(() => {});
    return cached.data;
  }
  return await refreshLivePayload(freshUser).catch(() => null);
}

/** Non-blocking variant for first paint: returns the cached snapshot and kicks a refresh on a cold cache. */
async function getLiveSnapshotLoose(freshUser: any): Promise<any | null> {
  const userId = Number(freshUser.id);
  if (!hasCloudSync(userId)) return null;
  const cached = cachedLivePayload(userId);
  if (cached) {
    if (Date.now() - cached.at > LIVE_REFRESH_MS) void refreshLivePayload(freshUser).catch(() => {});
    return cached.data;
  }
  void refreshLivePayload(freshUser).catch(() => {});
  return null;
}

/** Friends' active + recent play sessions (cloud presence) for Home (never blocks the first paint). */
async function loadFriendSessions(user: any) {
  const userId = Number(user.id);
  if (user.is_demo) return { linked: true, demo: true, ...getDemoFriendSessions(userId) };
  if (!hasCloudSync(userId)) return { linked: false, demo: false, active: [], recent: [] };
  const payload = await getLiveSnapshotLoose(user);
  if (payload?.friendSessions) return payload.friendSessions;
  return { linked: true, demo: false, active: [], recent: [] };
}
/** Epoch-second range wide enough to contain any wall-clock year in any time zone (bounded ±2 days). */
function yearEpochRange(year: number): [number, number] {
  const lo = Math.floor(Date.UTC(year - 1, 11, 29, 0, 0, 0) / 1000);
  const hi = Math.floor(Date.UTC(year + 1, 0, 3, 0, 0, 0) / 1000);
  return [lo, hi];
}

function getAchYearDetail(userId: number, year: number, lang: string) {
  const tz = effectiveTz();
  const [lo, hi] = yearEpochRange(year);
  const rawRows = all(
    `SELECT ua.appid, ua.apiname, ua.unlocktime,
            g.name AS game_name, g.icon_url AS game_icon, g.cover_image, g.card_image, g.header_image,
            COALESCE(ai.display_name, ac.display_name, ua.apiname) AS display_name,
            COALESCE(ai.description, ac.description, '') AS description,
            ac.icon_url AS ach_icon, ac.icongray_url, ac.global_percent, ac.hidden
     FROM user_achievements ua
     JOIN games g ON g.appid = ua.appid
     LEFT JOIN achievements_catalog ac ON ac.appid = ua.appid AND ac.apiname = ua.apiname
     LEFT JOIN achievements_i18n ai ON ai.appid = ua.appid AND ai.apiname = ua.apiname AND ai.lang = ?
     WHERE ua.user_id = ? AND ua.unlocktime >= ? AND ua.unlocktime < ?
     ORDER BY ua.unlocktime DESC`, lang, userId, lo, hi
  ).filter((r: any) => r.unlocktime > 0 && yearInTz(tz, Number(r.unlocktime)) === year);
  const rows = rawRows;
  const playedRows = all(
    `SELECT e.appid, SUM(e.minutes_delta) AS mins, g.name AS game_name, g.icon_url, g.cover_image, g.card_image, g.header_image
     FROM play_events e LEFT JOIN games g ON g.appid = e.appid
     WHERE e.user_id = ? AND CAST(substr(e.date, 1, 4) AS INTEGER) = ? AND e.minutes_delta > 0
     GROUP BY e.appid`, userId, year
  );
  const map = new Map<number, any>();
  for (const r of rows) {
    const appid = Number(r.appid);
    let item = map.get(appid);
    if (!item) {
      item = {
        appid, name: r.game_name || `App ${appid}`, iconUrl: r.game_icon || null, coverImage: r.cover_image || null,
        cardImage: r.card_image || null, headerImage: r.header_image || null,
        minutes: 0, unlocked: 0, achievements: [],
      };
      map.set(appid, item);
    }
    item.unlocked++;
    item.achievements.push({
      apiname: r.apiname, name: r.display_name, description: r.hidden ? '' : (r.description || ''),
      iconUrl: r.ach_icon || null, iconGrayUrl: r.icongray_url || null, globalPercent: r.global_percent ?? null,
      hidden: !!r.hidden, unlockTime: Number(r.unlocktime || 0),
    });
  }
  for (const p of playedRows) {
    const appid = Number(p.appid);
    let item = map.get(appid);
    if (!item) {
      item = {
        appid, name: p.game_name || `App ${appid}`, iconUrl: p.icon_url || null, coverImage: p.cover_image || null,
        cardImage: p.card_image || null, headerImage: p.header_image || null, minutes: 0, unlocked: 0, achievements: [],
      };
      map.set(appid, item);
    }
    item.minutes = Number(p.mins || 0);
  }
  const games = [...map.values()].sort((a, b) => b.unlocked - a.unlocked || b.minutes - a.minutes || a.name.localeCompare(b.name));
  return { year, totalUnlocked: rows.length, gameCount: games.length, games };
}

function getAchByYear(userId: number) {
  const tz = effectiveTz();
  // Group unlocks by calendar year in the effective user time zone (a fixed SQL offset cannot model DST or other zones).
  const unlockRows = all('SELECT unlocktime FROM user_achievements WHERE user_id = ? AND unlocktime > 0', userId);
  const yearCounts = new Map<number, number>();
  for (const r of unlockRows) {
    const y = yearInTz(tz, Number(r.unlocktime));
    if (y > 0) yearCounts.set(y, (yearCounts.get(y) || 0) + 1);
  }
  const rows = [...yearCounts.entries()].sort((a, b) => a[0] - b[0]).map(([year, count]) => ({ year, count }));
  // Completed games (100% of achievements) per year: year when the game's last achievement was unlocked.
  // Uses game_sync_state (game total/earned) + user_achievements so it does not depend on the catalog.
  const platRows = all(
    `WITH earned AS (
       SELECT appid, COUNT(*) AS c, MAX(unlocktime) AS last_ts
       FROM user_achievements WHERE user_id = ? GROUP BY appid
     )
     SELECT e.appid, e.last_ts, gs.total, g.name, g.icon_url, g.cover_image, g.header_image
     FROM earned e
     JOIN game_sync_state gs ON gs.user_id = ? AND gs.appid = e.appid
     JOIN games g ON g.appid = e.appid
     WHERE gs.total > 0 AND gs.earned = gs.total AND e.c = gs.total AND e.last_ts > 0
     ORDER BY e.last_ts ASC`,
    userId, userId
  );
  const platByYear = new Map<number, any[]>();
  for (const p of platRows) {
    const yr = yearInTz(tz, Number(p.last_ts));
    const list = platByYear.get(yr) || [];
    list.push({
      appid: Number(p.appid), name: p.name, iconUrl: p.icon_url || null,
      coverImage: p.cover_image || null, headerImage: p.header_image || null,
      total: Number(p.total || 0), unlockTime: Number(p.last_ts),
    });
    platByYear.set(yr, list);
  }
  const byYear = new Map<number, any>();
  for (const r of rows) {
    const y = Number(r.year);
    byYear.set(y, { year: y, count: Number(r.count), platinums: 0, platinumGames: [] });
  }
  for (const [y, list] of platByYear) {
    const item = byYear.get(y) || { year: y, count: 0, platinums: 0, platinumGames: [] };
    item.platinums = list.length;
    item.platinumGames = list;
    byYear.set(y, item);
  }
  return [...byYear.values()].sort((a, b) => a.year - b.year);
}

function progressMap(userId: number) {
  const rows = all("SELECT appid, total, earned, synced_at FROM game_sync_state WHERE user_id = ? AND total > 0 AND (skipped_reason IS NULL OR skipped_reason NOT IN ('private', 'sin_estadisticas_publicas'))", userId);
  const m = new Map<number, { earned: number; total: number; pct: number }>();
  for (const r of rows) {
    const total = Number(r.total); const earned = Math.min(total, Number(r.earned || 0));
    m.set(Number(r.appid), { earned, total, pct: Math.round((earned / total) * 1000) / 10 });
  }
  return m;
}

function baseGame(appid: number) {
  return get('SELECT * FROM games WHERE appid = ?', appid);
}

function nextUnlockedAchievement(userId: number, appid: number) {
  const uiLang = initialUiLanguage();
  const rows = all(
    `SELECT ac.apiname, COALESCE(ai.display_name, ac.display_name) AS display_name,
            COALESCE(ai.description, ac.description) AS description, ac.global_percent, ac.hidden
     FROM achievements_catalog ac
     LEFT JOIN user_achievements ua ON ua.user_id = ? AND ua.appid = ac.appid AND ua.apiname = ac.apiname
     LEFT JOIN achievements_i18n ai ON ai.appid = ac.appid AND ai.apiname = ac.apiname AND ai.lang = ?
     WHERE ac.appid = ? AND ua.apiname IS NULL
     ORDER BY (ac.global_percent IS NULL), ac.global_percent DESC LIMIT 1`,
    userId, uiLang, appid
  );
  const a = rows[0];
  if (!a) return null;
  return { apiname: a.apiname, name: a.display_name, description: a.description, globalPercent: a.global_percent, hidden: !!a.hidden };
}

function getKpis(userId: number) {
  const pricing = getUserPricing(userId);
  const totals: any = get('SELECT COALESCE(SUM(playtime_forever), 0) AS minutes, COUNT(*) AS games FROM user_games WHERE user_id = ?', userId);
  const ach: any = get('SELECT COUNT(*) AS c FROM user_achievements WHERE user_id = ?', userId);
  const val: any = get(
    `SELECT COALESCE(SUM(gp.price_cents), 0) AS v FROM user_games ug
     JOIN game_prices gp ON gp.appid = ug.appid AND gp.country = ?
     WHERE ug.user_id = ? AND ug.is_family = 0 AND gp.price_cents IS NOT NULL AND gp.price_cents > 0`,
    pricing.country, userId
  );
  const totalMinutes = Number(totals?.minutes || 0);
  const extraHoursRow: any = get(
    `SELECT COALESCE(SUM(CASE WHEN external = 1 THEN COALESCE(hours, 0) WHEN external = 0 THEN COALESCE(hours_offset, 0) ELSE 0 END), 0) AS extra
     FROM collection_entries WHERE user_id = ?`, userId
  );
  const extraMinutes = Math.max(0, Math.round(Number(extraHoursRow?.extra || 0) * 60));
  const repertoireMinutes = totalMinutes + extraMinutes;
  const valueCents = Number(val?.v || 0);
  const ownedRow: any = get('SELECT COUNT(*) AS c FROM user_games WHERE user_id = ? AND is_free = 0 AND is_family = 0', userId);
  const freeRow: any = get('SELECT COUNT(*) AS c FROM user_games WHERE user_id = ? AND is_free = 1', userId);
  const familyRow: any = get('SELECT COUNT(*) AS c FROM user_games WHERE user_id = ? AND is_family = 1', userId);
  return {
    totalMinutes,
    totalHours: Math.round((totalMinutes / 60) * 10) / 10,
    repertoireMinutes,
    repertoireHours: Math.round((repertoireMinutes / 60) * 10) / 10,
    repertoireExtraHours: Math.round((extraMinutes / 60) * 10) / 10,
    gameCount: Number(totals?.games || 0),
    ownedGameCount: Number(ownedRow?.c || 0),
    freeGameCount: Number(freeRow?.c || 0),
    familyGameCount: Number(familyRow?.c || 0),
    achievementsUnlocked: Number(ach?.c || 0),
    libraryValueCents: valueCents,
    libraryValueCurrency: pricing.currency,
    costPerHourCents: totalMinutes > 0 ? Math.round(valueCents / (totalMinutes / 60)) : 0,
  };
}

function topGames(userId: number, limit = 5) {
  const pm = progressMap(userId);
  const pricing = getUserPricing(userId);
  const totalMin = getKpis(userId).totalMinutes || 1;
  const rows = all(
    `SELECT ug.appid, ug.playtime_forever, ug.rtime_last_played, ug.is_family, g.name, g.icon_url, g.cover_image, g.card_image, g.header_image, g.hero_image, g.genres,
            gp.price_cents AS pricing_price_cents, gp.currency AS pricing_currency
     FROM user_games ug JOIN games g ON g.appid = ug.appid
     LEFT JOIN game_prices gp ON gp.appid = ug.appid AND gp.country = ?
     WHERE ug.user_id = ? ORDER BY ug.playtime_forever DESC LIMIT ?`, pricing.country, userId, limit
  );
  return rows.map((r: any) => ({
    appid: Number(r.appid),
    name: r.name,
    isFamily: !!r.is_family,
    iconUrl: r.icon_url,
    coverImage: r.cover_image || null,
    cardImage: r.card_image || null,
    headerImage: r.header_image,
    heroImage: r.hero_image || null,
    genres: parseJson<string[]>(r.genres, []),
    playtimeHours: Math.round((Number(r.playtime_forever) / 60) * 10) / 10,
    sharePct: Math.round((Number(r.playtime_forever) / totalMin) * 100),
    completion: pm.get(Number(r.appid)) || null,
    priceCents: r.pricing_price_cents,
    priceCurrency: r.pricing_currency || pricing.currency,
  }));
}

function nearCompleteList(userId: number, limit = 12) {
  const pm = progressMap(userId);
  const rows = all(
    `SELECT ug.appid, g.name, g.icon_url, g.cover_image, g.card_image, g.header_image, g.hero_image, g.genres FROM user_games ug JOIN games g ON g.appid = ug.appid WHERE ug.user_id = ?`, userId
  );
  const items: any[] = [];
  for (const r of rows) {
    const p = pm.get(Number(r.appid));
    if (p && p.earned > 0 && p.earned < p.total) {
      items.push({
        appid: Number(r.appid), name: r.name, iconUrl: r.icon_url, coverImage: r.cover_image || null,
        cardImage: r.card_image || null, headerImage: r.header_image || null, heroImage: r.hero_image || null,
        genres: parseJson<string[]>(r.genres, []),
        earned: p.earned, total: p.total, pct: p.pct,
        remaining: p.total - p.earned,
      });
    }
  }
  items.sort((a, b) => b.pct - a.pct);
  // The next achievement is only fetched for games that will actually be shown.
  return items.slice(0, limit).map((it) => ({ ...it, nextAchievement: nextUnlockedAchievement(userId, it.appid) }));
}

// ---------- automatic light sync ----------
// Records the day's hours (play_events) without waiting for the user to press "Sync now".
const lastLight = new Map<number, number>();
const lightInFlight = new Set<number>();
async function maybeLightSync(user: any, maxAgeSec = 60) {
  if (!user || user.is_demo || user.is_private) return;
  const id = Number(user.id);
  if (isSyncRunning(id) || lightInFlight.has(id)) return;
  const last = lastLight.get(id) || 0;
  if (Date.now() / 1000 - last < maxAgeSec) return;
  lightInFlight.add(id);
  try {
    const okRun = await lightSync(id);
    if (okRun) lastLight.set(id, Math.floor(Date.now() / 1000));
  } catch { /* silent */ } finally {
    lightInFlight.delete(id);
  }
}

/** Starts light sync without blocking the HTTP response. Returns true if a sync is in progress or was just started. */
function kickLightSync(user: any, maxAgeSec = 30): boolean {
  if (!user || user.is_demo || user.is_private) return false;
  const id = Number(user.id);
  if (isSyncRunning(id) || lightInFlight.has(id)) return true;
  const last = lastLight.get(id) || 0;
  if (Date.now() / 1000 - last < maxAgeSec) return false;
  void maybeLightSync(user, maxAgeSec).catch(() => {});
  return true;
}

const lastArtCheck = new Map<number, number>();
/** Queues missing/outdated library art in small batches, at most once every 5 minutes per user. */
function enqueueOwnedArt(userId: number): void {
  try {
    const now = Date.now();
    if (now - (lastArtCheck.get(userId) || 0) < 5 * 60 * 1000) return;
    lastArtCheck.set(userId, now);
    const cutoff = nowSec() - 14 * 86400;
    const rows = all(
      `SELECT ug.appid FROM user_games ug JOIN games g ON g.appid = ug.appid
       WHERE ug.user_id = ? AND (g.art_version < 3 OR g.art_fetched_at IS NULL OR g.art_fetched_at < ?) LIMIT 48`,
      userId, cutoff
    );
    if (rows.length) queueGameArt(rows.map((r: any) => Number(r.appid)));
  } catch { /* noop */ }
}

// ---------- auth ----------
app.get('/api/health', (c) => c.json({
  ok: true, name: 'Güire', version: APP_VERSION, cloud: cloudEnabled(),
  csrf: CSRF_TOKEN,
  ...(SIDECAR_NONCE ? { nonce: SIDECAR_NONCE } : {}),
}));

// Localhost YouTube wrapper for the desktop UI. The app is served on 127.0.0.1, and YouTube rejects
// many music/OST videos (error 150) when the embed Referer is an IP address; this page is loaded on
// http://localhost:<port> inside the iframe so the YouTube embed request carries a localhost Referer.
app.get('/api/embed/yt/:v', (c) => {
  const v = String(c.req.param('v') || '');
  if (!/^[A-Za-z0-9_-]{11}$/.test(v)) return c.text('Invalid video id', 400);
  const src = `https://www.youtube-nocookie.com/embed/${v}?autoplay=1&rel=0&playsinline=1&modestbranding=1`;
  return c.html(
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<title>YouTube</title><style>html,body{margin:0;width:100%;height:100%;background:#000;overflow:hidden}'
    + 'iframe{position:absolute;inset:0;width:100%;height:100%;border:0;display:block}</style></head><body>'
    + `<iframe src="${src}" title="YouTube video player" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>`
    + '</body></html>',
  );
});

// Local Steam account avatars (5 min in-memory cache to avoid repeating the query).
const localAvatarCache = new Map<string, { url: string | null; at: number }>();

/** Steam accounts detected on this PC (registry + loginusers.vdf) with their public avatar. */
app.get('/api/local/steam-accounts', async (c) => {
  try {
    const local = getLocalSteamAccounts();
    const running = getRunningGame();
    let accounts: any[] = local.accounts;
    if (accounts.length) {
      const now = nowSec();
      const stale = accounts
        .map((a: any) => String(a.steamid64))
        .filter((id: string) => { const hit = localAvatarCache.get(id); return !hit || now - hit.at > 300; });
      if (stale.length) {
        try {
          const summaries = await getPlayerSummaries(stale.slice(0, 100));
          const byId = new Map<string, any>();
          for (const s of summaries) byId.set(String(s.steamid), s);
          for (const id of stale) {
            const s = byId.get(id);
            localAvatarCache.set(id, { url: s?.avatarfull || s?.avatarmedium || null, at: now });
          }
        } catch { /* if Steam does not respond, fall back to the initials avatar */ }
      }
      accounts = accounts.map((a: any) => ({ ...a, avatarUrl: localAvatarCache.get(String(a.steamid64))?.url || null }));
    }
    return c.json({ ...local, accounts, runningGame: running, platform: process.platform });
  } catch (e) {
    return c.json({ steamPath: null, accounts: [], activeSteamId: null, runningGame: null, platform: process.platform });
  }
});

/** Steam game currently running on this PC (for the Now Playing indicator in the top bar). */
app.get('/api/local/now-playing', (c) => {
  try {
    return c.json({ game: getRunningGame() || null });
  } catch {
    return c.json({ game: null });
  }
});

/** Running game with session start and cached art (used by the small taskbar game widget). */
app.get('/api/local/now-playing-info', (c) => {
  try {
    return c.json({ game: getNowPlayingInfo() });
  } catch {
    return c.json({ game: null });
  }
});

// ---------- UI language preference (persists across random localhost ports) ----------
const UI_LANGS = ['es', 'en', 'pt', 'fr', 'de'];
const UI_LANG_KEY = 'ui_lang:v1';

function initialUiLanguage(): string {
  const cached = cacheGet(UI_LANG_KEY, 20 * 365 * 86400);
  if (cached && UI_LANGS.includes(cached.language)) { const l = String(cached.language); writeLanguageFile(l); return l; }
  // Existing installations keep Spanish (the previous interface language); fresh installs open in English.
  const users = Number((get('SELECT COUNT(*) AS c FROM users') as any)?.c || 0);
  const lang = users > 0 ? 'es' : 'en';
  cacheSet(UI_LANG_KEY, { language: lang });
  writeLanguageFile(lang);
  return lang;
}

function widgetPrefPath(): string {
  return path.join(DATA_DIR, 'widget.json');
}

// Small JSON file read by the Rust tray thread so native tray strings follow the UI language.
let lastLanguageFile = '';
function writeLanguageFile(language: string): void {
  if (language === lastLanguageFile) return;
  lastLanguageFile = language;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(path.join(DATA_DIR, 'ui-prefs.json'), JSON.stringify({ language }), 'utf8');
  } catch (e) {
    console.warn('[prefs] could not write the language file', e);
  }
}

/** Shared with the desktop tray thread: widget enabled by default, persisted in widget.json. */
function readWidgetEnabled(): boolean {
  try {
    const raw = fs.readFileSync(widgetPrefPath(), 'utf8');
    const parsed = JSON.parse(raw);
    if (typeof parsed?.enabled === 'boolean') return parsed.enabled;
  } catch { /* default enabled */ }
  return true;
}

function writeWidgetEnabled(enabled: boolean): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(widgetPrefPath(), JSON.stringify({ enabled }), 'utf8');
  } catch (e) {
    console.warn('[prefs] could not write widget preference', e);
  }
}

function prefsPayload() {
  const sys = systemTimeZone();
  const pref = timezonePreference();
  return {
    language: initialUiLanguage(),
    widgetEnabled: readWidgetEnabled(),
    timezone: pref || sys,
    systemTimezone: sys,
    timezoneCustom: !!pref,
  };
}

app.get('/api/prefs', (c) => c.json(prefsPayload()));

app.post('/api/prefs', async (c) => {
  const body: any = await c.req.json().catch(() => ({}));
  const hasLanguage = body?.language !== undefined;
  const hasWidget = body?.widgetEnabled !== undefined;
  const hasTimezone = body?.timezone !== undefined;
  if (!hasLanguage && !hasWidget && !hasTimezone) return c.json({ error: 'No preferences to update', code: 'invalid_input' }, 400);
  if (hasLanguage) {
    const language = String(body.language || '');
    if (!UI_LANGS.includes(language)) return c.json({ error: 'Invalid language', code: 'invalid_language' }, 400);
    cacheSet(UI_LANG_KEY, { language });
    writeLanguageFile(language);
  }
  if (hasTimezone) {
    const tz = String(body.timezone || '').trim();
    if (!tz) clearTimezonePreference();
    else if (!setTimezonePreference(tz)) return c.json({ error: 'Invalid timezone', code: 'invalid_timezone' }, 400);
  }
  if (hasWidget) {
    // Changing tray/widget behavior requires a signed-in local session (UI preferences remain usable pre-login).
    if (!currentUser(c)) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
    if (typeof body.widgetEnabled !== 'boolean') return c.json({ error: 'Invalid widget preference', code: 'invalid_input' }, 400);
    writeWidgetEnabled(body.widgetEnabled);
  }
  return c.json({ ok: true, ...prefsPayload() });
});

/** Problem report: text + optional screenshot. Forwarded to the cloud and associated with the SteamID if there is a session. */
app.post('/api/feedback', async (c) => {
  const body: any = await c.req.json().catch(() => ({}));
  const message = String(body?.message || '').trim();
  if (message.length < 10) return c.json({ error: 'Describe the problem with a bit more detail.' }, 400);
  if (message.length > 2500) return c.json({ error: 'The message is too long (maximum 2500 characters).' }, 400);
  const user = currentUser(c);
  const screenshot = typeof body?.screenshot === 'string' && body.screenshot ? body.screenshot : null;
  if (screenshot && screenshot.length > 1000000) return c.json({ error: 'The screenshot is too large. Try a smaller image.' }, 400);
  if (!CLOUD_URL) return c.json({ error: 'Report submission is not available right now.' }, 503);
  const payload = {
    message,
    screenshot,
    version: APP_VERSION,
    page: String(body?.page || '').slice(0, 160),
    steamid: user && !user.is_demo ? String(user.steamid64) : '',
  };
  try {
    // The Worker ignores payload.steamid and only attributes a report when a valid Bearer token is
    // present; send this device's cloud token so signed-in reports keep their attribution.
    const headers: Record<string, string> = desktopCloudHeaders({ 'content-type': 'application/json' });
    const cloudSync = user && !user.is_demo ? getCloudSync(Number(user.id)) : null;
    if (cloudSync?.token) headers.authorization = `Bearer ${cloudSync.token}`;
    const res = await fetch(CLOUD_URL + '/feedback', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20000),
    });
    const j: any = await res.json().catch(() => null);
    if (!res.ok || !j?.ok) return c.json({ error: j?.error || 'We could not send the report. Please try again.' }, 502);
    return c.json({ ok: true });
  } catch {
    return c.json({ error: 'We could not send the report. Check your connection and try again.' }, 502);
  }
});

app.get('/api/auth/steam', (c) => {
  const state = crypto.randomBytes(18).toString('hex');
  setCookie(c, OPENID_STATE_COOKIE, state, { httpOnly: true, sameSite: 'Lax', path: '/api/auth/steam', maxAge: 600 });
  const returnTo = `${BASE_URL}/api/auth/steam/callback?state=${state}`;
  const params = new URLSearchParams({
    'openid.ns': 'http://specs.openid.net/auth/2.0',
    'openid.mode': 'checkid_setup',
    'openid.return_to': returnTo,
    'openid.realm': BASE_URL,
    'openid.identity': 'http://specs.openid.net/auth/2.0/identifier_select',
    'openid.claimed_id': 'http://specs.openid.net/auth/2.0/identifier_select',
  });
  return c.redirect(`https://steamcommunity.com/openid/login?${params.toString()}`);
});

app.get('/api/auth/steam/callback', async (c) => {
  try {
    const query = c.req.query();
    const cookieState = getCookie(c, OPENID_STATE_COOKIE) || '';
    const queryState = String(query.state || '');
    deleteCookie(c, OPENID_STATE_COOKIE, { path: '/api/auth/steam' });
    if (!cookieState || !queryState || cookieState.length !== queryState.length
      || !crypto.timingSafeEqual(Buffer.from(cookieState), Buffer.from(queryState))) {
      return c.redirect('/login?error=steam');
    }
    const expectedReturnTo = `${BASE_URL}/api/auth/steam/callback?state=${cookieState}`;
    if (!validOpenIdFields(query, expectedReturnTo)) return c.redirect('/login?error=steam');

    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) if (k.startsWith('openid.')) sp.set(k, String(v));
    const claimed = sp.get('openid.claimed_id') || '';
    const m = claimed.match(/\/id\/(\d{17})$/);
    if (!m) return c.redirect('/login?error=steam');
    const claimedSteamId = m[1];

    // Güire Cloud validates the assertion against Steam and issues the sync token.
    // If the cloud does not respond, validate locally so sign-in still works (offline mode).
    let steamid: string | null = null;
    let cloudToken: string | null = null;
    const cloud = await linkCloudFromOpenId(query);
    if (cloud.status === 'ok' && cloud.steamid === claimedSteamId) {
      steamid = cloud.steamid;
      cloudToken = cloud.token;
    } else if (cloud.status === 'invalid') {
      return c.redirect('/login?error=steam');
    } else {
      sp.set('openid.mode', 'check_authentication');
      const res = await fetch('https://steamcommunity.com/openid/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: sp.toString(),
        signal: AbortSignal.timeout(15000),
      });
      const text = await res.text();
      if (!/is_valid\s*:\s*true/i.test(text)) return c.redirect('/login?error=steam');
      steamid = claimedSteamId;
    }
    if (!steamid) return c.redirect('/login?error=steam');

    let user = get('SELECT * FROM users WHERE steamid64 = ?', steamid);
    if (!user) {
      const r = run('INSERT INTO users (steamid64, created_at, sync_status, sync_progress, sync_message) VALUES (?, ?, ?, 0, ?)', steamid, nowSec(), 'running', 'Preparing your profile…');
      user = get('SELECT * FROM users WHERE id = ?', Number(r.lastInsertRowid));
    }
    if (cloudToken) {
      saveCloudLink(Number(user.id), steamid, cloudToken);
      invalidateSocialCaches(Number(user.id));
      liveCache.delete(Number(user.id));
    }
    createSession(c, Number(user.id));
    if (!user.is_demo) startSync(Number(user.id));
    return c.redirect(user.sync_status === 'done' && user.last_sync_at ? '/' : '/onboarding');
  } catch (e) {
    console.error('[auth callback]', e);
    return c.redirect('/login?error=steam');
  }
});

app.post('/api/auth/logout', async (c) => {
  const user = currentUser(c);
  const token = getCookie(c, COOKIE);
  if (token) run('DELETE FROM auth_sessions WHERE token = ?', hashSessionToken(token));
  if (user && !user.is_demo) {
    const uid = Number(user.id);
    // Revoke this device's cloud token and clear shared caches (best effort; sign-out always succeeds locally).
    await revokeCloudToken(uid).catch(() => false);
    liveCache.delete(uid);
    liveInflight.delete(uid);
    invalidateSocialCaches(uid);
    try {
      run('DELETE FROM app_cache WHERE key LIKE ?', `livecache:v2:${uid}%`);
      run('DELETE FROM app_cache WHERE key LIKE ?', `revcache:%:${uid}:%`);
    } catch { /* noop */ }
  }
  deleteCookie(c, COOKIE, { path: '/', sameSite: 'Strict', httpOnly: true });
  setActiveTrackerUser(null);
  return c.json({ ok: true });
});

// ---------- me / sync ----------
app.get('/api/me', (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const friends: any = get('SELECT COUNT(*) AS c FROM friends WHERE user_id = ?', user.id);
  const badges: any = get('SELECT COUNT(*) AS c FROM badges WHERE user_id = ?', user.id);
  const supportRow: any = get('SELECT COALESCE(SUM(amount_cents), 0) AS v FROM supports WHERE user_id = ?', user.id);
  const vitrine = all(
    `SELECT g.appid, g.name, g.icon_url, g.cover_image, g.header_image
     FROM user_games ug JOIN games g ON g.appid = ug.appid
     WHERE ug.user_id = ? ORDER BY ug.playtime_forever DESC LIMIT 5`, user.id
  ).map((g: any) => ({ appid: Number(g.appid), name: g.name, iconUrl: g.icon_url || null, coverImage: g.cover_image || null, headerImage: g.header_image || null }));
  return c.json({
    user: serializeUser(user),
    steamAgeYears: ageYears(user.account_created),
    friendsCount: Number(friends?.c || 0),
    badgesCount: Number(badges?.c || 0),
    supportTotalCents: Number(supportRow?.v || 0),
    cloud: {
      enabled: cloudEnabled(),
      linked: hasCloudSync(Number(user.id)),
      steamid: getCloudSteamId(Number(user.id)),
    },
    vitrine,
  });
});

app.post('/api/sync', (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  if (!user.is_demo) startSync(Number(user.id));
  const fresh = get('SELECT * FROM users WHERE id = ?', user.id);
  return c.json({ ok: true, status: { status: fresh.sync_status, progress: fresh.sync_progress, message: fresh.sync_message, error: fresh.sync_error, isPrivate: !!fresh.is_private, errorCode: syncErrorCode(fresh) } });
});

app.get('/api/sync/status', (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  return c.json({
    status: user.sync_status, progress: user.sync_progress, message: user.sync_message, error: user.sync_error,
    isPrivate: !!user.is_private, errorCode: syncErrorCode(user), lastSyncAt: user.last_sync_at, running: isSyncRunning(Number(user.id)),
  });
});

// ---------- dashboard ----------
app.get('/api/dashboard', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const userId = Number(user.id);
  // Light sync and art run in the background: the Home screen responds instantly.
  const syncing = kickLightSync(user, 30);
  if (!user.is_demo) enqueueOwnedArt(userId);
  const freshUser = get('SELECT * FROM users WHERE id = ?', userId) || user;
  tickSessionsNow();
  const hasLocalSessions = !!get('SELECT 1 AS x FROM desktop_sessions WHERE user_id = ? AND ended_at IS NOT NULL LIMIT 1', userId);
  const dashboardForce = c.req.query('fresh') === '1';
  let sessionsPending = false;
  if (c.req.query('refresh') === '1') {
    await syncCloudSessions(userId).catch(() => false);
  } else {
    const sessionsRes = await ensureCloudSessionsFresh(userId, 10, {
      wait: !hasLocalSessions && !hasSyncMarker('sessions', userId), force: dashboardForce,
    }).catch(() => ({ pending: false }));
    sessionsPending = sessionsRes.pending;
  }
  const kpis = getKpis(userId);
  const monthly = getMonthlySeries(userId);
  const byYear = getAchByYear(userId);
  const near = nearCompleteList(userId, 5);
  const top = topGames(userId, 5);
  const ranges = getHourRanges(userId, Number(user.created_at));
  const friendSessions = await loadFriendSessions(freshUser).catch(() => ({ linked: false, demo: false, active: [], recent: [] }));
  return c.json({
    user: serializeUser(freshUser), steamAgeYears: ageYears(freshUser.account_created),
    kpis, monthly, ranges, achievementsByYear: byYear, topGames: top, nearComplete: near,
    lastPlayed: getLastPlayedGame(userId), recentSessions: getRecentSessions(freshUser), friendSessions,
    year: currentYear(),
    trackedSince: freshUser.created_at,
    syncing: syncing || sessionsPending,
  });
});

// ---------- live snapshot (Home sessions + challenge notifications, polled in real time) ----------
app.get('/api/live', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const userId = Number(user.id);
  const freshUser = get('SELECT * FROM users WHERE id = ?', userId) || user;
  tickSessionsNow();
  // Polled in the background by Home: refresh sessions here so the next poll paints the synced list.
  await ensureCloudSessionsFresh(userId, 15, { wait: true }).catch(() => {});
  const recentSessions = getRecentSessions(freshUser);
  if (user.is_demo) {
    return c.json({
      recentSessions,
      friendSessions: { linked: true, demo: true, ...getDemoFriendSessions(userId) },
      challengeSummary: { linked: true, demo: true, ...getDemoChallengeSummary(user) },
      now: nowSec(),
    });
  }
  let friendSessions: any = { linked: false, demo: false, active: [], recent: [] };
  let challengeSummary: any = { linked: false, unread: { incoming: 0, replies: 0, total: 0 } };
  if (hasCloudSync(userId)) {
    const payload = await getLiveSnapshot(freshUser);
    if (payload) {
      friendSessions = payload.friendSessions;
      challengeSummary = { linked: true, unread: payload.unread };
    } else {
      friendSessions = { linked: true, demo: false, active: [], recent: [] };
      challengeSummary = { linked: true, unread: { incoming: 0, replies: 0, total: 0 } };
    }
  }
  return c.json({ recentSessions, friendSessions, challengeSummary, now: nowSec() });
});

// ---------- games ----------
app.get('/api/games', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const userId = Number(user.id);
  const firstCollectionSync = !hasSyncMarker('coll', userId) && !get('SELECT 1 AS x FROM collection_entries WHERE user_id = ? LIMIT 1', userId);
  let collPending = false;
  if (c.req.query('refresh') === '1') {
    await syncCloudCollection(userId).catch(() => false);
  } else {
    const collRes = await ensureCloudCollectionFresh(userId, 15, {
      wait: firstCollectionSync, force: c.req.query('fresh') === '1',
    }).catch(() => ({ pending: false }));
    collPending = collRes.pending;
  }
  const pricing = pricingOfUser(user);
  const pm = progressMap(userId);
  const rows = all(
    `SELECT ug.appid, ug.playtime_forever, ug.playtime_2weeks, ug.rtime_last_played, ug.has_stats, ug.is_free, ug.is_family,
            g.name, g.icon_url, g.cover_image, g.card_image, g.header_image, g.genres, g.short_description, g.release_date,
            gp.price_cents AS pricing_price_cents, gp.currency AS pricing_currency, gp.discount_percent AS pricing_discount_percent
     FROM user_games ug JOIN games g ON g.appid = ug.appid
     LEFT JOIN game_prices gp ON gp.appid = ug.appid AND gp.country = ?
     WHERE ug.user_id = ? ORDER BY ug.playtime_forever DESC`, pricing.country, userId
  );
  const personalByAppid = new Map<number, any>();
  for (const row of all("SELECT * FROM collection_entries WHERE user_id = ? AND source = 'steam' AND external = 0", userId)) {
    const entry = mapCollectionRow(row);
    personalByAppid.set(Number(entry.sourceId), entry);
  }
  const games = rows.map((r: any) => ({
    appid: Number(r.appid), name: r.name, iconUrl: r.icon_url,
    coverImage: r.cover_image || null, headerImage: r.header_image,
    isFree: !!r.is_free, isFamily: !!r.is_family,
    genres: parseJson<string[]>(r.genres, []),
    playtimeHours: Math.round((Number(r.playtime_forever) / 60) * 10) / 10,
    playtime2WeeksMinutes: Number(r.playtime_2weeks || 0),
    lastPlayed: r.rtime_last_played ? Number(r.rtime_last_played) : null,
    completion: pm.get(Number(r.appid)) || null,
    priceCents: r.pricing_price_cents, priceCurrency: r.pricing_currency || pricing.currency, discountPercent: Number(r.pricing_discount_percent || 0),
    entry: personalByAppid.get(Number(r.appid)) || null,
  }));
  const missingArt = rows.filter((r: any) => !r.cover_image || !r.card_image || !r.header_image).map((r: any) => Number(r.appid));
  if (missingArt.length) queueGameArt(missingArt);
  const familyCount = games.filter((g: any) => g.isFamily).length;
  const freeCount = games.filter((g: any) => g.isFree).length;
  const ownedCount = games.filter((g: any) => !g.isFree && !g.isFamily).length;
  return c.json({ games, total: games.length, meta: { total: games.length, ownedCount, freeCount, familyCount }, syncing: collPending });
});

// Steam review summaries for the whole library (used by Mis juegos sorting).
app.get('/api/games/reviews', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const userId = Number(user.id);
  const rows = all(
    `SELECT appid FROM user_games WHERE user_id = ?
     UNION
     SELECT steam_appid AS appid FROM collection_entries WHERE user_id = ? AND external = 1 AND steam_appid IS NOT NULL`,
    userId, userId
  );
  const appids = rows
    .map((r: any) => Number(r.appid))
    .filter((id: number) => Number.isInteger(id) && id > 0 && id < 900000000);
  const reviews: Record<string, any> = {};
  const missing: number[] = [];
  for (const appid of appids) {
    const cached = cacheGet(`steamreviews:${appid}`, 7 * 86400);
    if (cached && Number(cached.total || 0) > 0) reviews[String(appid)] = cached;
    else missing.push(appid);
  }
  let unavailable = false;
  if (missing.length && !user.is_demo) {
    const fetched = await getAppReviewSummaries(missing).catch(() => null);
    if (!fetched) unavailable = true;
    else {
      if (fetched.size) {
        tx(() => {
          for (const [appid, summary] of fetched) cacheSet(`steamreviews:${appid}`, summary);
        });
      }
      for (const [appid, summary] of fetched) reviews[String(appid)] = summary;
    }
  }
  return c.json({ reviews, unavailable, total: appids.length, found: Object.keys(reviews).length });
});

function safeCompanyUrl(v: any): string | null {
  const s = String(v || '').trim();
  return /^https?:\/\/[^\s"'<>]+$/i.test(s) && s.length <= 300 ? s : null;
}
function cleanCompanyNames(...lists: any[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const list of lists) {
    for (const item of (Array.isArray(list) ? list : [])) {
      const raw = typeof item === 'string' ? item : (item && typeof item === 'object' ? item.name : '');
      const name = String(raw || '').replace(/\s+/g, ' ').trim().slice(0, 100);
      if (!name) continue;
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(name);
      if (out.length >= 6) return out;
    }
  }
  return out;
}
/** Developers, publishers and official/developer website for a Steam game (Steam appdetails + IGDB companies, cached). */
async function gameCompaniesForSteam(userId: number, appid: number, country: string): Promise<{ developers: string[]; publishers: string[]; website: string | null; developerWebsite: string | null }> {
  const sdKey = `steamdetails:v2:${appid}`;
  let sd: any = cacheGet(sdKey, 7 * 86400);
  if (!sd) {
    const d = await getAppDetails(appid, country || 'US', 'english').catch(() => null as any);
    if (d) {
      sd = {
        developers: cleanCompanyNames(d.developers),
        publishers: cleanCompanyNames(d.publishers),
        website: safeCompanyUrl(d.website),
      };
      cacheSet(sdKey, sd);
    }
  }
  const igKey = `igdbsteam:v1:${appid}`;
  let ig: any = cacheGet(igKey, 7 * 86400);
  if (!ig && hasCloudSync(userId)) {
    const res = await getCloudIgdbSteamGame(userId, appid).catch(() => null as any);
    const g = res?.ok && Array.isArray(res.data?.games) ? res.data.games[0] : null;
    if (g) {
      ig = {
        developers: cleanCompanyNames(g.developers),
        publishers: cleanCompanyNames(g.publishers),
        website: safeCompanyUrl(g.website),
        developerWebsite: safeCompanyUrl(g.developerWebsite),
      };
      cacheSet(igKey, ig);
    }
  }
  return {
    developers: cleanCompanyNames(sd?.developers, ig?.developers),
    publishers: cleanCompanyNames(sd?.publishers, ig?.publishers),
    website: safeCompanyUrl(sd?.website) || safeCompanyUrl(ig?.website) || null,
    developerWebsite: safeCompanyUrl(ig?.developerWebsite) || null,
  };
}

app.get('/api/games/:appid', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const userId = Number(user.id);
  const appid = Number(c.req.param('appid'));
  if (!Number.isInteger(appid) || appid <= 0 || appid >= 900000000) return c.json({ error: 'Game not found in your library' }, 404);
  const langParam = String(c.req.query('lang') || '');
  const uiLang = UI_LANGS.includes(langParam) ? langParam : initialUiLanguage();
  const pricing = pricingOfUser(user);
  const row = get(
    `SELECT ug.playtime_forever, ug.playtime_2weeks, ug.rtime_last_played, ug.is_family, ug.has_stats, g.*,
            gp.price_cents AS pricing_price_cents, gp.currency AS pricing_currency,
            gp.price_initial_cents AS pricing_price_initial_cents, gp.discount_percent AS pricing_discount_percent
     FROM user_games ug JOIN games g ON g.appid = ug.appid
     LEFT JOIN game_prices gp ON gp.appid = ug.appid AND gp.country = ?
     WHERE ug.user_id = ? AND ug.appid = ?`, pricing.country, userId, appid
  );
  if (!row) return c.json({ error: 'Game not found in your library' }, 404);
  if (!user.is_demo) {
    const likelyHasAchievements = !!row.has_stats || /steam achievements/i.test(String(row.categories || ''));
    if (likelyHasAchievements) await ensureGameAchievementsReady(userId, String(user.steamid64 || ''), appid).catch(() => {});
    await ensureAchGroups(appid, uiLang).catch(() => {});
    await ensureAchLocale(appid, uiLang).catch(() => {});
  }
  if (!user.is_demo && (!row.cover_image || !row.card_image || !row.hero_image)) queueGameArt([appid]);
  const st: any = get('SELECT total, earned, skipped_reason, synced_at FROM game_sync_state WHERE user_id = ? AND appid = ?', userId, appid);
  const achPrivate = st?.skipped_reason === 'private' || st?.skipped_reason === 'sin_estadisticas_publicas';
  const achRows = all(
    `SELECT ac.apiname,
            COALESCE(ai.display_name, ac.display_name) AS display_name,
            COALESCE(ai.description, ac.description) AS description,
            ac.hidden, ac.icon_url, ac.icongray_url, ac.global_percent, ac.group_id, ac.archived,
            ua.unlocktime
     FROM achievements_catalog ac
     LEFT JOIN user_achievements ua ON ua.user_id = ? AND ua.appid = ac.appid AND ua.apiname = ac.apiname
     LEFT JOIN achievements_i18n ai ON ai.appid = ac.appid AND ai.apiname = ac.apiname AND ai.lang = ?
     WHERE ac.appid = ?`, userId, uiLang, appid
  );
  // Set names are canonical (original Steam English names) and are shown untranslated in every UI
  // language, so the legacy achievement_groups_i18n rows are intentionally ignored here.
  const rawGroups = all(
    `SELECT g.group_id, g.dlc_appid, g.archived, g.sort_order,
            COALESCE(g.name, '') AS group_name
     FROM achievement_groups g
     WHERE g.appid = ?
     ORDER BY CASE WHEN g.group_id = 0 THEN -1 WHEN g.dlc_appid > 0 THEN 0 ELSE 1 END,
              g.sort_order ASC, g.group_id ASC`,
    appid
  );
  const rawGroupById = new Map<number, any>();
  for (const rg of rawGroups) rawGroupById.set(Number(rg.group_id), rg);
  // Match Steam Achievement Sets exactly: group 0 is the base game and every non-zero group
  // returned by Steam is its own set, including free/extra sets whose dlc_appid is 0 (for example
  // "Sea of Sorrow" in Hollow Knight: Silksong). Only achievements pointing to an unknown group
  // fall back to the base group.
  const resolvedGroupId = (rawId: number): number => {
    const id = Number(rawId || 0);
    return rawGroupById.has(id) ? id : 0;
  };
  const achievements = achRows.map((a: any) => ({
    apiname: a.apiname, name: a.display_name, description: a.description, hidden: !!a.hidden,
    iconUrl: a.icon_url, iconGrayUrl: a.icongray_url, globalPercent: a.global_percent,
    unlocked: a.unlocktime != null, unlockTime: a.unlocktime || null,
    groupId: resolvedGroupId(Number(a.group_id || 0)), archived: !!a.archived,
  }));
  const unlocked = achievements.filter((a: any) => a.unlocked);
  achievements.sort((a: any, b: any) => Number(b.unlocked) - Number(a.unlocked) || (a.globalPercent ?? 100) - (b.globalPercent ?? 100));
  const plan = achievements.filter((a: any) => !a.unlocked).sort((a: any, b: any) => (b.globalPercent ?? 0) - (a.globalPercent ?? 0));
  const groupAgg = new Map<number, any>();
  const ensureGroupAgg = (id: number) => {
    let g = groupAgg.get(id);
    if (!g) {
      if (id === 0) {
        g = { id: 0, name: '', dlcAppid: 0, archived: false, isDlc: false, total: 0, earned: 0, pct: 0 };
      } else {
        const rg = rawGroupById.get(id);
        g = {
          id, name: String(rg?.group_name || ''), dlcAppid: Number(rg?.dlc_appid || 0),
          archived: !!rg?.archived, isDlc: Number(rg?.dlc_appid || 0) > 0, total: 0, earned: 0, pct: 0,
        };
      }
      groupAgg.set(id, g);
    }
    return g;
  };
  for (const a of achievements) {
    const g = ensureGroupAgg(Number(a.groupId || 0));
    g.total++;
    if (a.unlocked) g.earned++;
  }
  for (const g of groupAgg.values()) g.pct = g.total > 0 ? Math.round((g.earned / g.total) * 1000) / 10 : 0;
  const achievementGroups: any[] = [];
  if (groupAgg.has(0)) achievementGroups.push(groupAgg.get(0));
  for (const rg of rawGroups) {
    const id = Number(rg.group_id);
    if (id !== 0 && groupAgg.has(id)) achievementGroups.push(groupAgg.get(id));
  }
  const total = achievements.length || Number(st?.total || 0);
  const earned = achPrivate ? 0 : (unlocked.length || Number(st?.earned || 0));
  const categories = parseJson<string[]>(row.categories, []);
  let reviewSummary: any = cacheGet(`steamreviews:${appid}`, 7 * 86400);
  if (!reviewSummary && !user.is_demo) {
    reviewSummary = await getAppReviewSummary(appid).catch(() => null);
    if (reviewSummary) cacheSet(`steamreviews:${appid}`, reviewSummary);
  }
  const companies = await gameCompaniesForSteam(userId, appid, pricing.country).catch(() => ({ developers: [], publishers: [], website: null, developerWebsite: null }));
  const lazyReviews = c.req.query('lazy') === '1';
  const cardsInfo = await loadTradingCards(user, appid, categories, uiLang, false).catch(() => ({ hasCards: hasTradingCards(categories), cards: null }));
  let reviewsInfo: any = null;
  let reviewsPending = false;
  if (lazyReviews) {
    // Paint the game immediately: use cached reviews when available, otherwise the client requests
    // /api/games/:appid/reviews right after the page is visible.
    reviewsInfo = cachedReviewsFor(user, { steamAppid: appid });
    if (!reviewsInfo) reviewsPending = true;
  } else {
    reviewsInfo = await loadGameReviews(user, appid).catch(() => ({ linked: false, demo: false, items: [], summary: { count: 0, average: 0 }, myReview: null }));
  }
  return c.json({
    game: {
      appid, name: row.name, iconUrl: row.icon_url, coverImage: row.cover_image || null, cardImage: row.card_image || null, headerImage: row.header_image, heroImage: row.hero_image || null,
      genres: parseJson<string[]>(row.genres, []), categories,
      hasTradingCards: cardsInfo.hasCards,
      priceCents: row.pricing_price_cents, priceCurrency: row.pricing_currency || pricing.currency, priceInitialCents: row.pricing_price_initial_cents,
      discountPercent: row.pricing_discount_percent ?? 0, releaseDate: row.release_date, shortDescription: row.short_description,
      developers: companies.developers, publishers: companies.publishers,
      website: companies.website, developerWebsite: companies.developerWebsite,
    },
    reviewSummary: reviewSummary || null, language: uiLang,
    tradingCards: cardsInfo.hasCards ? cardsInfo.cards : null,
    reviews: reviewsInfo,
    reviewsPending,
    userGame: {
      playtimeHours: Math.round((Number(row.playtime_forever) / 60) * 10) / 10,
      playtime2WeeksMinutes: Number(row.playtime_2weeks || 0),
      lastPlayed: row.rtime_last_played ? Number(row.rtime_last_played) : null,
      isFamily: !!row.is_family,
    },
    completion: total > 0 && !achPrivate ? { earned, total, pct: Math.round((earned / total) * 1000) / 10 } : null,
    achievementsPrivate: achPrivate,
    achievements, achievementGroups, plan: achPrivate ? [] : plan, hasCatalog: achRows.length > 0,
    collectionEntry: getCollectionEntry(userId, 'steam', String(appid), false),
  });
});

// Reviews for an owned library game, loaded lazily after the detail page paints.
app.get('/api/games/:appid/reviews', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const appid = Number(c.req.param('appid'));
  if (!Number.isInteger(appid) || appid <= 0 || !get('SELECT 1 AS x FROM user_games WHERE user_id = ? AND appid = ?', user.id, appid)) {
    return c.json({ error: 'Game not found in your library' }, 404);
  }
  const general = c.req.query('scope') === 'general';
  const reviews = general
    ? await loadGeneralReviews(user, { kind: 'steam', appid }, { limit: c.req.query('limit'), before: c.req.query('before') })
      .catch(() => ({ linked: false, demo: false, scope: 'general', items: [], summary: { count: 0, average: 0 }, myReview: null, hasMore: false, nextBefore: null }))
    : await loadGameReviews(user, appid)
      .catch(() => ({ linked: false, demo: false, items: [], summary: { count: 0, average: 0 }, myReview: null }));
  return c.json({ ok: true, reviews });
});

// ---------- Steam trading cards (lazy endpoint for game detail) ----------
app.get('/api/games/:appid/cards', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const appid = Number(c.req.param('appid'));
  if (!Number.isInteger(appid) || appid <= 0 || appid >= 900000000) return c.json({ error: 'Game not found in your library' }, 404);
  const row: any = get('SELECT categories FROM games WHERE appid = ?', appid);
  const langParam = String(c.req.query('lang') || '');
  const uiLang = UI_LANGS.includes(langParam) ? langParam : initialUiLanguage();
  const info = await loadTradingCards(user, appid, parseJson<string[]>(row?.categories, []), uiLang, true)
    .catch(() => ({ hasCards: false, cards: null }));
  return c.json({ hasCards: info.hasCards, cards: info.hasCards ? (info.cards || null) : null, language: uiLang });
});

// ---------- goals / metas (0.15.0) ----------
app.get('/api/goals', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const userId = Number(user.id);
  // Local-first: existing goals paint instantly; a stale cache refreshes in the background and the
  // screen revalidates once (syncing flag). A new device with no goals yet waits for the first pull.
  const firstCollectionSync = !hasSyncMarker('coll', userId) && !get('SELECT 1 AS x FROM collection_entries WHERE user_id = ? LIMIT 1', userId);
  const firstGoalsSync = !hasSyncMarker('goals', userId) && !get('SELECT 1 AS x FROM goals WHERE user_id = ? LIMIT 1', userId);
  if (c.req.query('refresh') === '1') {
    await Promise.all([syncCloudCollection(userId).catch(() => false), syncCloudGoals(userId).catch(() => false)]);
    return c.json({ ok: true, goals: listGoals(userId), syncing: false });
  }
  const force = c.req.query('fresh') === '1';
  const [collRes, goalsRes] = await Promise.all([
    ensureCloudCollectionFresh(userId, 15, { wait: firstCollectionSync, force }).catch(() => ({ pending: false })),
    ensureCloudGoalsFresh(userId, 15, { wait: firstGoalsSync, force }).catch(() => ({ pending: false })),
  ]);
  return c.json({ ok: true, goals: listGoals(userId), syncing: collRes.pending || goalsRes.pending });
});

app.post('/api/goals', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const body = await c.req.json().catch(() => ({}));
  try {
    const userId = Number(user.id);
    const goal = createGoal(userId, body);
    kickCloudGoalsSync(userId);
    return c.json({ ok: true, goal, goals: listGoals(userId) });
  } catch (e: any) {
    if (e instanceof GoalError) return c.json({ error: e.message }, e.status as any);
    throw e;
  }
});

app.put('/api/goals/:id', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: 'Goal not found' }, 404);
  const body = await c.req.json().catch(() => ({}));
  try {
    const userId = Number(user.id);
    const goal = updateGoal(userId, id, body);
    kickCloudGoalsSync(userId);
    return c.json({ ok: true, goal, goals: listGoals(userId) });
  } catch (e: any) {
    if (e instanceof GoalError) return c.json({ error: e.message }, e.status as any);
    throw e;
  }
});

app.delete('/api/goals/:id', (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: 'Goal not found' }, 404);
  const userId = Number(user.id);
  const deleted = deleteGoal(userId, id);
  if (!deleted) return c.json({ error: 'Goal not found' }, 404);
  kickCloudGoalsSync(userId);
  return c.json({ ok: true, deleted: true, goals: listGoals(userId) });
});

// ---------- custom lists (lists of games from the library or the external catalog, synced to cloud) ----------
function listErrorResponse(c: any, e: any) {
  if (e instanceof ListError) return c.json({ error: e.message, code: errorCodeFor(e.message, e.status) }, e.status as any);
  throw e;
}

app.get('/api/lists', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  const userId = Number(user.id);
  let pending = false;
  if (!user.is_demo) {
    const firstListsSync = !hasSyncMarker('lists', userId) && !get('SELECT 1 AS x FROM user_lists WHERE user_id = ? LIMIT 1', userId);
    if (c.req.query('refresh') === '1') {
      await syncCloudLists(userId).catch(() => false);
    } else {
      const res = await ensureCloudListsFresh(userId, 15, {
        wait: firstListsSync, force: c.req.query('fresh') === '1',
      }).catch(() => ({ pending: false }));
      pending = !!res.pending;
    }
  }
  return c.json({ ok: true, lists: listLists(userId), syncing: pending });
});

app.get('/api/lists/picker', (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  const result = pickerLibrary(Number(user.id), c.req.query('q'), c.req.query('year'));
  return c.json({ ok: true, games: result.games, total: result.total });
});

app.post('/api/lists', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  const body: any = await c.req.json().catch(() => ({}));
  try {
    const userId = Number(user.id);
    const list = createList(userId, body);
    if (!user.is_demo) kickCloudListsSync(userId);
    return c.json({ ok: true, list, lists: listLists(userId) });
  } catch (e: any) {
    return listErrorResponse(c, e);
  }
});

app.put('/api/lists/:id', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: 'List not found', code: 'not_found' }, 404);
  const body: any = await c.req.json().catch(() => ({}));
  try {
    const userId = Number(user.id);
    const list = updateList(userId, id, body);
    if (!user.is_demo) kickCloudListsSync(userId);
    return c.json({ ok: true, list, lists: listLists(userId) });
  } catch (e: any) {
    return listErrorResponse(c, e);
  }
});

app.delete('/api/lists/:id', (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: 'List not found', code: 'not_found' }, 404);
  try {
    const userId = Number(user.id);
    const deleted = deleteList(userId, id);
    if (!deleted) return c.json({ error: 'List not found', code: 'not_found' }, 404);
    if (!user.is_demo) kickCloudListsSync(userId);
    return c.json({ ok: true, deleted: true, lists: listLists(userId) });
  } catch (e: any) {
    return listErrorResponse(c, e);
  }
});

app.post('/api/lists/:id/items', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: 'List not found', code: 'not_found' }, 404);
  const body: any = await c.req.json().catch(() => ({}));
  try {
    const userId = Number(user.id);
    const result = addListItem(userId, id, body?.item || body);
    if (result.added && !user.is_demo) kickCloudListsSync(userId);
    return c.json({ ok: true, list: result.list, item: result.item, added: result.added });
  } catch (e: any) {
    return listErrorResponse(c, e);
  }
});

app.post('/api/lists/:id/move', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: 'List not found', code: 'not_found' }, 404);
  const body: any = await c.req.json().catch(() => ({}));
  try {
    const userId = Number(user.id);
    const result = moveListItem(userId, id, body);
    if (!user.is_demo) kickCloudListsSync(userId);
    return c.json({
      ok: true, moved: true, alreadyInTarget: result.alreadyInTarget,
      list: result.source, targetList: result.target, lists: listLists(userId),
    });
  } catch (e: any) {
    return listErrorResponse(c, e);
  }
});

app.delete('/api/lists/:id/items/:key', (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id) || id <= 0) return c.json({ error: 'List not found', code: 'not_found' }, 404);
  try {
    const userId = Number(user.id);
    const list = removeListItem(userId, id, c.req.param('key'));
    if (!user.is_demo) kickCloudListsSync(userId);
    return c.json({ ok: true, list, lists: listLists(userId) });
  } catch (e: any) {
    return listErrorResponse(c, e);
  }
});

// ---------- personal collection + global catalog (0.14.0) ----------
app.get('/api/collection', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const userId = Number(user.id);
  const firstCollectionSync = !hasSyncMarker('coll', userId) && !get('SELECT 1 AS x FROM collection_entries WHERE user_id = ? LIMIT 1', userId);
  let collPending = false;
  if (c.req.query('refresh') === '1') {
    await syncCloudCollection(userId).catch(() => false);
  } else {
    const collRes = await ensureCloudCollectionFresh(userId, 15, {
      wait: firstCollectionSync, force: c.req.query('fresh') === '1',
    }).catch(() => ({ pending: false }));
    collPending = collRes.pending;
  }
  const entries = listCollection(userId);
  return c.json({ ok: true, entries, externalCount: entries.filter((e) => e.external).length, syncing: collPending });
});

app.put('/api/collection/:source/:sourceId', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const body = await c.req.json().catch(() => ({}));
  try {
    const userId = Number(user.id);
    const entry = upsertCollectionEntry(userId, {
      ...body,
      source: c.req.param('source'),
      sourceId: c.req.param('sourceId'),
    });
    kickCloudCollectionSync(userId);
    return c.json({ ok: true, entry, entries: listCollection(userId) });
  } catch (e: any) {
    if (e instanceof CollectionError) return c.json({ error: e.message }, e.status as any);
    throw e;
  }
});

app.post('/api/collection', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const body = await c.req.json().catch(() => ({}));
  try {
    const userId = Number(user.id);
    const entry = upsertCollectionEntry(userId, body);
    kickCloudCollectionSync(userId);
    return c.json({ ok: true, entry, entries: listCollection(userId) });
  } catch (e: any) {
    if (e instanceof CollectionError) return c.json({ error: e.message }, e.status as any);
    throw e;
  }
});

app.delete('/api/collection/:source/:sourceId', (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  try {
    const userId = Number(user.id);
    const extRaw = c.req.query('external');
    const ext = extRaw === '1' || extRaw === 'true' ? true : extRaw === '0' || extRaw === 'false' ? false : undefined;
    const deleted = deleteCollectionEntry(userId, c.req.param('source'), c.req.param('sourceId'), ext);
    if (deleted) kickCloudCollectionSync(userId);
    return c.json({ ok: true, deleted, entries: listCollection(userId) });
  } catch (e: any) {
    if (e instanceof CollectionError) return c.json({ error: e.message }, e.status as any);
    throw e;
  }
});

// ---------- external game detail + social reviews (0.14.1; open to games outside the collection in 0.14.2) ----------
async function resolveDetailContext(c: any, user: any) {
  const source = c.req.param('source');
  const sourceId = c.req.param('sourceId');
  const langParam = String(c.req.query('lang') || '');
  const lang = UI_LANGS.includes(langParam) ? langParam : initialUiLanguage();
  const pricing = pricingOfUser(user);
  const country = String(pricing?.country || user.pricing_country || 'PE').toUpperCase();
  return { source, sourceId, lang, country, resolved: await resolveExternalGame(user, source, sourceId, lang, country) };
}

function detailReviews(user: any, resolved: any) {
  const empty = { linked: false, demo: false, items: [], summary: { count: 0, average: 0 }, myReview: null };
  if (resolved.steamAppid) return loadGameReviews(user, resolved.steamAppid).catch(() => empty);
  const gameKey = resolved.gameKey || catalogKeyForEntry(resolved.entry || resolved.game);
  return loadCatalogReviews(user, gameKey).catch(() => empty);
}

app.get('/api/collection/detail/:source/:sourceId', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const { resolved } = await resolveDetailContext(c, user);
  if (!resolved.game) return c.json({ error: resolved.error || 'Game not found in the catalog' }, 404);
  const lazy = c.req.query('lazy') === '1';
  if (lazy) {
    const cached = cachedReviewsFor(user, resolved);
    if (cached) {
      return c.json({
        ok: true, owned: false, steamOwned: !!resolved.steamOwned, inCollection: resolved.inCollection,
        entry: resolved.entry, game: resolved.game,
        reviewMode: resolved.reviewMode, reviewAppid: resolved.steamAppid, gameKey: resolved.gameKey,
        reviews: cached, reviewsPending: false,
      });
    }
    return c.json({
      ok: true, owned: false, steamOwned: !!resolved.steamOwned, inCollection: resolved.inCollection,
      entry: resolved.entry, game: resolved.game,
      reviewMode: resolved.reviewMode, reviewAppid: resolved.steamAppid, gameKey: resolved.gameKey,
      reviews: null, reviewsPending: true,
    });
  }
  const reviews = await detailReviews(user, resolved);
  return c.json({
    ok: true, owned: false, steamOwned: !!resolved.steamOwned, inCollection: resolved.inCollection,
    entry: resolved.entry, game: resolved.game,
    reviewMode: resolved.reviewMode, reviewAppid: resolved.steamAppid, gameKey: resolved.gameKey,
    reviews,
  });
});

app.get('/api/collection/detail/:source/:sourceId/reviews', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const { resolved } = await resolveDetailContext(c, user);
  if (!resolved.game) return c.json({ error: resolved.error || 'Game not found in the catalog' }, 404);
  if (c.req.query('scope') === 'general') {
    const target = resolved.steamAppid
      ? { kind: 'steam' as const, appid: Number(resolved.steamAppid) }
      : { kind: 'gameKey' as const, gameKey: resolved.gameKey || catalogKeyForEntry(resolved.entry || resolved.game) };
    const reviews = await loadGeneralReviews(user, target, { limit: c.req.query('limit'), before: c.req.query('before') })
      .catch(() => ({ linked: false, demo: false, scope: 'general', items: [], summary: { count: 0, average: 0 }, myReview: null, hasMore: false, nextBefore: null }));
    return c.json({ ok: true, reviews });
  }
  return c.json({ ok: true, reviews: await detailReviews(user, resolved) });
});

app.post('/api/collection/detail/:source/:sourceId/reviews', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const { resolved } = await resolveDetailContext(c, user);
  if (resolved.owned || !resolved.game) return c.json({ error: 'Game not found in your collection' }, 404);
  const body = await c.req.json().catch(() => ({}));
  const rating = Number(body.rating);
  if (!Number.isFinite(rating) || rating < 1 || rating > 10) return c.json({ error: 'Rating must be between 1 and 10' }, 400);
  const rounded = Math.round(rating * 10) / 10;
  const text = String(body.text || '').trim().slice(0, 4000);
  if (resolved.steamAppid) {
    const appid = resolved.steamAppid;
    if (user.is_demo) {
      return c.json({ ok: true, reviews: { linked: true, demo: true, ...saveDemoReview(user, appid, rounded, text) } });
    }
    if (!hasCloudSync(Number(user.id))) return c.json({ error: 'Cloud account not linked. Sign in with Steam again.' }, 409);
    const res = await saveCloudReview(Number(user.id), {
      appid, rating: rounded, text, authorName: user.persona_name || null, avatarUrl: user.avatar_url || null,
    });
    if (!res.ok) return c.json({ error: res.error || 'Could not save review' }, res.status === 401 ? 409 : (res.status >= 400 && res.status < 600 ? res.status : 502));
    invalidateReviewCaches(Number(user.id));
    const reviews = await loadGameReviews(user, appid, true);
    invalidateSocialCaches(Number(user.id));
    return c.json({ ok: true, reviews });
  }
  const game = resolved.entry || resolved.game;
  const gameKey = resolved.gameKey || catalogKeyForEntry(game);
  if (user.is_demo) {
    return c.json({ ok: true, reviews: { linked: true, demo: true, ...saveDemoCatalogReview(user, gameKey, rounded, text) } });
  }
  if (!hasCloudSync(Number(user.id))) return c.json({ error: 'Cloud account not linked. Sign in with Steam again.' }, 409);
  const res = await saveCloudCatalogReview(Number(user.id), {
    gameKey, rating: rounded, text, gameName: game.name, gameCover: game.coverImage || null, gameHeader: game.headerImage || null,
    platform: String(resolved.entry?.platform || '').replace(/\s+/g, ' ').trim().slice(0, 60) || null,
    authorName: user.persona_name || null, avatarUrl: user.avatar_url || null,
  });
  if (!res.ok) return c.json({ error: res.error || 'Could not save review' }, res.status === 401 ? 409 : (res.status >= 400 && res.status < 600 ? res.status : 502));
  invalidateReviewCaches(Number(user.id));
  const reviews = await loadCatalogReviews(user, gameKey, true);
  invalidateSocialCaches(Number(user.id));
  return c.json({ ok: true, reviews });
});

app.delete('/api/collection/detail/:source/:sourceId/reviews', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const { resolved } = await resolveDetailContext(c, user);
  if (resolved.owned || !resolved.game) return c.json({ error: 'Game not found in your collection' }, 404);
  if (resolved.steamAppid) {
    const appid = resolved.steamAppid;
    if (user.is_demo) {
      return c.json({ ok: true, reviews: { linked: true, demo: true, ...deleteDemoReview(user, appid) } });
    }
    if (!hasCloudSync(Number(user.id))) return c.json({ error: 'Cloud account not linked. Sign in with Steam again.' }, 409);
    const res = await deleteCloudReview(Number(user.id), appid);
    if (!res.ok) return c.json({ error: res.error || 'Could not delete review' }, res.status === 401 ? 409 : (res.status >= 400 && res.status < 600 ? res.status : 502));
    invalidateReviewCaches(Number(user.id));
    const reviews = await loadGameReviews(user, appid, true);
    invalidateSocialCaches(Number(user.id));
    return c.json({ ok: true, reviews });
  }
  const game = resolved.entry || resolved.game;
  const gameKey = resolved.gameKey || catalogKeyForEntry(game);
  if (user.is_demo) {
    return c.json({ ok: true, reviews: { linked: true, demo: true, ...deleteDemoCatalogReview(user, gameKey) } });
  }
  if (!hasCloudSync(Number(user.id))) return c.json({ error: 'Cloud account not linked. Sign in with Steam again.' }, 409);
  const res = await deleteCloudCatalogReview(Number(user.id), gameKey);
  if (!res.ok) return c.json({ error: res.error || 'Could not delete review' }, res.status === 401 ? 409 : (res.status >= 400 && res.status < 600 ? res.status : 502));
  invalidateReviewCaches(Number(user.id));
  const reviews = await loadCatalogReviews(user, gameKey, true);
  invalidateSocialCaches(Number(user.id));
  return c.json({ ok: true, reviews });
});

// ---------- Lanzamientos: upcoming releases + global reviews aggregate + Mi agenda ----------
app.get('/api/releases/upcoming/meta', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const uid = Number(user.id);
  if (user.is_demo || !hasCloudSync(uid)) return c.json({ error: 'Cloud account not linked. Sign in with Steam again.', code: 'cloud_unlinked' }, 409);
  const yearRaw = Math.trunc(Number(c.req.query('year') || 0));
  const year = yearRaw >= 2025 && yearRaw <= 2100 ? yearRaw : null;
  try {
    const res = await searchCloudIgdbUpcoming(uid, year, { meta: true });
    if (!res.ok) {
      const status = res.status === 401 ? 409 : (res.status >= 400 && res.status < 600 ? res.status : 502);
      return c.json({ error: res.error || 'No se pudieron cargar los próximos lanzamientos.', code: res.code || (res.status === 401 ? 'cloud_unlinked' : undefined) }, status as any);
    }
    return c.json({
      ok: true,
      year: res.data?.year || year || null,
      count: Number(res.data?.count || 0),
      fetchedAt: Number(res.data?.fetchedAt || 0),
      refreshing: !!res.data?.refreshing,
    });
  } catch (e: any) {
    return c.json({ error: String(e?.message || 'No se pudieron cargar los próximos lanzamientos.') }, 502);
  }
});

app.get('/api/releases/upcoming', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const uid = Number(user.id);
  if (user.is_demo || !hasCloudSync(uid)) return c.json({ error: 'Cloud account not linked. Sign in with Steam again.', code: 'cloud_unlinked' }, 409);
  const yearRaw = Math.trunc(Number(c.req.query('year') || 0));
  const year = yearRaw >= 2025 && yearRaw <= 2100 ? yearRaw : null;
  try {
    const res = await searchCloudIgdbUpcoming(uid, year);
    if (!res.ok) {
      const status = res.status === 401 ? 409 : (res.status >= 400 && res.status < 600 ? res.status : 502);
      return c.json({ error: res.error || 'No se pudieron cargar los próximos lanzamientos.', code: res.code || (res.status === 401 ? 'cloud_unlinked' : undefined) }, status as any);
    }
    return c.json({
      ok: true,
      year: res.data?.year || year || null,
      games: Array.isArray(res.data?.games) ? res.data.games : [],
      count: Number(res.data?.count || 0),
      fetchedAt: Number(res.data?.fetchedAt || 0),
      refreshing: !!res.data?.refreshing,
    });
  } catch (e: any) {
    return c.json({ error: String(e?.message || 'No se pudieron cargar los próximos lanzamientos.') }, 502);
  }
});

// Mi agenda: shared live across devices through Güire Cloud (local SQLite fallback offline).
app.get('/api/releases/agenda', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  try {
    return c.json({ ok: true, ...(await loadReleasesAgenda(Number(user.id))) });
  } catch (e: any) {
    return c.json({ error: String(e?.message || 'No se pudo cargar Mi agenda.') }, 502);
  }
});

app.post('/api/releases/agenda', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  const body = await c.req.json().catch(() => ({}));
  try {
    return c.json({ ok: true, ...(await toggleReleasesAgenda(Number(user.id), body)) });
  } catch (e: any) {
    if (e instanceof ReleasesAgendaError) return c.json({ error: e.message, code: e.code }, e.status as any);
    return c.json({ error: String(e?.message || 'No se pudo guardar Mi agenda.') }, 502);
  }
});

app.get('/api/releases/reviews', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const uid = Number(user.id);
  if (user.is_demo || !hasCloudSync(uid)) return c.json({ error: 'Cloud account not linked. Sign in with Steam again.', code: 'cloud_unlinked' }, 409);
  try {
    const res = await getCloudGlobalReviews(uid);
    if (!res.ok || !res.data) {
      const status = res.status === 401 ? 409 : (res.status >= 400 && res.status < 600 ? res.status : 502);
      return c.json({ error: res.error || 'No se pudieron cargar las reseñas globales.', code: res.code || (res.status === 401 ? 'cloud_unlinked' : undefined) }, status as any);
    }
    return c.json(res.data);
  } catch (e: any) {
    return c.json({ error: String(e?.message || 'No se pudieron cargar las reseñas globales.') }, 502);
  }
});

app.get('/api/catalog/search', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const q = String(c.req.query('q') || '');
  const langParam = String(c.req.query('lang') || '');
  const lang = UI_LANGS.includes(langParam) ? langParam : initialUiLanguage();
  const pricing = pricingOfUser(user);
  const country = String(pricing?.country || user.pricing_country || 'PE').toUpperCase();
  try {
    const result = await searchCatalog(user, q, lang, country, c.req.query('year'), c.req.query('offset'));
    return c.json({ ok: true, ...result });
  } catch (e: any) {
    return c.json({ ok: false, error: String(e?.message || 'Catalog error'), games: [], sources: { steam: { ok: false, count: 0 }, igdb: { linked: false, configured: false, ok: false, count: 0 } } }, 502);
  }
});

// ---------- friends' reviews (1-10 with decimals + text) ----------
app.post('/api/games/:appid/reviews', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const appid = Number(c.req.param('appid'));
  if (!Number.isInteger(appid) || appid <= 0 || !get('SELECT 1 AS x FROM user_games WHERE user_id = ? AND appid = ?', user.id, appid)) {
    return c.json({ error: 'Game not found in your library' }, 404);
  }
  const body = await c.req.json().catch(() => ({}));
  const rating = Number(body.rating);
  if (!Number.isFinite(rating) || rating < 1 || rating > 10) return c.json({ error: 'Rating must be between 1 and 10' }, 400);
  const rounded = Math.round(rating * 10) / 10;
  const text = String(body.text || '').trim().slice(0, 4000);
  if (user.is_demo) {
    const reviews = { linked: true, demo: true, ...saveDemoReview(user, appid, rounded, text) };
    return c.json({ ok: true, reviews });
  }
  if (!hasCloudSync(Number(user.id))) return c.json({ error: 'Cloud account not linked. Sign in with Steam again.' }, 409);
  const res = await saveCloudReview(Number(user.id), {
    appid, rating: rounded, text, authorName: user.persona_name || null, avatarUrl: user.avatar_url || null,
  });
  if (!res.ok) return c.json({ error: res.error || 'Could not save review' }, res.status === 401 ? 409 : (res.status >= 400 && res.status < 600 ? res.status : 502));
  invalidateReviewCaches(Number(user.id));
  const reviews = await loadGameReviews(user, appid, true);
  invalidateSocialCaches(Number(user.id));
  return c.json({ ok: true, reviews });
});

app.delete('/api/games/:appid/reviews', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const appid = Number(c.req.param('appid'));
  if (!Number.isInteger(appid) || appid <= 0) return c.json({ error: 'Game not found in your library' }, 404);
  if (user.is_demo) {
    return c.json({ ok: true, reviews: { linked: true, demo: true, ...deleteDemoReview(user, appid) } });
  }
  if (!hasCloudSync(Number(user.id))) return c.json({ error: 'Cloud account not linked. Sign in with Steam again.' }, 409);
  const res = await deleteCloudReview(Number(user.id), appid);
  if (!res.ok) return c.json({ error: res.error || 'Could not delete review' }, res.status === 401 ? 409 : (res.status >= 400 && res.status < 600 ? res.status : 502));
  invalidateReviewCaches(Number(user.id));
  const reviews = await loadGameReviews(user, appid, true);
  invalidateSocialCaches(Number(user.id));
  return c.json({ ok: true, reviews });
});

// ---------- achievements / platinums ----------
app.get('/api/achievements', (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const userId = Number(user.id);
  const pm = progressMap(userId);
  const gamesRows = all('SELECT ug.appid, ug.playtime_forever, g.name, g.icon_url, g.cover_image, g.header_image, g.genres FROM user_games ug JOIN games g ON g.appid = ug.appid WHERE ug.user_id = ?', userId);
  const gamesById = new Map<number, any>();
  for (const r of gamesRows) gamesById.set(Number(r.appid), r);
  const lastUnlockRows = all('SELECT appid, MAX(unlocktime) AS last_ts FROM user_achievements WHERE user_id = ? GROUP BY appid', userId);
  const lastUnlock = new Map<number, number>();
  for (const r of lastUnlockRows) lastUnlock.set(Number(r.appid), Number(r.last_ts || 0));
  const perfectGames: any[] = [];
  let pctSum = 0, pctCount = 0;
  for (const r of gamesRows) {
    const p = pm.get(Number(r.appid));
    if (!p) continue;
    // Average completion only counts games actually played (>= 30 minutes); unopened games would drag it to ~0%.
    if (Number(r.playtime_forever || 0) >= 30) { pctSum += p.pct; pctCount++; }
    if (p.earned === p.total) perfectGames.push({ appid: Number(r.appid), name: r.name, iconUrl: r.icon_url, coverImage: r.cover_image || null, headerImage: r.header_image || null, earned: p.earned, total: p.total, pct: 100, unlockTime: lastUnlock.get(Number(r.appid)) || null });
  }
  const near = nearCompleteList(userId, 10);
  const totalUnlocked: any = get('SELECT COUNT(*) AS c FROM user_achievements WHERE user_id = ?', userId);
  const gamesWithAch = [...pm.entries()].map(([appid, p]) => {
    const g = gamesById.get(appid);
    return { appid, name: g?.name || `App ${appid}`, iconUrl: g?.icon_url || null, coverImage: g?.cover_image || null, headerImage: g?.header_image || null, genres: parseJson<string[]>(g?.genres, []), ...p };
  }).sort((a, b) => b.pct - a.pct);
  return c.json({
    totals: {
      unlocked: Number(totalUnlocked?.c || 0),
      perfectGames: perfectGames.length,
      gamesWithAchievements: pm.size,
      averageGames: pctCount,
      averageCompletion: pctCount ? Math.round((pctSum / pctCount) * 10) / 10 : 0,
    },
    nearComplete: near, perfectGames: perfectGames.slice(0, 12), games: gamesWithAch,
    byYear: getAchByYear(userId),
  });
});

app.get('/api/achievements/year/:year', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const userId = Number(user.id);
  const year = Number(c.req.param('year'));
  if (!Number.isInteger(year) || year < 1970 || year > 2100) return c.json({ error: 'Invalid year' }, 400);
  const langParam = String(c.req.query('lang') || '');
  const uiLang = UI_LANGS.includes(langParam) ? langParam : initialUiLanguage();
  if (!user.is_demo) {
    const tz = effectiveTz();
    const [lo, hi] = yearEpochRange(year);
    const ids = [...new Set(
      all('SELECT unlocktime, appid FROM user_achievements WHERE user_id = ? AND unlocktime >= ? AND unlocktime < ?', userId, lo, hi)
        .filter((r: any) => Number(r.unlocktime) > 0 && yearInTz(tz, Number(r.unlocktime)) === year)
        .map((r: any) => Number(r.appid))
    )].slice(0, 12);
    await mapLimit(ids, 4, (appid: number) => ensureAchLocale(appid, uiLang)).catch(() => {});
  }
  return c.json({ ...getAchYearDetail(userId, year, uiLang), language: uiLang });
});

// ---------- friends ----------
/** Background warm-up order: Jugando first (top of the page), then En línea, then Sin conexión. */
function friendDisplayRank(f: { gameName?: string | null; personaState?: number }): number {
  if (f.gameName) return 0;
  return Number(f.personaState || 0) > 0 ? 1 : 2;
}

app.get('/api/friends', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const force = c.req.query('fresh') === '1';
  const warm = c.req.query('warm') === '1';
  let failMarker: any = null;
  if (!user.is_demo) {
    const uid = Number(user.id);
    const marker = cacheGet(`friendsSync:${uid}`, 15 * 60);
    failMarker = cacheGet(`friendsSyncFail:${uid}`, 15 * 60);
    const countRow: any = get('SELECT COUNT(*) AS c FROM friends WHERE user_id = ?', uid);
    const hasFriends = Number(countRow?.c || 0) > 0;
    if (force) {
      await refreshFriends(user).catch(() => {});
    } else if (!failMarker && (!marker || !hasFriends)) {
      // The page paints the cached roster instantly from peekCache; the API waits for Steam so the
      // response already carries live presence. A Steam failure keeps the cached rows on screen.
      await refreshFriends(user).catch(() => {});
    } else if (hasFriends && !failMarker && !cacheGet(`friendsPresence:${uid}`, FRIENDS_PRESENCE_TTL)) {
      // Live presence at most once a minute: state, current game, last logoff and visibility.
      await refreshFriendsPresence(user).catch(() => {});
    }
    failMarker = cacheGet(`friendsSyncFail:${uid}`, 15 * 60);
  }
  const rows = all(
    `SELECT friend_steamid, persona_name, avatar_url, friend_since, profile_url, persona_state, game_id, game_name, last_logoff, visibility
     FROM friends WHERE user_id = ? ORDER BY (friend_since IS NULL), friend_since ASC`,
    user.id
  );
  const base = rows.map((f: any) => ({
    steamid: String(f.friend_steamid), personaName: f.persona_name, avatarUrl: f.avatar_url,
    profileUrl: f.profile_url || `https://steamcommunity.com/profiles/${f.friend_steamid}/`,
    friendSince: f.friend_since, years: ageYears(f.friend_since),
    personaState: Number(f.persona_state || 0),
    gameName: f.game_name || null, gameId: f.game_id || null,
    lastLogOff: Number(f.last_logoff) > 0 ? Number(f.last_logoff) : null,
    communityVisibility: Number(f.visibility || 0),
  }));
  // The first page load never waits on Steam profile pages: the client revalidates with ?warm=1
  // while bgPending > 0 and the server resolves one small batch per request (or pauses on 403/429).
  const priority = [...base].sort((a, b) => friendDisplayRank(a) - friendDisplayRank(b)).map((f) => f.steamid);
  const pendingBefore = priority.filter(isSteamProfileBackgroundPending).length;
  if (warm && pendingBefore > 0) await warmSteamProfileBackgrounds(priority, FRIEND_BG_BATCH).catch(() => ({ attempted: 0, paused: false }));
  const friends = base.map((f) => {
    const bg = peekSteamProfileBackground(f.steamid);
    return { ...f, background: bg.url || bg.video ? { url: bg.url, video: bg.video } : null };
  });
  const bgPending = pendingBefore > 0 ? priority.filter(isSteamProfileBackgroundPending).length : 0;
  const bgPaused = steamProfileBackgroundCooldownUntil() > 0;
  const playing = friends.filter((f) => f.gameName).length;
  const online = friends.filter((f) => !f.gameName && f.personaState > 0).length;
  return c.json({
    friends, count: friends.length, oldest: friends[0] || null,
    playing, online, offline: friends.length - playing - online,
    private: friends.length === 0 && !!failMarker,
    bgPending, bgPaused,
  });
});

// ---------- Social reviews feed, profiles + cover framing (1.2.0) ----------
function profileErrorResponse(c: any, e: any, fallback: string) {
  if (e instanceof ProfileError) return c.json({ error: e.message }, e.status as any);
  console.error('[profile/social]', e);
  return c.json({ error: fallback }, 502);
}

app.get('/api/reviews/feed', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  try {
    const data = await getReviewsFeedData(user, {
      scope: c.req.query('scope'), limit: c.req.query('limit'), before: c.req.query('before'),
      refresh: c.req.query('refresh') === '1',
    });
    return c.json(data);
  } catch (e: any) {
    return profileErrorResponse(c, e, 'No se pudieron cargar las reseñas.');
  }
});

// ---------- Review likes (reviews visible to friends, feed and general reviews) ----------
function cleanReviewLikeTarget(raw: any): { kind: 'steam' | 'gameKey'; targetId: string; appid: number | null; gameKey: string | null } | null {
  const kind = raw?.kind === 'gameKey' ? 'gameKey' : (raw?.kind === 'steam' ? 'steam' : null);
  if (!kind) return null;
  if (kind === 'steam') {
    const appid = Math.trunc(Number(raw?.appid));
    if (!Number.isInteger(appid) || appid <= 0 || appid >= 900000000) return null;
    return { kind, targetId: String(appid), appid, gameKey: null };
  }
  const gameKey = String(raw?.gameKey || '').trim();
  if (!/^(igdb|steam):\d{1,10}$/.test(gameKey)) return null;
  return { kind, targetId: gameKey, appid: null, gameKey };
}

app.post('/api/reviews/like', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  const body: any = await c.req.json().catch(() => ({}));
  const target = cleanReviewLikeTarget(body);
  const reviewSteamid = String(body?.steamid || '').trim();
  if (!target || !/^\d{17}$/.test(reviewSteamid)) return c.json({ error: 'Invalid review target', code: 'invalid_input' }, 400);
  if (typeof body?.liked !== 'boolean') return c.json({ error: 'liked must be true or false', code: 'invalid_input' }, 400);
  try {
    if (user.is_demo) {
      const info = setDemoReviewLike(user, { kind: target.kind, targetId: target.targetId, steamid: reviewSteamid }, body.liked);
      return c.json({ ok: true, ...info });
    }
    const uid = Number(user.id);
    if (!hasCloudSync(uid)) return c.json({ error: 'Cloud account not linked. Sign in with Steam again.', code: 'cloud_unlinked' }, 409);
    const res = await setCloudReviewLike(uid, {
      kind: target.kind,
      ...(target.kind === 'steam' ? { appid: target.appid } : { gameKey: target.gameKey }),
      steamid: reviewSteamid, liked: body.liked,
    });
    if (!res.ok) {
      return c.json({ error: res.error || 'Could not update like', code: res.code || 'cloud_error' }, (res.status >= 400 && res.status < 600 ? res.status : 502) as any);
    }
    invalidateReviewCaches(uid);
    invalidateSocialCaches(uid, { keys: false });
    return c.json({ ok: true, liked: res.data?.liked === true, count: Math.max(0, Math.trunc(Number(res.data?.count || 0))) });
  } catch (e: any) {
    return profileErrorResponse(c, e, 'Could not update like');
  }
});

app.get('/api/reviews/likes', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  const target = cleanReviewLikeTarget({ kind: c.req.query('kind'), appid: c.req.query('appid'), gameKey: c.req.query('gameKey') });
  const reviewSteamid = String(c.req.query('steamid') || '').trim();
  if (!target || !/^\d{17}$/.test(reviewSteamid)) return c.json({ error: 'Invalid review target', code: 'invalid_input' }, 400);
  const filter: 'all' | 'friends' = c.req.query('filter') === 'friends' ? 'friends' : 'all';
  const offsetRaw = Math.trunc(Number(c.req.query('offset') || 0));
  const offset = Number.isFinite(offsetRaw) ? Math.min(100000, Math.max(0, offsetRaw)) : 0;
  const limitRaw = Math.trunc(Number(c.req.query('limit') || 50));
  const limit = Number.isFinite(limitRaw) ? Math.min(50, Math.max(1, limitRaw || 50)) : 50;
  try {
    if (user.is_demo) {
      const info = getDemoReviewLikes(user, { kind: target.kind, targetId: target.targetId, steamid: reviewSteamid }, { filter, offset, limit });
      return c.json({ ok: true, ...info });
    }
    const uid = Number(user.id);
    if (!hasCloudSync(uid)) return c.json({ error: 'Cloud account not linked. Sign in with Steam again.', code: 'cloud_unlinked' }, 409);
    const res = await getCloudReviewLikes(uid, {
      kind: target.kind, appid: target.appid, gameKey: target.gameKey, steamid: reviewSteamid, filter, offset, limit,
    });
    if (!res.ok) {
      return c.json({ error: res.error || 'Could not load likes', code: res.code || 'cloud_error' }, (res.status >= 400 && res.status < 600 ? res.status : 502) as any);
    }
    const data = res.data || {};
    const likers = Array.isArray(data.likers) ? data.likers.map((l: any) => ({
      steamid: String(l.steamid || ''), name: String(l.name || 'Steam user'),
      avatarUrl: /^https:\/\/[^\s"'<>]+$/i.test(String(l.avatarUrl || '')) ? String(l.avatarUrl) : null,
      isMe: l.isMe === true,
      isFriend: l.isFriend === true,
    })) : [];
    const count = Math.max(0, Math.trunc(Number(data.count || 0)));
    const friendsCount = Math.max(0, Math.trunc(Number(data.friendsCount || 0)));
    const total = Math.max(0, Math.trunc(Number(data.total ?? (filter === 'friends' ? friendsCount : count))));
    return c.json({
      ok: true, count, friendsCount, total,
      likedByMe: data.likedByMe === true, filter, offset, limit,
      hasMore: data.hasMore === true || offset + likers.length < total, likers,
    });
  } catch (e: any) {
    return profileErrorResponse(c, e, 'Could not load likes');
  }
});

// ---------- Review comments (flat comments on any visible review) ----------
app.get('/api/reviews/comments', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  const target = cleanReviewLikeTarget({ kind: c.req.query('kind'), appid: c.req.query('appid'), gameKey: c.req.query('gameKey') });
  const reviewSteamid = String(c.req.query('steamid') || '').trim();
  if (!target || !/^\d{17}$/.test(reviewSteamid)) return c.json({ error: 'Invalid review target', code: 'invalid_input' }, 400);
  const limitRaw = Math.trunc(Number(c.req.query('limit') || 50));
  const limit = Number.isFinite(limitRaw) ? Math.min(50, Math.max(1, limitRaw || 50)) : 50;
  const beforeRaw = Math.trunc(Number(c.req.query('before') || 0));
  const before = Number.isFinite(beforeRaw) && beforeRaw > 0 ? beforeRaw : null;
  const uid = Number(user.id);
  if (user.is_demo || !hasCloudSync(uid)) return c.json({ ok: true, comments: [], count: 0, hasMore: false, nextBefore: null });
  try {
    const res = await getCloudReviewComments(uid, { kind: target.kind, appid: target.appid, gameKey: target.gameKey, steamid: reviewSteamid, limit, before });
    if (!res.ok) {
      return c.json({ error: res.error || 'Could not load comments', code: res.code || 'cloud_error' }, (res.status >= 400 && res.status < 600 ? res.status : 502) as any);
    }
    const data = res.data || {};
    const comments = (Array.isArray(data.comments) ? data.comments : []).map((cm: any) => ({
      id: Number(cm.id || 0), steamid: String(cm.steamid || ''),
      author: {
        steamid: String(cm.author?.steamid || cm.steamid || ''), name: String(cm.author?.name || 'Steam user'),
        avatarUrl: /^https:\/\/[^\s"'<>]+$/i.test(String(cm.author?.avatarUrl || '')) ? String(cm.author.avatarUrl) : null,
        isMe: cm.author?.isMe === true,
      },
      text: String(cm.text || ''), createdAt: Number(cm.createdAt || 0), updatedAt: Number(cm.updatedAt || 0), mine: cm.mine === true,
    }));
    return c.json({ ok: true, comments, count: Math.max(0, Math.trunc(Number(data.count || 0))), hasMore: data.hasMore === true, nextBefore: data.nextBefore ?? null });
  } catch (e: any) {
    return profileErrorResponse(c, e, 'Could not load comments');
  }
});

app.post('/api/reviews/comments', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  const uid = Number(user.id);
  if (user.is_demo || !hasCloudSync(uid)) return c.json({ error: 'Cloud account not linked. Sign in with Steam again.', code: 'cloud_unlinked' }, 409);
  const body: any = await c.req.json().catch(() => ({}));
  const target = cleanReviewLikeTarget(body);
  const reviewSteamid = String(body?.steamid || '').trim();
  const text = String(body?.text ?? '').replace(/\u0000/g, '').replace(/\s+/g, ' ').trim().slice(0, 500);
  if (!target || !/^\d{17}$/.test(reviewSteamid) || !text) return c.json({ error: 'Invalid comment', code: 'invalid_input' }, 400);
  try {
    const res = await saveCloudReviewComment(uid, {
      kind: target.kind,
      ...(target.kind === 'steam' ? { appid: target.appid } : { gameKey: target.gameKey }),
      steamid: reviewSteamid, text,
    });
    if (!res.ok) {
      return c.json({ error: res.error || 'Could not save comment', code: res.code || 'cloud_error' }, (res.status >= 400 && res.status < 600 ? res.status : 502) as any);
    }
    const data = res.data || {};
    const cm = data.comment || null;
    return c.json({
      ok: true,
      comment: cm ? {
        id: Number(cm.id || 0), steamid: String(cm.steamid || ''), author: cm.author || null,
        text: String(cm.text || ''), createdAt: Number(cm.createdAt || 0), updatedAt: Number(cm.updatedAt || 0), mine: cm.mine === true,
      } : null,
      count: Math.max(0, Math.trunc(Number(data.count || 0))),
    });
  } catch (e: any) {
    return profileErrorResponse(c, e, 'Could not save comment');
  }
});

app.post('/api/reviews/comments/delete', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  const uid = Number(user.id);
  if (user.is_demo || !hasCloudSync(uid)) return c.json({ error: 'Cloud account not linked. Sign in with Steam again.', code: 'cloud_unlinked' }, 409);
  const body: any = await c.req.json().catch(() => ({}));
  const id = Math.trunc(Number(body?.id || 0));
  if (!Number.isFinite(id) || id <= 0) return c.json({ error: 'Invalid comment id', code: 'invalid_input' }, 400);
  try {
    const res = await deleteCloudReviewComment(uid, id);
    if (!res.ok) {
      return c.json({ error: res.error || 'Could not delete comment', code: res.code || 'cloud_error' }, (res.status >= 400 && res.status < 600 ? res.status : 502) as any);
    }
    return c.json({ ok: true, deleted: true, count: Math.max(0, Math.trunc(Number(res.data?.count || 0))) });
  } catch (e: any) {
    return profileErrorResponse(c, e, 'Could not delete comment');
  }
});

function notificationGameInfo(userId: number, n: any): { gameName: string; href: string } {
  const type = String(n?.reviewTargetType || '');
  const targetId = String(n?.reviewTargetId || '');
  if (type === 'steam') {
    const appid = Math.trunc(Number(targetId));
    if (Number.isInteger(appid) && appid > 0 && appid < 900000000) {
      const owned: any = get(
        'SELECT g.name FROM user_games ug JOIN games g ON g.appid = ug.appid WHERE ug.user_id = ? AND ug.appid = ?',
        userId, appid
      );
      if (owned?.name) return { gameName: String(owned.name), href: `/juegos/${appid}` };
      const col: any = get(
        `SELECT name, source, source_id FROM collection_entries
         WHERE user_id = ? AND external = 1 AND (steam_appid = ? OR (source = 'steam' AND source_id = ?))
         ORDER BY updated_at DESC LIMIT 1`,
        userId, appid, String(appid)
      );
      if (col?.name) return { gameName: String(col.name), href: `/juegos/ext/${encodeURIComponent(col.source)}/${encodeURIComponent(col.source_id)}` };
      const game: any = get('SELECT name FROM games WHERE appid = ?', appid);
      return { gameName: String(game?.name || `App ${appid}`), href: '/resenas' };
    }
  }
  if (type === 'gameKey') {
    const m = /^(igdb|steam):(\d{1,10})$/.exec(targetId);
    if (m) {
      const col: any = get(
        'SELECT name, source, source_id FROM collection_entries WHERE user_id = ? AND external = 1 AND source = ? AND source_id = ? LIMIT 1',
        userId, m[1], m[2]
      );
      if (col?.name) return { gameName: String(col.name), href: `/juegos/ext/${encodeURIComponent(col.source)}/${encodeURIComponent(col.source_id)}` };
      return { gameName: n?.gameName ? String(n.gameName) : (m[1] === 'igdb' ? `IGDB #${m[2]}` : `Steam #${m[2]}`), href: '/resenas' };
    }
  }
  return { gameName: String(n?.gameName || ''), href: '/resenas' };
}

function enrichNotification(userId: number, raw: any): any | null {
  if (!raw || typeof raw !== 'object') return null;
  const type = String(raw.type || '');
  const known = ['challenge_new', 'challenge_reply', 'challenge_completed', 'challenge_declined', 'review_like'];
  if (!known.includes(type)) return null;
  const actorSteamid = String(raw.actorSteamid || '');
  if (!/^\d{17}$/.test(actorSteamid)) return null;
  const isChallenge = type.startsWith('challenge_');
  const game = isChallenge ? { gameName: String(raw.gameName || ''), href: '/retos' } : notificationGameInfo(userId, raw);
  return {
    id: Math.trunc(Number(raw.id) || 0),
    type,
    actorSteamid,
    actorName: String(raw.actorName || 'Steam user').slice(0, 80),
    actorAvatar: /^https:\/\/[^\s"'<>]+$/i.test(String(raw.actorAvatar || '')) ? String(raw.actorAvatar) : null,
    createdAt: Math.max(0, Math.trunc(Number(raw.createdAt) || 0)),
    read: raw.read === true,
    challengeId: raw.challengeId == null ? null : Math.trunc(Number(raw.challengeId) || 0),
    gameName: game.gameName.slice(0, 200),
    href: game.href,
    targetName: String(raw.targetName || '').slice(0, 220),
    challengeTargetType: String(raw.challengeTargetType || ''),
    message: String(raw.message || '').slice(0, 300),
    hasScreenshot: raw.hasScreenshot === true,
    reviewTargetType: raw.reviewTargetType || null,
    reviewTargetId: raw.reviewTargetId || null,
    reviewSteamid: raw.reviewSteamid || null,
  };
}

app.get('/api/notifications', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  const uid = Number(user.id);
  const before = String(c.req.query('before') || '');
  const limitRaw = Math.trunc(Number(c.req.query('limit') || 30));
  const limit = Number.isFinite(limitRaw) ? Math.min(50, Math.max(1, limitRaw || 30)) : 30;
  try {
    if (user.is_demo) {
      const demo = getDemoNotifications(user, { limit, before });
      const items = (demo.items || []).map((n: any) => ({
        ...n,
        href: n.href || (String(n.type || '').startsWith('challenge_') ? '/retos' : notificationGameInfo(uid, n).href),
        gameName: n.gameName || notificationGameInfo(uid, n).gameName,
      }));
      return c.json({ ok: true, linked: true, unread: demo.unread, items, hasMore: demo.hasMore, nextBefore: demo.nextBefore });
    }
    if (!hasCloudSync(uid)) return c.json({ ok: true, linked: false, unread: 0, items: [], hasMore: false, nextBefore: null });
    const res = await getCloudNotifications(uid, { limit, before });
    if (!res.ok) {
      return c.json({ error: res.error || 'Could not load notifications', code: res.code || 'cloud_error' }, (res.status >= 400 && res.status < 600 ? res.status : 502) as any);
    }
    const data = res.data || {};
    const items = Array.isArray(data.items) ? data.items.map((n: any) => enrichNotification(uid, n)).filter(Boolean) : [];
    return c.json({
      ok: true, linked: true, unread: Math.max(0, Math.trunc(Number(data.unread || 0))), items,
      hasMore: data.hasMore === true, nextBefore: data.nextBefore ? String(data.nextBefore) : null,
    });
  } catch (e: any) {
    return profileErrorResponse(c, e, 'Could not load notifications');
  }
});

app.get('/api/notifications/summary', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  try {
    if (user.is_demo) return c.json({ ok: true, linked: true, ...getDemoNotificationSummary(user) });
    const uid = Number(user.id);
    if (!hasCloudSync(uid)) return c.json({ ok: true, linked: false, unread: 0 });
    const res = await getCloudNotificationsSummary(uid);
    if (!res.ok) return c.json({ ok: true, linked: true, unread: 0 });
    return c.json({ ok: true, linked: true, unread: Math.max(0, Math.trunc(Number(res.data?.unread || 0))) });
  } catch {
    return c.json({ ok: true, linked: true, unread: 0 });
  }
});

app.post('/api/notifications/seen', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  const body: any = await c.req.json().catch(() => ({}));
  const ids = Array.isArray(body?.ids) ? body.ids.map(Number).filter((n: number) => Number.isInteger(n) && n > 0).slice(0, 100) : [];
  const all = body?.all === true;
  if (!all && !ids.length) return c.json({ error: 'Invalid input', code: 'invalid_input' }, 400);
  try {
    if (user.is_demo) {
      const result = seenDemoNotifications(user, { all, ids });
      return c.json({ ok: true, unread: result.unread });
    }
    const uid = Number(user.id);
    if (!hasCloudSync(uid)) return c.json({ ok: true, unread: 0 });
    const res = await markCloudNotificationsSeen(uid, all ? { all: true } : { ids });
    if (!res.ok) {
      return c.json({ error: res.error || 'Could not update notifications', code: res.code || 'cloud_error' }, (res.status >= 400 && res.status < 600 ? res.status : 502) as any);
    }
    return c.json({ ok: true, unread: Math.max(0, Math.trunc(Number(res.data?.unread || 0))) });
  } catch (e: any) {
    return profileErrorResponse(c, e, 'Could not update notifications');
  }
});

// Compact list of my own review targets (appid / gameKey) for Mis juegos and Notes Rush.
app.get('/api/reviews/mine/keys', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  try {
    const data = await getOwnReviewKeys(Number(user.id), { refresh: c.req.query('refresh') === '1' });
    return c.json({ ok: true, ...data });
  } catch (e: any) {
    return profileErrorResponse(c, e, 'No se pudieron cargar tus reseñas.');
  }
});

app.get('/api/profile', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  try {
    // Background only: the profile paints immediately with its cached data.
    void ensureCloudGoalsFresh(Number(user.id), 15).catch(() => {});
    const data = await getOwnProfileData(user, { limit: c.req.query('limit'), before: c.req.query('before') });
    return c.json(data);
  } catch (e: any) {
    return profileErrorResponse(c, e, 'No se pudo cargar tu perfil.');
  }
});

app.put('/api/profile/cover', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  try {
    const body = await c.req.json().catch(() => ({}));
    const saved = await saveOwnProfileCover(user, body);
    invalidateSocialCaches(Number(user.id), { feed: false, keys: false });
    return c.json(saved);
  } catch (e: any) {
    return profileErrorResponse(c, e, 'No se pudo guardar la portada.');
  }
});

app.put('/api/profile/about', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  try {
    const body = await c.req.json().catch(() => ({}));
    const saved = await saveOwnProfileAbout(user, body);
    invalidateSocialCaches(Number(user.id), { feed: false, keys: false });
    return c.json(saved);
  } catch (e: any) {
    return profileErrorResponse(c, e, 'No se pudo guardar tu presentación.');
  }
});

// ---------- Top 5 favorite games (profile showcase, synced through Güire Cloud) ----------
app.get('/api/favorites', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  try {
    return c.json({ ok: true, ...(await getFavorites(Number(user.id))) });
  } catch (e: any) {
    if (e instanceof FavoritesError) return c.json({ error: e.message }, e.status as any);
    throw e;
  }
});

app.put('/api/favorites', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const body = await c.req.json().catch(() => ({}));
  try {
    const saved = await updateFavorites(Number(user.id), body);
    invalidateSocialCaches(Number(user.id), { feed: false, keys: false });
    return c.json({ ok: true, ...saved });
  } catch (e: any) {
    if (e instanceof FavoritesError) return c.json({ error: e.message }, e.status as any);
    throw e;
  }
});

// ---------- Playground v1 (personal GOTY ballots, favorite of each year, versus brackets, suggestions) ----------
function playgroundErrorResponse(c: any, e: any) {
  if (e instanceof PlaygroundError) return c.json({ error: e.message, code: e.code || errorCodeFor(e.message, e.status) }, e.status as any);
  throw e;
}

app.get('/api/playground', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  try {
    return c.json({ ok: true, ...(await loadPlayground(Number(user.id))) });
  } catch (e: any) {
    return playgroundErrorResponse(c, e);
  }
});

app.get('/api/playground/versus/random', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  try {
    return c.json({ ok: true, ...(await randomRepertoireGames(Number(user.id), c.req.query('size'), c.req.query('filter'))) });
  } catch (e: any) {
    return playgroundErrorResponse(c, e);
  }
});

app.post('/api/playground/screenshots', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  const body = await c.req.json().catch(() => ({}));
  try {
    return c.json({ ok: true, ...(await getPlaygroundScreenshots(Number(user.id), body)) });
  } catch (e: any) {
    return playgroundErrorResponse(c, e);
  }
});

app.post('/api/playground/goty', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  const body = await c.req.json().catch(() => ({}));
  try {
    return c.json({ ok: true, ...(await saveGotyBallot(Number(user.id), body)) });
  } catch (e: any) {
    return playgroundErrorResponse(c, e);
  }
});

app.post('/api/playground/gotys', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  const body = await c.req.json().catch(() => ({}));
  try {
    return c.json({ ok: true, ...(await saveGotysBallot(Number(user.id), body)) });
  } catch (e: any) {
    return playgroundErrorResponse(c, e);
  }
});

app.post('/api/playground/favorites', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  const body = await c.req.json().catch(() => ({}));
  try {
    return c.json({ ok: true, ...(await saveFavoriteYear(Number(user.id), body)) });
  } catch (e: any) {
    return playgroundErrorResponse(c, e);
  }
});

app.post('/api/playground/versus', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  const body = await c.req.json().catch(() => ({}));
  try {
    return c.json({ ok: true, ...(await saveVersusTournament(Number(user.id), body)) });
  } catch (e: any) {
    return playgroundErrorResponse(c, e);
  }
});

app.post('/api/playground/suggestions', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  const body = await c.req.json().catch(() => ({}));
  try {
    return c.json({ ok: true, suggestion: await createSuggestion(Number(user.id), body) });
  } catch (e: any) {
    return playgroundErrorResponse(c, e);
  }
});

app.post('/api/playground/tierlists', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  const body = await c.req.json().catch(() => ({}));
  try {
    return c.json({ ok: true, ...(await saveTierList(Number(user.id), body)) });
  } catch (e: any) {
    return playgroundErrorResponse(c, e);
  }
});

app.post('/api/playground/tierlists/delete', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  const body = await c.req.json().catch(() => ({}));
  try {
    return c.json({ ok: true, ...(await deleteTierList(Number(user.id), body?.id)) });
  } catch (e: any) {
    return playgroundErrorResponse(c, e);
  }
});

app.post('/api/playground/tierlists/share', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  const body = await c.req.json().catch(() => ({}));
  try {
    return c.json({ ok: true, ...(await shareTierList(Number(user.id), body?.id)) });
  } catch (e: any) {
    return playgroundErrorResponse(c, e);
  }
});

app.post('/api/playground/tierlists/share/delete', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  const body = await c.req.json().catch(() => ({}));
  try {
    return c.json({ ok: true, ...(await revokeTierListShare(Number(user.id), body?.id)) });
  } catch (e: any) {
    return playgroundErrorResponse(c, e);
  }
});

app.post('/api/playground/tierlists/redeem', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  const body = await c.req.json().catch(() => ({}));
  try {
    return c.json({ ok: true, ...(await redeemTierListShare(Number(user.id), body?.code)) });
  } catch (e: any) {
    return playgroundErrorResponse(c, e);
  }
});

app.get('/api/playground/ost/sagas', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  try {
    return c.json({ ok: true, ...(await getOstSagaCovers(Number(user.id))) });
  } catch (e: any) {
    return playgroundErrorResponse(c, e);
  }
});

app.get('/api/playground/sagas/:sagaId/games', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  try {
    return c.json({ ok: true, ...(await getSagaGames(Number(user.id), c.req.param('sagaId'))) });
  } catch (e: any) {
    return playgroundErrorResponse(c, e);
  }
});

app.post('/api/playground/ost/draw', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  const body = await c.req.json().catch(() => ({}));
  try {
    return c.json({ ok: true, ...(await drawOstSongs(Number(user.id), body)) });
  } catch (e: any) {
    return playgroundErrorResponse(c, e);
  }
});

app.post('/api/playground/ost', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  const body = await c.req.json().catch(() => ({}));
  try {
    return c.json({ ok: true, ...(await saveOstTournament(Number(user.id), body)) });
  } catch (e: any) {
    return playgroundErrorResponse(c, e);
  }
});

app.post('/api/playground/ost/delete', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  const body = await c.req.json().catch(() => ({}));
  try {
    return c.json({ ok: true, ...(await deleteOstTournament(Number(user.id), body?.id)) });
  } catch (e: any) {
    return playgroundErrorResponse(c, e);
  }
});

app.get('/api/friends/:steamid/profile', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  try {
    const data = await getFriendProfileData(user, c.req.param('steamid'), { limit: c.req.query('limit'), before: c.req.query('before') });
    return c.json(data);
  } catch (e: any) {
    return profileErrorResponse(c, e, 'No se pudo cargar el perfil del amigo.');
  }
});

app.post('/api/friends/:steamid/compare', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const friendId = c.req.param('steamid');
  if (!/^\d{17}$/.test(friendId)) return c.json({ error: 'Friend not found', code: 'friend_not_found' }, 404);
  const friend = get('SELECT * FROM friends WHERE user_id = ? AND friend_steamid = ?', user.id, friendId);
  if (!friend) return c.json({ error: 'Friend not found', code: 'friend_not_found' }, 404);
  const userId = Number(user.id);

  if (!user.is_demo) {
    // The local friends table can be stale (it is refreshed on /api/friends and periodically in lightSync),
    // so verify the friendship with Steam before reading the friend's library/achievements. A short
    // positive/negative cache avoids one Steam call per comparison.
    const verifyKey = `friendverify:${userId}:${friendId}`;
    const verified = cacheGet(verifyKey, 5 * 60);
    let isFriend = verified === true;
    if (verified == null) {
      let list: any[] | null = null;
      try { list = await getFriendList(String(user.steamid64)); } catch { list = null; }
      // If Steam cannot confirm the friendship (API error or private friends list), deny instead of trusting stale rows.
      if (!list) {
        return c.json({ error: 'Could not verify your Steam friends list right now. Please try again.', code: 'friends_unavailable' }, 503);
      }
      isFriend = list.some((f: any) => String(f?.steamid) === friendId);
      cacheSet(verifyKey, isFriend);
      if (!isFriend) {
        try { run('DELETE FROM friends WHERE user_id = ? AND friend_steamid = ?', userId, friendId); } catch { /* noop */ }
        try { run('DELETE FROM app_cache WHERE key = ?', `compare:${userId}:${friendId}`); } catch { /* noop */ }
      }
    }
    if (!isFriend) return c.json({ error: 'Friend not found', code: 'friend_not_found' }, 404);
  }

  if (user.is_demo) {
    const seed = Number(friendId.slice(-3)) || 7;
    const mine = all(
      `SELECT ug.appid, ug.playtime_forever, g.name, g.icon_url, g.cover_image, g.header_image, g.hero_image, gs.total AS ach_total, gs.earned AS ach_earned
       FROM user_games ug JOIN games g ON g.appid = ug.appid
       LEFT JOIN game_sync_state gs ON gs.user_id = ug.user_id AND gs.appid = ug.appid
       WHERE ug.user_id = ? AND ug.playtime_forever > 0 ORDER BY ug.playtime_forever DESC`, userId
    );
    const count = Math.min(mine.length, 18 + (seed % 23));
    const chosen = mine.slice(0, count);
    const yourTotal = Number((get('SELECT COUNT(*) AS c FROM user_games WHERE user_id = ?', userId) as any)?.c || 0);
    const items = chosen.map((m: any, i: number) => {
      const yourHours = Math.round((Number(m.playtime_forever) / 60) * 10) / 10;
      const factor = 0.35 + (((seed + i * 7) % 11) / 10);
      const friendHours = Math.round(yourHours * factor * 10) / 10;
      const total = Number(m.ach_total || 0);
      const yourEarned = Number(m.ach_earned || 0);
      const your = total > 0 ? { earned: yourEarned, total, pct: Math.round((yourEarned / total) * 1000) / 10 } : null;
      let fr: any = null;
      if (total > 0) {
        const fEarned = Math.max(0, Math.min(total, Math.round(total * (0.25 + (((seed * 3 + i * 5) % 7) / 10)))));
        fr = { earned: fEarned, total, pct: Math.round((fEarned / total) * 1000) / 10 };
      }
      return { appid: Number(m.appid), name: m.name, iconUrl: m.icon_url, coverImage: m.cover_image || null, headerImage: m.header_image, heroImage: m.hero_image || null, yourHours, friendHours, your, friend: fr };
    }).sort((x: any, y: any) => (y.yourHours + y.friendHours) - (x.yourHours + x.friendHours));
    const commonHours = Math.round(items.reduce((sum: number, g: any) => sum + Math.min(g.yourHours, g.friendHours), 0) * 10) / 10;
    return c.json({
      demo: true, friendName: friend.persona_name, commonCount: items.length, commonHours,
      youOnly: Math.max(0, yourTotal - items.length), friendOnly: 25 + (seed % 40), games: items,
    });
  }

  const cacheKey = `compare:${userId}:${friendId}`;
  const cached = cacheGet(cacheKey, 6 * 3600);
  if (cached) return c.json(cached);

  try {
    const friendGames = await getOwnedGames(friendId, true);
    if (!friendGames) return c.json({ error: "Your friend's profile is private or their game details are not public." }, 422);
    const mine = all(
      `SELECT ug.appid, ug.playtime_forever, g.name, g.icon_url, g.cover_image, g.header_image, g.hero_image, gs.total AS ach_total, gs.earned AS ach_earned
       FROM user_games ug JOIN games g ON g.appid = ug.appid
       LEFT JOIN game_sync_state gs ON gs.user_id = ug.user_id AND gs.appid = ug.appid
       WHERE ug.user_id = ?`, userId
    );
    const myMap = new Map<number, any>();
    for (const m of mine) myMap.set(Number(m.appid), m);
    const friendMap = new Map<number, any>();
    for (const f of friendGames) friendMap.set(Number(f.appid), f);

    const commonIds: number[] = [];
    let commonHours = 0;
    let youOnly = 0;
    for (const [appid, m] of myMap) {
      const f = friendMap.get(appid);
      if (f) {
        commonIds.push(appid);
        commonHours += Math.min(Number(m.playtime_forever || 0), Number(f.playtime_forever || 0)) / 60;
      } else youOnly++;
    }
    let friendOnly = 0;
    for (const appid of friendMap.keys()) if (!myMap.has(appid)) friendOnly++;

    // Friend's achievements in each common game (1 call per game, limited concurrency; cached for 6 h)
    const friendAch = new Map<number, any>();
    await mapLimit(commonIds, 5, async (appid: number) => {
      const ach = await getPlayerAchievements(friendId, appid);
      if (!ach || !ach.length) return;
      const earned = ach.filter((x: any) => Number(x.achieved) === 1).length;
      const total = ach.length;
      friendAch.set(appid, { earned, total, pct: Math.round((earned / total) * 1000) / 10 });
    });

    const items = commonIds.map((appid) => {
      const m = myMap.get(appid);
      const f = friendMap.get(appid);
      const total = Number(m.ach_total || 0);
      const yourEarned = Number(m.ach_earned || 0);
      const your = total > 0 ? { earned: yourEarned, total, pct: Math.round((yourEarned / total) * 1000) / 10 } : null;
      const friendIcon = f.img_icon_url ? `https://media.steampowered.com/steamcommunity/public/images/apps/${appid}/${f.img_icon_url}.jpg` : null;
      return {
        appid,
        name: m.name || f.name || `App ${appid}`,
        iconUrl: m.icon_url || friendIcon,
        coverImage: m.cover_image || null,
        headerImage: m.header_image || null,
        heroImage: m.hero_image || null,
        yourHours: Math.round((Number(m.playtime_forever || 0) / 60) * 10) / 10,
        friendHours: Math.round((Number(f.playtime_forever || 0) / 60) * 10) / 10,
        your,
        friend: (friendAch.get(appid) as any) || null,
      };
    }).sort((x, y) => (y.yourHours + y.friendHours) - (x.yourHours + x.friendHours));

    const payload = {
      friendName: friend.persona_name, commonCount: items.length,
      commonHours: Math.round(commonHours * 10) / 10, youOnly, friendOnly, games: items,
    };
    cacheSet(cacheKey, payload);
    return c.json(payload);
  } catch (e) {
    console.error('[compare]', e);
    return c.json({ error: 'Could not compare libraries (private profile?).' }, 422);
  }
});

// ---------- challenges between friends (trophy/platinum + screenshot replies) ----------
app.get('/api/challenges', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const langParam = String(c.req.query('lang') || '');
  const uiLang = UI_LANGS.includes(langParam) ? langParam : initialUiLanguage();
  let base: any;
  if (user.is_demo) {
    base = getDemoChallenges(user);
  } else if (!hasCloudSync(Number(user.id))) {
    return c.json({ linked: false, demo: false, incoming: [], outgoing: [], unread: { incoming: 0, replies: 0, total: 0 } });
  } else {
    const res = await getCloudChallenges(Number(user.id));
    if (!res.ok) {
      return c.json({ linked: !res.unlinked, demo: false, incoming: [], outgoing: [], unread: { incoming: 0, replies: 0, total: 0 }, error: res.error || 'cloud_error' });
    }
    base = res.data;
  }
  const enriched = await enrichChallenges(user, base, uiLang).catch(() => base);
  return c.json({ linked: true, demo: !!user.is_demo, ...enriched });
});

app.get('/api/challenges/summary', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  if (user.is_demo) return c.json({ linked: true, demo: true, ...getDemoChallengeSummary(user) });
  const uid = Number(user.id);
  if (!hasCloudSync(uid)) return c.json({ linked: false, unread: { incoming: 0, replies: 0, total: 0 } });
  // Reuses the same cached live snapshot as /api/live so Shell polling does not hit the cloud directly.
  const freshUser = get('SELECT * FROM users WHERE id = ?', uid) || user;
  const payload = await getLiveSnapshot(freshUser);
  return c.json({ linked: true, unread: payload?.unread || { incoming: 0, replies: 0, total: 0 } });
});

app.post('/api/challenges', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const body = await c.req.json().catch(() => ({}));
  const toSteamid = String(body.toSteamid || '');
  const appid = Math.trunc(Number(body.appid || 0));
  const targetType = body.targetType === 'platinum' ? 'platinum' : (body.targetType === 'achievement' ? 'achievement' : '');
  if (!toSteamid || !appid || !targetType) return c.json({ error: 'Missing challenge data' }, 400);
  const targetApiname = targetType === 'achievement' ? String(body.targetApiname || '').trim() || null : null;
  let targetDescription = String(body.targetDescription || '').trim().slice(0, 600);
  let targetGlobalPercent: number | null = null;
  if (body.targetGlobalPercent != null && Number.isFinite(Number(body.targetGlobalPercent))) {
    const gp = Number(body.targetGlobalPercent);
    if (gp >= 0 && gp <= 100) targetGlobalPercent = Math.round(gp * 10) / 10;
  }
  if (targetType === 'achievement' && targetApiname) {
    const ac: any = get('SELECT description, global_percent FROM achievements_catalog WHERE appid = ? AND apiname = ?', appid, targetApiname);
    if (!targetDescription && ac?.description) targetDescription = String(ac.description).slice(0, 600);
    if (targetGlobalPercent == null && ac?.global_percent != null) targetGlobalPercent = Math.round(Number(ac.global_percent) * 10) / 10;
  }
  const game: any = get('SELECT name, icon_url, cover_image, card_image, header_image, hero_image FROM games WHERE appid = ?', appid);
  const challengePayload = {
    ...body, toSteamid, appid, targetType, targetApiname,
    gameName: game?.name || String(body.gameName || `App ${appid}`),
    gameCover: game?.cover_image || null, gameHeader: game?.header_image || null, gameIcon: game?.icon_url || null,
    targetDescription, targetGlobalPercent,
  };
  if (user.is_demo) {
    const result = createDemoChallenge(user, challengePayload);
    if (!result.ok) return c.json({ error: result.error || 'Could not create challenge' }, result.error === 'You already have an open challenge for this' ? 409 : 400);
    return c.json({ ok: true, id: result.id });
  }
  if (!hasCloudSync(Number(user.id))) return c.json({ error: 'Cloud account not linked. Sign in with Steam again.', code: 'cloud_unlinked' }, 409);
  const friend = get('SELECT * FROM friends WHERE user_id = ? AND friend_steamid = ?', user.id, toSteamid);
  if (!friend) return c.json({ error: 'Friend not found' }, 404);
  const res = await createCloudChallenge(Number(user.id), {
    toSteamid, appid,
    gameName: challengePayload.gameName,
    gameCover: challengePayload.gameCover, gameHeader: challengePayload.gameHeader, gameIcon: challengePayload.gameIcon,
    targetType,
    targetApiname,
    targetName: String(body.targetName || (targetType === 'platinum' ? 'Platinum' : '')),
    targetIcon: body.targetIcon || null,
    targetDescription, targetGlobalPercent,
    message: String(body.message || ''),
    fromName: user.persona_name || null, fromAvatar: user.avatar_url || null,
    toName: friend.persona_name || null, toAvatar: friend.avatar_url || null,
  });
  if (!res.ok) return c.json({ error: res.error || 'Could not create challenge', code: res.code || undefined }, (res.status === 401 ? 409 : (res.status >= 400 && res.status < 600 ? res.status : 502)) as any);
  return c.json({ ok: true, id: res.data?.id || null });
});

app.post('/api/challenges/seen', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const body = await c.req.json().catch(() => ({}));
  if (user.is_demo) { seenDemoChallenges(user, body || {}); return c.json({ ok: true }); }
  if (!hasCloudSync(Number(user.id))) return c.json({ ok: true, linked: false });
  const res = await markCloudChallengesSeen(Number(user.id), body || {});
  if (!res.ok) return c.json({ error: res.error || 'Could not update challenges' }, res.status >= 400 && res.status < 600 ? res.status : 502);
  return c.json({ ok: true });
});

app.post('/api/challenges/:id/replies', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const challengeId = Number(c.req.param('id'));
  if (!Number.isInteger(challengeId) || challengeId <= 0) return c.json({ error: 'Challenge not found' }, 404);
  const body: any = await c.req.json().catch(() => ({}));
  const message = String(body.message || '').trim().slice(0, 1000);
  const screenshot = typeof body.screenshot === 'string' && body.screenshot ? body.screenshot : undefined;
  const action = body.action == null ? 'reply' : String(body.action);
  if (action !== 'reply' && action !== 'decline') return c.json({ error: 'Invalid action', code: 'invalid_input' }, 400);
  if (!message && !screenshot && action !== 'decline') return c.json({ error: 'Write a message or attach a screenshot', code: 'invalid_input' }, 400);
  if (user.is_demo) {
    const result = replyDemoChallenge(user, challengeId, { message, screenshot, action });
    if (!result.ok) {
      const status = result.code === 'challenge_not_found' ? 404 : result.code === 'forbidden' ? 403 : result.code === 'challenge_closed' ? 409 : 400;
      return c.json({ error: result.error || 'Could not reply', code: result.code || 'invalid_input' }, status as any);
    }
    return c.json({ ok: true, id: result.id, status: result.status || 'open' });
  }
  if (!hasCloudSync(Number(user.id))) return c.json({ error: 'Cloud account not linked. Sign in with Steam again.', code: 'cloud_unlinked' }, 409);
  const res = await replyCloudChallenge(Number(user.id), challengeId, {
    message, screenshot, action, authorName: user.persona_name || null, avatarUrl: user.avatar_url || null,
  });
  if (!res.ok) return c.json({ error: res.error || 'Could not reply', code: res.code || undefined }, (res.status === 401 ? 409 : (res.status >= 400 && res.status < 600 ? res.status : 502)) as any);
  return c.json({ ok: true, id: res.data?.id || null, status: res.data?.status || 'open' });
});

app.post('/api/challenges/:id/verify', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  const challengeId = Number(c.req.param('id'));
  if (!Number.isInteger(challengeId) || challengeId <= 0) return c.json({ error: 'Challenge not found', code: 'challenge_not_found' }, 404);
  if (user.is_demo) {
    const result = verifyDemoChallenge(user, challengeId);
    if (!result.ok) {
      const status = result.code === 'challenge_not_found' ? 404 : result.code === 'challenge_closed' ? 409 : result.code === 'trophy_not_earned' ? 409 : 400;
      return c.json({ error: result.error || 'Could not verify trophy', code: result.code || 'invalid_input' }, status as any);
    }
    return c.json({ ok: true, status: result.status || 'completed', completedAt: result.completedAt ?? null });
  }
  if (!hasCloudSync(Number(user.id))) return c.json({ error: 'Cloud account not linked. Sign in with Steam again.', code: 'cloud_unlinked' }, 409);
  const res = await verifyCloudChallenge(Number(user.id), challengeId);
  if (!res.ok) return c.json({ error: res.error || 'Could not verify trophy', code: res.code || undefined }, (res.status === 401 ? 409 : (res.status >= 400 && res.status < 600 ? res.status : 502)) as any);
  return c.json({ ok: true, status: res.data?.status || 'completed', completedAt: res.data?.completedAt ?? null });
});

app.delete('/api/challenges/:id', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const challengeId = Number(c.req.param('id'));
  if (!Number.isInteger(challengeId) || challengeId <= 0) return c.json({ error: 'Challenge not found' }, 404);
  if (user.is_demo) {
    const result = deleteDemoChallenge(user, challengeId);
    if (!result.ok) return c.json({ error: result.error || 'Challenge not found' }, 404);
    return c.json({ ok: true });
  }
  if (!hasCloudSync(Number(user.id))) return c.json({ error: 'Cloud account not linked. Sign in with Steam again.', code: 'cloud_unlinked' }, 409);
  const res = await deleteCloudChallenge(Number(user.id), challengeId);
  if (!res.ok) return c.json({ error: res.error || 'Could not delete challenge', code: res.code || undefined }, (res.status >= 400 && res.status < 600 ? res.status : 502) as any);
  return c.json({ ok: true });
});

app.get('/api/challenges/:id/replies/:replyId/screenshot', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const challengeId = Number(c.req.param('id'));
  const replyId = Number(c.req.param('replyId'));
  if (!Number.isInteger(challengeId) || !Number.isInteger(replyId)) return c.json({ error: 'Not found' }, 404);
  const shot = user.is_demo
    ? getDemoChallengeScreenshot(user, challengeId, replyId)
    : await fetchCloudChallengeScreenshot(Number(user.id), challengeId, replyId);
  if (!shot) return c.json({ error: 'Screenshot not found' }, 404);
  c.header('Content-Type', shot.contentType);
  c.header('Cache-Control', 'private, max-age=3600');
  return c.body(shot.bytes as any);
});

// ---------- creator support (Ko-fi) ----------
app.get('/api/support/info', async (c) => {
  const envInfo = {
    name: process.env.DONATE_NAME || '',
    kofi: process.env.DONATE_KOFI_URL || '',
  };
  let raw = { ...envInfo };
  if (CLOUD_URL) {
    try {
      const res = await fetch(CLOUD_URL + '/config', { signal: AbortSignal.timeout(5000) });
      if (res.ok) {
        const j: any = await res.json();
        const d = j?.donations || {};
        raw = {
          name: String(d.name || envInfo.name || ''),
          kofi: String(d.kofi || envInfo.kofi || ''),
        };
      }
    } catch { /* use local config if the cloud does not respond */ }
  }
  const info = {
    name: String(raw.name || '').trim().slice(0, 80),
    kofi: safeExternalUrl(raw.kofi) || '',
  };
  return c.json({ ...info, configured: !!info.kofi });
});

/**
 * Retired: support is handled only through the external Ko-fi link. The old endpoint let any signed-in
 * client self-grant `supporter` with an arbitrary amount without any payment verification, so it no
 * longer writes anything. Existing historical rows remain readable from /api/me.
 */
app.post('/api/support/thanks', async (c) => {
  try { await c.req.text(); } catch { /* drain the ignored request body so keep-alive stays in sync */ }
  return c.json({
    error: 'Support contributions are handled through Ko-fi and are no longer recorded by the app.',
    code: 'support_retired',
  }, 410);
});

/**
 * Removes every local trace of an account that is being deleted: all SQLite cache keys tied to its
 * user id or SteamID, the matching prefixes in shared app_cache, and every in-memory cache/queue.
 * Runs before the users row is removed; other local accounts keep their own keys untouched.
 */
function purgeUserLocalData(userId: number, steamid: string): void {
  const uid = Number(userId);
  const sid = String(steamid || '');
  // In-memory caches first: bump the review-cache epoch and drop in-flight entries so background
  // responses that finish later cannot repopulate the cache after the purge.
  reviewCacheEpoch.set(uid, (reviewCacheEpoch.get(uid) || 0) + 1);
  liveCache.delete(uid);
  liveInflight.delete(uid);
  lastLight.delete(uid);
  lightInFlight.delete(uid);
  lastArtCheck.delete(uid);
  if (sid) localAvatarCache.delete(sid);
  for (const map of [cardFetches, reviewRefreshInflight]) {
    for (const key of [...map.keys()]) {
      if ((sid && key.startsWith(`${sid}:`))
        || key.startsWith(`revcache:v2:${uid}:`)
        || key.startsWith(`revcache:v1:${uid}:`)) map.delete(key);
    }
  }
  forgetSyncUser(uid, sid);
  forgetSocialUser(uid, sid);
  forgetCloudUser(uid);
  forgetSessionUser(uid);

  // SQLite app_cache: every key created for this user/SteamID (current and legacy prefixes).
  const patterns = [
    `feedcache:v2:${uid}:%`,
    `profilecache:v2:${uid}:%`,
    `revkeys:v1:${uid}`,
    `livecache:v2:${uid}`,
    `playtimeCursor:v1:${uid}`,
    `friendsSync:${uid}`,
    `friendsSyncFail:${uid}`,
    `friendverify:${uid}:%`,
    `syncmark:v1:%:${uid}`,
    `friendcommon:v1:${uid}:%`,
    `revcache:v2:${uid}:%`,
    `revcache:v1:${uid}:%`,
    `compare:${uid}:%`,
  ];
  if (sid) {
    patterns.push(
      `profilebg:v3:${sid}`,
      `profilebg:v2:${sid}`,
      `paidids:v1:${sid}`,
      `steamcards:${sid}:%`,
      `compare:%:${sid}`,
      `friendcommon:v1:%:${sid}`,
    );
  }
  for (const pat of patterns) {
    try { run('DELETE FROM app_cache WHERE key LIKE ?', pat); } catch { /* noop */ }
  }
  // Game metadata cached from this user's social activity is global; drop it so nothing they viewed lingers.
  try { run("DELETE FROM app_cache WHERE key LIKE 'reviewgame:v1:%'"); } catch { /* noop */ }
}

app.delete('/api/account', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  if (user.is_demo) return c.json({ error: 'The demo account cannot be deleted' }, 400);
  const uid = Number(user.id);
  const del = await deleteCloudAccount(uid);
  if (!del.ok) {
    // Keep the local account so the user can retry; never leave half-deleted cloud data behind silently.
    console.warn('[account] cloud delete failed:', del.error);
    return c.json({ error: 'Could not delete your Güire Cloud data. Check your connection and try again.', code: 'cloud_delete_failed' }, 502);
  }
  const steamid = String(user.steamid64 || '');
  purgeUserLocalData(uid, steamid);
  try { purgeUserFromBackups(uid, steamid); } catch { /* best effort */ }
  try { run('DELETE FROM cloud_sync WHERE user_id = ?', uid); } catch { /* noop */ }
  run('DELETE FROM users WHERE id = ?', uid);
  deleteCookie(c, COOKIE, { path: '/', sameSite: 'Strict', httpOnly: true });
  return c.json({ ok: true });
});

// ---------- personal data export / import (0.16.0) ----------
app.get('/api/export', (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const uid = Number(user.id);
  const format = String(c.req.query('format') || 'json').toLowerCase();
  const day = todayInTz(effectiveTz());
  if (format === 'csv') {
    const csv = buildCollectionCsv(listCollection(uid));
    return new Response(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="guire-collection-${day}.csv"`,
        'Cache-Control': 'no-store',
      },
    });
  }
  const prefs = { language: initialUiLanguage(), widgetEnabled: readWidgetEnabled(), timezone: effectiveTz() };
  const json = buildExportJson(uid, { prefs });
  return new Response(JSON.stringify(json, null, 2), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="guire-backup-${day}.json"`,
      'Cache-Control': 'no-store',
    },
  });
});

app.post('/api/import/preview', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const body: any = await c.req.json().catch(() => ({}));
  const langParam = String(body?.lang || c.req.query('lang') || '');
  const lang = UI_LANGS.includes(langParam) ? langParam : initialUiLanguage();
  const pricing = pricingOfUser(user);
  const country = String(pricing.country || 'US').toUpperCase();
  try {
    const result = await previewImport(user, body, lang, country);
    return c.json(result);
  } catch (e: any) {
    if (e instanceof TransferError) return c.json({ error: e.message }, e.status as any);
    throw e;
  }
});

app.post('/api/import/apply', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const uid = Number(user.id);
  const body: any = await c.req.json().catch(() => ({}));
  try {
    // Preview is read-only; the apply step always takes a safety copy of the local database first.
    const backup = createBackup('pre-import');
    const result = applyImport(uid, body);
    if (result.imported > 0) kickCloudCollectionSync(uid);
    if (result.goalsCreated > 0) kickCloudGoalsSync(uid);
    return c.json({ ...result, backup: backup ? path.basename(backup) : null, entries: listCollection(uid), goals: listGoals(uid) });
  } catch (e: any) {
    if (e instanceof TransferError) return c.json({ error: e.message }, e.status as any);
    throw e;
  }
});

// ---------- "Exportar juegos": generic CSV with games + stars + reviews → public reviews / external entries ----------
app.post('/api/review-import/preview', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const body: any = await c.req.json().catch(() => ({}));
  const langParam = String(body?.lang || '');
  const lang = UI_LANGS.includes(langParam) ? langParam : initialUiLanguage();
  const country = String(pricingOfUser(user).country || user.pricing_country || 'PE').toUpperCase();
  try {
    return c.json(await previewReviewImport(user, body, lang, country));
  } catch (e: any) {
    if (e instanceof TransferError) return c.json({ error: e.message }, e.status as any);
    throw e;
  }
});

app.post('/api/review-import/search', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const body: any = await c.req.json().catch(() => ({}));
  const langParam = String(body?.lang || '');
  const lang = UI_LANGS.includes(langParam) ? langParam : initialUiLanguage();
  const country = String(pricingOfUser(user).country || user.pricing_country || 'PE').toUpperCase();
  try {
    return c.json(await searchReviewImportCatalog(user, body, lang, country));
  } catch (e: any) {
    if (e instanceof TransferError) return c.json({ error: e.message }, e.status as any);
    throw e;
  }
});

app.post('/api/review-import/apply', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated' }, 401);
  const uid = Number(user.id);
  const body: any = await c.req.json().catch(() => ({}));
  const langParam = String(body?.lang || '');
  const lang = UI_LANGS.includes(langParam) ? langParam : initialUiLanguage();
  const country = String(pricingOfUser(user).country || user.pricing_country || 'PE').toUpperCase();
  try {
    const backup = createBackup('pre-import');
    const result = await applyReviewImport(user, body, lang, country);
    if (!user.is_demo) {
      invalidateReviewCaches(uid);
      invalidateSocialCaches(uid);
    }
    let cloudSynced: boolean | null = null;
    if (result.externalAdded > 0 && hasCloudSync(uid)) {
      // Imports must reach the cloud before reporting success, so switching devices keeps the full imported library.
      cloudSynced = await syncCloudCollection(uid).catch(() => false);
      if (!cloudSynced) cloudSynced = await syncCloudCollection(uid).catch(() => false);
    }
    return c.json({ ...result, backup: backup ? path.basename(backup) : null, cloudSynced });
  } catch (e: any) {
    if (e instanceof TransferError) return c.json({ error: e.message }, e.status as any);
    throw e;
  }
});

// ---------- automatic backups + guided restore (issue #39; owner/re-auth hardening issue #73) ----------
function backupOwnerId(): number | null {
  try {
    const row = get('SELECT id FROM users WHERE is_demo = 0 ORDER BY id ASC LIMIT 1') as any;
    return row ? Number(row.id) : null;
  } catch { return null; }
}
function canManageBackups(user: any): boolean {
  return !!user && !user.is_demo && backupOwnerId() === Number(user.id);
}
function sessionAgeSec(c: any): number | null {
  const token = getCookie(c, COOKIE);
  if (!token) return null;
  try {
    const row = get('SELECT created_at FROM auth_sessions WHERE token = ?', hashSessionToken(token)) as any;
    if (!row) return null;
    return Math.max(0, nowSec() - Number(row.created_at || 0));
  } catch { return null; }
}

app.get('/api/backups', (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  if (!canManageBackups(user)) {
    return c.json({ error: 'Only the local owner account can manage database backups.', code: 'backup_owner_only' }, 403);
  }
  return c.json({ dir: backupsDirectory(), autoKept: 7, items: listBackups() });
});

app.post('/api/backups/restore', async (c) => {
  const user = currentUser(c);
  if (!user) return c.json({ error: 'Not authenticated', code: 'auth_required' }, 401);
  if (user.is_demo) return c.json({ error: 'The demo account cannot restore database backups.', code: 'demo_not_allowed' }, 400);
  if (!canManageBackups(user)) {
    return c.json({ error: 'Only the local owner account can restore database backups.', code: 'backup_owner_only' }, 403);
  }
  const age = sessionAgeSec(c);
  if (age == null || age > BACKUP_REAUTH_WINDOW_SEC) {
    return c.json({
      error: 'Restoring a backup requires signing in again with Steam (recent authentication).',
      code: 'reauth_required',
    }, 403);
  }
  const body: any = await c.req.json().catch(() => ({}));
  const name = String(body?.name || '');
  const confirm = String(body?.confirm || '');
  if (!name) return c.json({ error: 'Backup name is required.', code: 'invalid_input' }, 400);
  if (confirm !== name) {
    return c.json({ error: 'Type the exact backup file name to confirm this maintenance action.', code: 'backup_confirm_required' }, 400);
  }
  const check = validateBackup(name);
  if (!check.ok) {
    const status = check.error === 'not_found' ? 404 : check.error === 'invalid_name' ? 400 : 422;
    return c.json({ error: 'The selected backup cannot be restored.', code: check.error || 'invalid_backup' }, status as any);
  }
  const result = restoreBackup(name);
  if (!result.ok) {
    const status = result.error === 'invalid_name' ? 400 : result.error === 'not_found' ? 404 : 422;
    return c.json({
      error: 'Could not restore the selected backup. Your current data was left untouched.',
      code: result.error || 'restore_failed',
      safetyBackup: result.safetyBackup || null,
    }, status as any);
  }
  // In-memory caches still hold data from the database that was just replaced; drop them so the
  // reloaded UI reads the restored copy immediately.
  try {
    liveCache.clear();
    liveInflight.clear();
    lastLight.clear();
    lightInFlight.clear();
    lastArtCheck.clear();
    cardFetches.clear();
    reviewRefreshInflight.clear();
    reviewCacheEpoch.clear();
  } catch { /* noop */ }
  return c.json({ ok: true, restored: result.restored, safetyBackup: result.safetyBackup || null });
});

// ---------- error handling ----------
app.onError((err, c) => {
  console.error('[api error]', err);
  return c.json({ error: 'Internal server error', code: 'server_error' }, 500);
});

// ---------- static files (SPA) ----------
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.webp': 'image/webp',
};

app.get('*', (c) => {
  let urlPath: string;
  try { urlPath = decodeURIComponent(new URL(c.req.url).pathname); } catch { return c.text('Invalid request', 400); }
  if (urlPath.includes('\0')) return c.text('Invalid request', 400);
  if (urlPath.startsWith('/api/')) return c.json({ error: 'Not found' }, 404);
  const acceptEncoding = c.req.header('accept-encoding') || '';
  if (hasEmbeddedWebDist()) {
    const embedded = serveEmbeddedWeb(urlPath, acceptEncoding);
    if (embedded) return embedded;
  }
  const distRoot = path.resolve(WEB_DIST);
  if (fs.existsSync(distRoot)) {
    const rel = urlPath.replace(/^\/+/, '');
    const fp = path.resolve(distRoot, rel);
    const inside = fp === distRoot || fp.startsWith(distRoot + path.sep);
    if (inside && fs.existsSync(fp) && fs.statSync(fp).isFile()) {
      const stat = fs.statSync(fp);
      const ext = path.extname(fp).toLowerCase();
      const isAsset = fp.startsWith(path.join(distRoot, 'assets') + path.sep);
      const cacheControl = isAsset
        ? 'public, max-age=31536000, immutable'
        : (/\.(png|svg|ico|jpe?g|webp)$/i.test(fp) ? 'public, max-age=86400' : 'no-cache');
      return serveStaticAsset(`${fp}:${stat.mtimeMs}`, new Uint8Array(fs.readFileSync(fp)), MIME[ext] || 'application/octet-stream', cacheControl, acceptEncoding);
    }
    if (/\.[a-z0-9]+$/i.test(urlPath)) return c.text('Not found', 404);
    const idx = path.join(distRoot, 'index.html');
    if (fs.existsSync(idx)) {
      const stat = fs.statSync(idx);
      return serveStaticAsset(`${idx}:${stat.mtimeMs}`, new Uint8Array(fs.readFileSync(idx)), 'text/html; charset=utf-8', 'no-cache', acceptEncoding);
    }
  }
  return c.text('Frontend not built. Run "npm run build" or "npm run dev".', 200);
});

if (HOST_FORCED_LOOPBACK) {
  console.warn('[Güire API] non-loopback HOST requested; binding to 127.0.0.1 only (set GUIRE_ALLOW_NON_LOOPBACK=1 to override explicitly)');
}
const serveOpts: any = { fetch: app.fetch, port: PORT, hostname: HOST };
// Encrypt any legacy plaintext Cloud bearer left in cloud_sync by previous versions (issue #74).
try { encryptLegacyCloudTokens(); } catch (e) { console.warn('[cloud] legacy token migration failed', e); }
const server = serve(serveOpts, (info) => {
  console.log(`[Güire API] http://${HOST}:${info.port}  (v${APP_VERSION}, TZ ${TZ}, cloud ${cloudEnabled() ? 'enabled' : 'disabled'})`);
});
startSessionTracker();

// Clean shutdown (SIGTERM/SIGINT or the desktop shell's stdin command): stop accepting requests,
// checkpoint the WAL and close SQLite so the next start never has to recover a dirty journal.
let shuttingDown = false;
function shutdown(reason: string, exitCode = 0): void {
  if (shuttingDown) return;
  shuttingDown = true;
  try { console.log(`[Güire API] graceful shutdown (${reason})`); } catch { /* noop */ }
  try { server.close(); } catch { /* noop */ }
  try { closeDb(); } catch (e) { console.warn('[db] close failed during shutdown', e); }
  // Let stdout flush, then make sure the process exits even if a keep-alive socket is still open.
  setTimeout(() => process.exit(exitCode), 30);
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
if (process.env.GUIRE_SHUTDOWN_STDIN === '1') {
  try {
    process.stdin.setEncoding('utf8');
    let stdinBuf = '';
    process.stdin.on('data', (chunk: string) => {
      stdinBuf += chunk;
      let idx: number;
      while ((idx = stdinBuf.indexOf('\n')) >= 0) {
        const line = stdinBuf.slice(0, idx).trim();
        stdinBuf = stdinBuf.slice(idx + 1);
        if (line === 'shutdown') shutdown('stdin');
      }
    });
    process.stdin.resume();
  } catch { /* stdin not available */ }
}

// The shared app_cache is pruned at startup and once a day (keeps it from growing forever).
try {
  const pruned = pruneAppCache();
  if (pruned) console.log(`[cache] pruned ${pruned} old entries`);
} catch { /* noop */ }
setInterval(() => { try { pruneAppCache(); } catch { /* noop */ } }, 24 * 3600 * 1000).unref?.();
// Daily rotating local database backup (kept for 7 days). Checked at startup and every 6 hours;
// runAutoBackup() is a no-op when today's copy already exists.
try { runAutoBackup(); } catch { /* noop */ }
setInterval(() => { try { runAutoBackup(); } catch { /* noop */ } }, 6 * 3600 * 1000).unref?.();
// Make sure the native tray language file exists from the first launch.
try { writeLanguageFile(initialUiLanguage()); } catch { /* noop */ }

// Automatic light sync in the background: checks real users every 30 s.
// With a game open in Steam it syncs every minute; at rest, every 4 minutes.
// When a game closes it forces two syncs in a row (when the close is detected and 30 s later)
// to quickly record the hours Steam just saved.
let wasPlaying = false;
let postPlayTicks = 0;
setInterval(() => {
  try {
    const playing = !!getRunningGame();
    if (wasPlaying && !playing) postPlayTicks = 2;
    wasPlaying = playing;
    let maxAge = playing ? 60 : 240;
    if (postPlayTicks > 0) { maxAge = 0; postPlayTicks--; }
    for (const u of all('SELECT * FROM users WHERE is_demo = 0')) {
      maybeLightSync(u, maxAge).catch(() => {});
    }
  } catch { /* noop */ }
}, 30_000).unref?.();
