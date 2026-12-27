import { all, get, run, nowSec, cacheGet, cacheSet } from './db.ts';
import {
  hasCloudSync, getCloudPlayground, saveCloudPlaygroundGoty, saveCloudPlaygroundFavorite,
  saveCloudPlaygroundVersus, saveCloudPlaygroundSuggestion, getCloudPlaygroundScreenshots,
} from './cloud.ts';
import { normalizeFavoriteItem, type FavoriteGame } from './favorites.ts';

/**
 * Playground v1: personal GOTY ballots by year and category, favorite game of each year,
 * 16/32-game knockout versus brackets and community suggestions for future retos.
 * Personal retos live in local SQLite first and sync with Güire Cloud (LWW per year / tournament).
 * Suggestions live in Güire Cloud and are shared by the community.
 */
export type PlaygroundGame = FavoriteGame;

export type GotyBallot = {
  year: number;
  categories: Record<string, PlaygroundGame | null>;
  updatedAt: number;
};

export type YearFavorite = {
  year: number;
  game: PlaygroundGame;
  updatedAt: number;
};

export type VersusTournament = {
  id: string;
  size: 16 | 32;
  games: PlaygroundGame[];
  picks: Record<string, string>;
  champion: string | null;
  completed: boolean;
  createdAt: number;
  updatedAt: number;
};

export type PlaygroundSuggestion = {
  id: number;
  message: string;
  authorName: string;
  authorAvatar: string | null;
  createdAt: number;
  mine: boolean;
};

export type PlaygroundState = {
  linked: boolean;
  cloudOk: boolean;
  goty: GotyBallot[];
  favorites: YearFavorite[];
  versus: VersusTournament[];
  suggestions: PlaygroundSuggestion[];
};

export class PlaygroundError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status = 400, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const PLAYGROUND_GOTY_CATEGORIES = ['goty', 'gameplay', 'narrative', 'art', 'soundtrack', 'multiplayer'] as const;
export const PLAYGROUND_MIN_YEAR = 1970;
export const PLAYGROUND_MAX_YEAR = 2100;
export const PLAYGROUND_VERSUS_LIMIT = 12;

function parseJson<T>(text: any, fallback: T): T {
  try {
    const v = JSON.parse(String(text ?? ''));
    return v == null ? fallback : (v as T);
  } catch {
    return fallback;
  }
}

export function cleanPlaygroundYear(value: any): number | null {
  const n = Number(value);
  if (!Number.isInteger(n) || n < PLAYGROUND_MIN_YEAR || n > PLAYGROUND_MAX_YEAR) return null;
  return n;
}

function nextTs(prev: any): number {
  return Math.max(nowSec(), Math.trunc(Number(prev || 0)) + 1);
}

function parseCategories(raw: any): Record<string, PlaygroundGame | null> {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out: Record<string, PlaygroundGame | null> = {};
  for (const k of PLAYGROUND_GOTY_CATEGORIES) out[k] = src[k] == null ? null : normalizeFavoriteItem(src[k]);
  return out;
}

function hasAnyCategory(categories: Record<string, PlaygroundGame | null>): boolean {
  return PLAYGROUND_GOTY_CATEGORIES.some((k) => !!categories[k]);
}

function mapBallotRow(row: any): GotyBallot | null {
  const year = cleanPlaygroundYear(row?.year);
  if (!year) return null;
  const categories = parseCategories(parseJson(row?.data, {}));
  if (!hasAnyCategory(categories)) return null;
  return { year, categories, updatedAt: Math.trunc(Number(row?.updated_at || 0)) };
}

function mapFavoriteRow(row: any): YearFavorite | null {
  const year = cleanPlaygroundYear(row?.year);
  const game = normalizeFavoriteItem(parseJson(row?.data, null));
  if (!year || !game) return null;
  return { year, game, updatedAt: Math.trunc(Number(row?.updated_at || 0)) };
}

