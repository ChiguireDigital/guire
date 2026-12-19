import { all, get, run, cacheGet, cacheSet, nowSec } from './db.ts';
import { hasCloudSync, searchCloudIgdb, getCloudIgdbStatus } from './cloud.ts';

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

function safeAssetUrl(value: any): string | null {
  const s = safeText(value, 500);
  if (!s) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:') return null;
    const host = u.hostname.toLowerCase();
    const ok = host === 'images.igdb.com' || host === 'cdn.cloudflare.steamstatic.com' || host === 'cdn.akamai.steamstatic.com'
      || host === 'shared.akamai.steamstatic.com' || host === 'shared.akamaihd.net' || host === 'store.steampowered.com'
      || host === 'steamcommunity.com' || host.endsWith('.steamstatic.com') || host.endsWith('.steampowered.com') || host.endsWith('.akamaihd.net');
    return ok ? u.toString().slice(0, 500) : null;
  } catch { return null; }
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

function normalizeYear(value: any): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Math.trunc(Number(value));
  if (!Number.isFinite(n) || n < 1950 || n > 2100) return null;
  return n;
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
    createdAt: Number(row.created_at || 0),
    updatedAt: Number(row.updated_at || 0),
  };
}

export function listCollection(userId: number): CollectionEntry[] {
  const rows = all('SELECT * FROM collection_entries WHERE user_id = ? ORDER BY updated_at DESC, name COLLATE NOCASE ASC', userId);
  return rows.map(mapCollectionRow);
}

export function getCollectionEntry(userId: number, source: string, sourceId: string): CollectionEntry | null {
  const row = get('SELECT * FROM collection_entries WHERE user_id = ? AND source = ? AND source_id = ?', userId, source, sourceId);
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

  if (source === 'steam') {
    const appid = Number(sourceId);
    steamAppid = appid;
    igdbId = validPositiveId(payload?.igdbId) || igdbId;
    external = isSteamOwned(userId, appid) ? 0 : 1;
  } else {
    if (steamAppid && isSteamOwned(userId, steamAppid)) {
      // The game is already in the Steam library: keep a single personal entry on the Steam game.
      source = 'steam';
      sourceId = String(steamAppid);
      external = 0;
    } else {
      if (!validPositiveId(sourceId)) throw new CollectionError('Invalid game id', 400);
      external = 1;
    }
  }

  const existingRow = get('SELECT * FROM collection_entries WHERE user_id = ? AND source = ? AND source_id = ?', userId, source, sourceId) as any;
  const existing = existingRow ? mapCollectionRow(existingRow) : null;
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
  const hours = payload?.hours !== undefined ? normalizeHours(payload.hours) : (existing?.hours ?? null);

  const now = nowSec();
  run(
    `INSERT INTO collection_entries (
       user_id, source, source_id, steam_appid, igdb_id, name, cover_url, header_url, icon_url,
       release_year, genres, platforms, summary, source_url, external, status, rating, review, notes,
       platform, hours, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, source, source_id) DO UPDATE SET
       steam_appid = excluded.steam_appid, igdb_id = excluded.igdb_id, name = excluded.name,
       cover_url = excluded.cover_url, header_url = excluded.header_url, icon_url = excluded.icon_url,
       release_year = excluded.release_year, genres = excluded.genres, platforms = excluded.platforms,
       summary = excluded.summary, source_url = excluded.source_url, external = excluded.external,
       status = excluded.status, rating = excluded.rating, review = excluded.review, notes = excluded.notes,
       platform = excluded.platform, hours = excluded.hours, updated_at = excluded.updated_at`,
    userId, source, sourceId, steamAppid, igdbId, name, coverImage, headerImage, iconUrl,
    releaseYear, JSON.stringify(genres), JSON.stringify(platforms), summary, sourceUrl, external,
    status, rating, review, notes, platform, hours, now, now
  );
  return getCollectionEntry(userId, source, sourceId)!;
}

