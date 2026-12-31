/**
 * Güire Web — desktop-compatible /api/* for the shared Güire UI.
 *
 * The shared desktop renderer (apps/web/src → apps/site) expects the same endpoints and JSON
 * shapes as the local desktop API (apps/api). This module serves them from D1 + Steam + the
 * existing Güire Cloud social endpoints (called through the CLOUD service binding with the web
 * session cookie, which guire-cloud accepts for web sessions).
 */
import {
  json, apiError, nowSec, round1, cleanInt, normalizeText, validSteamId, sanitizeAssetUrl,
  cacheRead, cacheWrite, cloudCall, cloudJson, getProfileLoose, getOwned, resolveArt, getAppDetails,
  getGameAchievements, getAchievementCatalog, getPlayerAchievements, getAchSummary, getAchSummaryCached,
  completionFor, getFriends, getFriendIds, getLibrary, getPrefs, effectiveTz, tzToday, tzDate, tzYear,
  UI_LANGS, libGameFromOwned, fallbackArt, APP_VERSION, savePrefs, getSteamBgInfo, effectiveCover,
  getCachedSteamBgs, warmSteamBackgrounds, FRIEND_BG_BATCH, steamBgCooldownUntil,
  hotRead, hotWrite, hotDelete, hotInvalidate, edgeGetJson, edgeSetJson, readJsonLimited,
} from './web-core.js';
import {
  DataError, mapCollectionRow, listCollectionRows, listCollectionEntries, getCollectionRow, getCollectionEntry,
  catalogKeyForEntry, upsertCollectionEntry, deleteCollectionEntry, listGoals, createGoal, updateGoal, deleteGoal,
  listLists, createList, updateList, deleteList, addListItem, removeListItem, moveListItem, pickerLibrary,
  loadFavorites, saveFavorites, catalogSearch, normalizeListItem, playgroundRandomGames, playgroundOstCandidates,
} from './web-data.js';
import { handleReviewImport } from './web-import.js';

// =====================================================================
// Small helpers
// =====================================================================
function ageYears(ts) {
  if (!ts) return null;
  return Math.floor(((Date.now() / 1000) - Number(ts)) / (365.25 * 86400) * 10) / 10;
}

function libMapOf(lib) {
  return new Map((lib?.games || []).map((g) => [Number(g.appid), g]));
}

function serializeUser(profile, createdAt) {
  return {
    id: 1,
    steamid64: profile.steamid,
    personaName: profile.personaName,
    avatarUrl: profile.avatarUrl,
    profileUrl: profile.profileUrl,
    country: profile.countryCode,
    accountCreated: profile.accountCreated,
    visibilityState: profile.communityVisibility,
    isPrivate: false,
    playtimeHidden: false,
    supporter: false,
    isDemo: false,
    steamLevel: null,
    steamXp: null,
    createdAt: Number(createdAt || nowSec()),
    lastSyncAt: nowSec(),
    syncStatus: 'done',
    syncProgress: 100,
    syncMessage: '',
    syncError: null,
  };
}

function cloudFail(r, fallback = 'No se pudo conectar con Güire Cloud.') {
  const status = r?.status === 401 ? 409 : (r?.status >= 400 && r?.status < 600 ? r.status : 502);
  const message = r?.data?.error || r?.error || fallback;
  // A cloud 401 means this browser session is not linked to Güire Cloud: keep a specific code so the
  // UI shows the cloud-link message instead of "session expired" (issue #48).
  const code = r?.status === 401 ? 'cloud_unlinked' : r?.data?.code;
  return apiError(String(message), status, code);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FULL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function addDaysStr(dateStr, delta) {
  const d = new Date(dateStr + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}
function dateParts(dateStr) {
  const d = new Date(dateStr + 'T12:00:00Z');
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), dow: d.getUTCDay() };
}
function shortDay(dateStr) {
  const p = dateParts(dateStr);
  return `${p.d} ${MONTHS[p.m - 1].toLowerCase()}`;
}
function weekStartStr(dateStr) {
  const p = dateParts(dateStr);
  return addDaysStr(dateStr, -((p.dow + 6) % 7));
}
function daysBetweenInclusive(a, b) {
  const da = new Date(a + 'T12:00:00Z').getTime();
  const db = new Date(b + 'T12:00:00Z').getTime();
  return Math.floor((db - da) / 86400000) + 1;
}

// =====================================================================
// Steam presence & recent sessions (real-time via desktop sync)
// =====================================================================
export async function nowPlaying(env, steamid) {
  const now = nowSec();
  // Presence + open session in parallel (one D1 round trip instead of two sequential lookups).
  const [pres, act] = await Promise.all([
    env.DB.prepare('SELECT appid, game_name, started_at, updated_at, active FROM presence WHERE steamid = ?').bind(steamid).first().catch(() => null),
    env.DB.prepare(
      'SELECT appid, game_name, started_at, updated_at FROM recent_sessions WHERE steamid = ? AND ended_at = 0 AND started_at >= ? ORDER BY started_at DESC LIMIT 1'
    ).bind(steamid, now - 18 * 3600).first().catch(() => null),
  ]);
  if (pres && Number(pres.active) === 1 && Number(pres.updated_at) >= now - 300 && Number(pres.appid) > 0) {
    return { appid: Number(pres.appid), name: String(pres.game_name || `App ${pres.appid}`), startedAt: Number(pres.started_at || now) };
  }
  if (act && Number(act.appid) > 0 && Number(act.updated_at || act.started_at) >= now - 420) {
    return { appid: Number(act.appid), name: String(act.game_name || `App ${act.appid}`), startedAt: Number(act.started_at || now) };
  }
  return null;
}

async function buildRecentSessions(env, steamid, lib, now) {
  const lmap = libMapOf(lib);
  // Recent sessions and now-playing are independent: run both D1 lookups at the same time.
  const [res, np] = await Promise.all([
    env.DB.prepare(
      'SELECT appid, started_at, ended_at, minutes, game_name FROM recent_sessions WHERE steamid = ? AND (ended_at = 0 OR minutes >= 5) ORDER BY started_at DESC LIMIT 12'
    ).bind(steamid).all().catch(() => ({ results: [] })),
    nowPlaying(env, steamid).catch(() => null),
  ]);
  const rows = res.results || [];
  const extraIds = rows.map((r) => Number(r.appid)).filter((id) => { const g = lmap.get(id); return id > 0 && (!g || !g.coverImage); });
  if (np && !(lmap.get(np.appid) && lmap.get(np.appid).coverImage)) extraIds.push(np.appid);
  const extraArt = extraIds.length ? await resolveArt(env, [...new Set(extraIds)]).catch(() => new Map()) : new Map();
  const out = [];
  for (const r of rows) {
    const appid = Number(r.appid);
    if (!appid) continue;
    const g = lmap.get(appid);
    const art = (g && g.coverImage) ? g : (extraArt.get(appid) || null);
    const active = Number(r.ended_at) === 0 && Number(r.started_at) >= now - 18 * 3600;
    if (!active && Number(r.minutes || 0) < 5) continue;
    const minutes = active
      ? Math.max(1, Math.round((now - Number(r.started_at)) / 60))
      : Number(r.minutes || Math.max(1, Math.round((Number(r.ended_at) - Number(r.started_at)) / 60)));
    out.push({
      id: `${appid}-${r.started_at}`, appid,
      name: g?.name || r.game_name || art?.name || `App ${appid}`,
      iconUrl: g?.iconUrl || art?.iconUrl || null,
      coverImage: art?.coverImage || art?.cover || null,
      cardImage: art?.cardImage || art?.card || null,
      headerImage: art?.headerImage || art?.header || null,
      heroImage: art?.heroImage || art?.hero || null,
      playtimeHours: g && g.playtimeMinutes != null ? round1(Number(g.playtimeMinutes) / 60) : null,
      startedAt: Number(r.started_at), endedAt: active ? null : Number(r.ended_at), minutes, active,
    });
  }
  if (np) {
    // Make sure the game the desktop reports as running is present and marked active.
    const existing = out.find((s) => s.active && Number(s.appid) === np.appid);
    if (!existing) {
      for (const s of out) s.active = false;
      const g = lmap.get(np.appid);
      const art = (g && g.coverImage) ? g : (extraArt.get(np.appid) || await resolveArt(env, [np.appid]).then((m) => m.get(np.appid)).catch(() => null) || fallbackArt(np.appid, np.name));
      out.unshift({
        id: `live-${np.appid}`, appid: np.appid,
        name: g?.name || np.name || art?.name || `App ${np.appid}`,
        iconUrl: g?.iconUrl || null,
        coverImage: art?.coverImage || art?.cover || null,
        cardImage: art?.cardImage || art?.card || null,
        headerImage: art?.headerImage || art?.header || null,
        heroImage: art?.heroImage || art?.hero || null,
        playtimeHours: g && g.playtimeMinutes != null ? round1(Number(g.playtimeMinutes) / 60) : null,
        startedAt: np.startedAt || now, endedAt: null,
        minutes: Math.max(1, Math.round((now - (np.startedAt || now)) / 60)), active: true,
      });
    }
  }
  return out.slice(0, 8);
}

/** Cloud /social/live (friends' sessions + challenge unread) cached briefly: Home and the Shell poll it often. */
async function socialLiveCached(env, request, steamid, ttlSec = 12) {
  const key = `slive:v1:${steamid}`;
  const memTtl = Math.min(ttlSec, 6);
  const hit = await hotRead(env, key, memTtl);
  if (hit && hit.at && Date.now() - Number(hit.at) < ttlSec * 1000) return hit.data;
  const r = await cloudJson(env, request, '/social/live', { timeoutMs: 8000 }).catch(() => null);
  const d = r && r.ok && r.data
    ? {
      friendsSessions: r.data.friendsSessions || { active: [], recent: [] },
      unread: r.data.unread || { incoming: 0, replies: 0, total: 0 },
    }
    : (hit?.data || null);
  if (d) await hotWrite(env, key, { at: Date.now(), data: d }, ttlSec, memTtl, false);
  return d;
}

/** Drops the cached cloud live snapshot (after marking challenges seen, etc.). */
export async function invalidateSocialLive(steamid) {
  await hotInvalidate(`slive:v1:${steamid}`);
}

async function getLiveCloud(env, request, steamid, lib) {
  const live = await socialLiveCached(env, request, steamid, 12).catch(() => null);
  const unread = live?.unread || { incoming: 0, replies: 0, total: 0 };
  const fs = live?.friendsSessions || { active: [], recent: [] };
  const activeRows = Array.isArray(fs.active) ? fs.active : [];
  // Home shows at most 5 recent friend sessions: send a few instead of the whole list (saves ~30 KB per payload).
  const recentRows = (Array.isArray(fs.recent) ? fs.recent : []).filter((s) => Number(s?.minutes || 0) >= 5).slice(0, 6);
  const lmap = libMapOf(lib);
  const appids = [...new Set([...activeRows, ...recentRows].map((s) => Number(s.appid)).filter((id) => id > 0))];
  const artMap = appids.length ? await resolveArt(env, appids).catch(() => new Map()) : new Map();
  const enrich = (s, active) => {
    const appid = Number(s.appid);
    const g = lmap.get(appid) || null;
    const art = g || artMap.get(appid) || fallbackArt(appid, s.gameName || '');
    return {
      ...s,
      appid,
      name: (g?.name) || art?.name || s.gameName || `App ${appid}`,
      iconUrl: g?.iconUrl || null,
      coverImage: art?.coverImage || art?.cover || null,
      cardImage: art?.cardImage || art?.card || null,
      headerImage: art?.headerImage || art?.header || null,
      heroImage: art?.heroImage || art?.hero || null,
      inLibrary: !!g,
      active,
    };
  };
  return {
    friendSessions: { linked: true, demo: false, active: activeRows.map((s) => enrich(s, true)), recent: recentRows.map((s) => enrich(s, false)) },
    unread: { incoming: Number(unread.incoming || 0), replies: Number(unread.replies || 0), total: Number(unread.total || 0) },
  };
}

// =====================================================================
// Achievements summary helpers
// =====================================================================
function buildAchByYear(summary, lib, tz) {
  const lmap = libMapOf(lib);
  const counts = new Map();
  const plats = new Map();
  for (const [appidStr, a] of Object.entries(summary?.apps || {})) {
    for (const pair of a.unlocked || []) {
      const y = tzYear(pair[1], tz);
      if (y > 0) counts.set(y, (counts.get(y) || 0) + 1);
    }
    if (a.total > 0 && a.earned === a.total && a.lastUnlock) {
      const y = tzYear(a.lastUnlock, tz);
      const g = lmap.get(Number(appidStr));
      const list = plats.get(y) || [];
      list.push({
        appid: Number(appidStr), name: g?.name || `App ${appidStr}`, iconUrl: g?.iconUrl || null,
        coverImage: g?.coverImage || null, headerImage: g?.headerImage || null, total: a.total, unlockTime: a.lastUnlock,
      });
      plats.set(y, list);
    }
  }
  const years = new Set([...counts.keys(), ...plats.keys()]);
  return [...years].sort((a, b) => a - b).map((y) => ({
    year: y, count: counts.get(y) || 0, platinums: (plats.get(y) || []).length, platinumGames: plats.get(y) || [],
  }));
}

async function nextAchievementFor(env, steamid, appid) {
  const [cat, player] = await Promise.all([getAchievementCatalog(env, appid), getPlayerAchievements(env, steamid, appid)]);
  if (!cat) return null;
  const done = new Set((player.achievements || []).filter((a) => a.achieved).map((a) => a.apiname));
  const locked = cat.achievements.filter((a) => !a.archived && !done.has(a.apiname));
  if (!locked.length) return null;
  locked.sort((a, b) => (b.globalPercent ?? -1) - (a.globalPercent ?? -1));
  const a = locked[0];
  return { apiname: a.apiname, name: a.name, description: a.hidden ? '' : a.description, globalPercent: a.globalPercent ?? null, hidden: !!a.hidden };
}

async function buildNearComplete(env, steamid, lib, summary, limit) {
  const lmap = libMapOf(lib);
  const items = [];
  for (const [appidStr, a] of Object.entries(summary?.apps || {})) {
    if (!(a.earned > 0 && a.earned < a.total)) continue;
    const g = lmap.get(Number(appidStr));
    if (!g) continue;
    items.push({
      appid: Number(appidStr), name: g.name, iconUrl: g.iconUrl, coverImage: g.coverImage,
      cardImage: g.cardImage, headerImage: g.headerImage, heroImage: g.heroImage, genres: [],
      earned: a.earned, total: a.total, pct: a.pct, remaining: a.total - a.earned,
    });
  }
  items.sort((a, b) => b.pct - a.pct);
  const top = items.slice(0, limit);
  // Snapshot rows already carry the desktop-computed next achievement (localized); only the legacy
  // Steam-computed summary needs an extra catalog lookup.
  for (const it of top) {
    const a = summary?.apps?.[it.appid];
    if (a && Object.prototype.hasOwnProperty.call(a, 'nextAchievement')) it.nextAchievement = a.nextAchievement || null;
    else it.nextAchievement = await nextAchievementFor(env, steamid, it.appid).catch(() => null);
  }
  return top;
}

async function buildAchYearDetail(env, steamid, lib, summary, year, tz) {
  const lmap = libMapOf(lib);
  const map = new Map();
  for (const [appidStr, a] of Object.entries(summary?.apps || {})) {
    const appid = Number(appidStr);
    const mine = (a.unlocked || []).filter((pair) => Number(pair[1]) > 0 && tzYear(pair[1], tz) === year);
    if (!mine.length) continue;
    const g = lmap.get(appid);
    const item = {
      appid, name: g?.name || `App ${appid}`, iconUrl: g?.iconUrl || null, coverImage: g?.coverImage || null,
      cardImage: g?.cardImage || null, headerImage: g?.headerImage || null, minutes: 0, unlocked: 0, achievements: [],
    };
    if (Array.isArray(a.unlockItems) && a.unlockItems.length) {
      // Desktop snapshot: items already carry localized names, descriptions, icons and percentages.
      const mineItems = a.unlockItems
        .filter((u) => Number(u?.unlockTime || 0) > 0 && tzYear(u.unlockTime, tz) === year)
        .sort((x, y) => Number(y.unlockTime) - Number(x.unlockTime));
      for (const u of mineItems) {
        item.unlocked++;
        item.achievements.push({
          apiname: String(u.apiname || ''), name: String(u.name || u.apiname || ''),
          description: u.hidden ? '' : String(u.description || ''),
          iconUrl: u.iconUrl || null, iconGrayUrl: u.iconGrayUrl || null,
          globalPercent: u.globalPercent ?? null, hidden: !!u.hidden, unlockTime: Number(u.unlockTime || 0),
        });
      }
    } else {
      const cat = await getAchievementCatalog(env, appid).catch(() => null);
      const byName = new Map((cat?.achievements || []).map((x) => [x.apiname, x]));
      for (const [apiname, t] of mine) {
        const c = byName.get(apiname);
        item.unlocked++;
        item.achievements.push({
          apiname, name: c?.name || apiname, description: c?.hidden ? '' : (c?.description || ''),
          iconUrl: c?.icon || null, iconGrayUrl: c?.iconGray || null, globalPercent: c?.globalPercent ?? null,
          hidden: !!c?.hidden, unlockTime: Number(t),
        });
      }
      item.achievements.sort((x, y) => y.unlockTime - x.unlockTime);
    }
    map.set(appid, item);
  }
  try {
    const evRes = await env.DB.prepare(
      "SELECT appid, SUM(minutes_delta) AS mins FROM play_events WHERE steamid = ? AND substr(date, 1, 4) = ? AND minutes_delta > 0 GROUP BY appid"
    ).bind(steamid, String(year)).all();
    for (const r of evRes.results || []) {
      const appid = Number(r.appid);
      const g = lmap.get(appid);
      if (!g) continue;
      let it = map.get(appid);
      if (!it) {
        it = { appid, name: g.name, iconUrl: g.iconUrl, coverImage: g.coverImage, cardImage: g.cardImage, headerImage: g.headerImage, minutes: 0, unlocked: 0, achievements: [] };
        map.set(appid, it);
      }
      it.minutes = Number(r.mins || 0);
    }
  } catch { /* ignore */ }
  const games = [...map.values()].sort((a, b) => b.unlocked - a.unlocked || b.minutes - a.minutes || a.name.localeCompare(b.name));
  const totalUnlocked = games.reduce((sum, g) => sum + g.unlocked, 0);
  return { year, totalUnlocked, gameCount: games.length, games };
}

