/**
 * Güire Web — D1-backed personal data: collection, goals, lists, favorites and catalog search.
 * The shapes match the desktop local API (apps/api) so the shared desktop pages work unchanged,
 * and the rows use the same D1 tables that Güire Cloud syncs with the desktop app.
 */
import {
  nowSec, round1, sanitizeAssetUrl, cleanInt, randomToken, cacheRead, cacheWrite, cloudJson,
} from './web-core.js';

export class DataError extends Error {
  constructor(message, status = 400, code = null) {
    super(message);
    this.name = 'DataError';
    this.status = status;
    this.code = code;
  }
}

function parseJson(value, fallback) {
  if (typeof value !== 'string' || !value) return fallback;
  try { return JSON.parse(value); } catch { return fallback; }
}

function safeText(value, max) {
  return String(value == null ? '' : value).replace(/\u0000/g, '').trim().slice(0, max);
}

function normSearch(s) {
  try { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  catch { return String(s || '').toLowerCase(); }
}

const COLLECTION_STATUSES = ['played', 'playing', 'completed', 'backlog', 'wishlist', 'dropped'];
const STEAM_HEADER = (appid) => `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/header.jpg`;
const STEAM_COVER = (appid) => `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_600x900.jpg`;

// =====================================================================
// Collection
// =====================================================================
export function mapCollectionRow(row) {
  return {
    source: row.source === 'igdb' ? 'igdb' : 'steam',
    sourceId: String(row.source_id),
    steamAppid: row.steam_appid ? Number(row.steam_appid) : null,
    igdbId: row.igdb_id ? Number(row.igdb_id) : null,
    name: row.name || '',
    coverImage: row.cover_url || null,
    headerImage: row.header_url || null,
    iconUrl: row.icon_url || null,
    releaseYear: row.release_year ? Number(row.release_year) : null,
    genres: parseJson(row.genres, []),
    platforms: parseJson(row.platforms, []),
    summary: row.summary || '',
    sourceUrl: row.source_url || null,
    external: !!row.external,
    status: row.status || 'played',
    rating: row.rating != null ? Number(row.rating) : null,
    review: row.review || '',
    notes: row.notes || '',
    platform: row.platform || '',
    hours: row.hours != null ? Number(row.hours) : null,
    hoursOffset: row.hours_offset != null ? Number(row.hours_offset) : null,
    completedDate: row.completed_date || null,
    completedMonthOnly: !!row.completed_month_only,
    createdAt: Number(row.created_at || 0),
    updatedAt: Number(row.updated_at || 0),
  };
}

export async function listCollectionRows(env, steamid) {
  const res = await env.DB.prepare(
    'SELECT * FROM collection_entries WHERE steamid = ? AND deleted = 0 ORDER BY updated_at DESC, name COLLATE NOCASE ASC'
  ).bind(steamid).all();
  return res.results || [];
}

export async function listCollectionEntries(env, steamid) {
  return (await listCollectionRows(env, steamid)).map(mapCollectionRow);
}

export async function getCollectionRow(env, steamid, source, sourceId, external) {
  const ext = external === undefined ? null : (external ? 1 : 0);
  const row = ext === null
    ? await env.DB.prepare('SELECT * FROM collection_entries WHERE steamid = ? AND source = ? AND source_id = ? AND deleted = 0 ORDER BY external DESC LIMIT 1').bind(steamid, source, String(sourceId)).first()
    : await env.DB.prepare('SELECT * FROM collection_entries WHERE steamid = ? AND source = ? AND source_id = ? AND external = ?').bind(steamid, source, String(sourceId), ext).first();
  return row || null;
}

export async function getCollectionEntry(env, steamid, source, sourceId, external) {
  const row = await getCollectionRow(env, steamid, source, sourceId, external);
  return row && !row.deleted ? mapCollectionRow(row) : null;
}

function catalogKeyForEntry(entry) {
  if (!entry) return '';
  if (entry.steamAppid) return `steam:${entry.steamAppid}`;
  return entry.source === 'igdb' ? `igdb:${entry.sourceId}` : `steam:${entry.sourceId}`;
}
export { catalogKeyForEntry };

function safeSourceUrl(value) {
  const s = safeText(value, 300);
  if (!s) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:') return null;
    const host = u.hostname.toLowerCase();
    const ok = host === 'www.igdb.com' || host === 'igdb.com' || host === 'store.steampowered.com' || host === 'steamcommunity.com';
    return ok ? u.toString().slice(0, 300) : null;
  } catch { return null; }
}

function cleanListField(value, maxItems = 12) {
  let arr = value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) arr = parseJson(trimmed, []);
    else arr = trimmed.split(/[,;|]/);
  }
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const item of arr) {
    const s = safeText(item, 60);
    if (s && !out.includes(s)) out.push(s);
    if (out.length >= maxItems) break;
  }
  return out;
}

function normalizeRating(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 1 || n > 10) throw new DataError('Rating must be between 1 and 10', 400);
  return round1(n);
}

function normalizeHours(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 1000000) throw new DataError('Hours must be a positive number', 400);
  return round1(n);
}

function normalizeYear(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Math.trunc(Number(value));
  if (!Number.isFinite(n) || n < 1950 || n > 2100) return null;
  return n;
}

function normalizeCompleted(value, monthOnlyFlag) {
  if (value === null || value === undefined || value === '') return { completedDate: null, completedMonthOnly: false };
  const s = String(value).trim();
  let date;
  let monthOnly = false;
  if (/^\d{4}-\d{2}$/.test(s)) { date = `${s}-01`; monthOnly = true; }
  else if (/^\d{4}-\d{2}-\d{2}$/.test(s)) { date = s; if (monthOnlyFlag === true && s.slice(8, 10) === '01') monthOnly = true; }
  else throw new DataError('Invalid completion date', 400);
  const y = Number(date.slice(0, 4));
  const d = new Date(date + 'T12:00:00Z');
  if (!Number.isFinite(y) || y < 1950 || y > 2100 || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== date) {
    throw new DataError('Invalid completion date', 400);
  }
  return { completedDate: date, completedMonthOnly: monthOnly };
}

function validPositiveId(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n < 900000000 ? n : null;
}

function libMapOf(lib) {
  return new Map((lib?.games || []).map((g) => [Number(g.appid), g]));
}