function mapVersusRow(row: any): VersusTournament | null {
  const uid = String(row?.uid || '');
  const size = Number(row?.size) === 32 ? 32 : (Number(row?.size) === 16 ? 16 : 0);
  if (!uid || !size) return null;
  const raw = parseJson<any>(row?.data, {});
  const games = (Array.isArray(raw?.games) ? raw.games : [])
    .map((g: any) => normalizeFavoriteItem(g))
    .filter(Boolean) as PlaygroundGame[];
  if (games.length !== size) return null;
  const keys = new Set(games.map((g) => g.key));
  const picks: Record<string, string> = {};
  if (raw?.picks && typeof raw.picks === 'object') {
    for (const [mid, key] of Object.entries(raw.picks)) {
      if (/^r\d+m\d+$/.test(mid) && typeof key === 'string' && keys.has(key)) picks[mid] = key;
    }
  }
  const champion = row?.champion && keys.has(String(row.champion)) ? String(row.champion) : null;
  return {
    id: uid,
    size: size as 16 | 32,
    games,
    picks,
    champion,
    completed: !!Number(row?.completed || 0) || !!champion,
    createdAt: Math.trunc(Number(row?.created_at || 0)),
    updatedAt: Math.trunc(Number(row?.updated_at || 0)),
  };
}

function loadLocal(userId: number): { goty: GotyBallot[]; favorites: YearFavorite[]; versus: VersusTournament[] } {
  const goty = (all('SELECT year, data, updated_at FROM playground_goty WHERE user_id = ? ORDER BY year DESC', userId) as any[])
    .map(mapBallotRow).filter(Boolean) as GotyBallot[];
  const favorites = (all('SELECT year, data, updated_at FROM playground_favorites WHERE user_id = ? ORDER BY year DESC', userId) as any[])
    .map(mapFavoriteRow).filter(Boolean) as YearFavorite[];
  const versus = (all('SELECT uid, size, data, champion, completed, created_at, updated_at FROM playground_versus WHERE user_id = ? ORDER BY updated_at DESC LIMIT ?', userId, PLAYGROUND_VERSUS_LIMIT) as any[])
    .map(mapVersusRow).filter(Boolean) as VersusTournament[];
  return { goty, favorites, versus };
}

function clearTombstone(userId: number, kind: 'goty' | 'fav', ref: string): void {
  run('DELETE FROM playground_deletes WHERE user_id = ? AND kind = ? AND ref = ?', userId, kind, ref);
}

function setTombstone(userId: number, kind: 'goty' | 'fav', ref: string, deletedAt: number): void {
  run(
    `INSERT INTO playground_deletes (user_id, kind, ref, deleted_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id, kind, ref) DO UPDATE SET deleted_at = excluded.deleted_at`,
    userId, kind, ref, deletedAt
  );
}

function writeLocalBallot(userId: number, ballot: GotyBallot): void {
  run(
    `INSERT INTO playground_goty (user_id, year, data, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id, year) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
    userId, ballot.year, JSON.stringify(ballot.categories), ballot.updatedAt
  );
  clearTombstone(userId, 'goty', String(ballot.year));
}

function writeLocalFavorite(userId: number, fav: YearFavorite): void {
  run(
    `INSERT INTO playground_favorites (user_id, year, data, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id, year) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
    userId, fav.year, JSON.stringify(fav.game), fav.updatedAt
  );
  clearTombstone(userId, 'fav', String(fav.year));
}

function writeLocalVersus(userId: number, v: VersusTournament): void {
  run(
    `INSERT INTO playground_versus (user_id, uid, size, data, champion, completed, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, uid) DO UPDATE SET size = excluded.size, data = excluded.data, champion = excluded.champion,
       completed = excluded.completed, updated_at = excluded.updated_at`,
    userId, v.id, v.size, JSON.stringify({ games: v.games, picks: v.picks }), v.champion, v.completed ? 1 : 0, v.createdAt, v.updatedAt
  );
}