// =====================================================================
// Dashboard / live / achievements / games
// =====================================================================
function buildMonthlySeries(events, limit = 12) {
  const byMonth = new Map();
  for (const e of events) {
    if (Number(e.minutes_delta) <= 0) continue;
    const month = String(e.date || '').slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month)) continue;
    byMonth.set(month, (byMonth.get(month) || 0) + Number(e.minutes_delta));
  }
  let arr = [...byMonth.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([month, mins]) => {
    const m = Number(month.slice(5, 7));
    return { month, label: MONTHS[m - 1], fullLabel: `${FULL_MONTHS[m - 1]} ${month.slice(0, 4)}`, hours: round1(mins / 60) };
  });
  if (limit > 0 && arr.length > limit) arr = arr.slice(-limit);
  return arr;
}

function rangeStats(eligible) {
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

function buildHourRanges(events, lib, createdTs, tz) {
  const lmap = libMapOf(lib);
  const today = tzToday(tz);
  const createdDate = tzDate(createdTs || nowSec(), tz);
  const ev = new Map();
  for (const e of events) ev.set(String(e.date), (ev.get(String(e.date)) || 0) + Number(e.minutes_delta || 0));
  const minutesOn = (dateStr) => ev.get(dateStr) || 0;
  const sumRange = (start, end) => {
    let mins = 0;
    const n = daysBetweenInclusive(start, end);
    for (let k = 0; k < n; k++) mins += minutesOn(addDaysStr(start, k));
    return mins;
  };
  const topGamesInPeriod = (start, end) => {
    const by = new Map();
    for (const e of events) {
      const d = String(e.date || '');
      if (d < start || d > end || Number(e.minutes_delta) <= 0) continue;
      by.set(Number(e.appid), (by.get(Number(e.appid)) || 0) + Number(e.minutes_delta));
    }
    const rows = [...by.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
    const top = rows[0] ? rows[0][1] : 0;
    return rows.map(([appid, mins]) => {
      const g = lmap.get(appid);
      return {
        appid, name: g?.name || `App ${appid}`, iconUrl: g?.iconUrl || null, coverImage: g?.coverImage || null,
        headerImage: g?.headerImage || null, hours: round1(mins / 60), pct: top > 0 ? Math.round((mins / top) * 100) : 0,
      };
    });
  };
  const tp = dateParts(today);

  // Day: last 14 days
  const dayPoints = [];
  let daySum = 0;
  for (let i = 13; i >= 0; i--) {
    const ds = addDaysStr(today, -i);
    const mins = minutesOn(ds);
    daySum += mins;
    const p = dateParts(ds);
    dayPoints.push({ key: ds, label: shortDay(ds), fullLabel: `${FULL_MONTHS[p.m - 1]} ${p.d}`, hours: round1(mins / 60) });
  }
  const dayWindowStart = addDaysStr(today, -13);
  const dayEligible = dayPoints.filter((p) => p.key >= (createdDate > dayWindowStart ? createdDate : dayWindowStart));
  const day = {
    points: dayPoints, hasData: daySum > 0, stats: rangeStats(dayEligible),
    current: {
      label: `Today — ${FULL_MONTHS[tp.m - 1]} ${tp.d}`, hours: round1(minutesOn(today) / 60),
      daysRegistered: 1, daysTotal: 1, periodStart: today, periodEnd: today, partialFromStart: false,
      topGames: topGamesInPeriod(today, today),
    },
  };

  // Week: rolling last 7 days (plus the 11 previous rolling 7-day windows for best/average).
  const weekPoints = [];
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
  const weekEligible = weekPoints.filter((p, idx) => createdDate <= today && (idx === weekPoints.length - 1 || p.key >= createdDate));
  const week = {
    points: weekPoints, hasData: weekSum > 0, stats: rangeStats(weekEligible),
    current: {
      label: 'Last 7 days', hours: round1(thisWeekMins / 60), daysRegistered: wkDaysReg, daysTotal: 7,
      periodStart: weekStart, periodEnd: today, partialFromStart: createdDate > weekStart,
      topGames: topGamesInPeriod(weekStart, today),
    },
  };

  // Month: rolling last 30 days (plus the 11 previous rolling 30-day windows for best/average).
  const monthPoints = [];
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
  const monthEligible = monthPoints.filter((p, idx) => createdDate <= today && (idx === monthPoints.length - 1 || p.key >= createdDate));
  const month = {
    points: monthPoints, hasData: monthSum > 0, stats: rangeStats(monthEligible),
    current: {
      label: 'Last 30 days', hours: round1(thisMonthMins / 60), daysRegistered: mDaysReg, daysTotal: 30,
      periodStart: monthStart, periodEnd: today, partialFromStart: createdDate > monthStart,
      topGames: topGamesInPeriod(monthStart, today),
    },
  };

  // Year: rolling last 365 days (plus older rolling 365-day windows for best/average).
  const firstEventDate = [...ev.entries()].filter(([, m]) => Number(m) > 0).map(([d]) => d).sort()[0] || createdDate;
  const firstDate = firstEventDate < createdDate ? firstEventDate : createdDate;
  const spanDays = Math.max(1, daysBetweenInclusive(firstDate, today));
  const yearWindows = Math.max(1, Math.ceil(spanDays / 365));
  const yearPoints = [];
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
  const yearEligible = yearPoints.filter((p, idx) => createdDate <= today && (idx === yearPoints.length - 1 || p.key >= createdDate));
  const year = {
    points: yearPoints, hasData: yearSum > 0, stats: rangeStats(yearEligible),
    current: {
      label: 'Last 365 days', hours: round1(thisYearMins / 60), daysRegistered: yDaysReg, daysTotal: 365,
      periodStart: yearStart, periodEnd: today, partialFromStart: createdDate > yearStart,
      topGames: topGamesInPeriod(yearStart, today),
    },
  };
  return { day, week, month, year };
}

async function loadPlayEvents(env, steamid) {
  try {
    const res = await env.DB.prepare('SELECT appid, date, minutes_delta FROM play_events WHERE steamid = ? ORDER BY date ASC').bind(steamid).all();
    return res.results || [];
  } catch { return []; }
}

async function buildWeeklyTopGames(env, steamid, lib, summary, events) {
  const today = tzDate(nowSec(), 'UTC');
  const weekStart = weekStartStr(today);
  const by = new Map();
  for (const e of events) {
    if (String(e.date) < weekStart || String(e.date) > today || Number(e.minutes_delta) <= 0) continue;
    by.set(Number(e.appid), (by.get(Number(e.appid)) || 0) + Number(e.minutes_delta));
  }
  const lmap = libMapOf(lib);
  return [...by.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([appid, mins]) => {
    const g = lmap.get(appid) || fallbackArt(appid);
    return { appid, name: g.name || `App ${appid}`, minutes: mins, hours: round1(mins / 60), coverImage: g.coverImage || g.cover || null };
  });
}

async function handleDashboard(env, request, steamid) {
  // Home reloads the dashboard every 30 s (and on focus): a short shared cache keeps it cheap while
  // live sessions/friends keep updating through /api/live every 4 s.
  const dashKey = `dash:v2:${steamid}`;
  // Hot cache: isolate memory (20 s) -> colo Cache API (45 s) -> D1 (45 s). Repeat polls and
  // re-opens no longer rebuild the dashboard (or touch D1) on every request.
  const cachedDash = await hotRead(env, dashKey, 20);
  if (cachedDash && cachedDash.kpis) return json(cachedDash);
  const [profile, lib, prefs, createdRow] = await Promise.all([
    getProfileLoose(env, steamid),
    getLibrary(env, steamid),
    getPrefs(env, request, steamid),
    env.DB.prepare('SELECT created_at FROM users WHERE steamid = ?').bind(steamid).first().catch(() => null),
  ]);
  if (!lib) return apiError('No pudimos leer tu biblioteca de Steam. Revisa que tu perfil y los detalles de juego sean públicos.', 502, 'steam_library_unavailable');
  const tz = effectiveTz(prefs);
  const createdTs = Number(createdRow?.created_at || nowSec());
  const [summary, events, recentSessions, live, extraRow] = await Promise.all([
    getAchSummary(env, steamid, lib).catch(() => ({ apps: {} })),
    loadPlayEvents(env, steamid),
    buildRecentSessions(env, steamid, lib, nowSec()),
    getLiveCloud(env, request, steamid, lib),
    env.DB.prepare(
      "SELECT COALESCE(SUM(CASE WHEN external = 1 THEN COALESCE(hours, 0) WHEN external = 0 THEN COALESCE(hours_offset, 0) ELSE 0 END), 0) AS extra FROM collection_entries WHERE steamid = ? AND deleted = 0"
    ).bind(steamid).first().catch(() => null),
  ]);
  const lmap = libMapOf(lib);
  const totalMinutes = lib.games.reduce((sum, g) => sum + Number(g.playtimeMinutes || 0), 0);
  const extraHours = Math.max(0, Number(extraRow?.extra || 0));
  const extraMinutes = Math.round(extraHours * 60);
  const repertoireMinutes = totalMinutes + extraMinutes;
  const unlocked = Object.values(summary.apps || {}).reduce((sum, a) => sum + Number(a.earned || 0), 0);
  // Same KPI formulas as the desktop getKpis(): owned = not free and not family; value = current
  // store price of owned (non-family) games; cost/hour = value / total hours.
  const ownedGameCount = lib.games.filter((g) => !g.isFree && !g.isFamily).length;
  const freeGameCount = lib.games.filter((g) => g.isFree).length;
  const familyGameCount = lib.games.filter((g) => g.isFamily).length;
  const valueCents = lib.games.reduce((sum, g) => sum + ((!g.isFamily && g.priceCents && Number(g.priceCents) > 0) ? Number(g.priceCents) : 0), 0);
  const valueCurrency = String(lib.currency || 'USD');
  const kpis = {
    totalMinutes, totalHours: round1(totalMinutes / 60),
    repertoireMinutes, repertoireHours: round1(repertoireMinutes / 60), repertoireExtraHours: round1(extraMinutes / 60),
    gameCount: lib.games.length, ownedGameCount, freeGameCount, familyGameCount,
    achievementsUnlocked: unlocked, libraryValueCents: valueCents, libraryValueCurrency: valueCurrency,
    costPerHourCents: totalMinutes > 0 ? Math.round(valueCents / (totalMinutes / 60)) : 0,
  };
  const topGames = lib.games.slice(0, 5).map((g) => ({
    appid: g.appid, name: g.name, isFamily: !!g.isFamily, iconUrl: g.iconUrl, coverImage: g.coverImage, cardImage: g.cardImage,
    headerImage: g.headerImage, heroImage: g.heroImage, genres: g.genres || [], playtimeHours: g.playtimeHours,
    sharePct: totalMinutes > 0 ? Math.round((g.playtimeMinutes / totalMinutes) * 100) : 0,
    completion: completionFor(summary, g.appid), priceCents: g.priceCents ?? null, priceCurrency: g.priceCurrency || valueCurrency,
  }));
  // Same rule as desktop getLastPlayedGame(): the game with the newest rtime_last_played.
  // lib.games is ordered by playtime (DESC), so the first game with a timestamp is the most played
  // game, not the most recently played one.
  const lastRow = lib.games.reduce((best, g) => (Number(g.lastPlayed || 0) > Number(best?.lastPlayed || 0) ? g : best), null);
  const lastPlayed = lastRow ? {
    appid: lastRow.appid, name: lastRow.name, isFamily: !!lastRow.isFamily, iconUrl: lastRow.iconUrl, coverImage: lastRow.coverImage,
    cardImage: lastRow.cardImage, headerImage: lastRow.headerImage, heroImage: lastRow.heroImage, genres: lastRow.genres || [],
    playtimeHours: lastRow.playtimeHours, sharePct: totalMinutes > 0 ? Math.round((lastRow.playtimeMinutes / totalMinutes) * 100) : 0,
    lastPlayed: Number(lastRow.lastPlayed), completion: completionFor(summary, lastRow.appid), priceCurrency: lastRow.priceCurrency || valueCurrency,
  } : null;
  const user = serializeUser(profile, createdTs);
  const payload = {
    user, steamAgeYears: ageYears(profile.accountCreated),
    kpis, monthly: buildMonthlySeries(events, 12), ranges: buildHourRanges(events, lib, createdTs, tz),
    achievementsByYear: buildAchByYear(summary, lib, tz), topGames,
    nearComplete: await buildNearComplete(env, steamid, lib, summary, 5).catch(() => []),
    lastPlayed, recentSessions,
    friendSessions: live.friendSessions,
    year: tzYear(nowSec(), tz), trackedSince: createdTs, syncing: false,
  };
  await hotWrite(env, dashKey, payload, 45, 20);
  return json(payload);
}

async function handleLive(env, request, steamid) {
  const now = nowSec();
  // Home polls this every few seconds: a small memory/edge cache coalesces rapid polls and open tabs.
  const liveKey = `live:v2:${steamid}`;
  const cachedLive = await hotRead(env, liveKey, 3);
  if (cachedLive && cachedLive.now && now - Number(cachedLive.now) <= 4) return json(cachedLive);
  // Polled every few seconds: use the cached owned list (no full-library art pass) and only resolve
  // art for the handful of games that actually appear in the recent sessions / friend sessions.
  // Recent sessions and the cloud live snapshot (friends + unread) run in parallel.
  const ownedPromise = getOwned(env, steamid).catch(() => null);
  const livePromise = getLiveCloud(env, request, steamid, null);
  const owned = await ownedPromise;
  const lightLib = {
    games: (owned?.games || []).map((g) => ({
      appid: g.appid, name: g.name, playtimeMinutes: g.playtimeMinutes,
      playtime2WeeksMinutes: g.playtime2Weeks, playtimeHours: round1(g.playtimeMinutes / 60),
      lastPlayed: g.lastPlayed,
      iconUrl: g.iconHash ? `https://media.steampowered.com/steamcommunity/public/images/apps/${g.appid}/${g.iconHash}.jpg` : null,
    })),
  };
  const [recentSessions, live] = await Promise.all([
    buildRecentSessions(env, steamid, lightLib, now),
    livePromise,
  ]);
  const payload = {
    recentSessions,
    friendSessions: live.friendSessions,
    challengeSummary: { linked: true, unread: live.unread },
    now,
  };
  await hotWrite(env, liveKey, payload, 4, 3, false);
  return json(payload);
}

async function notificationsUnreadSummary(env, request, steamid) {
  const nKey = `nsum:v1:${steamid}`;
  let unread = await hotRead(env, nKey, 25);
  if (typeof unread !== 'number') {
    const r = await cloudJson(env, request, '/social/notifications?summary=1').catch(() => null);
    unread = r?.ok ? Math.max(0, Math.trunc(Number(r.data?.unread || 0))) : 0;
    if (r?.ok) await hotWrite(env, nKey, unread, 30, 25, false);
  }
  return Math.max(0, Math.trunc(Number(unread || 0)));
}

async function handleWebLive(env, request, steamid) {
  // One lightweight aggregate poll for web tabs: /api/live (sessions + friends + challenge unread) +
  // notification unread summary. Replaces three separate timers on the client without extra cloud calls
  // (both halves reuse the existing hot caches).
  const liveRes = await handleLive(env, request, steamid);
  const live = await liveRes.json().catch(() => null);
  if (!live) return liveRes;
  const unread = await notificationsUnreadSummary(env, request, steamid);
  return json({ ...live, notificationsSummary: { ok: true, linked: true, unread } });
}

async function handleAchievements(env, request, steamid) {
  const [lib, summary, prefs] = await Promise.all([getLibrary(env, steamid), getAchSummaryCached(env, steamid), getPrefs(env, request, steamid).catch(() => null)]);
  if (!lib) return apiError('No pudimos leer tu biblioteca de Steam.', 502, 'steam_library_unavailable');
  const lmap = libMapOf(lib);
  let unlocked = 0;
  let perfect = 0;
  let pctSum = 0;
  let pctCount = 0;
  const games = [];
  const perfectGames = [];
  for (const [appidStr, a] of Object.entries(summary.apps || {})) {
    const g = lmap.get(Number(appidStr));
    if (!g) continue;
    unlocked += Number(a.earned || 0);
    if (Number(g.playtimeMinutes || 0) >= 30) { pctSum += Number(a.pct || 0); pctCount++; }
    games.push({
      appid: g.appid, name: g.name, iconUrl: g.iconUrl, coverImage: g.coverImage, headerImage: g.headerImage,
      genres: g.genres || [], earned: a.earned, total: a.total, pct: a.pct,
    });
    if (a.total > 0 && a.earned === a.total) {
      perfect++;
      perfectGames.push({
        appid: g.appid, name: g.name, iconUrl: g.iconUrl, coverImage: g.coverImage, headerImage: g.headerImage,
        earned: a.earned, total: a.total, pct: 100, unlockTime: a.lastUnlock || null,
      });
    }
  }
  games.sort((a, b) => b.pct - a.pct || a.name.localeCompare(b.name));
  perfectGames.sort((a, b) => Number(b.unlockTime || 0) - Number(a.unlockTime || 0));
  const byYear = buildAchByYear(summary, lib, prefs ? effectiveTz(prefs) : 'UTC');
  return json({
    totals: {
      unlocked, perfectGames: perfect, gamesWithAchievements: games.length, averageGames: pctCount,
      averageCompletion: pctCount ? round1(pctSum / pctCount) : 0,
    },
    nearComplete: await buildNearComplete(env, steamid, lib, summary, 10).catch(() => []),
    perfectGames: perfectGames.slice(0, 12),
    games, byYear,
  });
}

async function handleAchievementsYear(env, request, steamid, year) {
  const y = Number(year);
  if (!Number.isInteger(y) || y < 1970 || y > 2100) return apiError('Invalid year', 400);
  const [lib, summary, prefs] = await Promise.all([getLibrary(env, steamid), getAchSummaryCached(env, steamid), getPrefs(env, request, steamid)]);
  if (!lib) return apiError('No pudimos leer tu biblioteca de Steam.', 502, 'steam_library_unavailable');
  const detail = await buildAchYearDetail(env, steamid, lib, summary, y, effectiveTz(prefs));
  return json({ ...detail, language: prefs.language });
}

async function handleGamesList(env, steamid) {
  const [lib, summary] = await Promise.all([getLibrary(env, steamid), getAchSummaryCached(env, steamid)]);
  if (!lib) return apiError('No pudimos leer tu biblioteca de Steam. Revisa que tu perfil y los detalles de juego sean públicos.', 502, 'steam_library_unavailable');
  const rows = await listCollectionRows(env, steamid).catch(() => []);
  const entryByAppid = new Map();
  for (const row of rows) {
    if (row.source === 'steam' && !row.external) entryByAppid.set(Number(row.source_id), mapCollectionRow(row));
  }
  const currency = String(lib.currency || 'USD');
  const games = lib.games.map((g) => ({
    appid: g.appid, name: g.name, iconUrl: g.iconUrl, coverImage: g.coverImage, headerImage: g.headerImage,
    isFree: !!g.isFree, isFamily: !!g.isFamily, genres: g.genres || [],
    playtimeHours: g.playtimeHours, playtime2WeeksMinutes: g.playtime2WeeksMinutes,
    lastPlayed: g.lastPlayed || null, completion: completionFor(summary, g.appid),
    priceCents: g.priceCents ?? null, priceCurrency: g.priceCurrency || currency,
    discountPercent: Number(g.discountPercent || 0), entry: entryByAppid.get(g.appid) || null,
  }));
  return json({
    games, total: games.length,
    meta: {
      total: games.length,
      ownedCount: games.filter((g) => !g.isFree && !g.isFamily).length,
      freeCount: games.filter((g) => g.isFree).length,
      familyCount: games.filter((g) => g.isFamily).length,
    },
    syncing: false,
  });
}

async function handleGamesReviewsSummary(env, steamid) {
  // Steam review summaries for the whole library, read from the StoreBrowse art cache.
  const lib = await getLibrary(env, steamid);
  if (!lib) return apiError('No pudimos leer tu biblioteca de Steam.', 502, 'steam_library_unavailable');
  const reviews = {};
  let found = 0;
  for (const g of lib.games) {
    if (g.reviewPct == null || !g.reviewCount) continue;
    const label = g.reviewLabel || '';
    const score = g.reviewScore || 0;
    reviews[String(g.appid)] = { score, label, pct: g.reviewPct, total: g.reviewCount };
    found++;
  }
  return json({ reviews, unavailable: false, total: lib.games.length, found });
}

// =====================================================================
// Social: reviews, likes, feed, profile, favorites, notifications, challenges
// =====================================================================
const EMPTY_REVIEWS = () => ({ linked: true, demo: false, items: [], summary: { count: 0, average: 0 }, myReview: null });

function summarizeReviewItems(items, mySteamId) {
  const sorted = [...items].sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
  const sum = sorted.reduce((a, r) => a + Number(r.rating || 0), 0);
  return {
    items: sorted,
    summary: { count: sorted.length, average: sorted.length ? round1(sum / sorted.length) : 0 },
    myReview: sorted.find((r) => r.steamid === mySteamId) || null,
  };
}

function decorateCloudReviews(cloudReviews, mySteamid) {
  return (Array.isArray(cloudReviews) ? cloudReviews : []).map((r) => {
    const gameKey = r.gameKey || r.game_key || null;
    const kind = (r.kind === 'gameKey' || gameKey) ? 'gameKey' : 'steam';
    const appid = r.appid != null ? Number(r.appid) : null;
    return {
      steamid: String(r.steamid), kind,
      key: kind === 'gameKey' ? `g:${gameKey}:${r.steamid}` : `s:${appid}:${r.steamid}`,
      appid, gameKey,
      rating: round1(r.rating), text: String(r.text || ''),
      name: r.authorName || 'Steam user', avatarUrl: r.avatarUrl || null,
      createdAt: Number(r.createdAt || 0), updatedAt: Number(r.updatedAt || r.updated_at || 0),
      isMe: String(r.steamid) === String(mySteamid),
      likeCount: Math.max(0, Math.trunc(Number(r.likeCount || 0))), likedByMe: r.likedByMe === true,
      platform: r.platform || '',
      gameName: r.gameName || '', gameCover: r.gameCover || null, gameHeader: r.gameHeader || null,
    };
  });
}

async function loadGameReviews(env, request, steamid, appid, general = false) {
  const qs = general ? `appid=${appid}&scope=general&limit=20` : `appid=${appid}`;
  const r = await cloudJson(env, request, `/social/reviews?${qs}`).catch(() => null);
  if (!r || !r.ok || !r.data) {
    return { linked: r?.status !== 401, demo: false, items: [], summary: { count: 0, average: 0 }, myReview: null, ...(general ? { scope: 'general', hasMore: false, nextBefore: null } : {}), error: r?.error || 'cloud_error' };
  }
  const items = decorateCloudReviews(r.data.reviews, steamid).map((it) => ({ ...it, gameName: it.gameName || '' }));
  const out = summarizeReviewItems(items, steamid);
  if (general) {
    out.scope = 'general';
    if (r.data.summary) out.summary = { count: Number(r.data.summary.count || 0), average: Number(r.data.summary.average || 0) };
    out.hasMore = !!r.data.hasMore;
    out.nextBefore = r.data.nextBefore ?? null;
  }
  return { linked: true, demo: false, ...out, items: out.items.map(({ platform, gameName, gameCover, gameHeader, ...rest }) => rest) };
}

async function loadCatalogReviews(env, request, steamid, gameKey, general = false) {
  const qs = `gameKey=${encodeURIComponent(gameKey)}${general ? '&scope=general&limit=20' : ''}`;
  const r = await cloudJson(env, request, `/social/reviews?${qs}`).catch(() => null);
  if (!r || !r.ok || !r.data) {
    return { linked: r?.status !== 401, demo: false, items: [], summary: { count: 0, average: 0 }, myReview: null, ...(general ? { scope: 'general', hasMore: false, nextBefore: null } : {}), error: r?.error || 'cloud_error' };
  }
  const rows = Array.isArray(r.data.reviews) ? r.data.reviews : [];
  const entry = await getCollectionEntry(env, steamid, gameKey.split(':')[0], gameKey.split(':')[1], true).catch(() => null);
  const items = rows.map((row) => {
    const isGameKey = true;
    const src = gameKey.split(':')[0]; const id = gameKey.split(':')[1];
    const author = { steamid: String(row.steamid), name: row.authorName || 'Steam user', avatarUrl: row.avatarUrl || null, isMe: String(row.steamid) === String(steamid) };
    let platform = String(row.platform || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!platform && author.isMe && entry?.platform) platform = String(entry.platform).slice(0, 60);
    return {
      steamid: author.steamid, rating: round1(row.rating), text: String(row.text || ''), author,
      createdAt: Number(row.createdAt || 0), updatedAt: Number(row.updatedAt || row.updated_at || 0),
      likeCount: Math.max(0, Math.trunc(Number(row.likeCount || 0))), likedByMe: row.likedByMe === true,
      key: `g:${gameKey}:${author.steamid}`, kind: 'gameKey', appid: null, gameKey,
      gameName: String(row.gameName || entry?.name || `Juego ${gameKey}`),
      gameHeader: row.gameHeader || entry?.headerImage || null, gameCover: row.gameCover || entry?.coverImage || null,
      platform: platform || '', gameHref: `/juegos/ext/${src}/${id}`,
      name: author.name, avatarUrl: author.avatarUrl, isMe: author.isMe,
    };
  });
  const out = summarizeReviewItems(items, steamid);
  if (general) {
    out.scope = 'general';
    if (r.data.summary) out.summary = { count: Number(r.data.summary.count || 0), average: Number(r.data.summary.average || 0) };
    out.hasMore = !!r.data.hasMore;
    out.nextBefore = r.data.nextBefore ?? null;
  }
  return { linked: true, demo: false, ...out };
}

/** Enriches social reviews (profile + feed) with game names/art and author objects, like apps/api profile.ts. */
async function enrichProfileReviews(env, request, steamid, reviews, lib) {
  const list = Array.isArray(reviews) ? reviews : [];
  if (!list.length) return [];
  const ownedSet = new Set((lib?.games || []).map((g) => Number(g.appid)));
  const steamIds = [...new Set(list.filter((r) => !(r.kind === 'gameKey' || r.gameKey)).map((r) => Number(r.appid)).filter((n) => n > 0))];
  const artMap = steamIds.length ? await resolveArt(env, steamIds).catch(() => new Map()) : new Map();
  const extGameKeys = [...new Set(list.filter((r) => r.kind === 'gameKey' || r.gameKey).map((r) => String(r.gameKey || '')))];
  const entries = extGameKeys.length ? await listCollectionEntries(env, steamid).catch(() => []) : [];
  return list.map((r) => {
    const isGameKey = r.kind === 'gameKey' || !!r.gameKey;
    const author = { steamid: String(r.steamid), name: r.authorName || 'Steam user', avatarUrl: r.avatarUrl || null, isMe: String(r.steamid) === String(steamid) };
    const common = {
      steamid: author.steamid, rating: round1(r.rating), text: String(r.text || ''), author,
      createdAt: Number(r.createdAt || 0), updatedAt: Number(r.updatedAt || r.updated_at || 0),
      likeCount: Math.max(0, Math.trunc(Number(r.likeCount || 0))), likedByMe: r.likedByMe === true,
    };
    if (isGameKey) {
      const gameKey = String(r.gameKey || r.game_key || '');
      const [src, id] = gameKey.split(':');
      const entry = entries.find((e) => e.external && e.source === src && e.sourceId === id) || null;
      let platform = String(r.platform || '').replace(/\s+/g, ' ').trim().slice(0, 60);
      if (!platform && author.isMe && entry?.platform) platform = String(entry.platform).slice(0, 60);
      return {
        ...common, key: `g:${gameKey}:${author.steamid}`, kind: 'gameKey', appid: null, gameKey,
        gameName: String(r.gameName || entry?.name || `Juego ${gameKey}`),
        gameHeader: r.gameHeader || entry?.headerImage || null, gameCover: r.gameCover || entry?.coverImage || null,
        platform: platform || '',
        gameHref: (src === 'igdb' || src === 'steam') && /^\d+$/.test(id || '') ? `/juegos/ext/${src}/${id}` : null,
      };
    }
    const appid = Number(r.appid);
    const art = artMap.get(appid);
    const owned = ownedSet.has(appid);
    return {
      ...common, key: `s:${appid}:${author.steamid}`, kind: 'steam', appid, gameKey: null,
      gameName: (art?.name && !art.fallback) ? art.name : `App ${appid}`,
      gameHeader: art?.header || `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/header.jpg`,
      gameCover: art?.cover || `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_600x900.jpg`,
      gameHref: owned ? `/juegos/${appid}` : `/juegos/ext/steam/${appid}`,
    };
  });
}

async function friendCommon(env, steamid, friendId, lib) {
  // The viewer's library must be known before computing common games; without it we return an
  // empty result WITHOUT caching (a previous version cached this empty result for 6 h, making
  // every friend show "Sin juegos en común").
  const key = `fcommon:v3:${steamid}:${friendId}`;
  if (!lib || !Array.isArray(lib.games) || !lib.games.length) return { private: true, count: null, hours: null, friendHours: null, games: [] };
  const hit = await cacheRead(env, key);
  if (hit && hit.games) return hit;
  const fOwned = await getOwned(env, friendId).catch(() => null);
  if (!fOwned || !fOwned.games.length) {
    const val = { private: true, count: null, hours: null, friendHours: null, games: [] };
    await cacheWrite(env, key, val, 900);
    return val;
  }
  // Total Steam hours of the friend's own library (shown as their repertoire on the profile).
  const friendMinutes = fOwned.games.reduce((s, g) => s + Math.max(0, Number(g.playtimeMinutes || 0)), 0);
  const fmap = new Map(fOwned.games.map((g) => [Number(g.appid), g]));
  const lmap = libMapOf(lib);
  const common = [];
  let minutesOverlap = 0;
  for (const [appid, m] of lmap) {
    const f = fmap.get(appid);
    if (!f) continue;
    const overlap = Math.min(Number(m.playtimeMinutes || 0), Number(f.playtimeMinutes || 0));
    minutesOverlap += overlap;
    common.push({
      appid, name: m.name || f.name || `App ${appid}`,
      coverImage: m.coverImage || `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_600x900.jpg`,
      headerImage: m.headerImage || `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/header.jpg`,
      yourHours: round1(Number(m.playtimeMinutes || 0) / 60), friendHours: round1(Number(f.playtimeMinutes || 0) / 60),
      overlap, total: Number(m.playtimeMinutes || 0) + Number(f.playtimeMinutes || 0),
    });
  }
  common.sort((a, b) => b.overlap - a.overlap || b.total - a.total || a.name.localeCompare(b.name));
  const val = {
    private: false, count: common.length, hours: round1(minutesOverlap / 60), friendHours: round1(friendMinutes / 60),
    games: common.slice(0, 3).map(({ overlap, total, ...g }) => g),
  };
  await cacheWrite(env, key, val, 6 * 3600);
  return val;
}

// ---------- Profile about: editable bio + social links ("Label: URL", max 6) ----------
const PROFILE_ABOUT_BIO_MAX = 300;
const PROFILE_ABOUT_LINKS_MAX = 6;
function cleanProfileBio(v) {
  return String(v ?? '').replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, PROFILE_ABOUT_BIO_MAX);
}
function normalizeProfileLinkUrl(raw) {
  let s = String(raw ?? '').trim();
  if (!s || s.length > 300) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = `https://${s}`;
  if (!/^https?:\/\//i.test(s)) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (u.username || u.password) return null;
    if (!u.hostname || (!u.hostname.includes('.') && u.hostname !== 'localhost')) return null;
    const href = u.toString();
    return href.length <= 300 ? href : null;
  } catch { return null; }
}
function normalizeAboutInput(raw) {
  const bio = cleanProfileBio(raw?.bio);
  const list = raw?.links === undefined ? [] : raw.links;
  if (!Array.isArray(list)) return { error: 'Invalid links' };
  if (list.length > PROFILE_ABOUT_LINKS_MAX) return { error: 'Too many links' };
  const links = [];
  const seen = new Set();
  for (const item of list) {
    if (!item || typeof item !== 'object') return { error: 'Invalid link' };
    const rawLabel = String(item.label ?? '').trim();
    const rawUrl = String(item.url ?? '').trim();
    if (!rawLabel && !rawUrl) continue;
    const label = String(item.label ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 24);
    const url = normalizeProfileLinkUrl(item.url);
    if (!label || !url) return { error: 'Invalid link' };
    const key = `${label.toLowerCase()}|${url}`;
    if (seen.has(key)) continue;
    seen.add(key);
    links.push({ label, url });
  }
  return { about: { bio, links } };
}
function parseAboutRow(row) {
  if (!row) return { bio: '', links: [], updatedAt: 0 };
  let links = [];
  try {
    const arr = JSON.parse(String(row.links || '[]'));
    if (Array.isArray(arr)) { const norm = normalizeAboutInput({ bio: row.bio || '', links: arr }); if (norm.about) links = norm.about.links; }
  } catch { links = []; }
  return { bio: cleanProfileBio(row.bio || ''), links, updatedAt: Number(row.updated_at || 0) };
}
function normalizeCloudAbout(raw) {
  const norm = normalizeAboutInput(raw && typeof raw === 'object' ? raw : {});
  const a = norm.about || { bio: '', links: [] };
  return { bio: a.bio, links: a.links, updatedAt: Number(raw?.updatedAt || 0) };
}
function normalizeProfileAbout(cloudAbout, localRow) {
  if (cloudAbout && typeof cloudAbout === 'object' && (typeof cloudAbout.bio === 'string' || Array.isArray(cloudAbout.links))) {
    return normalizeCloudAbout(cloudAbout);
  }
  return parseAboutRow(localRow);
}
async function readLocalProfileAbout(env, steamid) {
  try { return await env.DB.prepare('SELECT bio, links, updated_at FROM profile_about WHERE steamid = ?').bind(steamid).first(); } catch { return null; }
}
async function writeLocalProfileAbout(env, steamid, about) {
  const now = nowSec();
  try {
    await env.DB.prepare(
      `INSERT INTO profile_about (steamid, bio, links, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(steamid) DO UPDATE SET bio = excluded.bio, links = excluded.links, updated_at = excluded.updated_at`
    ).bind(steamid, about.bio, JSON.stringify(about.links), now).run();
  } catch { /* mirror is best effort */ }
  return { bio: about.bio, links: about.links, updatedAt: now };
}
async function handleProfileAboutSave(env, request, steamid) {
  const parsed = await readJsonLimited(request, 8192);
  if (parsed.error) return parsed.error;
  const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
  const norm = normalizeAboutInput(body);
  if (norm.error) return apiError(norm.error, 400, 'invalid_input');
  const r = await cloudJson(env, request, '/social/profile/about', {
    method: 'PUT', body: { bio: norm.about.bio, links: norm.about.links }, timeoutMs: 10000,
  }).catch(() => null);
  if (r?.status === 400) return apiError(String(r.data?.error || 'Invalid profile about'), 400, 'invalid_input');
  const about = r?.ok && r.data?.about ? normalizeCloudAbout(r.data.about) : { bio: norm.about.bio, links: norm.about.links, updatedAt: nowSec() };
  // Mirror in the web D1 table so the profile also works locally when Cloud is briefly unavailable.
  const saved = await writeLocalProfileAbout(env, steamid, about);
  return json({ ok: true, about: saved, ...(r?.ok ? {} : { cloudSynced: false }) });
}

async function handleOwnProfile(env, request, steamid, url) {
  const limit = cleanInt(url.searchParams.get('limit') || 20, 1, 50, 20);
  const before = cleanInt(url.searchParams.get('before') || 9999999999, 1, 9999999999, 9999999999);
  const [profile, lib, cloudRes, favState, goals, extraRow] = await Promise.all([
    getProfileLoose(env, steamid),
    getLibrary(env, steamid).catch(() => null),
    cloudJson(env, request, `/social/profile/${steamid}?limit=${limit}&before=${before}`).catch(() => null),
    loadFavorites(env, steamid).catch(() => ({ items: [], favoriteKey: null, updatedAt: 0 })),
    listGoals(env, steamid, tzToday('UTC')).catch(() => []),
    env.DB.prepare(
      `SELECT COALESCE(SUM(CASE WHEN external = 1 THEN COALESCE(hours, 0) WHEN external = 0 THEN COALESCE(hours_offset, 0) ELSE 0 END), 0) AS extra,
              COALESCE(SUM(CASE WHEN external = 1 THEN 1 ELSE 0 END), 0) AS external_games
       FROM collection_entries WHERE steamid = ? AND deleted = 0`
    ).bind(steamid).first().catch(() => null),
  ]);
  const summary = await getAchSummary(env, steamid, lib || { games: [] }).catch(() => ({ apps: {} }));
  const cloud = cloudRes?.ok && cloudRes.data ? cloudRes.data : null;
  const reviews = await enrichProfileReviews(env, request, steamid, cloud?.reviews || [], lib);
  const activeGoal = goals.find((g) => g.status === 'active' || g.status === 'upcoming') || goals[0] || null;
  const totalMinutes = (lib?.games || []).reduce((s, g) => s + Number(g.playtimeMinutes || 0), 0);
  const libraryGames = lib?.games.length || 0;
  const externalGames = Math.max(0, Number(extraRow?.external_games || 0));
  // Repertoire = Steam hours + extra hours from the personal collection (same total as Home); for
  // games, repertoire = Steam library games + external collection games (same total as My games).
  const extraHours = Math.max(0, Number(extraRow?.extra || 0));
  const repertoireMinutes = totalMinutes + Math.round(extraHours * 60);
  const repertoireGames = libraryGames + externalGames;
  const unlocked = Object.values(summary.apps || {}).reduce((s, a) => s + Number(a.earned || 0), 0);
  const favorites = cloud?.favorites && Array.isArray(cloud.favorites.items) ? cloud.favorites : favState;
  const paging = !!url.searchParams.get('before');
  const [steamBg, friendsData] = await Promise.all([
    getSteamBgInfo(env, steamid, { force: !paging }).catch(() => ({ url: null, video: null })),
    getFriends(env, steamid).catch(() => ({ friends: [] })),
  ]);
  let savedCover = cloud?.cover || null;
  const urlPath = (u) => { try { return new URL(String(u)).pathname; } catch { return String(u || ''); } };
  const savedPath = savedCover?.url ? urlPath(savedCover.url) : '';
  const freshPath = steamBg.url ? urlPath(steamBg.url) : '';
  // A different Steam background resets the framing (the old zoom/pan was for another image; keeping
  // it can push the new image out of view). Same image on another Steam CDN host keeps the framing.
  const backgroundChanged = !!(savedCover?.url && steamBg.url && savedPath !== freshPath);
  const hostChanged = !!(savedCover?.url && steamBg.url && savedPath === freshPath && String(savedCover.url) !== steamBg.url);
  if (backgroundChanged) {
    const zoom = 1; const x = 0; const y = 0;
    try {
      const upd = await cloudJson(env, request, '/social/profile/cover', { method: 'PUT', body: { coverUrl: steamBg.url, zoom, x, y } });
      if (upd.ok && upd.data?.cover) savedCover = { ...savedCover, ...upd.data.cover };
      else {
        await env.DB.prepare(
          `INSERT INTO profile_covers (steamid, cover_url, zoom, offset_x, offset_y, updated_at) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(steamid) DO UPDATE SET cover_url = excluded.cover_url, zoom = excluded.zoom, offset_x = excluded.offset_x, offset_y = excluded.offset_y, updated_at = excluded.updated_at`
        ).bind(steamid, steamBg.url, zoom, x, y, nowSec()).run().catch(() => {});
        savedCover = { ...savedCover, url: steamBg.url, zoom, x, y };
      }
    } catch { /* the fresh background still shows below */ }
  } else if (hostChanged) {
    // Same picture on another Steam CDN host: keep framing, just refresh the stored URL quietly.
    try { await env.DB.prepare('UPDATE profile_covers SET cover_url = ? WHERE steamid = ?').bind(steamBg.url, steamid).run(); } catch { /* ignore */ }
    savedCover = { ...savedCover, url: steamBg.url };
  }
  const cover = effectiveCover(savedCover, steamBg.url, steamBg.video);
  const about = normalizeProfileAbout(cloud?.about, await readLocalProfileAbout(env, steamid));
  return json({
    ok: true,
    linked: true,
    cloudError: cloud ? null : (cloudRes?.status === 401 ? null : (cloudRes?.error === 'cloud_unavailable' ? 'No se pudo conectar con Güire Cloud.' : null)),
    profile: {
      steamid, personaName: String(cloud?.profile?.personaName || profile.personaName || 'Steam user'),
      avatarUrl: cloud?.profile?.avatarUrl || profile.avatarUrl || null,
      steamAgeYears: ageYears(profile.accountCreated),
      friendsCount: (friendsData.friends || []).length,
      steamUrl: `https://steamcommunity.com/profiles/${steamid}`,
    },
    cover,
    about,
    favorites,
    reviews,
    reviewStats: cloud?.stats || { count: 0, average: 0 },
    hasMore: !!cloud?.hasMore,
    nextBefore: cloud?.nextBefore ?? null,
    library: {
      games: libraryGames, minutes: totalMinutes, hours: round1(totalMinutes / 60),
      repertoireMinutes, repertoireHours: round1(repertoireMinutes / 60), repertoireExtraHours: round1(extraHours),
      repertoireGames, repertoireExternalGames: externalGames,
      achievements: unlocked,
      activeGoal: activeGoal ? { title: activeGoal.title, targetCount: activeGoal.targetCount } : null,
      topGames: (lib?.games || []).slice(0, 3).map((g) => ({
        appid: g.appid, name: g.name, coverImage: g.coverImage, headerImage: g.headerImage, hours: g.playtimeHours,
      })),
    },
  });
}

async function handleFriendProfile(env, request, steamid, friendId, url) {
  if (!validSteamId(friendId)) return apiError('Friend not found', 404, 'friend_not_found');
  const friends = await getFriends(env, steamid);
  const friend = (friends.friends || []).find((f) => f.steamid === friendId);
  if (!friend) return apiError('Friend not found', 404, 'friend_not_found');
  const limit = cleanInt(url.searchParams.get('limit') || 20, 1, 50, 20);
  const before = cleanInt(url.searchParams.get('before') || 9999999999, 1, 9999999999, 9999999999);
  const [lib, cloudRes, steamBg] = await Promise.all([
    getLibrary(env, steamid).catch(() => null),
    cloudJson(env, request, `/social/profile/${friendId}?limit=${limit}&before=${before}`).catch(() => null),
    getSteamBgInfo(env, friendId, { force: !url.searchParams.get('before') }).catch(() => ({ url: null, video: null })),
  ]);
  if (cloudRes && (cloudRes.status === 403 || cloudRes.status === 401)) {
    return apiError(cloudRes.status === 403 ? 'Esta persona no está en tu lista de amigos de Steam.' : 'No tienes permiso para ver este perfil.', cloudRes.status);
  }
  const commonData = lib
    ? await friendCommon(env, steamid, friendId, lib).catch(() => ({ private: true, count: null, hours: null, games: [] }))
    : { private: true, count: null, hours: null, games: [] };
  const cloud = cloudRes?.ok && cloudRes.data ? cloudRes.data : null;
  const reviews = await enrichProfileReviews(env, request, steamid, cloud?.reviews || [], lib);
  const cover = effectiveCover(cloud?.cover || null, steamBg?.url || null, steamBg?.video || null);
  const about = normalizeProfileAbout(cloud?.about, await readLocalProfileAbout(env, friendId));
  return json({
    ok: true, linked: true, cloudError: cloud ? null : (cloudRes?.data?.error || null),
    profile: {
      steamid: friendId, personaName: String(cloud?.profile?.personaName || friend.personaName || 'Steam user'),
      avatarUrl: cloud?.profile?.avatarUrl || friend.avatarUrl || null,
      friendSince: friend.friendSince ? Number(friend.friendSince) : null,
      years: ageYears(friend.friendSince),
      steamUrl: `https://steamcommunity.com/profiles/${friendId}`,
    },
    cover,
    about,
    favorites: cloud?.favorites && Array.isArray(cloud.favorites.items) ? cloud.favorites : { items: [], favoriteKey: null, updatedAt: 0 },
    reviews,
    reviewStats: cloud?.stats || { count: 0, average: 0 },
    hasMore: !!cloud?.hasMore,
    nextBefore: cloud?.nextBefore ?? null,
    common: commonData.private
      ? { private: true, count: null, hours: null, friendHours: null, games: [] }
      : { private: false, count: commonData.count, hours: commonData.hours, friendHours: commonData.friendHours ?? null, games: commonData.games },
  });
}

function notificationHref(n, ownedSet, entries, artMap) {
  const type = String(n?.type || '');
  if (type.startsWith('challenge_')) return { href: '/retos', gameName: String(n?.gameName || '') };
  const targetType = String(n?.reviewTargetType || '');
  const targetId = String(n?.reviewTargetId || '');
  if (targetType === 'steam') {
    const appid = Math.trunc(Number(targetId));
    if (Number.isInteger(appid) && appid > 0 && appid < 900000000) {
      const col = entries.find((e) => e.external && (Number(e.steamAppid) === appid || (e.source === 'steam' && e.sourceId === String(appid))));
      if (col) return { href: `/juegos/ext/${col.source}/${col.sourceId}`, gameName: col.name };
      const artName = artMap?.get(appid)?.name || '';
      if (ownedSet.has(appid)) return { href: `/juegos/${appid}`, gameName: artName || String(n?.gameName || `App ${appid}`) };
      return { href: '/resenas', gameName: artName || String(n?.gameName || `App ${appid}`) };
    }
  }
  if (targetType === 'gameKey') {
    const m = /^(igdb|steam):(\d{1,10})$/.exec(targetId);
    if (m) {
      const col = entries.find((e) => e.external && e.source === m[1] && e.sourceId === m[2]);
      if (col) return { href: `/juegos/ext/${col.source}/${col.sourceId}`, gameName: col.name };
      return { href: '/resenas', gameName: String(n?.gameName || (m[1] === 'igdb' ? `IGDB #${m[2]}` : `Steam #${m[2]}`)) };
    }
  }
  return { href: '/resenas', gameName: String(n?.gameName || '') };
}

async function handleNotifications(env, request, steamid, url) {
  const limit = cleanInt(url.searchParams.get('limit') || 30, 1, 50, 30);
  const before = String(url.searchParams.get('before') || '');
  const qs = `limit=${limit}${before ? `&before=${encodeURIComponent(before)}` : ''}`;
  const r = await cloudJson(env, request, `/social/notifications?${qs}`);
  if (!r.ok || !r.data) return cloudFail(r);
  const rawItems = Array.isArray(r.data.items) ? r.data.items : [];
  const ownedWrap = await getOwned(env, steamid).catch(() => null);
  const entries = await listCollectionEntries(env, steamid).catch(() => []);
  const ownedSet = new Set((ownedWrap?.games || []).map((g) => Number(g.appid)));
  const nameIds = [...new Set(rawItems.filter((n) => String(n?.type || '') === 'review_like' && n?.reviewTargetType === 'steam')
    .map((n) => Math.trunc(Number(n.reviewTargetId))).filter((id) => id > 0 && id < 900000000))];
  const artMap = nameIds.length ? await resolveArt(env, nameIds).catch(() => new Map()) : new Map();
  const known = new Set(['challenge_new', 'challenge_reply', 'challenge_completed', 'challenge_declined', 'review_like']);
  const items = [];
  for (const raw of rawItems) {
    const type = String(raw?.type || '');
    if (!known.has(type) || !validSteamId(raw?.actorSteamid)) continue;
    const info = notificationHref(raw, ownedSet, entries, artMap);
    items.push({
      id: Math.trunc(Number(raw.id) || 0), type,
      actorSteamid: String(raw.actorSteamid), actorName: String(raw.actorName || 'Steam user').slice(0, 80),
      actorAvatar: sanitizeAssetUrl(raw.actorAvatar) || null,
      createdAt: Math.max(0, Math.trunc(Number(raw.createdAt) || 0)),
      read: raw.read === true,
      challengeId: raw.challengeId == null ? null : Math.trunc(Number(raw.challengeId) || 0),
      gameName: (info.gameName || String(raw.gameName || '')).slice(0, 200), href: info.href,
      targetName: String(raw.targetName || '').slice(0, 220),
      challengeTargetType: String(raw.challengeTargetType || ''),
      message: String(raw.message || '').slice(0, 300),
      hasScreenshot: raw.hasScreenshot === true,
      reviewTargetType: raw.reviewTargetType || null, reviewTargetId: raw.reviewTargetId || null, reviewSteamid: raw.reviewSteamid || null,
    });
  }
  return json({
    ok: true, linked: true, unread: Math.max(0, Math.trunc(Number(r.data.unread || 0))), items,
    hasMore: r.data.hasMore === true, nextBefore: r.data.nextBefore ? String(r.data.nextBefore) : null,
  });
}

async function enrichChallenges(env, steamid, dir, list) {
  const arr = Array.isArray(list) ? list : [];
  const lib = await getLibrary(env, steamid).catch(() => null);
  const lmap = libMapOf(lib);
  const gaps = [...new Set(arr.filter((c) => !c.gameCover || !c.gameHeader).map((c) => Number(c.appid)).filter((id) => id > 0 && !lmap.has(id)))];
  const artMap = gaps.length ? await resolveArt(env, gaps).catch(() => new Map()) : new Map();
  return arr.map((c) => {
    const appid = Number(c.appid);
    const g = lmap.get(appid);
    const art = g || artMap.get(appid);
    return {
      ...c, direction: c.direction || dir,
      gameName: c.gameName || g?.name || `App ${appid}`,
      gameCover: c.gameCover || (g ? g.coverImage : art?.cover) || null,
      gameHeader: c.gameHeader || (g ? g.headerImage : art?.header) || null,
      gameIcon: c.gameIcon || (g ? g.iconUrl : null) || null,
    };
  });
}

async function handleChallenges(env, request, steamid, url, method) {
  if (method === 'GET') {
    const r = await cloudJson(env, request, '/social/challenges');
    if (!r.ok || !r.data) return cloudFail(r);
    const all = [...(r.data.incoming || []), ...(r.data.outgoing || [])];
    const lib = await getLibrary(env, steamid).catch(() => null);
    const lmap = libMapOf(lib);
    const gaps = [...new Set(all.filter((c) => !c.gameCover || !c.gameHeader).map((c) => Number(c.appid)).filter((id) => id > 0 && !lmap.has(id)))];
    const artMap = gaps.length ? await resolveArt(env, gaps).catch(() => new Map()) : new Map();
    const enrich = (c) => {
      const appid = Number(c.appid); const g = lmap.get(appid); const art = g || artMap.get(appid);
      return {
        ...c, gameName: c.gameName || g?.name || `App ${appid}`,
        gameCover: c.gameCover || (g ? g.coverImage : art?.cover) || null,
        gameHeader: c.gameHeader || (g ? g.headerImage : art?.header) || null,
        gameIcon: c.gameIcon || (g ? g.iconUrl : null) || null,
      };
    };
    return json({
      linked: true, demo: false,
      incoming: (r.data.incoming || []).map(enrich),
      outgoing: (r.data.outgoing || []).map(enrich),
      unread: r.data.unread || { incoming: 0, replies: 0, total: 0 },
    });
  }
  // POST /api/challenges (create)
  const parsed = await readJsonLimited(request, 65536);
  if (parsed.error) return parsed.error;
  const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
  const toSteamid = String(body?.toSteamid || '');
  const appid = Math.trunc(Number(body?.appid || 0));
  const targetType = body?.targetType === 'platinum' ? 'platinum' : (body?.targetType === 'achievement' ? 'achievement' : '');
  if (!validSteamId(toSteamid) || !appid || !targetType) return apiError('Missing challenge data', 400, 'invalid_input');
  const lib = await getLibrary(env, steamid).catch(() => null);
  const lmap = libMapOf(lib);
  const g = lmap.get(appid);
  const art = g ? null : await resolveArt(env, [appid]).then((m) => m.get(appid)).catch(() => null);
  const payload = {
    toSteamid, appid,
    gameName: g?.name || art?.name || normalizeText(body.gameName || `App ${appid}`, 200),
    gameCover: g?.coverImage || art?.cover || sanitizeAssetUrl(body.gameCover),
    gameHeader: g?.headerImage || art?.header || sanitizeAssetUrl(body.gameHeader),
    gameIcon: g?.iconUrl || sanitizeAssetUrl(body.gameIcon),
    targetType,
    targetApiname: targetType === 'achievement' ? String(body.targetApiname || '').trim() || null : null,
    targetName: String(body.targetName || (targetType === 'platinum' ? 'Platinum' : '')).slice(0, 220),
    targetIcon: sanitizeAssetUrl(body.targetIcon),
    targetDescription: String(body.targetDescription || '').slice(0, 600),
    targetGlobalPercent: Number.isFinite(Number(body.targetGlobalPercent)) && body.targetGlobalPercent != null ? Number(body.targetGlobalPercent) : null,
    message: String(body.message || '').slice(0, 500),
  };
  const r = await cloudJson(env, request, '/social/challenges', { method: 'POST', body: payload });
  if (!r.ok) return cloudFail(r, 'Could not create challenge');
  return json({ ok: true, id: r.data?.id || null });
}

// =====================================================================
// Games detail + reviews + cards
// =====================================================================
function safeWebUrl(v) {
  const s = String(v || '').trim();
  return /^https?:\/\/[^\s"'<>]+$/i.test(s) && s.length <= 300 ? s : null;
}
function mergeCompanyNames(...lists) {
  const out = [];
  const seen = new Set();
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
/** IGDB companies (and official developer website) for a Steam appid; D1-cached 7 days. */
async function getIgdbSteamCompanies(env, request, appid) {
  const key = `igdbsteam:v1:${appid}`;
  const cached = await cacheRead(env, key);
  if (cached !== undefined) return cached;
  const r = await cloudJson(env, request, '/igdb/search', { method: 'POST', body: { steamAppid: appid } }).catch(() => null);
  const g = r?.ok && Array.isArray(r.data?.games) ? r.data.games[0] : null;
  const info = g ? {
    developers: mergeCompanyNames(g.developers),
    publishers: mergeCompanyNames(g.publishers),
    developerWebsite: safeWebUrl(g.developerWebsite),
    website: safeWebUrl(g.website),
  } : null;
  await cacheWrite(env, key, info, info ? 7 * 86400 : 300);
  return info;
}

async function handleGameDetail(env, request, steamid, appid, url) {
  const lib = await getLibrary(env, steamid);
  if (!lib) return apiError('No pudimos leer tu biblioteca de Steam.', 502, 'steam_library_unavailable');
  const g = lib.games.find((x) => x.appid === appid);
  if (!g) return apiError('Game not found in your library', 404, 'not_found');
  const lazy = url.searchParams.get('lazy') === '1';
  // Steam appdetails supplies developers/publishers/website (cached 7 days); IGDB adds any missing
  // companies and the developer's official website for the detail-page button.
  const [details, igdbInfo, ach, summary, colRow] = await Promise.all([
    getAppDetails(env, appid).catch(() => null),
    getIgdbSteamCompanies(env, request, appid).catch(() => null),
    getGameAchievements(env, steamid, appid).catch(() => ({ available: false, earned: 0, total: 0, percent: 0, items: [], groups: [] })),
    getAchSummaryCached(env, steamid),
    getCollectionRow(env, steamid, 'steam', String(appid), 0).catch(() => null),
  ]);
  void summary;
  // Reviews: include when available quickly; in lazy mode use the short-lived web cache only.
  let reviews = null;
  let reviewsPending = false;
  const revKey = `revcache:${steamid}:a:${appid}`;
  if (lazy) {
    const cached = await cacheRead(env, revKey);
    if (cached) reviews = cached;
    else reviewsPending = true;
  } else {
    reviews = await loadGameReviews(env, request, steamid, appid, false);
    if (reviews.linked && !reviews.error) await cacheWrite(env, revKey, reviews, 60);
  }
  const achPrivate = !!ach.private;
  const total = ach.available ? ach.total : 0;
  const earned = ach.available && !achPrivate ? ach.earned : 0;
  const achievements = (ach.items || []).map((a) => ({
    apiname: a.apiname, name: a.name, description: a.description, hidden: !!a.hidden,
    iconUrl: a.icon, iconGrayUrl: a.iconGray, globalPercent: a.globalPercent ?? null,
    unlocked: !!a.achieved, unlockTime: a.unlocktime || null, groupId: Number(a.groupId || 0), archived: false,
  }));
  achievements.sort((a, b) => Number(b.unlocked) - Number(a.unlocked) || (a.globalPercent ?? 100) - (b.globalPercent ?? 100));
  const plan = achievements.filter((a) => !a.unlocked).sort((a, b) => (b.globalPercent ?? 0) - (a.globalPercent ?? 0));
  const groupAgg = new Map();
  const ensureGroup = (id) => {
    let grp = groupAgg.get(id);
    if (!grp) {
      const rg = id === 0 ? null : (ach.groups || []).find((x) => Number(x.groupId) === id);
      grp = {
        id, name: id === 0 ? '' : String(rg?.name || ''), dlcAppid: id === 0 ? 0 : Number(rg?.dlcAppid || 0),
        archived: false, isDlc: id !== 0 && Number(rg?.dlcAppid || 0) > 0, total: 0, earned: 0, pct: 0,
      };
      groupAgg.set(id, grp);
    }
    return grp;
  };
  for (const a of achievements) {
    const grp = ensureGroup(Number(a.groupId || 0));
    grp.total++;
    if (a.unlocked) grp.earned++;
  }
  for (const grp of groupAgg.values()) grp.pct = grp.total > 0 ? round1((grp.earned / grp.total) * 100) : 0;
  const achievementGroups = [];
  if (groupAgg.has(0)) achievementGroups.push(groupAgg.get(0));
  for (const grp of (ach.groups || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0))) {
    const id = Number(grp.groupId);
    if (id !== 0 && groupAgg.has(id)) achievementGroups.push(groupAgg.get(id));
  }
  const reviewSummary = g.reviewScore && g.reviewPct != null && g.reviewCount
    ? { score: g.reviewScore, label: g.reviewLabel || '', pct: g.reviewPct, total: g.reviewCount }
    : null;
  const collectionEntry = colRow && !colRow.deleted ? mapCollectionRow(colRow) : null;
  const categories = (details?.categories && details.categories.length ? details.categories : (g.categories || []));
  const hasTradingCards = categories.some((c) => /cromos de steam|steam trading cards|cartes à échanger|sammelkarten|trading cards/i.test(String(c)));
  return json({
    game: {
      appid, name: details?.name || g.name, iconUrl: g.iconUrl, coverImage: g.coverImage, cardImage: g.cardImage,
      headerImage: g.headerImage, heroImage: g.heroImage,
      genres: (details?.genres && details.genres.length ? details.genres : (g.genres || [])),
      categories, hasTradingCards,
      priceCents: g.priceCents ?? null, priceCurrency: g.priceCurrency || lib.currency || 'USD',
      priceInitialCents: g.priceInitialCents ?? null, discountPercent: Number(g.discountPercent || 0),
      releaseDate: g.releaseDate || details?.releaseDate || null,
      shortDescription: g.shortDescription || details?.shortDescription || g.summary || '',
      developers: mergeCompanyNames(details?.developers, igdbInfo?.developers),
      publishers: mergeCompanyNames(details?.publishers, igdbInfo?.publishers),
      website: safeWebUrl(details?.website) || igdbInfo?.website || null,
      developerWebsite: igdbInfo?.developerWebsite || null,
    },
    reviewSummary,
    language: 'es',
    tradingCards: null,
    reviews,
    reviewsPending,
    userGame: {
      playtimeHours: g.playtimeHours, playtime2WeeksMinutes: g.playtime2WeeksMinutes,
      lastPlayed: g.lastPlayed || null, isFamily: false,
    },
    completion: total > 0 && !achPrivate ? { earned, total, pct: round1((earned / total) * 100) } : null,
    achievementsPrivate: achPrivate,
    achievements, achievementGroups, plan: achPrivate ? [] : plan, hasCatalog: achievements.length > 0, collectionEntry,
  });
}

// =====================================================================
// External (catalog) games detail + reviews
// =====================================================================
async function resolveExternalDetail(env, request, steamid, lib, source, sourceId) {
  const lmap = libMapOf(lib);
  if (source !== 'steam' && source !== 'igdb') return null;
  let entry = null; let game = null; let steamAppid = null; let ownedSteam = false; let reviewMode = 'gameKey'; let gameKey = null; let reviewAppid = null;

  if (source === 'steam') {
    const appid = cleanInt(sourceId, 1, 899999999);
    if (!appid) return null;
    steamAppid = appid;
    const owned = lmap.get(appid) || null;
    ownedSteam = !!owned;
    const extRow = await getCollectionRow(env, steamid, 'steam', String(appid), ownedSteam ? 1 : 0);
    entry = extRow && !extRow.deleted ? mapCollectionRow(extRow) : null;
    const [d, artMap, igdbInfo] = await Promise.all([
      getAppDetails(env, appid).catch(() => null),
      resolveArt(env, [appid]).catch(() => new Map()),
      getIgdbSteamCompanies(env, request, appid).catch(() => null),
    ]);
    const details = d; const art = artMap.get(appid) || null;
    const gArt = owned || null;
    game = {
      source: 'steam', sourceId: String(appid), steamAppid: appid, igdbId: null,
      name: details?.name || gArt?.name || art?.name || entry?.name || `App ${appid}`,
      coverImage: gArt?.coverImage || art?.cover || entry?.coverImage || `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_600x900.jpg`,
      headerImage: gArt?.headerImage || art?.header || entry?.headerImage || `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/header.jpg`,
      iconUrl: gArt?.iconUrl || entry?.iconUrl || null,
      releaseYear: entry?.releaseYear || null, genres: details?.genres || [], platforms: ['PC'],
      summary: details?.shortDescription || art?.summary || entry?.summary || '', communityRating: null,
      sourceUrl: `https://store.steampowered.com/app/${appid}/`,
      developers: mergeCompanyNames(details?.developers, igdbInfo?.developers),
      publishers: mergeCompanyNames(details?.publishers, igdbInfo?.publishers),
      website: safeWebUrl(details?.website) || igdbInfo?.website || null,
      developerWebsite: igdbInfo?.developerWebsite || null,
      external: true, hours: entry?.hours ?? null, platform: entry?.platform || '',
    };
    reviewMode = 'steam'; reviewAppid = appid; gameKey = null;
  } else {
    const id = cleanInt(sourceId, 1, 899999999);
    if (!id) return null;
    const row = await getCollectionRow(env, steamid, 'igdb', String(id), 1);
    entry = row && !row.deleted ? mapCollectionRow(row) : null;
    const r = await cloudJson(env, request, '/igdb/search', { method: 'POST', body: { id } }).catch(() => null);
    const ig = r?.ok && Array.isArray(r.data?.games) ? r.data.games[0] : null;
    if (entry) {
      game = {
        ...entry,
        developers: mergeCompanyNames(entry.developers, ig?.developers),
        publishers: mergeCompanyNames(entry.publishers, ig?.publishers),
        developerWebsite: safeWebUrl(ig?.developerWebsite) || safeWebUrl(entry.developerWebsite) || null,
        website: safeWebUrl(ig?.website) || safeWebUrl(entry.website) || null,
      };
      if (entry.steamAppid) { steamAppid = Number(entry.steamAppid); reviewMode = 'steam'; reviewAppid = steamAppid; ownedSteam = lmap.has(steamAppid); }
      else { reviewMode = 'gameKey'; gameKey = `igdb:${id}`; }
    } else {
      if (!ig) return null;
      game = {
        source: 'igdb', sourceId: String(id), steamAppid: ig.steamAppid || null, igdbId: id,
        name: ig.name || `Juego ${id}`, coverImage: ig.coverImage || null, headerImage: ig.headerImage || null,
        iconUrl: null, releaseYear: ig.releaseYear || null, genres: ig.genres || [], platforms: ig.platforms || [],
        summary: ig.summary || '', communityRating: ig.communityRating ?? null, sourceUrl: ig.sourceUrl || null,
        developers: mergeCompanyNames(ig.developers),
        publishers: mergeCompanyNames(ig.publishers),
        website: safeWebUrl(ig.website),
        developerWebsite: safeWebUrl(ig.developerWebsite),
        external: true, hours: null, platform: '',
      };
      if (ig.steamAppid) { steamAppid = Number(ig.steamAppid); reviewMode = 'steam'; reviewAppid = steamAppid; ownedSteam = lmap.has(steamAppid); }
      else { reviewMode = 'gameKey'; gameKey = `igdb:${id}`; }
    }
  }
  return { owned: false, steamOwned: ownedSteam, steamAppid, inCollection: !!entry, entry, game, reviewMode, reviewAppid, gameKey };
}

async function handleExternalDetail(env, request, steamid, source, sourceId, url) {
  const lib = await getLibrary(env, steamid).catch(() => null);
  const ctx = await resolveExternalDetail(env, request, steamid, lib, source, sourceId);
  if (!ctx) return apiError('Game not found in the catalog', 404, 'not_found');
  const lazy = url.searchParams.get('lazy') === '1';
  let reviews = null;
  if (!lazy) {
    reviews = ctx.reviewAppid ? await loadGameReviews(env, request, steamid, ctx.reviewAppid, false) : await loadCatalogReviews(env, request, steamid, ctx.gameKey, false);
  }
  return json({
    ok: true, owned: false, steamOwned: ctx.steamOwned, inCollection: ctx.inCollection,
    entry: ctx.entry, game: ctx.game, reviewMode: ctx.reviewMode, reviewAppid: ctx.reviewAppid,
    gameKey: ctx.gameKey, reviews, ...(lazy ? { reviewsPending: true } : {}),
  });
}

// =====================================================================
// Goals / lists / collection / favorites endpoints helpers
// =====================================================================
function handleDataError(e, fallback = 'Invalid request') {
  if (e instanceof DataError) return apiError(e.message, e.status || 400, e.code || undefined);
  console.error('[web-api]', e);
  return apiError(fallback, 500, 'internal');
}

/** Canonical game metadata from the user's own library/collection (never client-supplied names). */
function canonicalOstGames(lib, entries) {
  const out = new Map();
  for (const g of lib?.games || []) {
    const appid = Number(g?.appid);
    if (!Number.isInteger(appid) || appid <= 0 || appid >= 900000000) continue;
    const name = String(g?.name || `App ${appid}`).replace(/\u0000/g, '').replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!name) continue;
    out.set(`owned:steam:${appid}`, {
      key: `owned:steam:${appid}`, owned: true, source: 'steam', sourceId: String(appid), name,
      coverImage: sanitizeAssetUrl(g?.coverImage) || null, headerImage: sanitizeAssetUrl(g?.headerImage) || null,
      iconUrl: sanitizeAssetUrl(g?.iconUrl) || null, steamAppid: appid, igdbId: null,
    });
  }
  for (const e of entries || []) {
    if (!e?.external) continue;
    const source = e.source === 'igdb' ? 'igdb' : (e.source === 'steam' ? 'steam' : null);
    const sourceId = String(e.sourceId || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);
    const name = String(e.name || '').replace(/\u0000/g, '').replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!source || !sourceId || !name) continue;
    const steamAppid = Number(e.steamAppid) > 0 ? Number(e.steamAppid) : (source === 'steam' ? Number(sourceId) : null);
    const igdbId = Number(e.igdbId) > 0 ? Number(e.igdbId) : (source === 'igdb' ? Number(sourceId) : null);
    out.set(`ext:${source}:${sourceId}`, {
      key: `ext:${source}:${sourceId}`, owned: false, source, sourceId, name,
      coverImage: sanitizeAssetUrl(e.coverImage) || null, headerImage: sanitizeAssetUrl(e.headerImage) || null,
      iconUrl: sanitizeAssetUrl(e.iconUrl) || null, steamAppid: steamAppid || null, igdbId: igdbId || null,
    });
  }
  return out;
}