/** Creates or updates a collection entry (owned Steam note, external copy or external game). */
export async function upsertCollectionEntry(env, steamid, lib, payload) {
  const libMap = libMapOf(lib);
  let source = String(payload?.source || '').trim().toLowerCase();
  let sourceId = String(payload?.sourceId ?? '').trim();
  if (source !== 'steam' && source !== 'igdb') throw new DataError('Invalid collection source', 400);
  if (!/^\d+$/.test(sourceId)) throw new DataError('Invalid game id', 400);

  let steamAppid = validPositiveId(payload?.steamAppid);
  let igdbId = source === 'igdb' ? Number(sourceId) : null;
  let external = 1;
  const forceExternalCopy = payload?.external === true;

  if (forceExternalCopy) {
    external = 1;
    if (source === 'steam') {
      const appid = validPositiveId(sourceId);
      if (!appid) throw new DataError('Invalid game id', 400);
      steamAppid = appid;
      sourceId = String(appid);
      igdbId = validPositiveId(payload?.igdbId) || null;
    } else {
      if (!validPositiveId(sourceId)) throw new DataError('Invalid game id', 400);
      igdbId = Number(sourceId);
    }
  } else if (source === 'steam') {
    const appid = validPositiveId(sourceId);
    if (!appid) throw new DataError('Invalid game id', 400);
    steamAppid = appid;
    sourceId = String(appid);
    igdbId = validPositiveId(payload?.igdbId) || igdbId;
    external = libMap.has(appid) ? 0 : 1;
  } else {
    // External IGDB game: if it is already owned on Steam, fold the edit into the owned entry.
    if (steamAppid && libMap.has(steamAppid)) {
      source = 'steam'; sourceId = String(steamAppid); external = 0;
    } else {
      if (!validPositiveId(sourceId)) throw new DataError('Invalid game id', 400);
      external = 1;
    }
  }

  const existingRow = await env.DB.prepare(
    'SELECT * FROM collection_entries WHERE steamid = ? AND source = ? AND source_id = ? AND external = ?'
  ).bind(steamid, source, sourceId, external).first();
  const existing = existingRow && !existingRow.deleted ? mapCollectionRow(existingRow) : (existingRow ? mapCollectionRow(existingRow) : null);
  const base = source === 'steam' ? (libMap.get(Number(sourceId)) || null) : null;

  let name = safeText(payload?.name, 200) || existing?.name || (base?.name ? safeText(base.name, 200) : '');
  if (!name && source === 'steam') name = `App ${sourceId}`;
  if (!name) throw new DataError('Game name is required', 400);

  const releaseYear = normalizeYear(payload?.releaseYear) ?? existing?.releaseYear ?? null;
  const coverImage = sanitizeAssetUrl(payload?.coverImage) || existing?.coverImage || (base?.coverImage ? sanitizeAssetUrl(base.coverImage) : null) || (source === 'steam' ? STEAM_COVER(Number(sourceId)) : null);
  const headerImage = sanitizeAssetUrl(payload?.headerImage) || existing?.headerImage || (base?.headerImage ? sanitizeAssetUrl(base.headerImage) : null) || (source === 'steam' ? STEAM_HEADER(Number(sourceId)) : null);
  const iconUrl = sanitizeAssetUrl(payload?.iconUrl) || existing?.iconUrl || (base?.iconUrl ? sanitizeAssetUrl(base.iconUrl) : null);
  const genres = payload?.genres !== undefined ? cleanListField(payload.genres) : (existing?.genres || []);
  const platforms = payload?.platforms !== undefined ? cleanListField(payload.platforms) : (existing?.platforms || []);
  const summary = payload?.summary !== undefined ? safeText(payload.summary, 2000) : (existing?.summary || (base?.summary ? safeText(base.summary, 2000) : ''));
  const sourceUrl = safeSourceUrl(payload?.sourceUrl) || existing?.sourceUrl || (source === 'steam' ? `https://store.steampowered.com/app/${sourceId}/` : null);

  if (payload?.status !== undefined) {
    const status = String(payload.status || '').trim();
    if (!COLLECTION_STATUSES.includes(status)) throw new DataError('Invalid status', 400);
  }
  const status = payload?.status !== undefined ? String(payload.status) : (existing?.status || 'played');
  const rating = payload?.rating !== undefined ? normalizeRating(payload.rating) : (existing?.rating ?? null);
  const review = payload?.review !== undefined ? safeText(payload.review, 4000) : (existing?.review || '');
  const notes = payload?.notes !== undefined ? safeText(payload.notes, 2000) : (existing?.notes || '');
  const platform = payload?.platform !== undefined ? safeText(payload.platform, 60) : (existing?.platform || '');
  let hours;
  let hoursOffset;
  if (payload?.hours !== undefined) {
    hours = normalizeHours(payload.hours);
    // Owned Steam games store the extra hours over current Steam playtime so the custom total keeps
    // growing with new playtime; external entries keep fixed manual hours.
    const steamHours = base ? round1(Number(base.playtimeMinutes || 0) / 60) : 0;
    hoursOffset = external === 0 && hours != null ? round1(hours - steamHours) : null;
  } else {
    hours = payload?.hours === null && existing == null ? null : (existing ? existing.hours : null);
    hoursOffset = external === 0 ? (existing?.hoursOffset ?? null) : null;
  }
  let completedDate = existing?.completedDate ?? null;
  let completedMonthOnly = existing?.completedMonthOnly ?? false;
  if (payload?.completedDate !== undefined) {
    const c = normalizeCompleted(payload.completedDate, payload.completedMonthOnly);
    completedDate = c.completedDate;
    completedMonthOnly = c.completedMonthOnly;
  }

  const now = Math.max(nowSec(), Number(existingRow?.updated_at || 0) + 1);
  const createdAt = Number(existingRow?.created_at || 0) || now;
  await env.DB.prepare(
    `INSERT INTO collection_entries (
       steamid, source, source_id, external, steam_appid, igdb_id, name, cover_url, header_url, icon_url,
       release_year, genres, platforms, summary, source_url, status, rating, review, notes, platform,
       hours, hours_offset, completed_date, completed_month_only, created_at, updated_at, deleted
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
     ON CONFLICT(steamid, source, source_id, external) DO UPDATE SET
       steam_appid = excluded.steam_appid, igdb_id = excluded.igdb_id, name = excluded.name,
       cover_url = excluded.cover_url, header_url = excluded.header_url, icon_url = excluded.icon_url,
       release_year = excluded.release_year, genres = excluded.genres, platforms = excluded.platforms,
       summary = excluded.summary, source_url = excluded.source_url, status = excluded.status,
       rating = excluded.rating, review = excluded.review, notes = excluded.notes, platform = excluded.platform,
       hours = excluded.hours, hours_offset = excluded.hours_offset, completed_date = excluded.completed_date,
       completed_month_only = excluded.completed_month_only, updated_at = excluded.updated_at, deleted = 0`
  ).bind(
    steamid, source, sourceId, external, steamAppid, igdbId, name, coverImage, headerImage, iconUrl,
    releaseYear, JSON.stringify(genres), JSON.stringify(platforms), summary, sourceUrl, status,
    rating, review, notes, platform, hours, hoursOffset, completedDate, completedMonthOnly ? 1 : 0, createdAt, now
  ).run();

  const row = await getCollectionRow(env, steamid, source, sourceId, external);
  const entries = await listCollectionEntries(env, steamid);
  return { entry: mapCollectionRow(row), entries };
}