export function deleteCollectionEntry(userId: number, source: string, sourceId: string): boolean {
  if (source !== 'steam' && source !== 'igdb') throw new CollectionError('Invalid collection source', 400);
  if (!/^\d+$/.test(String(sourceId))) throw new CollectionError('Invalid game id', 400);
  const res = run('DELETE FROM collection_entries WHERE user_id = ? AND source = ? AND source_id = ?', userId, source, String(sourceId));
  return Number((res as any)?.changes || 0) > 0;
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

async function steamStoreSearch(q: string, country: string, lang: string): Promise<any[]> {
  const key = `steamsearch:v1:${country}:${lang}:${q.toLowerCase()}`;
  const cached = cacheGet(key, 5 * 60);
  if (Array.isArray(cached)) return cached;
  const u = new URL('https://store.steampowered.com/api/storesearch/');
  u.searchParams.set('term', q);
  u.searchParams.set('cc', country);
  u.searchParams.set('l', steamStoreLang(lang));
  const res = await fetch(u.toString(), { headers: { 'user-agent': 'Mozilla/5.0 (compatible; Guire/0.14)' }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Steam store HTTP ${res.status}`);
  const data: any = await res.json();
  const items: any[] = Array.isArray(data?.items) ? data.items : [];
  const out: any[] = [];
  const seen = new Set<number>();
  for (const item of items) {
    if (item?.type && item.type !== 'app') continue;
    const g = normalizeStoreItem(item);
    if (!g || seen.has(g.steamAppid)) continue;
    seen.add(g.steamAppid);
    out.push(g);
    if (out.length >= 20) break;
  }
  cacheSet(key, out);
  return out;
}

async function steamStoreFeatured(country: string, lang: string): Promise<any[]> {
  const key = `steamfeatured:v1:${country}:${lang}`;
  const cached = cacheGet(key, 30 * 60);
  if (Array.isArray(cached)) return cached;
  const u = new URL('https://store.steampowered.com/api/featuredcategories');
  u.searchParams.set('cc', country);
  u.searchParams.set('l', steamStoreLang(lang));
  const res = await fetch(u.toString(), { headers: { 'user-agent': 'Mozilla/5.0 (compatible; Guire/0.14)' }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Steam featured HTTP ${res.status}`);
  const data: any = await res.json();
  const items: any[] = Array.isArray(data?.top_sellers?.items) ? data.top_sellers.items : [];
  const out: any[] = [];
  const seen = new Set<number>();
  for (const item of items) {
    const g = normalizeStoreItem(item);
    if (!g || seen.has(g.steamAppid)) continue;
    seen.add(g.steamAppid);
    out.push(g);
    if (out.length >= 18) break;
  }
  cacheSet(key, out);
  return out;
}

type EntryLookup = { bySteamOwned: Map<number, CollectionEntry>; all: CollectionEntry[] };

function entryForResult(result: any, owned: Set<number>, lookup: EntryLookup): CollectionEntry | null {
  const appid = result.steamAppid ? Number(result.steamAppid) : null;
  if (result.source === 'steam') {
    const sid = String(result.sourceId);
    const exact = lookup.all.find((e) => e.source === 'steam' && e.sourceId === sid);
    if (exact) return exact;
    if (appid) {
      const ownedEntry = lookup.bySteamOwned.get(appid);
      if (ownedEntry) return ownedEntry;
      return lookup.all.find((e) => e.steamAppid === appid) || null;
    }
    return null;
  }
  const exactIgdb = lookup.all.find((e) => e.source === 'igdb' && e.sourceId === String(result.sourceId));
  if (exactIgdb) return exactIgdb;
  if (appid && owned.has(appid)) return lookup.bySteamOwned.get(appid) || null;
  if (appid) return lookup.all.find((e) => e.steamAppid === appid) || null;
  return null;
}

export async function searchCatalog(user: any, rawQuery: string, lang: string, country: string) {
  const userId = Number(user.id);
  const q = safeText(rawQuery, 100);
  const entries = listCollection(userId);
  const ownedRows = all('SELECT appid FROM user_games WHERE user_id = ?', userId);
  const owned = new Set<number>(ownedRows.map((r: any) => Number(r.appid)));
  const lookup: EntryLookup = {
    bySteamOwned: new Map(entries.filter((e) => e.source === 'steam' && !e.external).map((e) => [Number(e.sourceId), e])),
    all: entries,
  };

  const [steamRes, igdbRes] = await Promise.allSettled([
    q ? steamStoreSearch(q, country, lang) : steamStoreFeatured(country, lang),
    (async () => {
      if (!hasCloudSync(userId)) {
        const st = await getCloudIgdbStatus();
        return { linked: false, configured: st.configured, ok: false, games: [] as any[], error: user.is_demo ? 'demo' : 'cloud_unlinked' };
      }
      const res = await searchCloudIgdb(userId, q, 24);
      if (res.ok) {
        const games = Array.isArray(res.data?.games) ? res.data.games : [];
        return { linked: true, configured: true, ok: true, games, cached: !!res.data?.cached };
      }
      if (res.status === 503) return { linked: true, configured: false, ok: false, games: [], error: res.error || 'IGDB is not configured' };
      if (res.unlinked || res.status === 401) return { linked: false, configured: true, ok: false, games: [], error: 'cloud_unlinked' };
      return { linked: true, configured: true, ok: false, games: [], error: res.error || 'IGDB error' };
    })(),
  ]);

  const steamGames: any[] = steamRes.status === 'fulfilled' ? steamRes.value : [];
  const steamSource = steamRes.status === 'fulfilled'
    ? { ok: true, count: steamGames.length }
    : { ok: false, count: 0, error: String((steamRes.reason as any)?.message || 'Steam store error') };

  const igdbData = igdbRes.status === 'fulfilled'
    ? igdbRes.value
    : { linked: hasCloudSync(userId), configured: false, ok: false, games: [] as any[], error: String((igdbRes.reason as any)?.message || 'IGDB error') };
  const igdbGames: any[] = igdbData.games || [];

  const results: any[] = [];
  const seenSteam = new Set<number>();
  for (const g of igdbGames) {
    if (!g || g.source !== 'igdb' || !g.sourceId) continue;
    const appid = g.steamAppid ? Number(g.steamAppid) : null;
    if (appid) seenSteam.add(appid);
    results.push({
      ...g,
      steamAppid: appid || null,
      owned: !!(appid && owned.has(appid)),
      entry: entryForResult(g, owned, lookup),
    });
  }
  for (const g of steamGames) {
    if (seenSteam.has(Number(g.steamAppid))) continue;
    seenSteam.add(Number(g.steamAppid));
    results.push({
      ...g,
      owned: owned.has(Number(g.steamAppid)),
      entry: entryForResult(g, owned, lookup),
    });
  }

  return {
    query: q,
    games: results,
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

export { steamCover };
