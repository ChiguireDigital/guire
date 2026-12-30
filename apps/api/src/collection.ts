import { all, get, run, tx, cacheGet, cacheSet, nowSec } from './db.ts';
import { hasCloudSync, searchCloudIgdb, getCloudIgdbStatus, getCloudIgdbGame } from './cloud.ts';
import { getStoreItems, storeAssetUrl } from './steam.ts';
import { safeAssetUrl } from './assets.ts';

/**
 * Personal collection (0.14.0): the user's lifelong game repertoire, beyond the Steam library.
 * Owned Steam games keep their playtime/achievements from Steam and can store personal notes;
 * games from other platforms/storefronts are added from the global catalog (IGDB + Steam store).
 */

export type CollectionEntry = {
  source: 'steam' | 'igdb';
  sourceId: string;
  steamAppid: number | null;
  igdbId: number | null;
  name: string;
  coverImage: string | null;
  headerImage: string | null;
  iconUrl: string | null;
  releaseYear: number | null;
  genres: string[];
  platforms: string[];
  summary: string;
  sourceUrl: string | null;
  external: boolean;
  status: string;
  rating: number | null;
  review: string;
  notes: string;
  platform: string;
  hours: number | null;
  /** Extra hours added to current Steam playtime for owned Steam games with custom hours (null = not custom). */
  hoursOffset: number | null;
  completedDate: string | null;
  completedMonthOnly: boolean;
  createdAt: number;
  updatedAt: number;
};

export const COLLECTION_STATUSES = ['played', 'playing', 'completed', 'backlog', 'wishlist', 'dropped'];

export class CollectionError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function parseJson<T>(s: any, fallback: T): T {
  if (typeof s !== 'string' || !s) return fallback;
  try { return JSON.parse(s) as T; } catch { return fallback; }
}

function safeText(value: any, max: number): string {
  return String(value ?? '').replace(/\u0000/g, '').trim().slice(0, max);
}

function safeSourceUrl(value: any): string | null {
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

function safeCompanyUrl(value: any): string | null {
  const s = safeText(value, 300);
  if (!s) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (u.username || u.password) return null;
    return u.toString().slice(0, 300);
  } catch { return null; }
}

function companyNames(...lists: any[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const list of lists) {
    for (const item of (Array.isArray(list) ? list : [])) {
      const raw = typeof item === 'string' ? item : (item && typeof item === 'object' ? item.name : '');
      const name = safeText(raw, 100).replace(/\s+/g, ' ');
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

function cleanList(value: any, maxItems = 12): string[] {
  let arr: any = value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) arr = parseJson<any>(trimmed, []);
    else arr = trimmed.split(/[,;|]/);
  }
  if (!Array.isArray(arr)) return [];
  const out: string[] = [];
  for (const item of arr) {
    const s = safeText(item, 60);
    if (s && !out.includes(s)) out.push(s);
    if (out.length >= maxItems) break;
  }
  return out;
}

function normalizeRating(value: any): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 1 || n > 10) throw new CollectionError('Rating must be between 1 and 10', 400);
  return Math.round(n * 10) / 10;
}

function normalizeHours(value: any): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 1000000) throw new CollectionError('Hours must be a positive number', 400);
  return Math.round(n * 10) / 10;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** Current Steam hours (one decimal) for an owned game, or 0 when it is not in the local library. */
function steamHoursFor(userId: number, appid: number): number {
  const row: any = get('SELECT playtime_forever FROM user_games WHERE user_id = ? AND appid = ?', userId, appid);
  return round1(Number(row?.playtime_forever || 0) / 60);
}

function normalizeYear(value: any): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Math.trunc(Number(value));
  if (!Number.isFinite(n) || n < 1950 || n > 2100) return null;
  return n;
}

/**
 * Normalizes a completion date. Accepts:
 *  - "YYYY-MM" (month only; stored as YYYY-MM-01 with completedMonthOnly = true)
 *  - "YYYY-MM-DD" (full date; completedMonthOnly = true only when the caller explicitly asks for it
 *    and the day is 01, so an explicit day 1 is kept as a real day)
 */
function normalizeCompleted(value: any, monthOnlyFlag?: any): { completedDate: string | null; completedMonthOnly: boolean } {
  if (value === null || value === undefined || value === '') return { completedDate: null, completedMonthOnly: false };
  const s = String(value).trim();
  let date: string;
  let monthOnly = false;
  if (/^\d{4}-\d{2}$/.test(s)) {
    date = `${s}-01`;
    monthOnly = true;
  } else if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    date = s;
    if (monthOnlyFlag === true && s.slice(8, 10) === '01') monthOnly = true;
  } else {
    throw new CollectionError('Invalid completion date', 400);
  }
  const y = Number(date.slice(0, 4));
  const d = new Date(date + 'T12:00:00Z');
  if (!Number.isFinite(y) || y < 1950 || y > 2100 || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== date) {
    throw new CollectionError('Invalid completion date', 400);
  }
  return { completedDate: date, completedMonthOnly: monthOnly };
}

function validPositiveId(value: any): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n < 900000000 ? n : null;
}

function steamHeader(appid: number): string {
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/header.jpg`;
}

function steamCover(appid: number): string {
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_600x900.jpg`;
}