export async function deleteCollectionEntry(env, steamid, source, sourceId, external) {
  if (source !== 'steam' && source !== 'igdb') throw new DataError('Invalid collection source', 400);
  const sid = String(sourceId);
  if (!/^\d+$/.test(sid)) throw new DataError('Invalid game id', 400);
  const deleteOne = async (ext) => {
    const row = await env.DB.prepare('SELECT * FROM collection_entries WHERE steamid = ? AND source = ? AND source_id = ? AND external = ? AND deleted = 0').bind(steamid, source, sid, ext ? 1 : 0).first();
    if (!row) return false;
    const at = Math.max(nowSec(), Number(row.updated_at || 0) + 1);
    await env.DB.prepare('UPDATE collection_entries SET deleted = 1, updated_at = ? WHERE steamid = ? AND source = ? AND source_id = ? AND external = ?').bind(at, steamid, source, sid, ext ? 1 : 0).run();
    return true;
  };
  let deleted = false;
  if (external === true || external === false) deleted = await deleteOne(external);
  else deleted = (await deleteOne(true)) || (await deleteOne(false));
  const entries = await listCollectionEntries(env, steamid);
  return { deleted, entries };
}

// =====================================================================
// Goals (Metas)
// =====================================================================
function validMonth(value) {
  const s = String(value ?? '').trim();
  if (!/^\d{4}-\d{2}$/.test(s)) throw new DataError('Invalid month', 400);
  const y = Number(s.slice(0, 4)); const m = Number(s.slice(5, 7));
  if (y < 2000 || y > 2100 || m < 1 || m > 12) throw new DataError('Invalid month', 400);
  return s;
}
function lastDayOfMonth(month) {
  const y = Number(month.slice(0, 4)); const m = Number(month.slice(5, 7));
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
}
function parseGoalRange(payload) {
  const startMonth = validMonth(payload?.startMonth ?? (payload?.startDate ? String(payload.startDate).slice(0, 7) : undefined));
  const endMonth = validMonth(payload?.endMonth ?? (payload?.endDate ? String(payload.endDate).slice(0, 7) : undefined));
  const startDate = `${startMonth}-01`;
  const endDate = lastDayOfMonth(endMonth);
  if (startDate > endDate) throw new DataError('The end month must be after the start month', 400);
  return { startMonth, endMonth, startDate, endDate };
}
function parseGoalTarget(value) {
  const n = Math.trunc(Number(value));
  if (!Number.isFinite(n) || n < 1 || n > 100000) throw new DataError('Target must be a positive number', 400);
  return n;
}
function goalStatus(count, target, startDate, endDate, today) {
  if (count >= target) return 'done';
  if (today < startDate) return 'upcoming';
  if (today > endDate) return 'missed';
  return 'active';
}

/** Lists goals with their completion progress computed from collection entries' completion dates. */
export async function listGoals(env, steamid, today) {
  const [goalsRes, compRes] = await Promise.all([
    env.DB.prepare('SELECT * FROM goals WHERE steamid = ? AND deleted = 0 ORDER BY created_at DESC').bind(steamid).all(),
    env.DB.prepare(
      `SELECT source, source_id, external, steam_appid, name, cover_url, header_url, icon_url, rating, completed_date, completed_month_only
       FROM collection_entries
       WHERE steamid = ? AND deleted = 0 AND completed_date IS NOT NULL AND completed_date != ''
       ORDER BY completed_date ASC, name COLLATE NOCASE ASC`
    ).bind(steamid).all(),
  ]);
  const entries = compRes.results || [];
  const order = { active: 0, upcoming: 1, missed: 2, done: 3 };
  const out = (goalsRes.results || []).map((g) => {
    const startDate = String(g.start_date || '');
    const endDate = String(g.end_date || '');
    const target = Number(g.target_count || 1);
    const games = entries
      .filter((e) => String(e.completed_date) >= startDate && String(e.completed_date) <= endDate)
      .map((e) => ({
        source: e.source, sourceId: String(e.source_id), steamAppid: e.steam_appid ? Number(e.steam_appid) : null,
        name: e.name, coverImage: e.cover_url || null, headerImage: e.header_url || null, iconUrl: e.icon_url || null,
        external: !!e.external, rating: e.rating != null ? Number(e.rating) : null, completedDate: String(e.completed_date),
        completedMonthOnly: !!e.completed_month_only,
      }));
    const completedCount = games.length;
    const status = goalStatus(completedCount, target, startDate, endDate, today);
    return {
      id: String(g.uid), title: g.title, startMonth: startDate.slice(0, 7), endMonth: endDate.slice(0, 7),
      startDate, endDate, targetCount: target, completedCount, remaining: Math.max(0, target - completedCount),
      pct: target > 0 ? Math.min(100, Math.round((completedCount / target) * 100)) : 0,
      status, games, createdAt: Number(g.created_at || 0), updatedAt: Number(g.updated_at || 0),
      _order: order[status] ?? 9,
    };
  });
  out.sort((a, b) => (a._order - b._order) || String(a.endDate).localeCompare(String(b.endDate)) || (b.createdAt - a.createdAt));
  return out.map(({ _order, ...goal }) => goal);
}