// =====================================================================
// Router
// =====================================================================
export async function handleAppApi(request, env, url, steamid, ctxUnused) {
  const path = url.pathname;
  const method = request.method.toUpperCase();
  const prefs = await getPrefs(env, request, steamid).catch(() => ({ language: 'es', timezone: '', systemTimezone: 'UTC', timezoneCustom: false }));
  const tz = effectiveTz(prefs);
  const today = tzToday(tz);

  // ---- preferences / sync / local helpers ----
  if (path === '/api/prefs' && method === 'GET') return json(prefs);
  if (path === '/api/prefs' && method === 'POST') {
    const parsed = await readJsonLimited(request, 4096);
    if (parsed.error) return parsed.error;
    const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
    const patch = {};
    if (body?.language !== undefined) {
      if (!UI_LANGS.includes(String(body.language))) return apiError('Invalid language', 400, 'invalid_language');
      patch.language = String(body.language);
    }
    if (body?.timezone !== undefined) {
      const tzVal = String(body.timezone || '').trim();
      if (tzVal) {
        try { new Intl.DateTimeFormat('en', { timeZone: tzVal }); } catch { return apiError('Invalid timezone', 400, 'invalid_timezone'); }
      }
      patch.timezone = tzVal;
    }
    if (body?.widgetEnabled !== undefined) patch.widgetEnabled = !!body.widgetEnabled;
    if (body?.language === undefined && body?.timezone === undefined && body?.widgetEnabled === undefined) return apiError('No preferences to update', 400, 'invalid_input');
    await savePrefs(env, steamid, patch);
    return json({ ok: true, ...(await getPrefs(env, request, steamid)) });
  }
  if (path === '/api/sync' && method === 'POST') {
    return json({ ok: true, status: { status: 'done', progress: 100, message: '', error: null, isPrivate: false, errorCode: null } });
  }
  if (path === '/api/sync/status' && method === 'GET') {
    return json({ status: 'done', progress: 100, message: '', error: null, isPrivate: false, errorCode: null, lastSyncAt: nowSec(), running: false });
  }
  if (path === '/api/local/steam-accounts' && method === 'GET') return json({ accounts: [] });
  if (path === '/api/local/now-playing' && method === 'GET') {
    const np = await nowPlaying(env, steamid);
    return json({ game: np ? { appid: np.appid, name: np.name } : null });
  }
  if (path === '/api/local/now-playing-info' && method === 'GET') {
    const np = await nowPlaying(env, steamid);
    return json({ game: np ? { appid: np.appid, name: np.name, startedAt: np.startedAt, active: true } : null });
  }

  // ---- support / feedback ----
  if (path === '/api/support/info' && method === 'GET') {
    const r = await cloudJson(env, request, '/config').catch(() => null);
    const d = r?.ok ? (r.data?.donations || {}) : {};
    const info = { name: normalizeText(d.name || '', 80), kofi: sanitizeAssetUrl(d.kofi) || '' };
    return json({ ...info, configured: !!info.kofi });
  }
  if (path === '/api/feedback' && method === 'POST') {
    const parsed = await readJsonLimited(request, 1200000);
    if (parsed.error) return parsed.error;
    const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
    const message = String(body?.message || '').trim();
    if (message.length < 10) return apiError('Describe the problem with a bit more detail.', 400);
    if (message.length > 2500) return apiError('The message is too long (maximum 2500 characters).', 400);
    const r = await cloudJson(env, request, '/feedback', {
      method: 'POST',
      body: { message, screenshot: typeof body?.screenshot === 'string' && body.screenshot ? body.screenshot : null, version: APP_VERSION, page: String(body?.page || '').slice(0, 160) },
    });
    if (!r.ok) return apiError(r.data?.error || 'We could not send the report. Please try again.', r.status >= 400 && r.status < 500 ? r.status : 502);
    return json({ ok: true });
  }

  // ---- steam data ----
  if (path === '/api/dashboard' && method === 'GET') return handleDashboard(env, request, steamid);
  if (path === '/api/live' && method === 'GET') return handleLive(env, request, steamid);
  if (path === '/api/web/live' && method === 'GET') return handleWebLive(env, request, steamid);
  if (path === '/api/games' && method === 'GET') return handleGamesList(env, steamid);
  if (path === '/api/games/reviews' && method === 'GET') return handleGamesReviewsSummary(env, steamid);
  if (path === '/api/achievements' && method === 'GET') return handleAchievements(env, request, steamid);
  {
    const m = path.match(/^\/api\/achievements\/year\/(\d{4})$/);
    if (m && method === 'GET') return handleAchievementsYear(env, request, steamid, m[1]);
  }
  {
    const m = path.match(/^\/api\/games\/(\d+)$/);
    if (m && method === 'GET') return handleGameDetail(env, request, steamid, Number(m[1]), url);
  }
  {
    const m = path.match(/^\/api\/games\/(\d+)\/cards$/);
    if (m && method === 'GET') return json({ hasCards: false, cards: null, language: prefs.language });
  }

  // ---- reviews: game (steam appid) ----
  {
    const m = path.match(/^\/api\/games\/(\d+)\/reviews$/);
    if (m) {
      const appid = Number(m[1]);
      const lib = await getLibrary(env, steamid).catch(() => null);
      if (!lib || !lib.games.some((g) => g.appid === appid)) return apiError('Game not found in your library', 404, 'not_found');
      if (method === 'GET') {
        const general = url.searchParams.get('scope') === 'general';
        const reviews = general ? await loadGameReviews(env, request, steamid, appid, true) : await loadGameReviews(env, request, steamid, appid, false);
        return json({ ok: true, reviews });
      }
      if (method === 'POST') {
        const parsed = await readJsonLimited(request, 65536);
        if (parsed.error) return parsed.error;
        const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
        const rating = Number(body?.rating);
        if (!Number.isFinite(rating) || rating < 1 || rating > 10) return apiError('Rating must be between 1 and 10', 400, 'invalid_input');
        const text = String(body?.text || '').trim().slice(0, 4000);
        const r = await cloudJson(env, request, '/social/reviews', { method: 'POST', body: { appid, rating: round1(rating), text } });
        if (!r.ok) return cloudFail(r, 'Could not save review');
        await env.DB.prepare('DELETE FROM web_cache WHERE k = ?').bind(`revcache:${steamid}:a:${appid}`).run().catch(() => {});
        const reviews = await loadGameReviews(env, request, steamid, appid, false);
        await cacheWrite(env, `revcache:${steamid}:a:${appid}`, reviews, 60);
        return json({ ok: true, reviews });
      }
      if (method === 'DELETE') {
        const r = await cloudJson(env, request, `/social/reviews?appid=${appid}`, { method: 'DELETE' });
        if (!r.ok) return cloudFail(r, 'Could not delete review');
        await env.DB.prepare('DELETE FROM web_cache WHERE k = ?').bind(`revcache:${steamid}:a:${appid}`).run().catch(() => {});
        const reviews = await loadGameReviews(env, request, steamid, appid, false);
        await cacheWrite(env, `revcache:${steamid}:a:${appid}`, reviews, 60);
        return json({ ok: true, reviews });
      }
    }
  }

  // ---- friends ----
  // Roster (10 min) + live Steam presence (60 s) + Steam profile backgrounds (cached 30 days).
  // Each request warms one small batch of missing backgrounds; the page revalidates while
  // bgPending > 0 so cards fill in progressively from a cold cache.
  if (path === '/api/friends' && method === 'GET') {
    const fresh = url.searchParams.get('fresh') === '1';
    const warm = url.searchParams.get('warm') === '1';
    const data = await getFriends(env, steamid, { fresh });
    const raw = data.friends || [];
    const rank = (f) => (f.gameExtraInfo ? 0 : (Number(f.personaState || 0) > 0 ? 1 : 2));
    const priority = [...raw].sort((a, b) => rank(a) - rank(b)).map((f) => f.steamid);
    const { bgs, tried } = await getCachedSteamBgs(env, priority);
    const needsBg = (id) => { const b = bgs.get(id); return !(b && (b.url || b.video)) && !tried.has(id); };
    const pendingBefore = priority.filter(needsBg);
    let bgPending = pendingBefore.length;
    if (warm && pendingBefore.length) {
      await warmSteamBackgrounds(env, pendingBefore.slice(0, FRIEND_BG_BATCH)).catch(() => ({ attempted: 0, paused: false }));
      const after = await getCachedSteamBgs(env, pendingBefore);
      for (const [id, b] of after.bgs) bgs.set(id, b);
      for (const id of after.tried) tried.add(id);
      bgPending = pendingBefore.filter(needsBg).length;
    }
    const bgPaused = (await steamBgCooldownUntil(env)) > 0;
    const friends = raw.map((f) => {
      const bg = bgs.get(f.steamid);
      return {
        steamid: f.steamid, personaName: f.personaName, avatarUrl: f.avatarUrl,
        profileUrl: f.profileUrl || `https://steamcommunity.com/profiles/${f.steamid}/`,
        friendSince: f.friendSince || null, years: ageYears(f.friendSince),
        personaState: Number(f.personaState || 0),
        gameName: f.gameExtraInfo || null, gameId: f.gameId || null,
        lastLogOff: f.lastLogOff || null,
        communityVisibility: Number(f.communityVisibility || 0),
        background: bg && (bg.url || bg.video) ? { url: bg.url || null, video: bg.video || null } : null,
      };
    });
    const playing = friends.filter((f) => f.gameName).length;
    const online = friends.filter((f) => !f.gameName && f.personaState > 0).length;
    return json({
      friends, count: friends.length, oldest: friends[0] || null,
      playing, online, offline: friends.length - playing - online,
      private: !!data.private, bgPending, bgPaused,
    });
  }
  {
    const m = path.match(/^\/api\/friends\/(\d{17})\/compare$/);
    if (m && method === 'POST') {
      const friendId = m[1];
      const friends = await getFriends(env, steamid);
      const friend = (friends.friends || []).find((f) => f.steamid === friendId);
      if (!friend) return apiError('Friend not found', 404, 'friend_not_found');
      const cacheKey = `cmp:v1:${steamid}:${friendId}`;
      const hit = await cacheRead(env, cacheKey);
      if (hit && hit.games) return json(hit);
      const [lib, fOwned] = await Promise.all([getLibrary(env, steamid), getOwned(env, friendId).catch(() => null)]);
      if (!lib) return apiError('No pudimos leer tu biblioteca de Steam.', 502, 'steam_library_unavailable');
      if (!fOwned || !fOwned.games.length) return apiError("Your friend's profile is private or their game details are not public.", 422, 'private_profile');
      const lmap = libMapOf(lib);
      const fmap = new Map(fOwned.games.map((g) => [Number(g.appid), g]));
      const summary = await getAchSummaryCached(env, steamid);
      const commonIds = [];
      let commonMinutes = 0;
      for (const [appid, g] of lmap) {
        const f = fmap.get(appid);
        if (f) { commonIds.push(appid); commonMinutes += Math.min(Number(g.playtimeMinutes || 0), Number(f.playtimeMinutes || 0)); }
      }
      let youOnly = 0; let friendOnly = 0;
      for (const appid of lmap.keys()) if (!fmap.has(appid)) youOnly++;
      for (const appid of fmap.keys()) if (!lmap.has(appid)) friendOnly++;
      const items = commonIds.map((appid) => {
        const g = lmap.get(appid); const f = fmap.get(appid);
        return {
          appid, name: g.name || f.name || `App ${appid}`, iconUrl: g.iconUrl || null, coverImage: g.coverImage || null,
          headerImage: g.headerImage || null, heroImage: g.heroImage || null,
          yourHours: round1(Number(g.playtimeMinutes || 0) / 60), friendHours: round1(Number(f.playtimeMinutes || 0) / 60),
          your: completionFor(summary, appid), friend: null,
        };
      }).sort((x, y) => (y.yourHours + y.friendHours) - (x.yourHours + x.friendHours));
      const payload = {
        friendName: friend.personaName, commonCount: items.length, commonHours: round1(commonMinutes / 60),
        youOnly, friendOnly, games: items,
      };
      await cacheWrite(env, cacheKey, payload, 15 * 60);
      return json(payload);
    }
  }
  {
    const m = path.match(/^\/api\/friends\/(\d{17})\/profile$/);
    if (m && method === 'GET') return handleFriendProfile(env, request, steamid, m[1], url);
  }

  // ---- reviews feed / likes / keys ----
  if (path === '/api/reviews/feed' && method === 'GET') {
    const scopeParam = String(url.searchParams.get('scope') || 'all');
    const scope = ['all', 'mine', 'friends'].includes(scopeParam) ? scopeParam : 'all';
    const limit = cleanInt(url.searchParams.get('limit') || 24, 1, 50, 24);
    const before = cleanInt(url.searchParams.get('before') || 9999999999, 1, 9999999999, 9999999999);
    const [r, lib] = await Promise.all([
      cloudJson(env, request, `/social/reviews/feed?scope=${scope}&limit=${limit}&before=${before}`),
      getLibrary(env, steamid).catch(() => null),
    ]);
    if (!r.ok || !r.data) return cloudFail(r, 'No se pudieron cargar las reseñas.');
    const reviews = await enrichProfileReviews(env, request, steamid, r.data.reviews || [], lib);
    return json({ ok: true, linked: true, scope: r.data.scope || scope, reviews, hasMore: !!r.data.hasMore, nextBefore: r.data.nextBefore ?? null });
  }
  if (path === '/api/reviews/like' && method === 'POST') {
    const parsed = await readJsonLimited(request, 4096);
    if (parsed.error) return parsed.error;
    const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
    const kind = body?.kind === 'gameKey' ? 'gameKey' : (body?.kind === 'steam' ? 'steam' : null);
    const steamidTarget = String(body?.steamid || '').trim();
    if (!kind || !validSteamId(steamidTarget) || typeof body?.liked !== 'boolean') return apiError('Invalid review target', 400, 'invalid_input');
    const payload = kind === 'steam'
      ? { kind, appid: Math.trunc(Number(body?.appid)), steamid: steamidTarget, liked: body.liked }
      : { kind, gameKey: String(body?.gameKey || ''), steamid: steamidTarget, liked: body.liked };
    if (kind === 'steam' && !(payload.appid > 0)) return apiError('Invalid review target', 400, 'invalid_input');
    const r = await cloudJson(env, request, '/social/reviews/likes', { method: 'POST', body: payload });
    if (!r.ok) return cloudFail(r, 'Could not update like');
    return json({ ok: true, liked: r.data?.liked === true, count: Math.max(0, Math.trunc(Number(r.data?.count || 0))) });
  }
  if (path === '/api/reviews/likes' && method === 'GET') {
    const kind = url.searchParams.get('kind') === 'gameKey' ? 'gameKey' : 'steam';
    const qs = new URLSearchParams();
    qs.set('kind', kind);
    if (kind === 'steam') qs.set('appid', String(Math.trunc(Number(url.searchParams.get('appid') || 0))));
    else qs.set('gameKey', String(url.searchParams.get('gameKey') || ''));
    qs.set('steamid', String(url.searchParams.get('steamid') || ''));
    qs.set('filter', url.searchParams.get('filter') === 'friends' ? 'friends' : 'all');
    qs.set('offset', String(cleanInt(url.searchParams.get('offset') || 0, 0, 100000, 0)));
    qs.set('limit', String(cleanInt(url.searchParams.get('limit') || 50, 1, 50, 50)));
    const r = await cloudJson(env, request, `/social/reviews/likes?${qs.toString()}`);
    if (!r.ok) return cloudFail(r, 'Could not load likes');
    const data = r.data || {};
    const likers = Array.isArray(data.likers) ? data.likers.map((l) => ({
      steamid: String(l.steamid || ''), name: String(l.name || 'Steam user'),
      avatarUrl: sanitizeAssetUrl(l.avatarUrl) || null, isMe: l.isMe === true, isFriend: l.isFriend === true,
    })) : [];
    const count = Math.max(0, Math.trunc(Number(data.count || 0)));
    const friendsCount = Math.max(0, Math.trunc(Number(data.friendsCount || 0)));
    const filter = qs.get('filter');
    const offset = Number(qs.get('offset'));
    const limit = Number(qs.get('limit'));
    const total = Math.max(0, Math.trunc(Number(data.total ?? (filter === 'friends' ? friendsCount : count))));
    return json({
      ok: true, count, friendsCount, total, likedByMe: data.likedByMe === true, filter, offset, limit,
      hasMore: data.hasMore === true || offset + likers.length < total, likers,
    });
  }
  if (path === '/api/reviews/comments' && method === 'GET') {
    const kind = url.searchParams.get('kind') === 'gameKey' ? 'gameKey' : 'steam';
    const qs = new URLSearchParams();
    qs.set('kind', kind);
    if (kind === 'steam') qs.set('appid', String(Math.trunc(Number(url.searchParams.get('appid') || 0))));
    else qs.set('gameKey', String(url.searchParams.get('gameKey') || ''));
    qs.set('steamid', String(url.searchParams.get('steamid') || ''));
    qs.set('limit', String(cleanInt(url.searchParams.get('limit') || 50, 1, 50, 50)));
    const before = cleanInt(url.searchParams.get('before') || 0, 0, 9999999999, 0);
    if (before > 0) qs.set('before', String(before));
    const r = await cloudJson(env, request, `/social/reviews/comments?${qs.toString()}`);
    if (!r.ok) return cloudFail(r, 'No se pudieron cargar los comentarios.');
    const d = r.data || {};
    const comments = (Array.isArray(d.comments) ? d.comments : []).map((c) => ({
      ...c, author: { ...(c.author || {}), avatarUrl: sanitizeAssetUrl(c.author?.avatarUrl) || null },
    }));
    return json({ ok: true, comments, count: Math.max(0, Math.trunc(Number(d.count || 0))), hasMore: d.hasMore === true, nextBefore: d.nextBefore ?? null });
  }
  if (path === '/api/reviews/comments' && method === 'POST') {
    const parsed = await readJsonLimited(request, 16384);
    if (parsed.error) return parsed.error;
    const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
    const kind = body?.kind === 'gameKey' ? 'gameKey' : (body?.kind === 'steam' ? 'steam' : null);
    const steamidTarget = String(body?.steamid || '').trim();
    const text = String(body?.text ?? '').trim();
    if (!kind || !validSteamId(steamidTarget) || !text) return apiError('Invalid comment', 400, 'invalid_input');
    const payload = kind === 'steam'
      ? { kind, appid: Math.trunc(Number(body?.appid)), steamid: steamidTarget, text }
      : { kind, gameKey: String(body?.gameKey || ''), steamid: steamidTarget, text };
    if (kind === 'steam' && !(payload.appid > 0)) return apiError('Invalid review target', 400, 'invalid_input');
    const r = await cloudJson(env, request, '/social/reviews/comments', { method: 'POST', body: payload });
    if (!r.ok) return cloudFail(r, 'No se pudo enviar el comentario.');
    return json(r.data || { ok: true });
  }
  if (path === '/api/reviews/comments/delete' && method === 'POST') {
    const parsed = await readJsonLimited(request, 4096);
    if (parsed.error) return parsed.error;
    const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
    const id = cleanInt(body?.id, 1, 9999999999);
    if (!id) return apiError('Invalid comment id', 400, 'invalid_input');
    const r = await cloudJson(env, request, '/social/reviews/comments/delete', { method: 'POST', body: { id } });
    if (!r.ok) return cloudFail(r, 'No se pudo eliminar el comentario.');
    return json(r.data || { ok: true, deleted: true });
  }
  if (path === '/api/reviews/mine/keys' && method === 'GET') {
    const r = await cloudJson(env, request, '/social/reviews/keys');
    if (!r.ok || !r.data) return cloudFail(r, 'No se pudieron cargar tus reseñas.');
    const keys = [
      ...(Array.isArray(r.data.appids) ? r.data.appids : []).map((id) => `appid:${Number(id)}`),
      ...(Array.isArray(r.data.gameKeys) ? r.data.gameKeys : []).map((k) => `gameKey:${String(k)}`),
    ];
    return json({ ok: true, linked: true, keys });
  }

  // ---- profile / favorites / cover ----
  if (path === '/api/profile' && method === 'GET') return handleOwnProfile(env, request, steamid, url);
  if (path === '/api/profile/about' && method === 'PUT') return handleProfileAboutSave(env, request, steamid);
  if (path === '/api/profile/cover' && method === 'PUT') {
    const parsed = await readJsonLimited(request, 4096);
    if (parsed.error) return parsed.error;
    const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
    const coverUrl = sanitizeAssetUrl(body?.coverUrl);
    const zoom = Number(body?.zoom); const x = Number(body?.x); const y = Number(body?.y);
    if (!coverUrl) return apiError('URL de portada no válida.', 400);
    if (![zoom, x, y].every(Number.isFinite) || zoom < 1 || zoom > 2.5 || x < -1 || x > 1 || y < -1 || y > 1) return apiError('Encuadre de portada no válido.', 400);
    const r = await cloudJson(env, request, '/social/profile/cover', {
      method: 'PUT', body: { coverUrl, zoom: Math.round(zoom * 1000) / 1000, x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 },
    });
    if (!r.ok) return cloudFail(r, 'No se pudo guardar la portada.');
    const c = r.data?.cover;
    return json({ ok: true, cover: c ? { url: c.url, zoom: Number(c.zoom), x: Number(c.x), y: Number(c.y), updatedAt: Number(c.updatedAt || nowSec()) } : null });
  }
  if (path === '/api/favorites' && method === 'GET') {
    const state = await loadFavorites(env, steamid);
    return json({ ok: true, ...state });
  }
  if (path === '/api/favorites' && method === 'PUT') {
    const parsed = await readJsonLimited(request, 32768);
    if (parsed.error) return parsed.error;
    const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
    try {
      const saved = await saveFavorites(env, steamid, body);
      return json({ ok: true, ...saved });
    } catch (e) { return handleDataError(e, 'No se pudieron guardar tus favoritos.'); }
  }

  // ---- Playground v1 (personal GOTY ballots, favorite of each year, versus brackets, suggestions) ----
  if (path === '/api/playground' && method === 'GET') {
    const r = await cloudJson(env, request, '/social/playground', { timeoutMs: 10000 });
    if (!r.ok) return cloudFail(r, 'No se pudo cargar Playground.');
    const d = r.data || {};
    return json({
      ok: true, linked: true, cloudOk: true,
      goty: Array.isArray(d.goty) ? d.goty : [],
      gotys: Array.isArray(d.gotys) ? d.gotys : [],
      favorites: Array.isArray(d.favorites) ? d.favorites : [],
      versus: Array.isArray(d.versus) ? d.versus : [],
      ost: Array.isArray(d.ost) ? d.ost : [],
      suggestions: Array.isArray(d.suggestions) ? d.suggestions : [],
      tierlists: Array.isArray(d.tierlists) ? d.tierlists : [],
      tombstones: Array.isArray(d.tombstones) ? d.tombstones : [],
    });
  }
  if (path === '/api/playground/versus/random' && method === 'GET') {
    const sizeParam = url.searchParams.get('size');
    const size = sizeParam === '32' ? 32 : (sizeParam === '16' ? 16 : (sizeParam === '8' ? 8 : 16));
    const filterParam = url.searchParams.get('filter');
    const filter = filterParam === 'hours' ? 'hours' : (filterParam === 'rating' ? 'rating' : 'random');
    const lib = await loadLibOr502();
    if (!lib) return apiError('No pudimos leer tu biblioteca de Steam.', 502, 'steam_library_unavailable');
    const entries = await listCollectionEntries(env, steamid).catch(() => []);
    let ratings = null;
    if (filter === 'rating') {
      const rr = await cloudJson(env, request, '/social/playground/ratings', { timeoutMs: 10000 });
      if (!rr.ok) return cloudFail(rr, 'No se pudieron cargar tus notas personales.');
      ratings = rr.data || {};
    }
    return json({ ok: true, ...playgroundRandomGames(lib, entries, size, filter, ratings) });
  }
  if (path === '/api/playground/goty' && method === 'POST') {
    const parsed = await readJsonLimited(request, 65536);
    if (parsed.error) return parsed.error;
    const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
    const r = await cloudJson(env, request, '/social/playground/goty', { method: 'POST', body: { year: body?.year, categories: body?.categories, ...(body?.deletedAt != null ? { deletedAt: body.deletedAt } : {}) } });
    if (!r.ok) return cloudFail(r, 'No se pudo guardar la boleta.');
    return json(r.data || { ok: true });
  }
  if (path === '/api/playground/gotys' && method === 'POST') {
    const parsed = await readJsonLimited(request, 65536);
    if (parsed.error) return parsed.error;
    const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
    const r = await cloudJson(env, request, '/social/playground/gotys', { method: 'POST', body: { year: body?.year, categories: body?.categories, ...(body?.deletedAt != null ? { deletedAt: body.deletedAt } : {}) } });
    if (!r.ok) return cloudFail(r, 'No se pudo guardar la boleta.');
    return json(r.data || { ok: true });
  }
  if (path === '/api/playground/favorites' && method === 'POST') {
    const parsed = await readJsonLimited(request, 32768);
    if (parsed.error) return parsed.error;
    const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
    const r = await cloudJson(env, request, '/social/playground/favorites', { method: 'POST', body: { year: body?.year, game: body?.game ?? null, ...(body?.deletedAt != null ? { deletedAt: body.deletedAt } : {}) } });
    if (!r.ok) return cloudFail(r, 'No se pudo guardar tu favorito.');
    return json(r.data || { ok: true });
  }
  if (path === '/api/playground/versus' && method === 'POST') {
    const parsed = await readJsonLimited(request, 65536);
    if (parsed.error) return parsed.error;
    const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
    const r = await cloudJson(env, request, '/social/playground/versus', { method: 'POST', body: { id: body?.id, size: body?.size, games: body?.games, picks: body?.picks, champion: body?.champion ?? null, filter: body?.filter, ...(body?.saga ? { saga: body.saga } : {}) } });
    if (!r.ok) return cloudFail(r, 'No se pudo guardar el versus.');
    return json(r.data || { ok: true });
  }
  if (path === '/api/playground/tierlists' && method === 'POST') {
    const parsed = await readJsonLimited(request, 1200000);
    if (parsed.error) return parsed.error;
    const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
    const r = await cloudJson(env, request, '/social/playground/tierlists', {
      method: 'POST', timeoutMs: 15000,
      body: { id: body?.id, name: body?.name, tiers: body?.tiers, games: body?.games, placements: body?.placements, order: body?.order },
    });
    if (!r.ok) return cloudFail(r, 'No se pudo guardar la tier list.');
    return json(r.data || { ok: true });
  }
  if (path === '/api/playground/tierlists/delete' && method === 'POST') {
    const parsed = await readJsonLimited(request, 4096);
    if (parsed.error) return parsed.error;
    const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
    const r = await cloudJson(env, request, '/social/playground/tierlists/delete', { method: 'POST', body: { id: body?.id, ...(body?.deletedAt != null ? { deletedAt: body.deletedAt } : {}) } });
    if (!r.ok) return cloudFail(r, 'No se pudo eliminar la tier list.');
    return json(r.data || { ok: true, deleted: true });
  }
  if (path === '/api/playground/tierlists/share' && method === 'POST') {
    const parsed = await readJsonLimited(request, 4096);
    if (parsed.error) return parsed.error;
    const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
    const r = await cloudJson(env, request, '/social/playground/tierlists/share', { method: 'POST', timeoutMs: 15000, body: { id: body?.id } });
    if (!r.ok) return cloudFail(r, 'No se pudo crear el código para compartir.');
    return json(r.data || { ok: true });
  }
  if (path === '/api/playground/tierlists/share/delete' && method === 'POST') {
    const parsed = await readJsonLimited(request, 4096);
    if (parsed.error) return parsed.error;
    const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
    const r = await cloudJson(env, request, '/social/playground/tierlists/share/delete', { method: 'POST', body: { id: body?.id } });
    if (!r.ok) return cloudFail(r, 'No se pudo desactivar el código.');
    return json(r.data || { ok: true, revoked: true });
  }
  if (path === '/api/playground/tierlists/redeem' && method === 'POST') {
    const parsed = await readJsonLimited(request, 4096);
    if (parsed.error) return parsed.error;
    const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
    const code = String(body?.code ?? '').slice(0, 40);
    const rr = await cloudJson(env, request, '/social/playground/tierlists/redeem', { method: 'POST', timeoutMs: 15000, body: { code } });
    if (!rr.ok) return cloudFail(rr, 'Código no válido.');
    const snap = rr.data?.tierlist;
    if (!snap || typeof snap !== 'object') return apiError('No se pudo canjear el código.', 502, 'share_failed');
    const newId = 'pgt_' + crypto.randomUUID().replace(/-/g, '').toLowerCase();
    const r = await cloudJson(env, request, '/social/playground/tierlists', {
      method: 'POST', timeoutMs: 20000,
      body: { id: newId, name: snap.name, tiers: snap.tiers, games: snap.games, placements: snap.placements, order: snap.order },
    });
    if (!r.ok) return cloudFail(r, 'No se pudo guardar la tier list.');
    return json(r.data || { ok: true });
  }
  if (path === '/api/playground/ost/sagas' && method === 'GET') {
    const r = await cloudJson(env, request, '/social/playground/ost/sagas', { timeoutMs: 10000 });
    if (!r.ok) return cloudFail(r, 'No se pudieron cargar las portadas de las sagas.');
    return json(r.data || { ok: true, sagas: [] });
  }
  {
    const sagaGamesMatch = /^\/api\/playground\/sagas\/([a-z0-9_]{2,32})\/games$/.exec(path);
    if (sagaGamesMatch && method === 'GET') {
      const r = await cloudJson(env, request, `/social/playground/sagas/${sagaGamesMatch[1]}/games`, { timeoutMs: 20000 });
      if (!r.ok) return cloudFail(r, 'No se pudieron cargar los juegos de la saga.');
      return json(r.data || { ok: true, games: [] });
    }
  }
  if (path === '/api/playground/ost/draw' && method === 'POST') {
    const parsed = await readJsonLimited(request, 65536);
    if (parsed.error) return parsed.error;
    const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
    const filterParam = String(body?.filter || 'manual');
    const filter = filterParam === 'random' || filterParam === 'hours' || filterParam === 'rating' || filterParam === 'top' || filterParam === 'saga' ? filterParam : 'manual';
    const exclude = Array.isArray(body?.exclude)
      ? body.exclude.map((v) => String(v || '')).filter((v) => /^[A-Za-z0-9_-]{11}$/.test(v)).slice(0, 100)
      : [];
    const drawBase = exclude.length ? { exclude } : {};
    let drawBody;
    if (filter === 'manual') {
      // Issue #77: ignore client names and resolve every selected game from the user's own
      // library/collection before asking the Cloud Worker to search YouTube/cache OST results.
      const lib = await loadLibOr502();
      if (!lib) return apiError('No pudimos leer tu biblioteca de Steam.', 502, 'steam_library_unavailable');
      const entries = await listCollectionEntries(env, steamid).catch(() => []);
      const canonical = canonicalOstGames(lib, entries);
      const rawGames = Array.isArray(body?.games) ? body.games.slice(0, 40) : [];
      const games = [];
      const seen = new Set();
      for (const raw of rawGames) {
        if (!raw || typeof raw !== 'object') return apiError('Juego no v\u00e1lido.', 400, 'ost_game_unverified');
        const owned = raw.owned === true || raw.owned === 1 || raw.owned === 'true';
        const source = raw.source === 'igdb' ? 'igdb' : (raw.source === 'steam' ? 'steam' : null);
        const sourceId = String(raw.sourceId ?? raw.source_id ?? '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);
        if (!source || !sourceId) return apiError('Juego no v\u00e1lido.', 400, 'ost_game_unverified');
        const key = owned ? (source === 'steam' ? `owned:steam:${sourceId}` : '') : `ext:${source}:${sourceId}`;
        const g = key ? canonical.get(key) : null;
        if (!g) return apiError('El juego seleccionado no est\u00e1 en tu biblioteca o colecci\u00f3n.', 400, 'ost_game_unverified');
        if (seen.has(g.key)) continue;
        seen.add(g.key);
        games.push(g);
      }
      if (!games.length) return apiError('Elige al menos un juego.', 400, 'ost_no_games');
      drawBody = { games, size: body?.size, filter, ...drawBase };
    } else if (filter === 'saga') {
      const saga = String(body?.saga || '');
      if (!/^[a-z0-9_]{2,32}$/.test(saga)) return apiError('Saga no válida.', 400, 'invalid_input');
      drawBody = { size: body?.size, filter, saga, ...drawBase };
    } else if (filter === 'top') {
      // "Mejores OSTs": highest-rated IGDB games of all time (top 40 → up to 32 candidates).
      const tr = await cloudJson(env, request, '/igdb/search', { method: 'POST', timeoutMs: 15000, body: { top: true, limit: 40 } });
      if (!tr.ok) return cloudFail(tr, 'No se pudieron cargar los juegos mejor valorados.');
      const rawGames = Array.isArray(tr.data?.games) ? tr.data.games : [];
      // Keep only the canonical PlaygroundGame fields: the cloud draw request has a 64 KB limit.
      const games = rawGames.slice(0, 32).map((g) => ({
        key: `ext:igdb:${String(g.igdbId ?? g.sourceId)}`, owned: false, source: 'igdb',
        sourceId: String(g.sourceId ?? g.igdbId), name: g.name,
        coverImage: g.coverImage ?? null, headerImage: g.headerImage ?? null, iconUrl: g.iconUrl ?? null,
        steamAppid: g.steamAppid ?? null, igdbId: g.igdbId ?? g.sourceId ?? null,
      })).filter((g) => g.sourceId && g.name);
      if (!games.length) return apiError('No hay juegos disponibles para este modo.', 400, 'ost_no_games');
      drawBody = { games, size: body?.size, filter, ...drawBase };
    } else {
      const lib = await loadLibOr502();
      if (!lib) return apiError('No pudimos leer tu biblioteca de Steam.', 502, 'steam_library_unavailable');
      const entries = await listCollectionEntries(env, steamid).catch(() => []);
      let ratings = null;
      if (filter === 'rating') {
        const rr = await cloudJson(env, request, '/social/playground/ratings', { timeoutMs: 10000 });
        if (!rr.ok) return cloudFail(rr, 'No se pudieron cargar tus notas personales.');
        ratings = rr.data || {};
      }
      const sel = playgroundOstCandidates(lib, entries, filter, ratings);
      if (!sel.games.length) return apiError('No hay juegos disponibles en tu repertorio para este modo.', 400, 'ost_no_games');
      drawBody = { games: sel.games, size: body?.size, filter, ...drawBase };
    }
    const r = await cloudJson(env, request, '/social/playground/ost/draw', { method: 'POST', timeoutMs: 60000, body: drawBody });
    if (!r.ok) return cloudFail(r, 'No se pudieron sortear las canciones.');
    return json(r.data || { ok: true });
  }
  if (path === '/api/playground/ost' && method === 'POST') {
    const parsed = await readJsonLimited(request, 131072);
    if (parsed.error) return parsed.error;
    const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
    const r = await cloudJson(env, request, '/social/playground/ost', { method: 'POST', body: { id: body?.id, size: body?.size, games: body?.games, songs: body?.songs, picks: body?.picks, champion: body?.champion ?? null, filter: body?.filter, saga: body?.saga ?? null } });
    if (!r.ok) return cloudFail(r, 'No se pudo guardar la guerra de OSTs.');
    return json(r.data || { ok: true });
  }
  if (path === '/api/playground/ost/delete' && method === 'POST') {
    const parsed = await readJsonLimited(request, 4096);
    if (parsed.error) return parsed.error;
    const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
    const r = await cloudJson(env, request, '/social/playground/ost/delete', { method: 'POST', body: { id: body?.id, ...(body?.deletedAt != null ? { deletedAt: body.deletedAt } : {}) } });
    if (!r.ok) return cloudFail(r, 'No se pudo eliminar la guerra de OSTs.');
    return json(r.data || { ok: true, deleted: true });
  }
  if (path === '/api/playground/suggestions' && method === 'POST') {
    const parsed = await readJsonLimited(request, 4096);
    if (parsed.error) return parsed.error;
    const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
    const r = await cloudJson(env, request, '/social/playground/suggestions', { method: 'POST', body: { message: body?.message } });
    if (!r.ok) return cloudFail(r, 'No se pudo enviar la sugerencia.');
    return json(r.data || { ok: true });
  }
  if (path === '/api/playground/screenshots' && method === 'POST') {
    const parsed = await readJsonLimited(request, 8192);
    if (parsed.error) return parsed.error;
    const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
    const games = (Array.isArray(body?.games) ? body.games : []).slice(0, 8).map((g) => ({
      key: String(g?.key || ''), source: g?.source, sourceId: g?.sourceId, steamAppid: g?.steamAppid, igdbId: g?.igdbId,
    })).filter((g) => g.key);
    if (!games.length) return json({ ok: true, items: {} });
    const r = await cloudJson(env, request, '/social/playground/screenshots', { method: 'POST', body: { games }, timeoutMs: 15000 });
    if (!r.ok) return cloudFail(r, 'No se pudieron cargar las capturas.');
    return json({ ok: true, items: r.data?.items && typeof r.data.items === 'object' ? r.data.items : {} });
  }

  // ---- notifications ----
  if (path === '/api/notifications' && method === 'GET') return handleNotifications(env, request, steamid, url);
  if (path === '/api/notifications/summary' && method === 'GET') {
    const unread = await notificationsUnreadSummary(env, request, steamid);
    return json({ ok: true, linked: true, unread });
  }
  if (path === '/api/notifications/seen' && method === 'POST') {
    const parsed = await readJsonLimited(request, 8192);
    if (parsed.error) return parsed.error;
    const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
    const ids = Array.isArray(body?.ids) ? body.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 100) : [];
    const all = body?.all === true;
    if (!all && !ids.length) return apiError('Invalid input', 400, 'invalid_input');
    const r = await cloudJson(env, request, '/social/notifications/seen', { method: 'POST', body: all ? { all: true } : { ids } });
    if (!r.ok) return cloudFail(r, 'Could not update notifications');
    await hotInvalidate(`nsum:v1:${steamid}`);
    return json({ ok: true, unread: Math.max(0, Math.trunc(Number(r.data?.unread || 0))) });
  }

  // ---- challenges ----
  if (path === '/api/challenges' && method === 'GET') return handleChallenges(env, request, steamid, url, 'GET');
  if (path === '/api/challenges' && method === 'POST') return handleChallenges(env, request, steamid, url, 'POST');
  if (path === '/api/challenges/summary' && method === 'GET') {
    // Shared with /api/live (same briefly cached cloud live call) instead of a second cloud round trip.
    const live = await socialLiveCached(env, request, steamid, 12).catch(() => null);
    const unread = live?.unread || { incoming: 0, replies: 0, total: 0 };
    return json({ linked: true, unread: { incoming: Number(unread.incoming || 0), replies: Number(unread.replies || 0), total: Number(unread.total || 0) } });
  }
  if (path === '/api/challenges/seen' && method === 'POST') {
    const parsed = await readJsonLimited(request, 4096);
    if (parsed.error) return parsed.error;
    const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
    const r = await cloudJson(env, request, '/social/challenges/seen', { method: 'POST', body: body || {} });
    if (!r.ok) return cloudFail(r, 'Could not update challenges');
    await Promise.all([invalidateSocialLive(steamid), hotInvalidate(`live:v2:${steamid}`)]);
    return json({ ok: true });
  }
  {
    const m = path.match(/^\/api\/challenges\/(\d+)\/replies$/);
    if (m && method === 'POST') {
      const parsed = await readJsonLimited(request, 1600000);
      if (parsed.error) return parsed.error;
      const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
      const message = String(body?.message || '').trim().slice(0, 1000);
      const screenshot = typeof body?.screenshot === 'string' && body.screenshot ? body.screenshot : undefined;
      const action = body?.action == null ? 'reply' : String(body.action);
      if (action !== 'reply' && action !== 'decline') return apiError('Invalid action', 400, 'invalid_input');
      if (!message && !screenshot && action !== 'decline') return apiError('Write a message or attach a screenshot', 400, 'invalid_input');
      const r = await cloudJson(env, request, `/social/challenges/${m[1]}/replies`, { method: 'POST', body: { message, screenshot, action } });
      if (!r.ok) return cloudFail(r, 'Could not reply');
      return json({ ok: true, id: r.data?.id || null, status: r.data?.status || 'open' });
    }
  }
  {
    const m = path.match(/^\/api\/challenges\/(\d+)\/verify$/);
    if (m && method === 'POST') {
      const r = await cloudJson(env, request, `/social/challenges/${m[1]}/verify`, { method: 'POST', body: {} });
      if (!r.ok) return cloudFail(r, 'Could not verify trophy');
      return json({ ok: true, status: r.data?.status || 'completed', completedAt: r.data?.completedAt ?? null });
    }
  }
  {
    const m = path.match(/^\/api\/challenges\/(\d+)\/replies\/(\d+)\/screenshot$/);
    if (m && method === 'GET') {
      const res = await cloudCall(env, request, `/social/challenges/${m[1]}/replies/${m[2]}/screenshot`);
      if (!res || !res.ok) return apiError('Screenshot not found', res?.status === 404 ? 404 : 502, 'not_found');
      const headers = new Headers(SECURITY_HEADERS_FOR_BINARY);
      headers.set('content-type', res.headers.get('content-type') || 'image/jpeg');
      headers.set('cache-control', 'private, max-age=3600');
      return new Response(await res.arrayBuffer(), { status: 200, headers });
    }
  }
  {
    const m = path.match(/^\/api\/challenges\/(\d+)$/);
    if (m && method === 'DELETE') {
      const r = await cloudJson(env, request, `/social/challenges/${m[1]}`, { method: 'DELETE' });
      if (!r.ok) return cloudFail(r, 'Could not delete challenge');
      return json({ ok: true });
    }
  }

  // ---- goals ----
  if (path === '/api/goals' && method === 'GET') {
    return json({ ok: true, goals: await listGoals(env, steamid, today), syncing: false });
  }
  if (path === '/api/goals' && method === 'POST') {
    const parsed = await readJsonLimited(request, 16384);
    if (parsed.error) return parsed.error;
    const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
    try {
      const out = await createGoal(env, steamid, body, today);
      return json({ ok: true, ...out });
    } catch (e) { return handleDataError(e); }
  }
  {
    const m = path.match(/^\/api\/goals\/([^/]+)$/);
    if (m && method === 'PUT') {
      const parsed = await readJsonLimited(request, 16384);
      if (parsed.error) return parsed.error;
      const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
      try { return json({ ok: true, ...(await updateGoal(env, steamid, decodeURIComponent(m[1]), body, today)) }); }
      catch (e) { return handleDataError(e); }
    }
    if (m && method === 'DELETE') {
      try {
        const out = await deleteGoal(env, steamid, decodeURIComponent(m[1]), today);
        if (!out) return apiError('Goal not found', 404, 'not_found');
        return json({ ok: true, ...out });
      } catch (e) { return handleDataError(e); }
    }
  }

  // ---- lists ----
  async function loadLibOr502() {
    const lib = await getLibrary(env, steamid).catch(() => null);
    return lib;
  }
  if (path === '/api/lists' && method === 'GET') {
    return json({ ok: true, lists: await listLists(env, steamid), syncing: false });
  }
  if (path === '/api/lists/picker' && method === 'GET') {
    const lib = await loadLibOr502();
    if (!lib) return apiError('No pudimos leer tu biblioteca de Steam.', 502, 'steam_library_unavailable');
    const entries = await listCollectionEntries(env, steamid);
    const out = await pickerLibrary(lib, entries, url.searchParams.get('q'), url.searchParams.get('year'));
    return json({ ok: true, ...out });
  }
  if (path === '/api/lists' && method === 'POST') {
    const parsed = await readJsonLimited(request, 16384);
    if (parsed.error) return parsed.error;
    const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
    try {
      const list = await createList(env, steamid, body);
      return json({ ok: true, list, lists: await listLists(env, steamid) });
    } catch (e) { return handleDataError(e); }
  }
  {
    const mItem = path.match(/^\/api\/lists\/([^/]+)\/items\/(.+)$/);
    if (mItem && method === 'DELETE') {
      try {
        const list = await removeListItem(env, steamid, decodeURIComponent(mItem[1]), decodeURIComponent(mItem[2]));
        return json({ ok: true, list, lists: await listLists(env, steamid) });
      } catch (e) { return handleDataError(e); }
    }
    const mMove = path.match(/^\/api\/lists\/([^/]+)\/move$/);
    if (mMove && method === 'POST') {
      const parsed = await readJsonLimited(request, 4096);
      if (parsed.error) return parsed.error;
      const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
      try {
        const result = await moveListItem(env, steamid, decodeURIComponent(mMove[1]), body);
        return json({
          ok: true, moved: true, alreadyInTarget: result.alreadyInTarget, list: result.source,
          targetList: result.target, lists: await listLists(env, steamid),
        });
      } catch (e) { return handleDataError(e); }
    }
    const mItems = path.match(/^\/api\/lists\/([^/]+)\/items$/);
    if (mItems && method === 'POST') {
      const parsed = await readJsonLimited(request, 16384);
      if (parsed.error) return parsed.error;
      const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
      const lib = await loadLibOr502();
      if (!lib) return apiError('No pudimos leer tu biblioteca de Steam.', 502, 'steam_library_unavailable');
      try {
        const result = await addListItem(env, steamid, decodeURIComponent(mItems[1]), body?.item || body, lib);
        return json({ ok: true, list: result.list, item: result.item, added: result.added });
      } catch (e) { return handleDataError(e); }
    }
    const mList = path.match(/^\/api\/lists\/([^/]+)$/);
    if (mList && method === 'PUT') {
      const parsed = await readJsonLimited(request, 16384);
      if (parsed.error) return parsed.error;
      const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
      try {
        const list = await updateList(env, steamid, decodeURIComponent(mList[1]), body);
        return json({ ok: true, list, lists: await listLists(env, steamid) });
      } catch (e) { return handleDataError(e); }
    }
    if (mList && method === 'DELETE') {
      try {
        const deleted = await deleteList(env, steamid, decodeURIComponent(mList[1]));
        if (!deleted) return apiError('List not found', 404, 'not_found');
        return json({ ok: true, deleted: true, lists: await listLists(env, steamid) });
      } catch (e) { return handleDataError(e); }
    }
  }

  // ---- collection ----
  if (path === '/api/collection' && method === 'GET') {
    const entries = await listCollectionEntries(env, steamid);
    return json({ ok: true, entries, externalCount: entries.filter((e) => e.external).length, syncing: false });
  }
  if (path === '/api/collection' && method === 'POST') {
    const parsed = await readJsonLimited(request, 65536);
    if (parsed.error) return parsed.error;
    const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
    const lib = await loadLibOr502();
    if (!lib) return apiError('No pudimos leer tu biblioteca de Steam.', 502, 'steam_library_unavailable');
    try {
      const out = await upsertCollectionEntry(env, steamid, lib, body || {});
      return json({ ok: true, ...out });
    } catch (e) { return handleDataError(e); }
  }
  {
    const mDetailRev = path.match(/^\/api\/collection\/detail\/([^/]+)\/([^/]+)\/reviews$/);
    if (mDetailRev) {
      const source = decodeURIComponent(mDetailRev[1]); const sourceId = decodeURIComponent(mDetailRev[2]);
      const lib = await getLibrary(env, steamid).catch(() => null);
      const ctx = await resolveExternalDetail(env, request, steamid, lib, source, sourceId);
      if (!ctx) return apiError('Game not found in the catalog', 404, 'not_found');
      if (method === 'GET') {
        const general = url.searchParams.get('scope') === 'general';
        const reviews = general
          ? (ctx.reviewAppid ? await loadGameReviews(env, request, steamid, ctx.reviewAppid, true) : await loadCatalogReviews(env, request, steamid, ctx.gameKey, true))
          : (ctx.reviewAppid ? await loadGameReviews(env, request, steamid, ctx.reviewAppid, false) : await loadCatalogReviews(env, request, steamid, ctx.gameKey, false));
        return json({ ok: true, reviews });
      }
      if (method === 'POST') {
        const parsed = await readJsonLimited(request, 65536);
        if (parsed.error) return parsed.error;
        const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
        const rating = Number(body?.rating);
        if (!Number.isFinite(rating) || rating < 1 || rating > 10) return apiError('Rating must be between 1 and 10', 400, 'invalid_input');
        const text = String(body?.text || '').trim().slice(0, 4000);
        let cloudBody;
        if (ctx.reviewAppid) cloudBody = { appid: ctx.reviewAppid, rating: round1(rating), text };
        else {
          const g = ctx.entry || ctx.game || {};
          cloudBody = {
            gameKey: ctx.gameKey, rating: round1(rating), text,
            gameName: g.name || null, gameCover: g.coverImage || null, gameHeader: g.headerImage || null,
            platform: String(ctx.entry?.platform || '').replace(/\s+/g, ' ').trim().slice(0, 60) || null,
          };
        }
        const r = await cloudJson(env, request, '/social/reviews', { method: 'POST', body: cloudBody });
        if (!r.ok) return cloudFail(r, 'Could not save review');
        const reviews = ctx.reviewAppid ? await loadGameReviews(env, request, steamid, ctx.reviewAppid, false) : await loadCatalogReviews(env, request, steamid, ctx.gameKey, false);
        return json({ ok: true, reviews });
      }
      if (method === 'DELETE') {
        const qs = ctx.reviewAppid ? `appid=${ctx.reviewAppid}` : `gameKey=${encodeURIComponent(ctx.gameKey)}`;
        const r = await cloudJson(env, request, `/social/reviews?${qs}`, { method: 'DELETE' });
        if (!r.ok) return cloudFail(r, 'Could not delete review');
        const reviews = ctx.reviewAppid ? await loadGameReviews(env, request, steamid, ctx.reviewAppid, false) : await loadCatalogReviews(env, request, steamid, ctx.gameKey, false);
        return json({ ok: true, reviews });
      }
    }
    const mDetail = path.match(/^\/api\/collection\/detail\/([^/]+)\/([^/]+)$/);
    if (mDetail && method === 'GET') return handleExternalDetail(env, request, steamid, decodeURIComponent(mDetail[1]), decodeURIComponent(mDetail[2]), url);
    const mCol = path.match(/^\/api\/collection\/([^/]+)\/([^/]+)$/);
    if (mCol) {
      const source = decodeURIComponent(mCol[1]); const sourceId = decodeURIComponent(mCol[2]);
      if (method === 'PUT' || method === 'POST') {
        const parsed = await readJsonLimited(request, 65536);
        if (parsed.error) return parsed.error;
        const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
        const lib = await loadLibOr502();
        if (!lib) return apiError('No pudimos leer tu biblioteca de Steam.', 502, 'steam_library_unavailable');
        try {
          const out = await upsertCollectionEntry(env, steamid, lib, { ...body, source, sourceId });
          return json({ ok: true, ...out });
        } catch (e) { return handleDataError(e); }
      }
      if (method === 'DELETE') {
        try {
          const extRaw = url.searchParams.get('external');
          const ext = extRaw === '1' || extRaw === 'true' ? true : extRaw === '0' || extRaw === 'false' ? false : undefined;
          const out = await deleteCollectionEntry(env, steamid, source, sourceId, ext);
          return json({ ok: true, ...out });
        } catch (e) { return handleDataError(e); }
      }
    }
  }

  // ---- Lanzamientos: upcoming releases calendar (IGDB, via cloud) ----
  if (path === '/api/releases/upcoming/meta' && method === 'GET') {
    const yearRaw = Math.trunc(Number(url.searchParams.get('year') || 0));
    const body = { upcoming: true, meta: true, ...(yearRaw >= 2025 && yearRaw <= 2100 ? { year: yearRaw } : {}) };
    const r = await cloudJson(env, request, '/igdb/search', { method: 'POST', timeoutMs: 15000, body });
    if (!r.ok || !r.data) return cloudFail(r, 'No se pudieron cargar los próximos lanzamientos.');
    return json({
      ok: true,
      year: r.data.year || null,
      count: Number(r.data.count || 0),
      fetchedAt: Number(r.data.fetchedAt || 0),
      refreshing: !!r.data.refreshing,
    });
  }
  if (path === '/api/releases/upcoming' && method === 'GET') {
    const yearRaw = Math.trunc(Number(url.searchParams.get('year') || 0));
    const body = { upcoming: true, ...(yearRaw >= 2025 && yearRaw <= 2100 ? { year: yearRaw } : {}) };
    const r = await cloudJson(env, request, '/igdb/search', { method: 'POST', timeoutMs: 15000, body });
    if (!r.ok || !r.data) return cloudFail(r, 'No se pudieron cargar los próximos lanzamientos.');
    return json({
      ok: true,
      year: r.data.year || null,
      games: Array.isArray(r.data.games) ? r.data.games : [],
      count: Number(r.data.count || 0),
      fetchedAt: Number(r.data.fetchedAt || 0),
      refreshing: !!r.data.refreshing,
    });
  }

  // ---- Lanzamientos: Mi agenda shared live across devices (guire-cloud D1) ----
  if (path === '/api/releases/agenda' && method === 'GET') {
    const r = await cloudJson(env, request, '/social/releases/agenda', { timeoutMs: 8000 });
    if (!r.ok || !r.data) return cloudFail(r, 'No se pudo cargar Mi agenda.');
    return json(r.data);
  }
  if (path === '/api/releases/agenda' && method === 'POST') {
    const parsed = await readJsonLimited(request, 4096);
    if (parsed.error) return parsed.error;
    const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
    const r = await cloudJson(env, request, '/social/releases/agenda', {
      method: 'POST', timeoutMs: 8000,
      body: { id: body?.id, added: body?.added, ...(body?.at != null ? { at: body.at } : {}) },
    });
    if (!r.ok || !r.data) return cloudFail(r, 'No se pudo guardar Mi agenda.');
    return json(r.data);
  }

  // ---- Lanzamientos: global reviews summary (aggregate, top rated, real quotes) ----
  if (path === '/api/releases/reviews' && method === 'GET') {
    const r = await cloudJson(env, request, '/social/reviews/global', { timeoutMs: 15000 });
    if (!r.ok || !r.data) return cloudFail(r, 'No se pudieron cargar las reseñas globales.');
    return json(r.data);
  }

  // ---- catalog search ----
  if (path === '/api/catalog/search' && method === 'GET') {
    const out = await catalogSearch(env, request, url.searchParams.get('q'), UI_LANGS.includes(url.searchParams.get('lang')) ? url.searchParams.get('lang') : prefs.language, url.searchParams.get('year'), url.searchParams.get('offset'));
    return json(out);
  }

  // ---- export / desktop-only endpoints ----
  if (path === '/api/export' && method === 'GET') {
    const format = String(url.searchParams.get('format') || 'json').toLowerCase();
    const [entries, goals, lists, favorites] = await Promise.all([
      listCollectionEntries(env, steamid), listGoals(env, steamid, today),
      listLists(env, steamid), loadFavorites(env, steamid),
    ]);
    if (format === 'csv') {
      const esc = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
      const head = ['name', 'source', 'sourceId', 'external', 'status', 'rating', 'hours', 'completedDate', 'platform', 'review', 'notes'];
      const lines = [head.join(',')];
      for (const e of entries) lines.push([e.name, e.source, e.sourceId, e.external ? 1 : 0, e.status, e.rating ?? '', e.hours ?? '', e.completedDate ?? '', e.platform ?? '', e.review ?? '', e.notes ?? ''].map(esc).join(','));
      return new Response('\uFEFF' + lines.join('\r\n'), {
        status: 200, headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="guire-collection.csv"', 'cache-control': 'no-store' },
      });
    }
    return json({ exportedAt: nowSec(), app: 'guire', version: APP_VERSION, source: 'web', collection: entries, goals, lists, favorites });
  }
  if (path === '/api/backups' && method === 'GET') return json({ backups: [], dir: null });
  if (path === '/api/backups/restore' && method === 'POST') return apiError('Local backups are only available in the desktop app.', 400, 'web_not_supported');
  if (path === '/api/account' && method === 'DELETE') return apiError('Account deletion is not available on the web yet. Use the desktop app.', 400, 'web_not_supported');
  if (path.startsWith('/api/review-import/')) {
    const out = await handleReviewImport(env, request, steamid, url, path, prefs.language);
    if (out && out.__error) return apiError(out.__error, out.__status || 400, 'invalid_input');
    if (out) return json(out);
    return apiError('Not found', 404, 'not_found');
  }
  if (path.startsWith('/api/import/')) {
    return apiError('Collection file import is only available in the desktop app.', 400, 'web_not_supported');
  }
  if (path === '/api/support/thanks' && method === 'POST') return apiError('Support contributions are handled through Ko-fi and are no longer recorded by the app.', 410, 'support_retired');

  return apiError('Not found', 404, 'not_found');
}

const SECURITY_HEADERS_FOR_BINARY = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
};

async function savePrefsInternal(env, steamid, patch) {
  const key = `web_prefs:${steamid || 'anon'}`;
  let stored = {};
  try {
    const row = await env.DB.prepare('SELECT v FROM config WHERE k = ?').bind(key).first();
    if (row?.v) stored = JSON.parse(row.v) || {};
  } catch { /* start fresh */ }
  if (patch.language !== undefined) stored.language = patch.language;
  if (patch.timezone !== undefined) stored.timezone = patch.timezone || '';
  if (patch.widgetEnabled !== undefined) stored.widgetEnabled = !!patch.widgetEnabled;
  await env.DB.prepare('INSERT INTO config (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').bind(key, JSON.stringify(stored)).run();
  return stored;
}

// Re-exported for /api/me in web-worker.js.
export { serializeUser, ageYears, handleOwnProfile };