export function mapCollectionRow(row: any): CollectionEntry {
  return {
    source: row.source === 'igdb' ? 'igdb' : 'steam',
    sourceId: String(row.source_id),
    steamAppid: row.steam_appid ? Number(row.steam_appid) : null,
    igdbId: row.igdb_id ? Number(row.igdb_id) : null,
    name: row.name,
    coverImage: row.cover_url || null,
    headerImage: row.header_url || null,
    iconUrl: row.icon_url || null,
    releaseYear: row.release_year ? Number(row.release_year) : null,
    genres: parseJson<string[]>(row.genres, []),
    platforms: parseJson<string[]>(row.platforms, []),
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

export function listCollection(userId: number): CollectionEntry[] {
  const rows = all('SELECT * FROM collection_entries WHERE user_id = ? ORDER BY updated_at DESC, name COLLATE NOCASE ASC', userId);
  return rows.map(mapCollectionRow);
}

export function getCollectionEntry(userId: number, source: string, sourceId: string, external?: boolean): CollectionEntry | null {
  const row = external === undefined
    ? get('SELECT * FROM collection_entries WHERE user_id = ? AND source = ? AND source_id = ? ORDER BY external DESC LIMIT 1', userId, source, sourceId)
    : get('SELECT * FROM collection_entries WHERE user_id = ? AND source = ? AND source_id = ? AND external = ?', userId, source, sourceId, external ? 1 : 0);
  return row ? mapCollectionRow(row) : null;
}

function isSteamOwned(userId: number, appid: number): boolean {
  return !!get('SELECT 1 AS x FROM user_games WHERE user_id = ? AND appid = ?', userId, appid);
}

function baseSteamGame(appid: number): any | null {
  return get('SELECT * FROM games WHERE appid = ?', appid) || null;
}

/**
 * Adds or updates a personal collection entry. Identity rules:
 *  - Steam library games → source 'steam', external = 0 (notes/review attached to the owned game).
 *  - Other games → source as sent ('steam' store game or 'igdb'), external = 1.
 *  - An IGDB game whose steamAppid is in the user's Steam library is merged into the owned Steam entry.
 */
export function upsertCollectionEntry(userId: number, payload: any): CollectionEntry {
  let source = String(payload?.source || '').trim().toLowerCase();
  let sourceId = String(payload?.sourceId ?? '').trim();
  if (source !== 'steam' && source !== 'igdb') throw new CollectionError('Invalid collection source', 400);
  if (!/^\d+$/.test(sourceId)) throw new CollectionError('Invalid game id', 400);

  let steamAppid = validPositiveId(payload?.steamAppid);
  let igdbId = source === 'igdb' ? Number(sourceId) : null;
  let external = 1;
  const forceExternalCopy = payload?.external === true;

  if (forceExternalCopy) {
    // External copy: always saved as external = 1 with its catalog identity, even when the game
    // is also owned on Steam. It can coexist with the owned personal note (external = 0).
    external = 1;
    if (source === 'steam') {
      const appid = validPositiveId(sourceId);
      if (!appid) throw new CollectionError('Invalid game id', 400);
      steamAppid = appid;
      sourceId = String(appid);
      igdbId = validPositiveId(payload?.igdbId) || null;
    } else {
      if (!validPositiveId(sourceId)) throw new CollectionError('Invalid game id', 400);
      igdbId = Number(sourceId);
    }
  } else if (source === 'steam') {
    const appid = validPositiveId(sourceId);
    if (!appid) throw new CollectionError('Invalid game id', 400);
    steamAppid = appid;
    sourceId = String(appid);
    igdbId = validPositiveId(payload?.igdbId) || igdbId;
    external = isSteamOwned(userId, appid) ? 0 : 1;
  } else {
    if (steamAppid && isSteamOwned(userId, steamAppid)) {
      // Legacy behavior: games already in the Steam library fold into the owned Steam entry.
      source = 'steam';
      sourceId = String(steamAppid);
      external = 0;
    } else {
      if (!validPositiveId(sourceId)) throw new CollectionError('Invalid game id', 400);
      external = 1;
    }
  }

  const existingRow = get('SELECT * FROM collection_entries WHERE user_id = ? AND source = ? AND source_id = ? AND external = ?', userId, source, sourceId, external) as any;
  const existing = existingRow ? mapCollectionRow(existingRow) : null;
  const tombstoneRow = get('SELECT deleted_at FROM collection_tombstones WHERE user_id = ? AND source = ? AND source_id = ? AND external = ?', userId, source, sourceId, external) as any;
  const base = source === 'steam' ? baseSteamGame(Number(sourceId)) : null;

  let name = safeText(payload?.name, 200) || existing?.name || (base?.name ? safeText(base.name, 200) : '');
  if (!name) throw new CollectionError('Game name is required', 400);

  const baseYear = base?.release_date ? Number(String(base.release_date).slice(0, 4)) : null;
  const releaseYear = normalizeYear(payload?.releaseYear) ?? existing?.releaseYear ?? (Number.isFinite(baseYear) ? normalizeYear(baseYear) : null);
  const coverImage = safeAssetUrl(payload?.coverImage) || existing?.coverImage || (base?.cover_image ? safeAssetUrl(base.cover_image) : null);
  const headerImage = safeAssetUrl(payload?.headerImage) || existing?.headerImage || (base?.header_image ? safeAssetUrl(base.header_image) : null) || (source === 'steam' ? steamHeader(Number(sourceId)) : null);
  const iconUrl = safeAssetUrl(payload?.iconUrl) || existing?.iconUrl || (base?.icon_url ? safeAssetUrl(base.icon_url) : null);
  const genres = payload?.genres !== undefined ? cleanList(payload.genres) : (existing?.genres || parseJson<string[]>(base?.genres, []));
  const platforms = payload?.platforms !== undefined ? cleanList(payload.platforms) : (existing?.platforms || []);
  const summary = payload?.summary !== undefined ? safeText(payload.summary, 2000) : (existing?.summary || safeText(base?.short_description, 2000));
  const sourceUrl = safeSourceUrl(payload?.sourceUrl) || existing?.sourceUrl || null;

  if (payload?.status !== undefined) {
    const status = String(payload.status || '').trim();
    if (!COLLECTION_STATUSES.includes(status)) throw new CollectionError('Invalid status', 400);
  }
  const status = payload?.status !== undefined ? String(payload.status) : (existing?.status || 'played');
  const rating = payload?.rating !== undefined ? normalizeRating(payload.rating) : (existing?.rating ?? null);
  const review = payload?.review !== undefined ? safeText(payload.review, 4000) : (existing?.review || '');
  const notes = payload?.notes !== undefined ? safeText(payload.notes, 2000) : (existing?.notes || '');
  const platform = payload?.platform !== undefined ? safeText(payload.platform, 60) : (existing?.platform || '');
  let hours: number | null;
  let hoursOffset: number | null;
  if (payload?.hours !== undefined) {
    hours = normalizeHours(payload.hours);
    // Owned Steam games store extra hours (custom total − current Steam hours) so custom hours keep
    // growing with new Steam playtime. External entries keep their fixed manual hours.
    hoursOffset = external === 0 && hours != null ? round1(hours - steamHoursFor(userId, Number(sourceId))) : null;
  } else {
    hours = existing?.hours ?? null;
    hoursOffset = external === 0 ? (existing?.hoursOffset ?? null) : null;
  }
  let completedDate = existing?.completedDate ?? null;
  let completedMonthOnly = existing?.completedMonthOnly ?? false;
  if (payload?.completedDate !== undefined) {
    const c = normalizeCompleted(payload.completedDate, payload.completedMonthOnly);
    completedDate = c.completedDate;
    completedMonthOnly = c.completedMonthOnly;
  }

  // Strictly newer than the previous version and any local deletion tombstone so the entry wins
  // last-write-wins on Güire Cloud even after a quick delete + re-add within the same second.
  const now = Math.max(nowSec(), Number(existing?.updatedAt || 0) + 1, Number(tombstoneRow?.deleted_at || 0) + 1);
  run(
    `INSERT INTO collection_entries (
       user_id, source, source_id, steam_appid, igdb_id, name, cover_url, header_url, icon_url,
       release_year, genres, platforms, summary, source_url, external, status, rating, review, notes,
       platform, hours, hours_offset, completed_date, completed_month_only, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, source, source_id, external) DO UPDATE SET
       steam_appid = excluded.steam_appid, igdb_id = excluded.igdb_id, name = excluded.name,
       cover_url = excluded.cover_url, header_url = excluded.header_url, icon_url = excluded.icon_url,
       release_year = excluded.release_year, genres = excluded.genres, platforms = excluded.platforms,
       summary = excluded.summary, source_url = excluded.source_url, external = excluded.external,
       status = excluded.status, rating = excluded.rating, review = excluded.review, notes = excluded.notes,
       platform = excluded.platform, hours = excluded.hours, hours_offset = excluded.hours_offset,
       completed_date = excluded.completed_date,
       completed_month_only = excluded.completed_month_only, updated_at = excluded.updated_at`,
    userId, source, sourceId, steamAppid, igdbId, name, coverImage, headerImage, iconUrl,
    releaseYear, JSON.stringify(genres), JSON.stringify(platforms), summary, sourceUrl, external,
    status, rating, review, notes, platform, hours, hoursOffset, completedDate, completedMonthOnly ? 1 : 0, now, now
  );
  if (tombstoneRow) {
    run('DELETE FROM collection_tombstones WHERE user_id = ? AND source = ? AND source_id = ? AND external = ?', userId, source, sourceId, external);
  }
  return getCollectionEntry(userId, source, sourceId, !!external)!;
}

/**
 * Converts legacy fixed custom hours on owned Steam entries (hours != null, hours_offset == null)
 * into growing offsets using the current local Steam playtime. Called after Steam syncs (and on
 * fresh devices once the library exists) so entries pulled from the cloud also start growing.
 * Does not bump updated_at: cloud sync adopts the offset at the same version via its tie-break.
 */
export function migrateLegacyOwnedCustomHours(userId: number): number {
  const rows = all(
    `SELECT ce.source_id, ce.hours, COALESCE(ug.playtime_forever, 0) AS steam_minutes
     FROM collection_entries ce
     LEFT JOIN user_games ug ON ug.user_id = ce.user_id AND ug.appid = CAST(ce.source_id AS INTEGER)
     WHERE ce.user_id = ? AND ce.source = 'steam' AND ce.external = 0
       AND ce.hours IS NOT NULL AND ce.hours_offset IS NULL`,
    userId
  );
  if (!rows.length) return 0;
  let count = 0;
  tx(() => {
    for (const r of rows) {
      const steamHours = round1(Number(r.steam_minutes || 0) / 60);
      const offset = round1(Number(r.hours) - steamHours);
      if (!Number.isFinite(offset)) continue;
      run(
        "UPDATE collection_entries SET hours_offset = ? WHERE user_id = ? AND source = 'steam' AND source_id = ? AND external = 0 AND hours_offset IS NULL",
        offset, userId, String(r.source_id)
      );
      count++;
    }
  });
  return count;
}

/** Records a local deletion/removal so Güire Cloud can propagate it to the user's other devices. */
export function recordCollectionTombstone(userId: number, source: string, sourceId: string, external: boolean, deletedAt?: number): void {
  const sid = String(sourceId);
  const src = source === 'igdb' ? 'igdb' : 'steam';
  const at = Math.max(1, Math.trunc(Number(deletedAt) || nowSec()));
  run(
    `INSERT INTO collection_tombstones (user_id, source, source_id, external, deleted_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id, source, source_id, external) DO UPDATE SET deleted_at = MAX(collection_tombstones.deleted_at, excluded.deleted_at)`,
    userId, src, sid, external ? 1 : 0, at
  );
}

export function deleteCollectionEntry(userId: number, source: string, sourceId: string, external?: boolean): boolean {
  if (source !== 'steam' && source !== 'igdb') throw new CollectionError('Invalid collection source', 400);
  const sid = String(sourceId);
  if (!/^\d+$/.test(sid)) throw new CollectionError('Invalid game id', 400);
  const deleteOne = (ext: boolean): boolean => {
    const row = get('SELECT * FROM collection_entries WHERE user_id = ? AND source = ? AND source_id = ? AND external = ?', userId, source, sid, ext ? 1 : 0) as any;
    if (!row) return false;
    const res = run('DELETE FROM collection_entries WHERE user_id = ? AND source = ? AND source_id = ? AND external = ?', userId, source, sid, ext ? 1 : 0);
    if (Number((res as any)?.changes || 0) > 0) {
      recordCollectionTombstone(userId, source, sid, ext, Math.max(nowSec(), Number(row.updated_at || 0) + 1));
      return true;
    }
    return false;
  };
  if (external === true || external === false) return deleteOne(external);
  // Legacy clients without ?external: remove the external entry if present, otherwise the owned note.
  if (deleteOne(true)) return true;
  return deleteOne(false);
}

// ---------- Catalog: IGDB (global, via Worker) + Steam store search ----------
const STEAM_LANG: Record<string, string> = { es: 'spanish', en: 'english', pt: 'portuguese', fr: 'french', de: 'german' };

function steamStoreLang(lang: string): string {
  return STEAM_LANG[lang] || 'english';
}

function normalizeStoreItem(item: any): any | null {
  const id = Number(item?.id);
  if (!Number.isInteger(id) || id <= 0 || id >= 900000000) return null;
  return {
    source: 'steam',
    sourceId: String(id),
    steamAppid: id,
    igdbId: null,
    name: String(item.name || `App ${id}`),
    coverImage: null,
    headerImage: steamHeader(id),
    iconUrl: null,
    releaseYear: null,
    genres: [],
    platforms: ['PC'],
    summary: '',
    communityRating: null,
    sourceUrl: `https://store.steampowered.com/app/${id}/`,
  };
}

/** Catalog entry for a Steam store app enriched with StoreBrowse metadata (valid covers for hashed-asset games). */
function storeBrowseSteamGame(id: number, fallbackName: string | null, sb: any): any {
  const coverImage = storeAssetUrl(sb, 'library_capsule') || storeAssetUrl(sb, 'library_capsule_2x') || null;
  const headerImage = storeAssetUrl(sb, 'header') || storeAssetUrl(sb, 'header_2x') || storeAssetUrl(sb, 'library_hero') || steamHeader(id);
  const summary = safeText(sb?.basic_info?.short_description || '', 2000);
  return {
    source: 'steam',
    sourceId: String(id),
    steamAppid: id,
    igdbId: null,
    name: safeText(sb?.name || fallbackName || `App ${id}`, 200),
    coverImage,
    headerImage,
    iconUrl: null,
    releaseYear: null,
    genres: [],
    platforms: ['PC'],
    summary,
    communityRating: null,
    sourceUrl: `https://store.steampowered.com/app/${id}/`,
  };
}

/**
 * Fetches StoreBrowse info for store results and keeps only real games
 * (Steam item type 0: excludes hardware, soundtracks, software, DLC, etc.).
 */
async function storeBrowseGames(ids: number[], country: string, lang: string): Promise<Map<number, any> | null> {
  if (!ids.length) return new Map();
  try {
    const map = await getStoreItems(ids, { country, language: steamStoreLang(lang), assets: true, basic: true });
    if (!map) return null;
    const out = new Map<number, any>();
    for (const [id, item] of map) {
      const type = item?.type;
      if (type !== undefined && Number(type) !== 0) continue;
      out.set(id, item);
    }
    return out;
  } catch {
    return null;
  }
}

async function steamStoreSearch(q: string, country: string, lang: string): Promise<any[]> {
  const key = `steamsearch:v2:${country}:${lang}:${q.toLowerCase()}`;
  const cached = cacheGet(key, 5 * 60);
  if (Array.isArray(cached)) return cached;
  const u = new URL('https://store.steampowered.com/api/storesearch/');
  u.searchParams.set('term', q);
  u.searchParams.set('cc', country);
  u.searchParams.set('l', steamStoreLang(lang));
  const res = await fetch(u.toString(), { headers: { 'user-agent': 'Mozilla/5.0 (compatible; Guire/0.16)' }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Steam store HTTP ${res.status}`);
  const data: any = await res.json();
  const items: any[] = Array.isArray(data?.items) ? data.items : [];
  const candidates = items.filter((item) => !item?.type || item.type === 'app').slice(0, 40);
  const ids: number[] = [];
  for (const item of candidates) {
    const id = Number(item?.id);
    if (Number.isInteger(id) && id > 0 && id < 900000000 && !ids.includes(id)) ids.push(id);
  }
  const sbMap = await storeBrowseGames(ids, country, lang);
  const out: any[] = [];
  const seen = new Set<number>();
  for (const item of candidates) {
    const id = Number(item?.id);
    if (!id || seen.has(id)) continue;
    if (sbMap) {
      const sb = sbMap.get(id);
      if (!sb) continue;
      seen.add(id);
      out.push(storeBrowseSteamGame(id, String(item.name || ''), sb));
    } else {
      const g = normalizeStoreItem(item);
      if (!g || seen.has(g.steamAppid)) continue;
      seen.add(g.steamAppid);
      out.push(g);
    }
    if (out.length >= 24) break;
  }
  cacheSet(key, out);
  return out;
}

async function steamStoreFeatured(country: string, lang: string): Promise<any[]> {
  const key = `steamfeatured:v2:${country}:${lang}`;
  const cached = cacheGet(key, 30 * 60);
  if (Array.isArray(cached)) return cached;
  const u = new URL('https://store.steampowered.com/api/featuredcategories');
  u.searchParams.set('cc', country);
  u.searchParams.set('l', steamStoreLang(lang));
  const res = await fetch(u.toString(), { headers: { 'user-agent': 'Mozilla/5.0 (compatible; Guire/0.16)' }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Steam featured HTTP ${res.status}`);
  const data: any = await res.json();
  const items: any[] = Array.isArray(data?.top_sellers?.items) ? data.top_sellers.items : [];
  const picked: { id: number; name: string }[] = [];
  const seen = new Set<number>();
  for (const item of items) {
    const id = Number(item?.id);
    if (!Number.isInteger(id) || id <= 0 || id >= 900000000 || seen.has(id)) continue;
    seen.add(id);
    picked.push({ id, name: String(item.name || '') });
    if (picked.length >= 36) break;
  }
  const sbMap = await storeBrowseGames(picked.map((p) => p.id), country, lang);
  const out: any[] = [];
  for (const item of picked) {
    if (sbMap) {
      const sb = sbMap.get(item.id);
      if (!sb) continue;
      out.push(storeBrowseSteamGame(item.id, item.name, sb));
    } else {
      const g = normalizeStoreItem({ id: item.id, name: item.name });
      if (g) out.push(g);
    }
    if (out.length >= 18) break;
  }
  cacheSet(key, out);
  return out;
}

type EntryLookup = { external: CollectionEntry[] };

/** Catalog results track only external copies (external = 1); owned Steam personal notes are a separate concept. */
function entryForResult(result: any, lookup: EntryLookup): CollectionEntry | null {
  const sid = String(result.sourceId);
  const exact = lookup.external.find((e) => e.source === result.source && e.sourceId === sid);
  if (exact) return exact;
  const appid = result.steamAppid ? Number(result.steamAppid) : (result.source === 'steam' ? Number(result.sourceId) : null);
  if (appid) return lookup.external.find((e) => Number(e.steamAppid || 0) === appid) || null;
  return null;
}

export async function searchCatalog(user: any, rawQuery: string, lang: string, country: string, rawYear?: any, rawOffset?: any) {
  const userId = Number(user.id);
  const q = safeText(rawQuery, 100);
  const yearNum = Number(rawYear);
  const year = Number.isInteger(yearNum) && yearNum >= 1950 && yearNum <= 2100 ? yearNum : null;
  const offsetNum = Number(rawOffset);
  const offset = !q && Number.isInteger(offsetNum) && offsetNum > 0 && offsetNum <= 10000 ? offsetNum : 0;
  const browsePage = q ? 24 : (year || offset > 0 ? 50 : 24);
  const entries = listCollection(userId);
  const ownedRows = all('SELECT appid FROM user_games WHERE user_id = ?', userId);
  const owned = new Set<number>(ownedRows.map((r: any) => Number(r.appid)));
  const lookup: EntryLookup = {
    external: entries.filter((e) => e.external),
  };

  const [steamRes, igdbRes] = await Promise.allSettled([
    q ? steamStoreSearch(q, country, lang) : (year || offset > 0 ? Promise.resolve([]) : steamStoreFeatured(country, lang)),
    (async () => {
      if (!hasCloudSync(userId)) {
        // Cache the IGDB status briefly so each search does not add a Worker round-trip for unlinked users.
        let st: any = cacheGet('igdbstatus:v1', 600);
        if (!st) {
          try { st = await getCloudIgdbStatus(); cacheSet('igdbstatus:v1', st); } catch { st = { ok: false, configured: false }; }
        }
        return { linked: false, configured: !!st.configured, ok: false, games: [] as any[], error: user.is_demo ? 'demo' : 'cloud_unlinked' };
      }
      const res = await searchCloudIgdb(userId, q, browsePage, year, offset);
      if (res.ok) {
        const games = Array.isArray(res.data?.games) ? res.data.games : [];
        return { linked: true, configured: true, ok: true, games, cached: !!res.data?.cached, hasMore: !!res.data?.hasMore };
      }
      if (res.status === 503) return { linked: true, configured: false, ok: false, games: [], error: res.error || 'IGDB is not configured' };
      if (res.unlinked || res.status === 401) return { linked: false, configured: true, ok: false, games: [], error: 'cloud_unlinked' };
      return { linked: true, configured: true, ok: false, games: [], error: res.error || 'IGDB error' };
    })(),
  ]);

  const steamGamesRaw: any[] = steamRes.status === 'fulfilled' ? steamRes.value : [];
  const steamGames: any[] = year != null
    ? steamGamesRaw.filter((g) => Number(g?.releaseYear) === year || /\b(19|20)\d{2}\b/.exec(String(g?.releaseDate || ''))?.[0] === String(year))
    : steamGamesRaw;
  const steamSource = steamRes.status === 'fulfilled'
    ? { ok: true, count: steamGames.length }
    : { ok: false, count: 0, error: String((steamRes.reason as any)?.message || 'Steam store error') };

  const igdbData = igdbRes.status === 'fulfilled'
    ? igdbRes.value
    : { linked: hasCloudSync(userId), configured: false, ok: false, games: [] as any[], error: String((igdbRes.reason as any)?.message || 'IGDB error') };
  const igdbGames: any[] = igdbData.games || [];

  // Cache raw catalog entries in a single transaction so external detail pages can resolve metadata locally.
  if (igdbGames.length || steamGames.length) {
    tx(() => {
      for (const g of igdbGames) {
        if (g && g.sourceId) cacheSet(`cataloggame:v2:igdb:${g.sourceId}`, g);
      }
      for (const g of steamGames) {
        if (g && g.steamAppid) cacheSet(`cataloggame:v2:steam:${g.steamAppid}`, g);
      }
    });
  }

  const results: any[] = [];
  const steamByAppid = new Map<number, any>();
  for (const g of steamGames) {
    const appid = Number(g?.steamAppid || 0);
    if (appid > 0 && !steamByAppid.has(appid)) steamByAppid.set(appid, g);
  }
  // Steam appids that already have an external copy in Mis juegos (either a Steam entry or an IGDB copy linked to Steam).
  const externalAppids = new Set<number>();
  for (const e of lookup.external) {
    const appid = Number(e.steamAppid || (e.source === 'steam' ? e.sourceId : 0));
    if (appid > 0) externalAppids.add(appid);
  }
  const emittedSteam = new Set<number>();
  const igdbAppids = new Set<number>();
  const pushSteamResult = (g: any) => {
    const appid = Number(g?.steamAppid || 0);
    if (!appid || emittedSteam.has(appid)) return;
    emittedSteam.add(appid);
    results.push({
      ...g,
      owned: owned.has(appid),
      entry: entryForResult(g, lookup),
    });
  };
  for (const g of igdbGames) {
    if (!g || g.source !== 'igdb' || !g.sourceId) continue;
    const appid = g.steamAppid ? Number(g.steamAppid) : null;
    const igdbEntry = entryForResult(g, lookup);
    results.push({
      ...g,
      steamAppid: appid || null,
      owned: !!(appid && owned.has(appid)),
      entry: igdbEntry,
    });
    if (!appid) continue;
    igdbAppids.add(appid);
    const steamItem = steamByAppid.get(appid);
    if (!steamItem) continue;
    // Keep the Steam store card next to its IGDB counterpart for unowned games that are not in Mis juegos yet, so the
    // Steam version can be added directly (for example Silver Pines, appid 2333000). Owned library games and games
    // already saved in the collection keep a single IGDB card to avoid duplicate entries.
    const alreadyTracked = !!igdbEntry || externalAppids.has(appid) || !!entryForResult(steamItem, lookup);
    if (!owned.has(appid) && !alreadyTracked) pushSteamResult(steamItem);
  }
  for (const [appid, g] of steamByAppid) {
    if (igdbAppids.has(appid)) continue;
    pushSteamResult(g);
  }

  return {
    query: q,
    games: results,
    hasMore: !q && !!igdbData.hasMore,
    offset: q ? 0 : offset,
    sources: {
      steam: steamSource,
      igdb: {
        linked: !!igdbData.linked,
        configured: !!igdbData.configured,
        ok: !!igdbData.ok,
        count: igdbGames.length,
        ...(igdbData.cached ? { cached: true } : {}),
        ...(igdbData.error ? { error: igdbData.error } : {}),
      },
    },
  };
}

async function steamAppDetails(id: number, country: string, lang: string): Promise<any | null> {
  const key = `steamapp:v3:${country}:${lang}:${id}`;
  const cached = cacheGet(key, 24 * 3600);
  if (cached) return cached;
  const primaryCc = /^[A-Za-z]{2}$/.test(String(country || '')) ? String(country).toUpperCase() : 'US';
  const primaryLang = steamStoreLang(lang);
  const fetchDetails = async (cc: string, storeLang: string): Promise<any | null> => {
    const u = new URL('https://store.steampowered.com/api/appdetails');
    u.searchParams.set('appids', String(id));
    u.searchParams.set('cc', cc);
    u.searchParams.set('l', storeLang);
    const res = await fetch(u.toString(), { headers: { 'user-agent': 'Mozilla/5.0 (compatible; Guire/0.16)' }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`Steam appdetails HTTP ${res.status}`);
    const data: any = await res.json();
    const row = data?.[String(id)];
    return row?.success && row.data ? row.data : null;
  };
  let d: any = null;
  let storeCountry = primaryCc;
  let storeLang = primaryLang;
  try { d = await fetchDetails(primaryCc, primaryLang); } catch (e) { if (primaryCc === 'US') throw e; }
  if (!d && primaryCc !== 'US') {
    // Region-restricted or unlisted store pages (for example Until Dawn in some countries) still have metadata in the US store.
    d = await fetchDetails('US', 'english');
    if (d) { storeCountry = 'US'; storeLang = 'english'; }
  }
  if (!d) return null;
  let sb: any = null;
  try {
    const map = await getStoreItems([id], { country: storeCountry, language: storeLang, assets: true, basic: true });
    sb = map?.get(id) || null;
    if (!sb && storeCountry !== 'US') {
      const usMap = await getStoreItems([id], { country: 'US', language: 'english', assets: true, basic: true });
      sb = usMap?.get(id) || null;
    }
  } catch { /* fall back to appdetails data */ }
  const yearMatch = String(d.release_date?.date || '').match(/\b(19|20)\d{2}\b/);
  const sbCover = sb ? (storeAssetUrl(sb, 'library_capsule') || storeAssetUrl(sb, 'library_capsule_2x')) : null;
  const sbHeader = sb ? (storeAssetUrl(sb, 'header') || storeAssetUrl(sb, 'header_2x') || storeAssetUrl(sb, 'library_hero')) : null;
  const game = {
    source: 'steam', sourceId: String(id), steamAppid: id, igdbId: null,
    name: String(d.name || sb?.name || `App ${id}`),
    coverImage: safeAssetUrl(sbCover) || null,
    headerImage: safeAssetUrl(sbHeader) || safeAssetUrl(d.header_image) || steamHeader(id),
    iconUrl: null,
    releaseYear: yearMatch ? normalizeYear(yearMatch[0]) : null,
    genres: (Array.isArray(d.genres) ? d.genres : []).map((g: any) => String(g?.description || '')).filter(Boolean).slice(0, 8),
    platforms: ['PC'],
    summary: safeText(d.short_description, 2000),
    communityRating: null,
    sourceUrl: `https://store.steampowered.com/app/${id}/`,
    developers: companyNames(d.developers),
    publishers: companyNames(d.publishers),
    website: safeCompanyUrl(d.website),
    developerWebsite: null,
  };
  cacheSet(key, game);
  return game;
}

async function getIgdbCatalogGame(userId: number, id: number): Promise<any | null> {
  const key = `cataloggame:v2:igdb:${id}`;
  const cached = cacheGet(key, 7 * 86400);
  if (cached && cached.name) return cached;
  if (!hasCloudSync(userId)) return null;
  try {
    const res = await getCloudIgdbGame(userId, id);
    const g = res.ok && Array.isArray(res.data?.games) ? res.data.games[0] : null;
    if (g && g.name) { cacheSet(key, g); return g; }
  } catch { /* ignore */ }
  return null;
}

export type ResolvedExternalGame = {
  entry: CollectionEntry | null;
  game: any | null;
  inCollection: boolean;
  owned: boolean;
  steamOwned: boolean;
  redirectAppid: number | null;
  steamAppid: number | null;
  gameKey: string | null;
  reviewMode: 'appid' | 'gameKey';
  error?: string;
};

/**
 * Resolves an external game detail regardless of whether it is in the user's local collection:
 *  - collection entry → use it;
 *  - owned Steam appid → caller redirects to the Steam detail page;
 *  - otherwise look up the catalog cache (populated by catalog searches), IGDB by id (via Worker) or Steam appdetails.
 */
export async function resolveExternalGame(user: any, rawSource: string, rawSourceId: string, lang: string, country: string): Promise<ResolvedExternalGame> {
  const source = String(rawSource || '').trim().toLowerCase();
  const sourceId = String(rawSourceId ?? '').trim();
  const userId = Number(user.id);
  const empty: ResolvedExternalGame = {
    entry: null, game: null, inCollection: false, owned: false, steamOwned: false, redirectAppid: null,
    steamAppid: null, gameKey: null, reviewMode: 'gameKey',
  };
  if ((source !== 'steam' && source !== 'igdb') || !/^\d+$/.test(sourceId) || !validPositiveId(sourceId)) {
    return { ...empty, error: 'Invalid game' };
  }
  const id = Number(sourceId);
  const copyView = (entry: CollectionEntry, appid: number | null): ResolvedExternalGame => {
    const steamOwned = !!(appid && isSteamOwned(userId, appid));
    const gameKey = appid ? null : (entry.source === 'igdb' ? `igdb:${entry.sourceId}` : `steam:${entry.sourceId}`);
    return {
      entry, game: entry, inCollection: true, owned: false, steamOwned,
      redirectAppid: null, steamAppid: appid, gameKey, reviewMode: appid ? 'appid' : 'gameKey',
    };
  };
  const mergeCompanies = (base: any, extra: any) => ({
    ...base,
    developers: companyNames(base?.developers, extra?.developers),
    publishers: companyNames(base?.publishers, extra?.publishers),
    website: safeCompanyUrl(extra?.website) || safeCompanyUrl(base?.website),
    developerWebsite: safeCompanyUrl(extra?.developerWebsite) || safeCompanyUrl(base?.developerWebsite),
  });
  const exactCopy = getCollectionEntry(userId, source, sourceId, true);
  if (exactCopy) {
    const appid = exactCopy.steamAppid || (exactCopy.source === 'steam' ? Number(exactCopy.sourceId) : null);
    const out = copyView(exactCopy, appid);
    const extra = source === 'igdb'
      ? await getIgdbCatalogGame(userId, id)
      : await steamAppDetails(id, country, lang).catch(() => null);
    if (extra) out.game = mergeCompanies(out.game, extra);
    return out;
  }

  const cacheKey = `cataloggame:v2:${source}:${sourceId}`;
  let game: any = null;
  const cached = cacheGet(cacheKey, 7 * 86400);
  if (cached && cached.name) game = cached;
  if (!game && source === 'igdb') {
    game = await getIgdbCatalogGame(userId, id);
  } else if (!game && source === 'steam') {
    try {
      game = await steamAppDetails(id, country, lang);
      if (game) cacheSet(cacheKey, game);
    } catch { /* fall through to local library fallback */ }
    if (!game && isSteamOwned(userId, id)) {
      const b = baseSteamGame(id);
      if (b?.name) {
        const ym = String(b.release_date || '').match(/\b(19|20)\d{2}\b/);
        game = {
          source: 'steam', sourceId: String(id), steamAppid: id, igdbId: null, name: String(b.name),
          coverImage: safeAssetUrl(b.cover_image) || null,
          headerImage: safeAssetUrl(b.header_image) || steamHeader(id),
          iconUrl: safeAssetUrl(b.icon_url) || null,
          releaseYear: ym ? normalizeYear(ym[0]) : null,
          genres: parseJson<string[]>(b.genres, []),
          platforms: ['PC'],
          summary: safeText(b.short_description, 2000),
          sourceUrl: `https://store.steampowered.com/app/${id}/`,
        };
      }
    }
    if (!game) {
      // Reviews shared by friends already carry the game's name/artwork (feed metadata cache), so their
      // "View review" link keeps working even when Steam appdetails is unavailable in this region.
      const reviewMeta: any = cacheGet(`reviewgame:v1:${id}`, 30 * 86400);
      if (reviewMeta?.name) {
        game = {
          source: 'steam', sourceId: String(id), steamAppid: id, igdbId: null, name: String(reviewMeta.name),
          coverImage: safeAssetUrl(reviewMeta.coverImage) || null,
          headerImage: safeAssetUrl(reviewMeta.headerImage) || steamHeader(id),
          iconUrl: null, releaseYear: null, genres: [], platforms: ['PC'], summary: '', communityRating: null,
          sourceUrl: `https://store.steampowered.com/app/${id}/`,
        };
      }
    }
  }
  if (!game) return { ...empty, error: source === 'igdb' ? 'IGDB game not available' : 'Steam game not available' };

  const steamAppid = validPositiveId(game.steamAppid) || (source === 'steam' ? id : null);
  if (source === 'igdb' && steamAppid) {
    // IGDB records often omit companies or websites; Steam appdetails fills any gaps.
    const steamInfo = await steamAppDetails(steamAppid, country, lang).catch(() => null);
    if (steamInfo) game = mergeCompanies(game, steamInfo);
  }
  if (steamAppid) {
    // A copy may have been saved under another catalog identity (e.g. IGDB vs Steam store) with the same appid.
    const copyRow = get('SELECT * FROM collection_entries WHERE user_id = ? AND external = 1 AND steam_appid = ? ORDER BY updated_at DESC LIMIT 1', userId, steamAppid) as any;
    if (copyRow) {
      const out = copyView(mapCollectionRow(copyRow), steamAppid);
      out.game = mergeCompanies(out.game, game);
      return out;
    }
  }
  const steamOwned = !!(steamAppid && isSteamOwned(userId, steamAppid));
  const gameKey = steamAppid ? null : (source === 'igdb' ? `igdb:${id}` : `steam:${id}`);
  const normalized = {
    ...game,
    source, sourceId,
    steamAppid: steamAppid || null,
    igdbId: source === 'igdb' ? id : (validPositiveId(game.igdbId) || null),
    name: String(game.name || `App ${id}`),
    coverImage: safeAssetUrl(game.coverImage) || null,
    headerImage: safeAssetUrl(game.headerImage) || (source === 'steam' ? steamHeader(id) : null),
    iconUrl: safeAssetUrl(game.iconUrl) || null,
    releaseYear: normalizeYear(game.releaseYear),
    genres: cleanList(game.genres, 8),
    platforms: cleanList(game.platforms, 12),
    summary: safeText(game.summary, 2000),
    communityRating: game.communityRating != null && Number.isFinite(Number(game.communityRating)) ? Math.round(Number(game.communityRating)) : null,
    sourceUrl: safeSourceUrl(game.sourceUrl) || (source === 'steam' ? `https://store.steampowered.com/app/${id}/` : `https://www.igdb.com/games/${id}`),
    developers: companyNames(game.developers),
    publishers: companyNames(game.publishers),
    website: safeCompanyUrl(game.website),
    developerWebsite: safeCompanyUrl(game.developerWebsite),
    external: true,
    inCollection: false,
  };
  return {
    entry: null, game: normalized, inCollection: false, owned: false, steamOwned, redirectAppid: null,
    steamAppid, gameKey, reviewMode: steamAppid ? 'appid' : 'gameKey',
  };
}

export { steamCover };