export async function createGoal(env, steamid, payload, today) {
  const title = safeText(payload?.title, 120);
  if (!title) throw new DataError('Title is required', 400);
  const range = parseGoalRange(payload);
  const targetCount = parseGoalTarget(payload?.targetCount);
  const now = nowSec();
  const uid = randomToken();
  await env.DB.prepare(
    'INSERT INTO goals (steamid, uid, title, start_date, end_date, target_count, created_at, updated_at, deleted) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)'
  ).bind(steamid, uid, title, range.startDate, range.endDate, targetCount, now, now).run();
  const goals = await listGoals(env, steamid, today);
  return { goal: goals.find((g) => g.id === uid) || null, goals };
}

export async function updateGoal(env, steamid, uid, payload, today) {
  const existing = await env.DB.prepare('SELECT * FROM goals WHERE steamid = ? AND uid = ? AND deleted = 0').bind(steamid, String(uid)).first();
  if (!existing) throw new DataError('Goal not found', 404);
  const title = safeText(payload?.title, 120) || existing.title;
  const range = parseGoalRange({
    startMonth: payload?.startMonth ?? (payload?.startDate ? String(payload.startDate).slice(0, 7) : undefined) ?? String(existing.start_date || '').slice(0, 7),
    endMonth: payload?.endMonth ?? (payload?.endDate ? String(payload.endDate).slice(0, 7) : undefined) ?? String(existing.end_date || '').slice(0, 7),
  });
  const targetCount = parseGoalTarget(payload?.targetCount ?? existing.target_count);
  const updatedAt = Math.max(nowSec(), Number(existing.updated_at || 0) + 1);
  await env.DB.prepare(
    'UPDATE goals SET title = ?, start_date = ?, end_date = ?, target_count = ?, updated_at = ? WHERE steamid = ? AND uid = ?'
  ).bind(title, range.startDate, range.endDate, targetCount, updatedAt, steamid, String(uid)).run();
  const goals = await listGoals(env, steamid, today);
  return { goal: goals.find((g) => g.id === String(uid)) || null, goals };
}

export async function deleteGoal(env, steamid, uid, today) {
  const existing = await env.DB.prepare('SELECT * FROM goals WHERE steamid = ? AND uid = ? AND deleted = 0').bind(steamid, String(uid)).first();
  if (!existing) return null;
  const updatedAt = Math.max(nowSec(), Number(existing.updated_at || 0) + 1);
  await env.DB.prepare('UPDATE goals SET deleted = 1, updated_at = ? WHERE steamid = ? AND uid = ?').bind(updatedAt, steamid, String(uid)).run();
  const goals = await listGoals(env, steamid, today);
  return { deleted: true, goals };
}

// =====================================================================
// Custom lists
// =====================================================================
const MAX_LISTS = 50;
const MAX_LIST_ITEMS = 300;