function normalizeVersusInput(body: any): { id: string; size: 16 | 32; games: PlaygroundGame[]; picks: Record<string, string>; champion: string | null } {
  const id = String(body?.id ?? '');
  if (!/^pgv_[a-z0-9]{8,40}$/.test(id)) throw new PlaygroundError('Invalid tournament id', 400, 'invalid_input');
  const size = Number(body?.size) === 32 ? 32 : (Number(body?.size) === 16 ? 16 : null);
  if (!size) throw new PlaygroundError('Invalid tournament size', 400, 'invalid_input');
  const rawGames = Array.isArray(body?.games) ? body.games : [];
  if (rawGames.length !== size) throw new PlaygroundError('Invalid games list', 400, 'invalid_input');
  const games: PlaygroundGame[] = [];
  const keys = new Set<string>();
  for (const raw of rawGames) {
    const game = normalizeFavoriteItem(raw);
    if (!game || keys.has(game.key)) throw new PlaygroundError('Invalid or duplicate game', 400, 'invalid_input');
    keys.add(game.key);
    games.push(game);
  }
  const picks: Record<string, string> = {};
  const rawPicks = body?.picks && typeof body.picks === 'object' ? body.picks : {};
  const entries = Object.entries(rawPicks);
  if (entries.length > 63) throw new PlaygroundError('Too many picks', 400, 'invalid_input');
  for (const [mid, key] of entries) {
    if (!/^r\d+m\d+$/.test(mid)) throw new PlaygroundError('Invalid pick', 400, 'invalid_input');
    if (key == null || key === '') continue;
    if (typeof key !== 'string' || !keys.has(key)) throw new PlaygroundError('Invalid pick', 400, 'invalid_input');
    picks[mid] = key;
  }
  const champion = body?.champion == null || body?.champion === '' ? null : String(body.champion);
  if (champion && !keys.has(champion)) throw new PlaygroundError('Invalid champion', 400, 'invalid_input');
  return { id, size: size as 16 | 32, games, picks, champion };
}

function cloudVersus(raw: any): VersusTournament | null {
  if (!raw || typeof raw !== 'object') return null;
  return mapVersusRow({
    uid: raw.id, size: raw.size, data: JSON.stringify({ games: raw.games, picks: raw.picks }),
    champion: raw.champion, completed: raw.completed ? 1 : 0, created_at: raw.createdAt, updated_at: raw.updatedAt,
  });
}