export function cleanListName(value) {
  return String(value ?? '').replace(/\u0000/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
}
function cleanListId(value) {
  const s = String(value ?? '').trim();
  if (!/^[1-9]\d{0,8}$/.test(s) || Number(s) >= 900000000) return null;
  return s;
}
function cleanPositiveInt(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n < 900000000 ? n : null;
}
export function canonicalListKey(external, source, sourceId) {
  return external ? `ext:${source}:${sourceId}` : `owned:steam:${sourceId}`;
}

export function normalizeListItem(raw, now = nowSec(), fallbackAddedAt = now) {
  if (!raw || typeof raw !== 'object') return null;
  const source = raw.source === 'steam' ? 'steam' : (raw.source === 'igdb' ? 'igdb' : null);
  if (!source) return null;
  const sourceId = cleanListId(raw.sourceId ?? raw.source_id);
  if (!sourceId) return null;
  let external = true;
  if (raw.external === false || raw.external === 0 || raw.external === '0' || raw.external === 'false') external = false;
  if (!external && source !== 'steam') return null;
  const name = String(raw.name ?? '').replace(/\u0000/g, '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!name) return null;
  const steamAppid = external
    ? (cleanPositiveInt(raw.steamAppid ?? raw.steam_appid) ?? (source === 'steam' ? Number(sourceId) : null))
    : Number(sourceId);
  const igdbId = source === 'igdb' ? Number(sourceId) : cleanPositiveInt(raw.igdbId ?? raw.igdb_id);
  const rawAdded = Number(raw.addedAt ?? raw.added_at);
  const addedAt = Number.isFinite(rawAdded) && rawAdded >= 1
    ? Math.min(Math.trunc(rawAdded), now + 300)
    : Math.max(1, Math.trunc(fallbackAddedAt || now) || 1);
  return {
    key: canonicalListKey(external, source, sourceId),
    source, sourceId, external,
    steamAppid: steamAppid || null,
    igdbId: igdbId || null,
    name,
    coverImage: sanitizeAssetUrl(raw.coverImage ?? raw.cover_url),
    headerImage: sanitizeAssetUrl(raw.headerImage ?? raw.header_url),
    iconUrl: sanitizeAssetUrl(raw.iconUrl ?? raw.icon_url),
    addedAt,
  };
}

export function normalizeListItems(raw, now = nowSec(), fallbackAddedAt = now) {
  if (!Array.isArray(raw)) return null;
  const items = [];
  const seen = new Set();
  for (const itemRaw of raw) {
    const item = normalizeListItem(itemRaw, now, fallbackAddedAt);
    if (!item || seen.has(item.key)) continue;
    seen.add(item.key);
    items.push(item);
    if (items.length >= MAX_LIST_ITEMS) break;
  }
  return items;
}

export function parseListData(data, now = nowSec()) {
  if (typeof data !== 'string' || !data) return [];
  try {
    const parsed = JSON.parse(data);
    return normalizeListItems(parsed, now) || [];
  } catch { return []; }
}

function mapListRow(row) {
  return {
    id: String(row.uid),
    syncId: String(row.uid),
    name: String(row.name || ''),
    items: parseListData(row.items),
    createdAt: Number(row.created_at || 0),
    updatedAt: Number(row.updated_at || 0),
  };
}

async function findListRow(env, steamid, uid) {
  return (await env.DB.prepare('SELECT * FROM user_lists WHERE steamid = ? AND uid = ? AND deleted = 0').bind(steamid, String(uid)).first()) || null;
}

export async function listLists(env, steamid) {
  const res = await env.DB.prepare('SELECT * FROM user_lists WHERE steamid = ? AND deleted = 0 ORDER BY created_at DESC, uid DESC').bind(steamid).all();
  return (res.results || []).map(mapListRow);
}

export async function createList(env, steamid, payload) {
  const name = cleanListName(payload?.name);
  if (!name) throw new DataError('List name is required', 400);
  const countRow = await env.DB.prepare('SELECT COUNT(*) AS c FROM user_lists WHERE steamid = ? AND deleted = 0').bind(steamid).first();
  if (Number(countRow?.c || 0) >= MAX_LISTS) throw new DataError(`You can have at most ${MAX_LISTS} lists`, 400);
  const now = nowSec();
  const uid = randomToken();
  await env.DB.prepare(
    'INSERT INTO user_lists (steamid, uid, name, items, created_at, updated_at, deleted) VALUES (?, ?, ?, ?, ?, ?, 0)'
  ).bind(steamid, uid, name, '[]', now, now).run();
  const row = await findListRow(env, steamid, uid);
  return mapListRow(row);
}

export async function updateList(env, steamid, uid, payload) {
  const row = await findListRow(env, steamid, uid);
  if (!row) throw new DataError('List not found', 404, 'not_found');
  const name = cleanListName(payload?.name ?? row.name);
  if (!name) throw new DataError('List name is required', 400);
  const updatedAt = Math.max(nowSec(), Number(row.updated_at || 0) + 1);
  await env.DB.prepare('UPDATE user_lists SET name = ?, updated_at = ? WHERE steamid = ? AND uid = ?').bind(name, updatedAt, steamid, String(uid)).run();
  return mapListRow(await findListRow(env, steamid, uid));
}

export async function deleteList(env, steamid, uid) {
  const row = await findListRow(env, steamid, uid);
  if (!row) return false;
  const updatedAt = Math.max(nowSec(), Number(row.updated_at || 0) + 1);
  await env.DB.prepare('UPDATE user_lists SET deleted = 1, updated_at = ? WHERE steamid = ? AND uid = ?').bind(updatedAt, steamid, String(uid)).run();
  return true;
}

function hydrateListItem(libMap, entries, raw) {
  const now = nowSec();
  const item = normalizeListItem(raw, now);
  if (!item) throw new DataError('Invalid list game', 400, 'invalid_input');
  if (!item.external) {
    const appid = Number(item.sourceId);
    const owned = libMap.get(appid);
    if (!owned) throw new DataError('Game not found in your library', 404, 'not_found');
    return {
      ...item,
      source: 'steam', sourceId: String(owned.appid), external: false,
      steamAppid: Number(owned.appid), igdbId: null,
      name: String(owned.name || item.name || `App ${owned.appid}`).slice(0, 200),
      coverImage: sanitizeAssetUrl(owned.coverImage) || item.coverImage,
      headerImage: sanitizeAssetUrl(owned.headerImage) || item.headerImage,
      iconUrl: sanitizeAssetUrl(owned.iconUrl) || item.iconUrl,
    };
  }
  const saved = entries.find((e) => e.external && e.source === item.source && e.sourceId === item.sourceId);
  if (saved) {
    return {
      ...item,
      name: String(saved.name || item.name).slice(0, 200),
      coverImage: sanitizeAssetUrl(saved.coverImage) || item.coverImage,
      headerImage: sanitizeAssetUrl(saved.headerImage) || item.headerImage,
      iconUrl: sanitizeAssetUrl(saved.iconUrl) || item.iconUrl,
      steamAppid: item.steamAppid || (saved.steamAppid ? Number(saved.steamAppid) : null),
    };
  }
  return item;
}

export async function addListItem(env, steamid, uid, payload, lib) {
  const row = await findListRow(env, steamid, uid);
  if (!row) throw new DataError('List not found', 404, 'not_found');
  const items = parseListData(row.items);
  const libMap = libMapOf(lib);
  const entries = await listCollectionEntries(env, steamid);
  const item = hydrateListItem(libMap, entries, payload);
  const existing = items.find((x) => x.key === item.key);
  if (existing) return { list: mapListRow(row), item: existing, added: false };
  if (items.length >= MAX_LIST_ITEMS) throw new DataError(`A list can hold at most ${MAX_LIST_ITEMS} games`, 400);
  const now = nowSec();
  const addedItem = { ...item, addedAt: now };
  const next = [...items, addedItem];
  const updatedAt = Math.max(now, Number(row.updated_at || 0) + 1);
  await env.DB.prepare('UPDATE user_lists SET items = ?, updated_at = ? WHERE steamid = ? AND uid = ?').bind(JSON.stringify(next), updatedAt, steamid, String(uid)).run();
  return { list: mapListRow(await findListRow(env, steamid, uid)), item: addedItem, added: true };
}

export async function removeListItem(env, steamid, uid, keyRaw) {
  const row = await findListRow(env, steamid, uid);
  if (!row) throw new DataError('List not found', 404, 'not_found');
  const key = String(keyRaw || '').trim();
  if (!key) throw new DataError('Invalid list game', 400, 'invalid_input');
  const items = parseListData(row.items);
  const next = items.filter((x) => x.key !== key);
  if (next.length === items.length) throw new DataError('Game not found in this list', 404, 'not_found');
  const updatedAt = Math.max(nowSec(), Number(row.updated_at || 0) + 1);
  await env.DB.prepare('UPDATE user_lists SET items = ?, updated_at = ? WHERE steamid = ? AND uid = ?').bind(JSON.stringify(next), updatedAt, steamid, String(uid)).run();
  return mapListRow(await findListRow(env, steamid, uid));
}

export async function moveListItem(env, steamid, sourceUid, payload) {
  const key = String(payload?.key || '').trim();
  const targetUid = String(payload?.targetListId ?? payload?.targetId ?? '').trim();
  if (!key) throw new DataError('Invalid list game', 400, 'invalid_input');
  if (!targetUid) throw new DataError('Invalid destination list', 400, 'invalid_input');
  if (targetUid === String(sourceUid)) throw new DataError('Choose a different list', 400, 'invalid_input');
  const sourceRow = await findListRow(env, steamid, sourceUid);
  if (!sourceRow) throw new DataError('List not found', 404, 'not_found');
  const targetRow = await findListRow(env, steamid, targetUid);
  if (!targetRow) throw new DataError('Destination list not found', 404, 'not_found');
  const sourceItems = parseListData(sourceRow.items);
  const item = sourceItems.find((x) => x.key === key);
  if (!item) throw new DataError('Game not found in this list', 404, 'not_found');
  const targetItems = parseListData(targetRow.items);
  const alreadyInTarget = targetItems.some((x) => x.key === key);
  if (!alreadyInTarget && targetItems.length >= MAX_LIST_ITEMS) throw new DataError(`A list can hold at most ${MAX_LIST_ITEMS} games`, 400);
  const now = nowSec();
  const sourceUpdatedAt = Math.max(now, Number(sourceRow.updated_at || 0) + 1);
  const targetUpdatedAt = Math.max(now, Number(targetRow.updated_at || 0) + 1);
  const nextSource = sourceItems.filter((x) => x.key !== key);
  const nextTarget = alreadyInTarget ? targetItems : [...targetItems, { ...item, addedAt: now }];
  await env.DB.prepare('UPDATE user_lists SET items = ?, updated_at = ? WHERE steamid = ? AND uid = ?').bind(JSON.stringify(nextSource), sourceUpdatedAt, steamid, String(sourceUid)).run();
  await env.DB.prepare('UPDATE user_lists SET items = ?, updated_at = ? WHERE steamid = ? AND uid = ?').bind(JSON.stringify(nextTarget), targetUpdatedAt, steamid, targetUid).run();
  return {
    source: mapListRow(await findListRow(env, steamid, sourceUid)),
    target: mapListRow(await findListRow(env, steamid, targetUid)),
    item,
    alreadyInTarget,
  };
}

/** Local picker for the "Añadir juegos" modal: owned Steam library + external collection entries. */
export async function pickerLibrary(lib, entries, rawQuery, rawYear) {
  const q = normSearch(String(rawQuery || '').trim().slice(0, 100));
  const yearNum = Number(rawYear);
  const year = Number.isInteger(yearNum) && yearNum >= 1970 && yearNum <= 2100 ? yearNum : null;
  const yearOf = (v) => { const m = /\b(19|20)\d{2}\b/.exec(String(v || '')); return m ? Number(m[0]) : null; };
  const now = nowSec();
  const ownedAppids = new Set();
  const items = [];
  for (const g of lib?.games || []) {
    ownedAppids.add(Number(g.appid));
    const item = normalizeListItem({
      source: 'steam', sourceId: String(g.appid), external: false, steamAppid: g.appid, igdbId: null,
      name: g.name || `App ${g.appid}`, coverImage: g.coverImage, headerImage: g.headerImage, iconUrl: g.iconUrl, addedAt: now,
    }, now, now);
    if (item) items.push({ ...item, releaseYear: g.releaseYear != null ? Number(g.releaseYear) : yearOf(g.releaseDate) });
  }
  for (const e of entries || []) {
    if (!e.external) continue;
    const appid = Number(e.steamAppid || (e.source === 'steam' ? e.sourceId : 0));
    if (appid && ownedAppids.has(appid)) continue;
    const item = normalizeListItem({
      source: e.source, sourceId: e.sourceId, external: true, steamAppid: e.steamAppid, igdbId: e.igdbId,
      name: e.name, coverImage: e.coverImage, headerImage: e.headerImage, iconUrl: e.iconUrl, addedAt: now,
    }, now, now);
    if (item) items.push({ ...item, releaseYear: e.releaseYear != null ? Number(e.releaseYear) : null });
  }
  const seen = new Set();
  const unique = items.filter((it) => (seen.has(it.key) ? false : (seen.add(it.key), true)));
  const byYear = year != null ? unique.filter((it) => it.releaseYear === year) : unique;
  const filtered = q ? byYear.filter((it) => normSearch(it.name).includes(q)) : byYear;
  filtered.sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base', numeric: true }));
  return { games: filtered.slice(0, 80), total: filtered.length };
}

// =====================================================================
// Playground: Versus draw from the user's whole repertoire with filters
// (random, most played, best personal rating). Ratings come from guire-cloud.
// =====================================================================
function playgroundPool(lib, entries, ratings) {
  const appRatings = ratings && ratings.appids && typeof ratings.appids === 'object' ? ratings.appids : {};
  const keyRatings = ratings && ratings.gameKeys && typeof ratings.gameKeys === 'object' ? ratings.gameKeys : {};
  const ownedAppids = new Set();
  const ownedEntries = new Map();
  for (const e of entries || []) {
    if (e.external) continue;
    const appid = Number(e.steamAppid || (e.source === 'steam' ? e.sourceId : 0));
    if (appid) ownedEntries.set(appid, e);
  }
  const pool = [];
  for (const g of lib?.games || []) {
    const appid = Number(g.appid);
    if (!Number.isInteger(appid) || appid <= 0) continue;
    ownedAppids.add(appid);
    const item = normalizeFavoriteItem({
      owned: true, source: 'steam', sourceId: String(appid), name: g.name || `App ${appid}`,
      coverImage: g.coverImage, headerImage: g.headerImage, iconUrl: g.iconUrl,
    });
    if (!item) continue;
    const minutes = Math.max(0, Number(g.playtimeMinutes ?? g.playtime_forever ?? 0) || 0);
    const ownedEntry = ownedEntries.get(appid);
    const offsetHours = Number(ownedEntry?.hoursOffset ?? ownedEntry?.hours_offset ?? 0) || 0;
    const hours = Math.max(0, minutes / 60 + offsetHours);
    const rawRating = appRatings[String(appid)];
    const rating = rawRating != null && Number.isFinite(Number(rawRating)) ? Number(rawRating) : null;
    pool.push({ game: item, hours, rating });
  }
  for (const e of entries || []) {
    if (!e.external) continue;
    const appid = Number(e.steamAppid || (e.source === 'steam' ? e.sourceId : 0));
    if (appid && ownedAppids.has(appid)) continue;
    const item = normalizeFavoriteItem({
      owned: false, source: e.source, sourceId: e.sourceId, steamAppid: e.steamAppid, igdbId: e.igdbId,
      name: e.name, coverImage: e.coverImage, headerImage: e.headerImage, iconUrl: e.iconUrl,
    });
    if (!item) continue;
    const hours = Math.max(0, Number(e.hours ?? e.hoursOffset ?? 0) || 0);
    const ratingKeys = appid ? [`steam:${appid}`] : [];
    if (e.source === 'igdb') ratingKeys.push(`igdb:${e.sourceId}`); else ratingKeys.push(`steam:${e.sourceId}`);
    let rating = null;
    for (const k of ratingKeys) {
      if (keyRatings[k] != null && Number.isFinite(Number(keyRatings[k]))) { rating = Number(keyRatings[k]); break; }
    }
    if (rating == null && appid && appRatings[String(appid)] != null && Number.isFinite(Number(appRatings[String(appid)]))) {
      rating = Number(appRatings[String(appid)]);
    }
    if (rating == null && e.rating != null && Number.isFinite(Number(e.rating))) rating = Number(e.rating);
    pool.push({ game: item, hours, rating });
  }
  const seen = new Set();
  return pool.filter((it) => (seen.has(it.game.key) ? false : (seen.add(it.game.key), true)));
}

function sortByHours(list) {
  return list.filter((it) => it.hours > 0)
    .sort((a, b) => b.hours - a.hours || a.game.name.localeCompare(b.game.name, 'es', { sensitivity: 'base', numeric: true }));
}

function sortByRating(list) {
  return list.filter((it) => it.rating != null && it.rating > 0)
    .sort((a, b) => Number(b.rating) - Number(a.rating) || b.hours - a.hours || a.game.name.localeCompare(b.game.name, 'es', { sensitivity: 'base', numeric: true }));
}

export function playgroundRandomGames(lib, entries, sizeRaw, filterRaw, ratings) {
  const sizeNum = Number(sizeRaw);
  const size = sizeNum === 32 ? 32 : (sizeNum === 16 ? 16 : (sizeNum === 8 ? 8 : 16));
  const filter = filterRaw === 'hours' || filterRaw === 'rating' ? filterRaw : 'random';
  const unique = playgroundPool(lib, entries, ratings);
  let eligible = unique;
  if (filter === 'hours') eligible = sortByHours(unique);
  else if (filter === 'rating') eligible = sortByRating(unique);
  const total = unique.length;
  const eligibleTotal = eligible.length;
  if (eligibleTotal < size) return { games: [], total, eligible: eligibleTotal, size, filter };
  const chosen = filter === 'random' ? unique.map((it) => it.game) : eligible.slice(0, size).map((it) => it.game);
  for (let i = chosen.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [chosen[i], chosen[j]] = [chosen[j], chosen[i]];
  }
  return { games: chosen.slice(0, size), total, eligible: eligibleTotal, size, filter };
}

// Playground Guerra de OSTs: priority list of candidate games for auto modes
// (random from the whole repertoire, most played, or best personal rating).
// The cloud draw walks this list, skipping games without YouTube songs, and picks the final set.
export function playgroundOstCandidates(lib, entries, filterRaw, ratings) {
  const filter = filterRaw === 'hours' || filterRaw === 'rating' ? filterRaw : 'random';
  const unique = playgroundPool(lib, entries, ratings);
  let list;
  if (filter === 'hours') list = sortByHours(unique);
  else if (filter === 'rating') list = sortByRating(unique);
  else {
    list = [...unique];
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
  }
  return { games: list.slice(0, 32).map((it) => it.game), total: unique.length, eligible: list.length, filter };
}

// =====================================================================
// Top 5 favorites (profile_favorites - LWW by updatedAt like the cloud sync)
// =====================================================================
function normalizeFavoriteItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const source = raw.source === 'igdb' ? 'igdb' : (raw.source === 'steam' ? 'steam' : null);
  if (!source) return null;
  const owned = raw.owned === true || raw.owned === 1 || raw.owned === 'true';
  if (owned && source !== 'steam') return null;
  const sourceId = cleanListId(raw.sourceId ?? raw.source_id);
  if (!sourceId) return null;
  const name = String(raw.name ?? '').trim().replace(/\s+/g, ' ').slice(0, 200);
  if (!name) return null;
  const appidFromSource = source === 'steam' ? Number(sourceId) : null;
  const steamAppid = cleanPositiveInt(raw.steamAppid ?? raw.steam_appid) ?? (appidFromSource && appidFromSource < 900000000 ? appidFromSource : null);
  const igdbId = cleanPositiveInt(raw.igdbId ?? raw.igdb_id) ?? (source === 'igdb' ? Number(sourceId) : null);
  return {
    key: owned ? `owned:steam:${sourceId}` : `ext:${source}:${sourceId}`,
    owned, source, sourceId, name,
    coverImage: sanitizeAssetUrl(raw.coverImage ?? raw.cover_url),
    headerImage: sanitizeAssetUrl(raw.headerImage ?? raw.header_url),
    iconUrl: sanitizeAssetUrl(raw.iconUrl ?? raw.icon_url),
    steamAppid, igdbId,
  };
}

function normalizeFavorites(itemsRaw, favoriteKeyRaw) {
  if (!Array.isArray(itemsRaw)) throw new DataError('Invalid favorites list', 400);
  if (itemsRaw.length > 5) throw new DataError('Top 5 allows at most 5 games', 400);
  const items = [];
  const seen = new Set();
  for (const raw of itemsRaw) {
    const item = normalizeFavoriteItem(raw);
    if (!item) throw new DataError('Invalid favorite game', 400);
    if (seen.has(item.key)) continue;
    seen.add(item.key);
    items.push(item);
  }
  let favoriteKey = favoriteKeyRaw != null ? String(favoriteKeyRaw) : null;
  if (favoriteKey && !seen.has(favoriteKey)) favoriteKey = null;
  return { items, favoriteKey };
}

export async function loadFavorites(env, steamid) {
  const row = await env.DB.prepare('SELECT data, favorite_key, updated_at FROM profile_favorites WHERE steamid = ?').bind(steamid).first();
  if (!row) return { items: [], favoriteKey: null, updatedAt: 0 };
  try {
    const parsed = JSON.parse(String(row.data || '[]'));
    const normalized = normalizeFavorites(Array.isArray(parsed) ? parsed : [], row.favorite_key);
    return { items: normalized.items, favoriteKey: normalized.favoriteKey, updatedAt: Number(row.updated_at || 0) };
  } catch {
    return { items: [], favoriteKey: null, updatedAt: Number(row.updated_at || 0) };
  }
}

export async function saveFavorites(env, steamid, payload) {
  const normalized = normalizeFavorites(payload?.items, payload?.favoriteKey);
  const existing = await env.DB.prepare('SELECT updated_at FROM profile_favorites WHERE steamid = ?').bind(steamid).first();
  const clientTs = Math.trunc(Number(payload?.updatedAt) || 0);
  const now = nowSec();
  const prev = Number(existing?.updated_at || 0);
  // The desktop sends an explicit timestamp (LWW); a newer valid client timestamp wins, otherwise
  // the edit bumps past the stored version so it propagates to other devices on the next sync.
  const updatedAt = (clientTs > prev && clientTs <= now + 300) ? clientTs : Math.max(now, prev + 1);
  await env.DB.prepare(
    `INSERT INTO profile_favorites (steamid, data, favorite_key, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(steamid) DO UPDATE SET data = excluded.data, favorite_key = excluded.favorite_key, updated_at = excluded.updated_at`
  ).bind(steamid, JSON.stringify(normalized.items), normalized.favoriteKey, updatedAt).run();
  return { items: normalized.items, favoriteKey: normalized.favoriteKey, updatedAt };
}

// =====================================================================
// Catalog search: Steam store (public) + IGDB (via guire-cloud)
// =====================================================================
const STEAM_LANG = { es: 'spanish', en: 'english', pt: 'portuguese', fr: 'french', de: 'german' };

async function steamStoreSearch(env, q, lang) {
  const key = `steamsearch:v1:${lang}:${q.toLowerCase()}`;
  const hit = await cacheRead(env, key);
  if (Array.isArray(hit)) return hit;
  try {
    const u = new URL('https://store.steampowered.com/api/storesearch/');
    u.searchParams.set('term', q);
    u.searchParams.set('cc', 'PE');
    u.searchParams.set('l', STEAM_LANG[lang] || 'english');
    const res = await fetch(u.toString(), { headers: { 'user-agent': 'Mozilla/5.0 (compatible; GuireWeb/0.2)' }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return [];
    const data = await res.json();
    const items = (Array.isArray(data?.items) ? data.items : []).filter((it) => !it?.type || it.type === 'app').slice(0, 30);
    const ids = [];
    for (const it of items) {
      const id = Number(it?.id);
      if (Number.isInteger(id) && id > 0 && id < 900000000 && !ids.includes(id)) ids.push(id);
    }
    if (!ids.length) { await cacheWrite(env, key, [], 300); return []; }
    const { resolveArt } = await import('./web-core.js');
    const artMap = await resolveArt(env, ids);
    const out = [];
    const seen = new Set();
    for (const it of items) {
      const id = Number(it?.id);
      if (!id || seen.has(id)) continue;
      const art = artMap.get(id);
      seen.add(id);
      out.push({
        source: 'steam', sourceId: String(id), steamAppid: id, igdbId: null,
        name: String(art?.name && !art.fallback ? art.name : (it.name || `App ${id}`)).slice(0, 200),
        coverImage: art?.cover || STEAM_COVER(id),
        headerImage: art?.header || STEAM_HEADER(id),
        iconUrl: null,
        releaseYear: null,
        genres: [],
        platforms: ['PC'],
        summary: art?.summary || '',
        communityRating: null,
        sourceUrl: `https://store.steampowered.com/app/${id}/`,
      });
      if (out.length >= 24) break;
    }
    await cacheWrite(env, key, out, 300);
    return out;
  } catch {
    return [];
  }
}

export async function catalogSearch(env, request, q, lang, rawYear, rawOffset) {
  const query = String(q || '').trim().slice(0, 100);
  const yearNum = Number(rawYear);
  const year = Number.isInteger(yearNum) && yearNum >= 1950 && yearNum <= 2100 ? yearNum : null;
  const offsetNum = Number(rawOffset);
  const offset = Number.isInteger(offsetNum) && offsetNum > 0 && offsetNum <= 10000 ? offsetNum : 0;
  const pageOffset = query ? 0 : offset;
  const sources = {
    steam: { ok: true, count: 0 },
    // No search yet: do not claim IGDB is unconfigured (that note is only meaningful after a real search).
    igdb: { linked: true, configured: null, ok: true, count: 0 },
  };
  if (!query && !year) return { ok: true, games: [], sources, hasMore: false, offset: 0 };

  const [steamGamesAll, igdbRes] = await Promise.all([
    query ? steamStoreSearch(env, query, lang) : Promise.resolve([]),
    cloudJson(env, request, '/igdb/search', { method: 'POST', body: { q: query, limit: query ? 24 : 50, ...(year ? { year } : {}), ...(pageOffset ? { offset: pageOffset } : {}) } }),
  ]);
  const steamGames = year != null ? steamGamesAll.filter((g) => Number(g?.releaseYear) === year) : steamGamesAll;
  sources.steam = { ok: true, count: steamGames.length };
  let igdbGames = [];
  if (igdbRes.status === 503) {
    sources.igdb = { linked: true, configured: false, ok: false, count: 0 };
  } else if (igdbRes.ok && Array.isArray(igdbRes.data?.games)) {
    igdbGames = igdbRes.data.games;
    sources.igdb = { linked: true, configured: igdbRes.data.configured !== false, ok: true, count: igdbGames.length };
  } else {
    sources.igdb = { linked: true, configured: true, ok: false, count: 0 };
  }
  const steamIds = new Set(steamGames.map((g) => Number(g.steamAppid)));
  const normName = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const steamNames = new Set(steamGames.map((g) => normName(g.name)));
  const merged = [...steamGames];
  for (const g of igdbGames) {
    if (!g || !g.sourceId) continue;
    // Skip IGDB duplicates of a Steam store result (same appid or same title).
    if (g.steamAppid && steamIds.has(Number(g.steamAppid)) && steamNames.has(normName(g.name))) continue;
    merged.push({
      source: 'igdb', sourceId: String(g.sourceId), steamAppid: g.steamAppid || null, igdbId: Number(g.igdbId || g.sourceId),
      name: String(g.name || 'Untitled').slice(0, 200),
      coverImage: sanitizeAssetUrl(g.coverImage) || null,
      headerImage: sanitizeAssetUrl(g.headerImage) || null,
      iconUrl: null,
      releaseYear: g.releaseYear || null,
      genres: Array.isArray(g.genres) ? g.genres.slice(0, 8) : [],
      platforms: Array.isArray(g.platforms) ? g.platforms.slice(0, 12) : [],
      summary: String(g.summary || '').slice(0, 1500),
      communityRating: g.communityRating ?? null,
      sourceUrl: g.sourceUrl || `https://www.igdb.com/games/${g.sourceId}`,
    });
  }
  void steamIds;
  const hasMore = !query && igdbRes.ok && !!igdbRes.data?.hasMore;
  return { ok: true, games: merged, sources, hasMore, offset: pageOffset };
}