function mapSuggestion(raw: any): PlaygroundSuggestion | null {
  const id = Math.trunc(Number(raw?.id || 0));
  const message = String(raw?.message || '').trim();
  if (!id || !message) return null;
  const avatar = typeof raw?.authorAvatar === 'string' && /^https:\/\/[^\s"'<>]+$/i.test(raw.authorAvatar) ? raw.authorAvatar : null;
  return {
    id,
    message,
    authorName: String(raw?.authorName || 'Steam user').slice(0, 80),
    authorAvatar: avatar,
    createdAt: Math.trunc(Number(raw?.createdAt || 0)),
    mine: !!raw?.mine,
  };
}

/** Reads Playground: local personal retos (pulling/pushing cloud changes when linked) + cloud suggestions. */
export async function loadPlayground(userId: number): Promise<PlaygroundState> {
  if (!hasCloudSync(userId)) {
    return { linked: false, cloudOk: false, suggestions: [], ...loadLocal(userId) };
  }
  const res = await getCloudPlayground(userId).catch(() => null);
  if (!res || !res.ok || !res.data) {
    return { linked: true, cloudOk: false, suggestions: [], ...loadLocal(userId) };
  }
  const cloud = res.data || {};
  const cloudGoty: any[] = Array.isArray(cloud.goty) ? cloud.goty : [];
  const cloudFavs: any[] = Array.isArray(cloud.favorites) ? cloud.favorites : [];
  const cloudVersusRaw: any[] = Array.isArray(cloud.versus) ? cloud.versus : [];
  const cloudSuggs: any[] = Array.isArray(cloud.suggestions) ? cloud.suggestions : [];

  const tombstones = new Map<string, number>();
  for (const t of all('SELECT kind, ref, deleted_at FROM playground_deletes WHERE user_id = ?', userId) as any[]) {
    tombstones.set(`${t.kind}:${t.ref}`, Math.trunc(Number(t.deleted_at || 0)));
  }

  // 1) Push pending offline deletions first; the cloud snapshot we just fetched still lists them,
  //    so remember successful deletions and ignore those stale cloud rows below.
  const gone = new Set<string>();
  for (const [tkey] of [...tombstones]) {
    const sep = tkey.indexOf(':');
    const kind = tkey.slice(0, sep);
    const ref = tkey.slice(sep + 1);
    let ok = false;
    if (kind === 'goty') {
      const r = await saveCloudPlaygroundGoty(userId, { year: Number(ref), categories: {} }).catch(() => null);
      ok = !!r?.ok;
    } else if (kind === 'fav') {
      const r = await saveCloudPlaygroundFavorite(userId, { year: Number(ref), game: null }).catch(() => null);
      ok = !!r?.ok;
    }
    if (ok) {
      clearTombstone(userId, kind as 'goty' | 'fav', ref);
      tombstones.delete(tkey);
      gone.add(tkey);
    }
  }

  // 2) Cloud -> local: newer cloud rows replace local ones (unless a newer pending deletion exists).
  const local = loadLocal(userId);
  const localGoty = new Map<number, GotyBallot>(local.goty.map((b) => [b.year, b]));
  const cloudGotyMap = new Map<number, any>();
  for (const raw of cloudGoty) {
    const year = cleanPlaygroundYear(raw?.year);
    if (!year) continue;
    cloudGotyMap.set(year, raw);
    const tkey = `goty:${year}`;
    if (gone.has(tkey)) continue;
    const updatedAt = Math.trunc(Number(raw?.updatedAt || 0));
    const tomb = tombstones.get(tkey);
    if (tomb != null && updatedAt <= tomb) continue;
    const categories = parseCategories(raw?.categories);
    if (!hasAnyCategory(categories)) continue;
    const cur = localGoty.get(year);
    if (updatedAt > Number(cur?.updatedAt || 0)) {
      writeLocalBallot(userId, { year, categories, updatedAt });
      localGoty.set(year, { year, categories, updatedAt });
      if (tomb != null) tombstones.delete(tkey);
    }
  }

  const localFavs = new Map<number, YearFavorite>(local.favorites.map((f) => [f.year, f]));
  const cloudFavMap = new Map<number, any>();
  for (const raw of cloudFavs) {
    const year = cleanPlaygroundYear(raw?.year);
    if (!year) continue;
    cloudFavMap.set(year, raw);
    const tkey = `fav:${year}`;
    if (gone.has(tkey)) continue;
    const updatedAt = Math.trunc(Number(raw?.updatedAt || 0));
    const tomb = tombstones.get(tkey);
    if (tomb != null && updatedAt <= tomb) continue;
    const game = normalizeFavoriteItem(raw?.game);
    if (!game) continue;
    const cur = localFavs.get(year);
    if (updatedAt > Number(cur?.updatedAt || 0)) {
      writeLocalFavorite(userId, { year, game, updatedAt });
      localFavs.set(year, { year, game, updatedAt });
      if (tomb != null) tombstones.delete(tkey);
    }
  }

  const localVersus = new Map<string, VersusTournament>(local.versus.map((v) => [v.id, v]));
  const cloudVersusMap = new Map<string, VersusTournament>();
  for (const raw of cloudVersusRaw) {
    const mapped = cloudVersus(raw);
    if (!mapped) continue;
    cloudVersusMap.set(mapped.id, mapped);
    const cur = localVersus.get(mapped.id);
    if (mapped.updatedAt > Number(cur?.updatedAt || 0)) {
      writeLocalVersus(userId, mapped);
      localVersus.set(mapped.id, mapped);
    }
  }

  // 3) Local -> cloud: entries newer than the cloud snapshot are pushed and adopt the server timestamp.
  for (const ballot of [...localGoty.values()]) {
    if (tombstones.has(`goty:${ballot.year}`)) continue;
    const cloudItem = cloudGotyMap.get(ballot.year);
    if (ballot.updatedAt <= Number(cloudItem?.updatedAt || 0)) continue;
    const r = await saveCloudPlaygroundGoty(userId, { year: ballot.year, categories: ballot.categories }).catch(() => null);
    const cb = r?.ok ? r.data?.ballot : null;
    if (!cb) continue;
    const saved: GotyBallot = {
      year: ballot.year,
      categories: parseCategories(cb.categories ?? ballot.categories),
      updatedAt: Math.trunc(Number(cb.updatedAt || ballot.updatedAt)),
    };
    if (!hasAnyCategory(saved.categories)) {
      run('DELETE FROM playground_goty WHERE user_id = ? AND year = ?', userId, ballot.year);
      localGoty.delete(ballot.year);
    } else {
      writeLocalBallot(userId, saved);
      localGoty.set(ballot.year, saved);
    }
  }
  for (const fav of [...localFavs.values()]) {
    if (tombstones.has(`fav:${fav.year}`)) continue;
    const cloudItem = cloudFavMap.get(fav.year);
    if (fav.updatedAt <= Number(cloudItem?.updatedAt || 0)) continue;
    const r = await saveCloudPlaygroundFavorite(userId, { year: fav.year, game: fav.game }).catch(() => null);
    const cf = r?.ok ? r.data?.favorite : null;
    if (!cf) continue;
    const saved: YearFavorite = {
      year: fav.year,
      game: normalizeFavoriteItem(cf.game) || fav.game,
      updatedAt: Math.trunc(Number(cf.updatedAt || fav.updatedAt)),
    };
    writeLocalFavorite(userId, saved);
    localFavs.set(fav.year, saved);
  }
  const localVersusByUpdated = [...localVersus.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, PLAYGROUND_VERSUS_LIMIT);
  for (const v of localVersusByUpdated) {
    const cloudItem = cloudVersusMap.get(v.id);
    if (v.updatedAt <= Number(cloudItem?.updatedAt || 0)) continue;
    const r = await saveCloudPlaygroundVersus(userId, { id: v.id, size: v.size, games: v.games, picks: v.picks, champion: v.champion }).catch(() => null);
    const cv = r?.ok ? cloudVersus(r.data?.versus) : null;
    if (!cv) continue;
    writeLocalVersus(userId, cv);
  }

  const suggestions = cloudSuggs.map(mapSuggestion).filter(Boolean) as PlaygroundSuggestion[];
  return { linked: true, cloudOk: true, suggestions, ...loadLocal(userId) };
}

export async function saveGotyBallot(userId: number, body: any): Promise<{ ballot: GotyBallot | null; cleared?: boolean; synced: boolean }> {
  const year = cleanPlaygroundYear(body?.year);
  if (!year) throw new PlaygroundError('Invalid year', 400, 'invalid_input');
  const rawCats = body?.categories && typeof body.categories === 'object' ? body.categories : {};
  const categories = parseCategories(rawCats);
  const filled = PLAYGROUND_GOTY_CATEGORIES.filter((k) => !!categories[k]).length;
  const existing = get('SELECT updated_at FROM playground_goty WHERE user_id = ? AND year = ?', userId, year) as any;
  const linked = hasCloudSync(userId);

  if (!filled) {
    const deletedAt = nextTs(existing?.updated_at);
    run('DELETE FROM playground_goty WHERE user_id = ? AND year = ?', userId, year);
    let synced = false;
    if (linked) {
      const r = await saveCloudPlaygroundGoty(userId, { year, categories: {} }).catch(() => null);
      synced = !!r?.ok;
    }
    if (linked && !synced) setTombstone(userId, 'goty', String(year), deletedAt);
    else clearTombstone(userId, 'goty', String(year));
    return { ballot: null, cleared: true, synced };
  }

  let ballot: GotyBallot = { year, categories, updatedAt: nextTs(existing?.updated_at) };
  let synced = false;
  if (linked) {
    const r = await saveCloudPlaygroundGoty(userId, { year, categories }).catch(() => null);
    const cb = r?.ok ? r.data?.ballot : null;
    if (cb) {
      ballot = {
        year,
        categories: parseCategories(cb.categories ?? categories),
        updatedAt: Math.trunc(Number(cb.updatedAt || ballot.updatedAt)),
      };
      synced = true;
    }
  }
  writeLocalBallot(userId, ballot);
  return { ballot, synced };
}

export async function saveFavoriteYear(userId: number, body: any): Promise<{ favorite: YearFavorite | null; removed?: boolean; synced: boolean }> {
  const year = cleanPlaygroundYear(body?.year);
  if (!year) throw new PlaygroundError('Invalid year', 400, 'invalid_input');
  const existing = get('SELECT updated_at FROM playground_favorites WHERE user_id = ? AND year = ?', userId, year) as any;
  const linked = hasCloudSync(userId);

  if (body?.game == null) {
    const deletedAt = nextTs(existing?.updated_at);
    run('DELETE FROM playground_favorites WHERE user_id = ? AND year = ?', userId, year);
    let synced = false;
    if (linked) {
      const r = await saveCloudPlaygroundFavorite(userId, { year, game: null }).catch(() => null);
      synced = !!r?.ok;
    }
    if (linked && !synced) setTombstone(userId, 'fav', String(year), deletedAt);
    else clearTombstone(userId, 'fav', String(year));
    return { favorite: null, removed: true, synced };
  }

  const game = normalizeFavoriteItem(body.game);
  if (!game) throw new PlaygroundError('Invalid game', 400, 'invalid_input');
  let favorite: YearFavorite = { year, game, updatedAt: nextTs(existing?.updated_at) };
  let synced = false;
  if (linked) {
    const r = await saveCloudPlaygroundFavorite(userId, { year, game }).catch(() => null);
    const cf = r?.ok ? r.data?.favorite : null;
    if (cf) {
      favorite = {
        year,
        game: normalizeFavoriteItem(cf.game) || game,
        updatedAt: Math.trunc(Number(cf.updatedAt || favorite.updatedAt)),
      };
      synced = true;
    }
  }
  writeLocalFavorite(userId, favorite);
  return { favorite, synced };
}

export async function saveVersusTournament(userId: number, body: any): Promise<{ versus: VersusTournament; synced: boolean }> {
  const input = normalizeVersusInput(body);
  const existing = get('SELECT created_at, updated_at FROM playground_versus WHERE user_id = ? AND uid = ?', userId, input.id) as any;
  const now = nowSec();
  const createdAt = Math.trunc(Number(existing?.created_at || now));
  let versus: VersusTournament = {
    ...input,
    completed: !!input.champion,
    createdAt,
    updatedAt: nextTs(existing?.updated_at),
  };
  let synced = false;
  if (hasCloudSync(userId)) {
    const r = await saveCloudPlaygroundVersus(userId, input).catch(() => null);
    const cv = r?.ok ? cloudVersus(r.data?.versus) : null;
    if (cv) {
      versus = cv;
      synced = true;
    }
  }
  writeLocalVersus(userId, versus);
  return { versus, synced };
}

export async function createSuggestion(userId: number, body: any): Promise<PlaygroundSuggestion> {
  const message = String(body?.message ?? '').replace(/\u0000/g, '').replace(/\s+/g, ' ').trim().slice(0, 280);
  if (message.length < 4) throw new PlaygroundError('Write a slightly longer suggestion (4–280 characters).', 400, 'invalid_input');
  if (!hasCloudSync(userId)) throw new PlaygroundError('Link Güire Cloud to send suggestions.', 409, 'cloud_unlinked');
  const r = await saveCloudPlaygroundSuggestion(userId, { message }).catch(() => null);
  if (!r) throw new PlaygroundError('Could not connect to Güire Cloud', 502, 'server_error');
  if (r.unlinked || r.status === 401) throw new PlaygroundError('Link Güire Cloud to send suggestions.', 409, 'cloud_unlinked');
  if (!r.ok) {
    const status = r.status === 429 ? 429 : (r.status >= 400 && r.status < 500 ? r.status : 502);
    const code = r.data?.code || (status === 429 ? 'rate_limited' : status === 400 ? 'invalid_input' : 'server_error');
    throw new PlaygroundError(String(r.data?.error || r.error || 'Could not send suggestion'), status, code);
  }
  const saved = mapSuggestion(r.data?.suggestion);
  if (!saved) throw new PlaygroundError('Could not send suggestion', 502, 'server_error');
  return saved;
}

/* ------------------------------------------------------------------ */
/* Versus screenshots (Steam store for Steam games, IGDB for external) */
/* ------------------------------------------------------------------ */

export type PlaygroundShot = { thumb: string; full: string };
const SHOT_KEY_RE = /^(owned:steam:|ext:(steam|igdb):)\d+$/;
const SHOT_URL_RE = /^https:\/\/[^\s"'<>]+$/i;

function cleanShots(value: any): PlaygroundShot[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 8).map((s) => ({ thumb: String(s?.thumb || ''), full: String(s?.full || s?.thumb || '') }))
    .filter((s) => SHOT_URL_RE.test(s.thumb) && SHOT_URL_RE.test(s.full));
}

/** Screenshots for up to 8 games (a Versus duel needs 2), cached locally for 7 days and fetched via cloud. */
export async function getPlaygroundScreenshots(userId: number, body: any): Promise<{ items: Record<string, PlaygroundShot[]> }> {
  const rawGames = Array.isArray(body?.games) ? body.games.slice(0, 8) : [];
  const games: { key: string; source: 'steam' | 'igdb' | null; sourceId: string; steamAppid: number | null; igdbId: number | null }[] = [];
  for (const raw of rawGames) {
    const key = String(raw?.key || '').slice(0, 80);
    if (!SHOT_KEY_RE.test(key)) continue;
    const source = raw?.source === 'igdb' ? 'igdb' : (raw?.source === 'steam' ? 'steam' : null);
    const sourceId = String(raw?.sourceId ?? '').slice(0, 12);
    const nSteam = Number(raw?.steamAppid);
    const nIgdb = Number(raw?.igdbId);
    const steamAppid = Number.isInteger(nSteam) && nSteam > 0 && nSteam < 900000000 ? nSteam : (source === 'steam' && /^\d+$/.test(sourceId) ? Number(sourceId) : null);
    const igdbId = Number.isInteger(nIgdb) && nIgdb > 0 && nIgdb < 900000000 ? nIgdb : (source === 'igdb' && /^\d+$/.test(sourceId) ? Number(sourceId) : null);
    if (!steamAppid && !igdbId) continue;
    games.push({ key, source, sourceId, steamAppid, igdbId });
  }
  const items: Record<string, PlaygroundShot[]> = {};
  if (!games.length) return { items };
  const unique: typeof games = [];
  const seen = new Set<string>();
  for (const g of games) {
    if (seen.has(g.key)) continue;
    seen.add(g.key);
    const cached = cacheGet(`pgshots:v1:${g.key}`, 7 * 86400);
    if (Array.isArray(cached)) items[g.key] = cleanShots(cached);
    else unique.push(g);
  }
  if (unique.length && hasCloudSync(userId)) {
    const r = await getCloudPlaygroundScreenshots(userId, { games: unique }).catch(() => null);
    const remote = r?.ok && r.data?.items && typeof r.data.items === 'object' ? r.data.items : null;
    if (remote) {
      for (const g of unique) {
        const shots = cleanShots(remote[g.key]);
        items[g.key] = shots;
        if (shots.length) cacheSet(`pgshots:v1:${g.key}`, shots);
      }
    }
  }
  for (const g of unique) if (!(g.key in items)) items[g.key] = [];
  return { items };
}

/** Picks 16 or 32 random games from the user's whole repertoire (Steam library + external collection). */
export function randomRepertoireGames(userId: number, rawSize: any): { games: PlaygroundGame[]; total: number; size: 16 | 32 } {
  const size: 16 | 32 = Number(rawSize) === 32 ? 32 : 16;
  const ownedRows = all(
    `SELECT ug.appid, g.name, g.cover_image, g.header_image, g.icon_url
     FROM user_games ug JOIN games g ON g.appid = ug.appid WHERE ug.user_id = ?`,
    userId
  ) as any[];
  const ownedAppids = new Set<number>();
  const pool: PlaygroundGame[] = [];
  for (const row of ownedRows) {
    const appid = Number(row.appid);
    if (!Number.isInteger(appid) || appid <= 0) continue;
    ownedAppids.add(appid);
    const game = normalizeFavoriteItem({
      owned: true, source: 'steam', sourceId: String(appid), name: row.name || `App ${appid}`,
      coverImage: row.cover_image, headerImage: row.header_image, iconUrl: row.icon_url,
    });
    if (game) pool.push(game);
  }
  const extRows = all(
    'SELECT source, source_id, steam_appid, igdb_id, name, cover_url, header_url, icon_url FROM collection_entries WHERE user_id = ? AND external = 1',
    userId
  ) as any[];
  for (const r of extRows) {
    const appid = Number(r.steam_appid || (r.source === 'steam' ? r.source_id : 0));
    if (appid && ownedAppids.has(appid)) continue;
    const game = normalizeFavoriteItem({
      owned: false, source: r.source, sourceId: r.source_id, name: r.name,
      coverImage: r.cover_url, headerImage: r.header_url, iconUrl: r.icon_url,
      steamAppid: r.steam_appid, igdbId: r.igdb_id,
    });
    if (game) pool.push(game);
  }
  const seen = new Set<string>();
  const unique = pool.filter((g) => (seen.has(g.key) ? false : (seen.add(g.key), true)));
  for (let i = unique.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [unique[i], unique[j]] = [unique[j], unique[i]];
  }
  return { games: unique.length >= size ? unique.slice(0, size) : [], total: unique.length, size };
}
