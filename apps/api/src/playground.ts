import crypto from 'node:crypto';
import { all, get, run, nowSec, cacheGet, cacheSet } from './db.ts';
import {
  hasCloudSync, getCloudPlayground, saveCloudPlaygroundGoty, saveCloudPlaygroundFavorite,
  saveCloudPlaygroundVersus, saveCloudPlaygroundSuggestion, getCloudPlaygroundScreenshots,
  getCloudPlaygroundRatings, saveCloudPlaygroundGotys, saveCloudPlaygroundTierList, deleteCloudPlaygroundTierList,
  shareCloudTierList, deleteCloudTierListShare, redeemCloudTierList,
  drawCloudPlaygroundOst, saveCloudPlaygroundOst, deleteCloudPlaygroundOst, searchCloudIgdbTop, getCloudOstSagas, getCloudSagaGames,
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

export type VersusFilter = 'random' | 'hours' | 'rating' | 'manual' | 'saga';

export type VersusTournament = {
  id: string;
  size: 8 | 16 | 32;
  games: PlaygroundGame[];
  picks: Record<string, string>;
  champion: string | null;
  completed: boolean;
  filter: VersusFilter;
  saga?: string | null;
  createdAt: number;
  updatedAt: number;
};

export type TierListTier = { id: string; name: string; color: string };

export type PlaygroundTierList = {
  id: string;
  name: string;
  tiers: TierListTier[];
  games: PlaygroundGame[];
  placements: Record<string, string>;
  order: Record<string, string[]>;
  createdAt: number;
  updatedAt: number;
};

export type OstSong = {
  v: string;
  title: string;
  channel: string;
  duration: number;
  gameKey: string;
};

export type OstFilter = 'manual' | 'random' | 'hours' | 'rating' | 'top' | 'saga';

export type OstTournament = {
  id: string;
  size: 16 | 32;
  games: PlaygroundGame[];
  songs: OstSong[];
  picks: Record<string, string>;
  champion: string | null;
  completed: boolean;
  filter: OstFilter;
  saga?: string | null;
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
  gotys: GotyBallot[];
  favorites: YearFavorite[];
  versus: VersusTournament[];
  tierlists: PlaygroundTierList[];
  ost: OstTournament[];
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

export const PLAYGROUND_GOTY_CATEGORIES = ['goty', 'gameplay', 'narrative', 'art', 'soundtrack'] as const;
export const PLAYGROUND_MIN_YEAR = 1970;
export const PLAYGROUND_MAX_YEAR = 2100;
export const PLAYGROUND_VERSUS_LIMIT = 12;
export const PLAYGROUND_VERSUS_FILTERS: readonly VersusFilter[] = ['random', 'hours', 'rating', 'manual', 'saga'];
export const PLAYGROUND_TIERLIST_LIMIT = 40;
export const PLAYGROUND_TIERLIST_MAX_GAMES = 500;
export const PLAYGROUND_TIERLIST_MAX_CUSTOM = 30;
export const PLAYGROUND_TIERLIST_MIN_TIERS = 2;
export const PLAYGROUND_TIERLIST_MAX_TIERS = 10;
export const PLAYGROUND_OST_LIMIT = 12;
export const PLAYGROUND_OST_FILTERS: readonly OstFilter[] = ['manual', 'random', 'hours', 'rating', 'top', 'saga'];
export const OST_AUTO_GAMES = 10;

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

function cleanVersusFilter(value: any): VersusFilter {
  return PLAYGROUND_VERSUS_FILTERS.includes(value) ? value as VersusFilter : 'random';
}

function mapVersusRow(row: any): VersusTournament | null {
  const uid = String(row?.uid || '');
  const sizeNum = Number(row?.size);
  const size = sizeNum === 32 || sizeNum === 16 || sizeNum === 8 ? sizeNum : 0;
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
  const filter = cleanVersusFilter(raw?.filter);
  const sagaRaw = String(raw?.saga || '');
  const saga = filter === 'saga' && /^[a-z0-9_]{2,32}$/.test(sagaRaw) ? sagaRaw : null;
  return {
    id: uid,
    size: size as 8 | 16 | 32,
    games,
    picks,
    champion,
    completed: !!Number(row?.completed || 0) || !!champion,
    filter,
    ...(saga ? { saga } : {}),
    createdAt: Math.trunc(Number(row?.created_at || 0)),
    updatedAt: Math.trunc(Number(row?.updated_at || 0)),
  };
}

const TIER_ID_RE = /^[a-z0-9_]{1,16}$/;
const TIER_CUSTOM_ID_RE = /^[a-z0-9_]{4,24}$/;
const TIER_CUSTOM_IMG_RE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const TIER_CUSTOM_MAX_IMG = 20000;

/** Tier-list items are catalog games or user-created custom entries (name + optional compressed photo). */
function normalizeTierItem(raw: any): PlaygroundGame | null {
  if (raw && typeof raw === 'object' && raw.source === 'custom') {
    const sid = String(raw.sourceId ?? raw.source_id ?? '').trim();
    if (!TIER_CUSTOM_ID_RE.test(sid)) return null;
    const name = String(raw.name ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!name) return null;
    let coverImage: string | null = null;
    if (raw.coverImage != null && raw.coverImage !== '') {
      const img = String(raw.coverImage);
      if (img.length > TIER_CUSTOM_MAX_IMG || !TIER_CUSTOM_IMG_RE.test(img)) return null;
      coverImage = img;
    }
    return {
      key: `custom:${sid}`, owned: false, source: 'custom', sourceId: sid, name,
      coverImage, headerImage: null, iconUrl: null, steamAppid: null, igdbId: null,
    };
  }
  return normalizeFavoriteItem(raw);
}

/** Ordered game keys per tier (same game can be dragged to any position inside a tier). */
function normalizeTierOrder(rawOrder: any, tiers: TierListTier[], games: PlaygroundGame[], placements: Record<string, string>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const raw = rawOrder && typeof rawOrder === 'object' ? rawOrder : {};
  for (const t of tiers) {
    const seen = new Set<string>();
    const list: string[] = [];
    const src = Array.isArray(raw[t.id]) ? raw[t.id] : [];
    for (const k of src) {
      const key = String(k || '');
      if (seen.has(key) || placements[key] !== t.id) continue;
      seen.add(key);
      list.push(key);
    }
    for (const g of games) {
      if (placements[g.key] === t.id && !seen.has(g.key)) { seen.add(g.key); list.push(g.key); }
    }
    out[t.id] = list;
  }
  return out;
}

/** Validates and normalizes a tier list payload (create/update), matching the Worker rules. */
function normalizeTierListInput(body: any): { id: string; name: string; tiers: TierListTier[]; games: PlaygroundGame[]; placements: Record<string, string>; order: Record<string, string[]> } {
  const id = String(body?.id ?? '');
  if (!/^pgt_[a-z0-9]{8,40}$/.test(id)) throw new PlaygroundError('Invalid tier list id', 400, 'invalid_input');
  const name = String(body?.name ?? '').replace(/\u0000/g, '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Tier List';
  const rawTiers = Array.isArray(body?.tiers) ? body.tiers : [];
  if (rawTiers.length < PLAYGROUND_TIERLIST_MIN_TIERS || rawTiers.length > PLAYGROUND_TIERLIST_MAX_TIERS) {
    throw new PlaygroundError('Tier list needs 2 to 10 tiers', 400, 'invalid_input');
  }
  const tiers: TierListTier[] = [];
  const tierIds = new Set<string>();
  for (const raw of rawTiers) {
    const tid = String(raw?.id ?? '');
    if (!TIER_ID_RE.test(tid) || tierIds.has(tid)) throw new PlaygroundError('Invalid tier', 400, 'invalid_input');
    tierIds.add(tid);
    tiers.push({
      id: tid,
      name: String(raw?.name ?? '').replace(/\u0000/g, '').replace(/\s+/g, ' ').trim().slice(0, 24) || `Tier ${tiers.length + 1}`,
      color: /^#[0-9a-fA-F]{6}$/.test(String(raw?.color || '')) ? String(raw.color) : '#6E1428',
    });
  }
  const rawGames = Array.isArray(body?.games) ? body.games : [];
  if (rawGames.length > PLAYGROUND_TIERLIST_MAX_GAMES) throw new PlaygroundError(`Too many games (max ${PLAYGROUND_TIERLIST_MAX_GAMES})`, 400, 'invalid_input');
  const games: PlaygroundGame[] = [];
  const keys = new Set<string>();
  let customCount = 0;
  for (const raw of rawGames) {
    const game = normalizeTierItem(raw);
    if (!game) throw new PlaygroundError('Invalid game', 400, 'invalid_input');
    if (game.source === 'custom') {
      customCount += 1;
      if (customCount > PLAYGROUND_TIERLIST_MAX_CUSTOM) throw new PlaygroundError(`Too many custom items (max ${PLAYGROUND_TIERLIST_MAX_CUSTOM})`, 400, 'invalid_input');
    }
    if (keys.has(game.key)) continue;
    keys.add(game.key);
    games.push(game);
  }
  const placements: Record<string, string> = {};
  const rawPlacements = body?.placements && typeof body.placements === 'object' ? body.placements : {};
  for (const [key, value] of Object.entries(rawPlacements)) {
    if (keys.has(key) && tierIds.has(String(value))) placements[key] = String(value);
  }
  const order = normalizeTierOrder(body?.order, tiers, games, placements);
  return { id, name, tiers, games, placements, order };
}

function mapTierListRow(row: any): PlaygroundTierList | null {
  const id = String(row?.uid || '');
  if (!/^pgt_[a-z0-9]{8,40}$/.test(id)) return null;
  const raw = parseJson<any>(row?.data, {});
  const rawTiers = Array.isArray(raw?.tiers) ? raw.tiers : [];
  if (rawTiers.length < PLAYGROUND_TIERLIST_MIN_TIERS) return null;
  const tiers: TierListTier[] = [];
  const tierIds = new Set<string>();
  for (const t of rawTiers.slice(0, PLAYGROUND_TIERLIST_MAX_TIERS)) {
    const tid = String(t?.id ?? '');
    if (!TIER_ID_RE.test(tid) || tierIds.has(tid)) continue;
    tierIds.add(tid);
    tiers.push({
      id: tid,
      name: String(t?.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 24) || `Tier ${tiers.length + 1}`,
      color: /^#[0-9a-fA-F]{6}$/.test(String(t?.color || '')) ? String(t.color) : '#6E1428',
    });
  }
  if (tiers.length < PLAYGROUND_TIERLIST_MIN_TIERS) return null;
  const games: PlaygroundGame[] = [];
  const keys = new Set<string>();
  let customCount = 0;
  for (const rawGame of (Array.isArray(raw?.games) ? raw.games : []).slice(0, PLAYGROUND_TIERLIST_MAX_GAMES)) {
    const game = normalizeTierItem(rawGame);
    if (!game || keys.has(game.key)) continue;
    if (game.source === 'custom') {
      if (customCount >= PLAYGROUND_TIERLIST_MAX_CUSTOM) continue;
      customCount += 1;
    }
    keys.add(game.key);
    games.push(game);
  }
  const placements: Record<string, string> = {};
  if (raw?.placements && typeof raw.placements === 'object') {
    for (const [key, value] of Object.entries(raw.placements)) {
      if (keys.has(key) && tierIds.has(String(value))) placements[key] = String(value);
    }
  }
  return {
    id,
    name: String(raw?.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Tier List',
    tiers,
    games,
    placements,
    order: normalizeTierOrder(raw?.order, tiers, games, placements),
    createdAt: Math.trunc(Number(row?.created_at || 0)),
    updatedAt: Math.trunc(Number(row?.updated_at || 0)),
  };
}

function mapCloudTierList(raw: any): PlaygroundTierList | null {
  if (!raw || typeof raw !== 'object') return null;
  return mapTierListRow({
    uid: raw.id,
    data: JSON.stringify({ name: raw.name, tiers: raw.tiers, games: raw.games, placements: raw.placements, order: raw.order }),
    created_at: raw.createdAt,
    updated_at: raw.updatedAt,
  });
}

/* ------------------------------------------------------------------ */
/* Guerra de OSTs: tournament mapping + validation                     */
/* ------------------------------------------------------------------ */

function cleanOstSong(raw: any, gameKeys: Set<string>): OstSong | null {
  if (!raw || typeof raw !== 'object') return null;
  const v = String(raw.v ?? '');
  if (!/^[A-Za-z0-9_-]{11}$/.test(v)) return null;
  const title = String(raw.title ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!title) return null;
  const channel = String(raw.channel ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
  const gameKey = String(raw.gameKey ?? '');
  if (!gameKeys.has(gameKey)) return null;
  const n = Math.trunc(Number(raw.duration));
  return { v, title, channel, duration: Number.isFinite(n) ? Math.min(43200, Math.max(0, n)) : 0, gameKey };
}

function mapOstRow(row: any): OstTournament | null {
  const id = String(row?.uid || '');
  if (!/^pgo_[a-z0-9]{8,40}$/.test(id)) return null;
  const size = Number(row?.size) === 32 ? 32 : (Number(row?.size) === 16 ? 16 : 0);
  if (!size) return null;
  const raw = parseJson<any>(row?.data, {});
  const games: PlaygroundGame[] = [];
  const gameKeys = new Set<string>();
  for (const g of (Array.isArray(raw?.games) ? raw.games : []).slice(0, 32)) {
    const clean = normalizeFavoriteItem(g);
    if (!clean || gameKeys.has(clean.key)) continue;
    gameKeys.add(clean.key);
    games.push(clean);
  }
  const songs: OstSong[] = [];
  const songIds = new Set<string>();
  for (const s of (Array.isArray(raw?.songs) ? raw.songs : []).slice(0, 32)) {
    const clean = cleanOstSong(s, gameKeys);
    if (!clean || songIds.has(clean.v)) continue;
    songIds.add(clean.v);
    songs.push(clean);
  }
  const picks: Record<string, string> = {};
  if (raw?.picks && typeof raw.picks === 'object') {
    for (const [mid, value] of Object.entries(raw.picks)) {
      if (/^r\d+m\d+$/.test(mid) && typeof value === 'string' && songIds.has(value)) picks[mid] = value;
    }
  }
  const champion = row?.champion && songIds.has(String(row.champion)) ? String(row.champion) : null;
  const filter = PLAYGROUND_OST_FILTERS.includes(raw?.filter) ? raw.filter as OstFilter : 'manual';
  const saga = filter === 'saga' && /^[a-z0-9_]{2,32}$/.test(String(raw?.saga || '')) ? String(raw.saga) : null;
  return {
    id, size: size as 16 | 32, games, songs, picks, champion, filter, ...(saga ? { saga } : {}),
    completed: !!Number(row?.completed || 0) || !!champion,
    createdAt: Math.trunc(Number(row?.created_at || 0)),
    updatedAt: Math.trunc(Number(row?.updated_at || 0)),
  };
}

function mapCloudOst(raw: any): OstTournament | null {
  if (!raw || typeof raw !== 'object') return null;
  return mapOstRow({
    uid: raw.id, size: raw.size,
    data: JSON.stringify({ games: raw.games, songs: raw.songs, picks: raw.picks, filter: raw.filter, saga: raw.saga }),
    champion: raw.champion, completed: raw.completed ? 1 : 0, created_at: raw.createdAt, updated_at: raw.updatedAt,
  });
}

function normalizeOstInput(body: any): { id: string; size: 16 | 32; games: PlaygroundGame[]; songs: OstSong[]; picks: Record<string, string>; champion: string | null; filter: OstFilter; saga: string | null } {
  const id = String(body?.id ?? '');
  if (!/^pgo_[a-z0-9]{8,40}$/.test(id)) throw new PlaygroundError('Invalid OST tournament id', 400, 'invalid_input');
  const size = Number(body?.size) === 32 ? 32 : (Number(body?.size) === 16 ? 16 : null);
  if (!size) throw new PlaygroundError('Invalid tournament size', 400, 'invalid_input');
  const rawGames = Array.isArray(body?.games) ? body.games : [];
  if (!rawGames.length || rawGames.length > size) throw new PlaygroundError('Invalid games list', 400, 'invalid_input');
  const games: PlaygroundGame[] = [];
  const gameKeys = new Set<string>();
  for (const raw of rawGames) {
    const g = normalizeFavoriteItem(raw);
    if (!g || gameKeys.has(g.key)) throw new PlaygroundError('Invalid or duplicate game', 400, 'invalid_input');
    gameKeys.add(g.key);
    games.push(g);
  }
  const rawSongs = Array.isArray(body?.songs) ? body.songs : [];
  if (rawSongs.length !== size) throw new PlaygroundError('Invalid songs list', 400, 'invalid_input');
  const songs: OstSong[] = [];
  const songIds = new Set<string>();
  for (const raw of rawSongs) {
    const s = cleanOstSong(raw, gameKeys);
    if (!s || songIds.has(s.v)) throw new PlaygroundError('Invalid or duplicate song', 400, 'invalid_input');
    songIds.add(s.v);
    songs.push(s);
  }
  const picks: Record<string, string> = {};
  const rawPicks = body?.picks && typeof body.picks === 'object' ? body.picks : {};
  const entries = Object.entries(rawPicks);
  if (entries.length > 63) throw new PlaygroundError('Too many picks', 400, 'invalid_input');
  for (const [mid, value] of entries) {
    if (!/^r\d+m\d+$/.test(mid)) throw new PlaygroundError('Invalid pick', 400, 'invalid_input');
    if (value == null || value === '') continue;
    if (typeof value !== 'string' || !songIds.has(value)) throw new PlaygroundError('Invalid pick', 400, 'invalid_input');
    picks[mid] = value;
  }
  const filter = PLAYGROUND_OST_FILTERS.includes(body?.filter) ? body.filter as OstFilter : 'manual';
  let saga: string | null = null;
  if (filter === 'saga') {
    saga = String(body?.saga ?? '');
    if (!/^[a-z0-9_]{2,32}$/.test(saga)) throw new PlaygroundError('Invalid saga', 400, 'invalid_input');
  }
  const champion = body?.champion == null || body?.champion === '' ? null : String(body.champion);
  if (champion && !songIds.has(champion)) throw new PlaygroundError('Invalid champion', 400, 'invalid_input');
  return { id, size: size as 16 | 32, games, songs, picks, champion, filter, saga };
}

function loadLocal(userId: number): { goty: GotyBallot[]; gotys: GotyBallot[]; favorites: YearFavorite[]; versus: VersusTournament[]; tierlists: PlaygroundTierList[]; ost: OstTournament[] } {
  const goty = (all('SELECT year, data, updated_at FROM playground_goty WHERE user_id = ? ORDER BY year DESC', userId) as any[])
    .map(mapBallotRow).filter(Boolean) as GotyBallot[];
  const gotys = (all('SELECT year, data, updated_at FROM playground_gotys WHERE user_id = ? ORDER BY year DESC', userId) as any[])
    .map(mapBallotRow).filter(Boolean) as GotyBallot[];
  const favorites = (all('SELECT year, data, updated_at FROM playground_favorites WHERE user_id = ? ORDER BY year DESC', userId) as any[])
    .map(mapFavoriteRow).filter(Boolean) as YearFavorite[];
  const versus = (all('SELECT uid, size, data, champion, completed, created_at, updated_at FROM playground_versus WHERE user_id = ? ORDER BY updated_at DESC LIMIT ?', userId, PLAYGROUND_VERSUS_LIMIT) as any[])
    .map(mapVersusRow).filter(Boolean) as VersusTournament[];
  const tierlists = (all('SELECT uid, data, created_at, updated_at FROM playground_tierlists WHERE user_id = ? ORDER BY updated_at DESC LIMIT ?', userId, PLAYGROUND_TIERLIST_LIMIT) as any[])
    .map(mapTierListRow).filter(Boolean) as PlaygroundTierList[];
  const ost = (all('SELECT uid, size, data, champion, completed, created_at, updated_at FROM playground_ost WHERE user_id = ? ORDER BY updated_at DESC LIMIT ?', userId, PLAYGROUND_OST_LIMIT) as any[])
    .map(mapOstRow).filter(Boolean) as OstTournament[];
  return { goty, gotys, favorites, versus, tierlists, ost };
}

type PlaygroundTombKind = 'goty' | 'gotys' | 'fav' | 'tier' | 'ost';
function isPlaygroundTombKind(v: any): v is PlaygroundTombKind {
  return v === 'goty' || v === 'gotys' || v === 'fav' || v === 'tier' || v === 'ost';
}

function clearTombstone(userId: number, kind: PlaygroundTombKind, ref: string): void {
  run('DELETE FROM playground_deletes WHERE user_id = ? AND kind = ? AND ref = ?', userId, kind, ref);
}

function setTombstone(userId: number, kind: PlaygroundTombKind, ref: string, deletedAt: number): void {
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

function writeLocalGotysBallot(userId: number, ballot: GotyBallot): void {
  run(
    `INSERT INTO playground_gotys (user_id, year, data, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id, year) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
    userId, ballot.year, JSON.stringify(ballot.categories), ballot.updatedAt
  );
  clearTombstone(userId, 'gotys', String(ballot.year));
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
    userId, v.id, v.size, JSON.stringify({ games: v.games, picks: v.picks, filter: v.filter, ...(v.saga ? { saga: v.saga } : {}) }), v.champion, v.completed ? 1 : 0, v.createdAt, v.updatedAt
  );
}

function writeLocalTierList(userId: number, t: PlaygroundTierList): void {
  run(
    `INSERT INTO playground_tierlists (user_id, uid, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id, uid) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
    userId, t.id, JSON.stringify({ name: t.name, tiers: t.tiers, games: t.games, placements: t.placements, order: t.order }), t.createdAt, t.updatedAt
  );
  clearTombstone(userId, 'tier', t.id);
}

function writeLocalOst(userId: number, t: OstTournament): void {
  run(
    `INSERT INTO playground_ost (user_id, uid, size, data, champion, completed, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, uid) DO UPDATE SET size = excluded.size, data = excluded.data, champion = excluded.champion,
       completed = excluded.completed, updated_at = excluded.updated_at`,
    userId, t.id, t.size, JSON.stringify({ games: t.games, songs: t.songs, picks: t.picks, filter: t.filter, ...(t.saga ? { saga: t.saga } : {}) }), t.champion, t.completed ? 1 : 0, t.createdAt, t.updatedAt
  );
  clearTombstone(userId, 'ost', t.id);
}

function normalizeVersusInput(body: any): { id: string; size: 8 | 16 | 32; games: PlaygroundGame[]; picks: Record<string, string>; champion: string | null; filter: VersusFilter; saga?: string | null } {
  const id = String(body?.id ?? '');
  if (!/^pgv_[a-z0-9]{8,40}$/.test(id)) throw new PlaygroundError('Invalid tournament id', 400, 'invalid_input');
  const sizeNum = Number(body?.size);
  const size = sizeNum === 32 || sizeNum === 16 || sizeNum === 8 ? sizeNum : null;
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
  const filter = cleanVersusFilter(body?.filter);
  const sagaRaw = String(body?.saga ?? '');
  const saga = filter === 'saga' && /^[a-z0-9_]{2,32}$/.test(sagaRaw) ? sagaRaw : null;
  if (filter === 'saga' && !saga) throw new PlaygroundError('Invalid saga', 400, 'invalid_input');
  return { id, size: size as 8 | 16 | 32, games, picks, champion, filter, ...(saga ? { saga } : {}) };
}

function cloudVersus(raw: any): VersusTournament | null {
  if (!raw || typeof raw !== 'object') return null;
  return mapVersusRow({
    uid: raw.id, size: raw.size, data: JSON.stringify({ games: raw.games, picks: raw.picks, filter: raw.filter, ...(raw.saga ? { saga: raw.saga } : {}) }),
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
  const cloudGotys: any[] = Array.isArray(cloud.gotys) ? cloud.gotys : [];
  const cloudFavs: any[] = Array.isArray(cloud.favorites) ? cloud.favorites : [];
  const cloudVersusRaw: any[] = Array.isArray(cloud.versus) ? cloud.versus : [];
  const cloudTiersRaw: any[] = Array.isArray(cloud.tierlists) ? cloud.tierlists : [];
  const cloudOstRaw: any[] = Array.isArray(cloud.ost) ? cloud.ost : [];
  const cloudSuggs: any[] = Array.isArray(cloud.suggestions) ? cloud.suggestions : [];

  const tombstones = new Map<string, number>();
  for (const t of all('SELECT kind, ref, deleted_at FROM playground_deletes WHERE user_id = ?', userId) as any[]) {
    const kind = String(t.kind || '');
    if (!isPlaygroundTombKind(kind) || !t.ref) continue;
    tombstones.set(`${kind}:${t.ref}`, Math.trunc(Number(t.deleted_at || 0)));
  }
  const localPending = new Map(tombstones);

  // 1) Merge cloud tombstones (deletions made on other devices) and push pending local deletions.
  //    Resolve each item by timestamp: a tombstone only removes local data that is not newer.
  const cloudTombs = new Map<string, number>();
  for (const t of (Array.isArray(cloud.tombstones) ? cloud.tombstones : [])) {
    const kind = String(t?.kind || '');
    const ref = String(t?.ref || '');
    const at = Math.trunc(Number(t?.deletedAt || 0));
    if (!isPlaygroundTombKind(kind) || !ref || at <= 0) continue;
    const key = `${kind}:${ref}`;
    if (at > (cloudTombs.get(key) || 0)) cloudTombs.set(key, at);
  }
  for (const [tkey, at] of cloudTombs) {
    if (at <= (tombstones.get(tkey) || 0)) continue;
    const sep = tkey.indexOf(':');
    const kind = tkey.slice(0, sep) as PlaygroundTombKind;
    const ref = tkey.slice(sep + 1);
    setTombstone(userId, kind, ref, at);
    tombstones.set(tkey, at);
  }
  const gone = new Set<string>();
  for (const [tkey, at] of [...localPending]) {
    if (at <= (cloudTombs.get(tkey) || 0)) continue; // cloud already has this deletion (or a newer one)
    const sep = tkey.indexOf(':');
    const kind = tkey.slice(0, sep) as PlaygroundTombKind;
    const ref = tkey.slice(sep + 1);
    let r: any = null;
    if (kind === 'goty') r = await saveCloudPlaygroundGoty(userId, { year: Number(ref), categories: {}, deletedAt: at }).catch(() => null);
    else if (kind === 'gotys') r = await saveCloudPlaygroundGotys(userId, { year: Number(ref), categories: {}, deletedAt: at }).catch(() => null);
    else if (kind === 'fav') r = await saveCloudPlaygroundFavorite(userId, { year: Number(ref), game: null, deletedAt: at }).catch(() => null);
    else if (kind === 'tier') r = await deleteCloudPlaygroundTierList(userId, ref, at).catch(() => null);
    else if (kind === 'ost') r = await deleteCloudPlaygroundOst(userId, ref, at).catch(() => null);
    if (r?.ok) {
      clearTombstone(userId, kind, ref);
      tombstones.delete(tkey);
      // kept=true means the cloud holds a newer live copy (a concurrent edit won): let it pull below.
      if (!r.data?.kept) gone.add(tkey);
    }
  }
  // Delete local copies older than any tombstone (cloud or still-pending local deletion).
  for (const [tkey, at] of tombstones) {
    const sep = tkey.indexOf(':');
    const kind = tkey.slice(0, sep) as PlaygroundTombKind;
    const ref = tkey.slice(sep + 1);
    if (kind === 'goty' || kind === 'gotys' || kind === 'fav') {
      const year = Number(ref);
      if (!Number.isInteger(year)) continue;
      const table = kind === 'goty' ? 'playground_goty' : (kind === 'gotys' ? 'playground_gotys' : 'playground_favorites');
      const row = get(`SELECT updated_at FROM ${table} WHERE user_id = ? AND year = ?`, userId, year) as any;
      if (row && Number(row.updated_at || 0) <= at) run(`DELETE FROM ${table} WHERE user_id = ? AND year = ?`, userId, year);
    } else {
      const row = (kind === 'tier'
        ? get('SELECT updated_at FROM playground_tierlists WHERE user_id = ? AND uid = ?', userId, ref)
        : get('SELECT updated_at FROM playground_ost WHERE user_id = ? AND uid = ?', userId, ref)) as any;
      if (row && Number(row.updated_at || 0) <= at) {
        if (kind === 'tier') run('DELETE FROM playground_tierlists WHERE user_id = ? AND uid = ?', userId, ref);
        else run('DELETE FROM playground_ost WHERE user_id = ? AND uid = ?', userId, ref);
      }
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

  const localGotys = new Map<number, GotyBallot>(local.gotys.map((b) => [b.year, b]));
  const cloudGotysMap = new Map<number, any>();
  for (const raw of cloudGotys) {
    const year = cleanPlaygroundYear(raw?.year);
    if (!year) continue;
    cloudGotysMap.set(year, raw);
    const tkey = `gotys:${year}`;
    if (gone.has(tkey)) continue;
    const updatedAt = Math.trunc(Number(raw?.updatedAt || 0));
    const tomb = tombstones.get(tkey);
    if (tomb != null && updatedAt <= tomb) continue;
    const categories = parseCategories(raw?.categories);
    if (!hasAnyCategory(categories)) continue;
    const cur = localGotys.get(year);
    if (updatedAt > Number(cur?.updatedAt || 0)) {
      writeLocalGotysBallot(userId, { year, categories, updatedAt });
      localGotys.set(year, { year, categories, updatedAt });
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

  const localTiers = new Map<string, PlaygroundTierList>(local.tierlists.map((t) => [t.id, t]));
  const cloudTiersMap = new Map<string, PlaygroundTierList>();
  for (const raw of cloudTiersRaw) {
    const mapped = mapCloudTierList(raw);
    if (!mapped) continue;
    const tkey = `tier:${mapped.id}`;
    cloudTiersMap.set(mapped.id, mapped);
    if (gone.has(tkey)) continue;
    const tomb = tombstones.get(tkey);
    if (tomb != null && mapped.updatedAt <= tomb) continue;
    const cur = localTiers.get(mapped.id);
    if (mapped.updatedAt > Number(cur?.updatedAt || 0)) {
      writeLocalTierList(userId, mapped);
      localTiers.set(mapped.id, mapped);
      if (tomb != null) tombstones.delete(tkey);
    }
  }

  const localOst = new Map<string, OstTournament>(local.ost.map((o) => [o.id, o]));
  const cloudOstMap = new Map<string, OstTournament>();
  for (const raw of cloudOstRaw) {
    const mapped = mapCloudOst(raw);
    if (!mapped) continue;
    const tkey = `ost:${mapped.id}`;
    cloudOstMap.set(mapped.id, mapped);
    if (gone.has(tkey)) continue;
    const tomb = tombstones.get(tkey);
    if (tomb != null && mapped.updatedAt <= tomb) continue;
    const cur = localOst.get(mapped.id);
    if (mapped.updatedAt > Number(cur?.updatedAt || 0)) {
      writeLocalOst(userId, mapped);
      localOst.set(mapped.id, mapped);
      if (tomb != null) tombstones.delete(tkey);
    }
  }

  // 3) Local -> cloud: entries newer than the cloud snapshot are pushed and adopt the server timestamp.
  //    A local entry newer than a tombstone is a deliberate re-save: push it and let it win.
  const tombBlocked = (tkey: string, updatedAt: number) => {
    const t = tombstones.get(tkey);
    return t != null && updatedAt <= t;
  };
  for (const ballot of [...localGoty.values()]) {
    const tkey = `goty:${ballot.year}`;
    if (tombBlocked(tkey, ballot.updatedAt)) continue;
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
      tombstones.delete(tkey);
    }
  }
  for (const ballot of [...localGotys.values()]) {
    const tkey = `gotys:${ballot.year}`;
    if (tombBlocked(tkey, ballot.updatedAt)) continue;
    const cloudItem = cloudGotysMap.get(ballot.year);
    if (ballot.updatedAt <= Number(cloudItem?.updatedAt || 0)) continue;
    const r = await saveCloudPlaygroundGotys(userId, { year: ballot.year, categories: ballot.categories }).catch(() => null);
    const cb = r?.ok ? r.data?.ballot : null;
    if (!cb) continue;
    const saved: GotyBallot = {
      year: ballot.year,
      categories: parseCategories(cb.categories ?? ballot.categories),
      updatedAt: Math.trunc(Number(cb.updatedAt || ballot.updatedAt)),
    };
    if (!hasAnyCategory(saved.categories)) {
      run('DELETE FROM playground_gotys WHERE user_id = ? AND year = ?', userId, ballot.year);
      localGotys.delete(ballot.year);
    } else {
      writeLocalGotysBallot(userId, saved);
      localGotys.set(ballot.year, saved);
      tombstones.delete(tkey);
    }
  }
  for (const fav of [...localFavs.values()]) {
    const tkey = `fav:${fav.year}`;
    if (tombBlocked(tkey, fav.updatedAt)) continue;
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
    tombstones.delete(tkey);
  }
  const localVersusByUpdated = [...localVersus.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, PLAYGROUND_VERSUS_LIMIT);
  for (const v of localVersusByUpdated) {
    const cloudItem = cloudVersusMap.get(v.id);
    if (v.updatedAt <= Number(cloudItem?.updatedAt || 0)) continue;
    const r = await saveCloudPlaygroundVersus(userId, { id: v.id, size: v.size, games: v.games, picks: v.picks, champion: v.champion, filter: v.filter, ...(v.saga ? { saga: v.saga } : {}) }).catch(() => null);
    const cv = r?.ok ? cloudVersus(r.data?.versus) : null;
    if (!cv) continue;
    writeLocalVersus(userId, cv);
  }
  const localTiersByUpdated = [...localTiers.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, PLAYGROUND_TIERLIST_LIMIT);
  for (const t of localTiersByUpdated) {
    const tkey = `tier:${t.id}`;
    if (tombBlocked(tkey, t.updatedAt)) continue;
    const cloudItem = cloudTiersMap.get(t.id);
    if (t.updatedAt <= Number(cloudItem?.updatedAt || 0)) continue;
    const r = await saveCloudPlaygroundTierList(userId, { id: t.id, name: t.name, tiers: t.tiers, games: t.games, placements: t.placements, order: t.order }).catch(() => null);
    const ct = r?.ok ? mapCloudTierList(r.data?.tierlist) : null;
    if (ct) { writeLocalTierList(userId, ct); tombstones.delete(tkey); }
  }
  const localOstByUpdated = [...localOst.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, PLAYGROUND_OST_LIMIT);
  for (const o of localOstByUpdated) {
    const okey = `ost:${o.id}`;
    if (tombBlocked(okey, o.updatedAt)) continue;
    const cloudItem = cloudOstMap.get(o.id);
    if (o.updatedAt <= Number(cloudItem?.updatedAt || 0)) continue;
    const r = await saveCloudPlaygroundOst(userId, { id: o.id, size: o.size, games: o.games, songs: o.songs, picks: o.picks, champion: o.champion, filter: o.filter, saga: o.saga || null }).catch(() => null);
    const co = r?.ok ? mapCloudOst(r.data?.ost) : null;
    if (co) { writeLocalOst(userId, co); tombstones.delete(okey); }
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
      const r = await saveCloudPlaygroundGoty(userId, { year, categories: {}, deletedAt }).catch(() => null);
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

/** "GOTYs" reto: same 5 categories as Personal GOTY but the picker restricts games to the chosen release year. */
export async function saveGotysBallot(userId: number, body: any): Promise<{ ballot: GotyBallot | null; cleared?: boolean; synced: boolean }> {
  const year = cleanPlaygroundYear(body?.year);
  if (!year) throw new PlaygroundError('Invalid year', 400, 'invalid_input');
  const rawCats = body?.categories && typeof body.categories === 'object' ? body.categories : {};
  const categories = parseCategories(rawCats);
  const filled = PLAYGROUND_GOTY_CATEGORIES.filter((k) => !!categories[k]).length;
  const existing = get('SELECT updated_at FROM playground_gotys WHERE user_id = ? AND year = ?', userId, year) as any;
  const linked = hasCloudSync(userId);

  if (!filled) {
    const deletedAt = nextTs(existing?.updated_at);
    run('DELETE FROM playground_gotys WHERE user_id = ? AND year = ?', userId, year);
    let synced = false;
    if (linked) {
      const r = await saveCloudPlaygroundGotys(userId, { year, categories: {}, deletedAt }).catch(() => null);
      synced = !!r?.ok;
    }
    if (linked && !synced) setTombstone(userId, 'gotys', String(year), deletedAt);
    else clearTombstone(userId, 'gotys', String(year));
    return { ballot: null, cleared: true, synced };
  }

  let ballot: GotyBallot = { year, categories, updatedAt: nextTs(existing?.updated_at) };
  let synced = false;
  if (linked) {
    const r = await saveCloudPlaygroundGotys(userId, { year, categories }).catch(() => null);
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
  writeLocalGotysBallot(userId, ballot);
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
      const r = await saveCloudPlaygroundFavorite(userId, { year, game: null, deletedAt }).catch(() => null);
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

export async function saveTierList(userId: number, body: any): Promise<{ tierlist: PlaygroundTierList; synced: boolean }> {
  const input = normalizeTierListInput(body);
  const existing = get('SELECT created_at, updated_at FROM playground_tierlists WHERE user_id = ? AND uid = ?', userId, input.id) as any;
  if (!existing) {
    const countRow = get('SELECT COUNT(*) AS c FROM playground_tierlists WHERE user_id = ?', userId) as any;
    if (Number(countRow?.c || 0) >= PLAYGROUND_TIERLIST_LIMIT) {
      throw new PlaygroundError('Tier list limit reached (max 40)', 400, 'invalid_input');
    }
  }
  const now = nowSec();
  const createdAt = Math.trunc(Number(existing?.created_at || now));
  let tierlist: PlaygroundTierList = {
    ...input,
    createdAt,
    updatedAt: nextTs(existing?.updated_at),
  };
  let synced = false;
  if (hasCloudSync(userId)) {
    const r = await saveCloudPlaygroundTierList(userId, {
      id: input.id, name: input.name, tiers: input.tiers, games: input.games, placements: input.placements, order: input.order,
    }).catch(() => null);
    const ct = r?.ok ? mapCloudTierList(r.data?.tierlist) : null;
    if (ct) {
      tierlist = ct;
      synced = true;
    }
  }
  writeLocalTierList(userId, tierlist);
  return { tierlist, synced };
}

export async function deleteTierList(userId: number, rawId: any): Promise<{ deleted: true; synced: boolean }> {
  const id = String(rawId ?? '');
  if (!/^pgt_[a-z0-9]{8,40}$/.test(id)) throw new PlaygroundError('Invalid tier list id', 400, 'invalid_input');
  const existing = get('SELECT updated_at FROM playground_tierlists WHERE user_id = ? AND uid = ?', userId, id) as any;
  const deletedAt = nextTs(existing?.updated_at);
  run('DELETE FROM playground_tierlists WHERE user_id = ? AND uid = ?', userId, id);
  const linked = hasCloudSync(userId);
  let synced = false;
  if (linked) {
    const r = await deleteCloudPlaygroundTierList(userId, id, deletedAt).catch(() => null);
    synced = !!r?.ok;
  }
  if (linked && !synced) setTombstone(userId, 'tier', id, deletedAt);
  else clearTombstone(userId, 'tier', id);
  return { deleted: true, synced };
}

const TIER_SHARE_LEN = 8;
function normalizeTierShareCode(raw: any): string {
  const code = String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return code.length === TIER_SHARE_LEN ? code : '';
}
function randomLocalTierListId(): string {
  return `pgt_${crypto.randomBytes(16).toString('hex')}`;
}

/** Cached cover URLs for the 30 pre-established OST sagas (cloud cache; empty when offline/unlinked). */
export async function getOstSagaCovers(userId: number): Promise<{ sagas: { id: string; name?: string; covers: string[]; gameCount?: number }[] }> {
  if (!hasCloudSync(userId)) return { sagas: [] };
  const r = await getCloudOstSagas(userId).catch(() => null);
  const list = r?.ok && Array.isArray(r.data?.sagas) ? r.data.sagas : [];
  const sagas: { id: string; name?: string; covers: string[]; gameCount?: number }[] = [];
  for (const raw of list) {
    const id = String(raw?.id || '');
    if (!/^[a-z0-9_]{2,32}$/.test(id)) continue;
    const covers = (Array.isArray(raw?.covers) ? raw.covers : [])
      .filter((u: any) => typeof u === 'string' && /^https:\/\/images\.igdb\.com\//i.test(u))
      .slice(0, 6);
    const name = String(raw?.name || '').slice(0, 80);
    const gameCount = Number.isFinite(Number(raw?.gameCount)) ? Math.max(0, Math.trunc(Number(raw.gameCount))) : 0;
    if (covers.length || gameCount) sagas.push({ id, ...(name ? { name } : {}), covers, gameCount });
  }
  return { sagas };
}

/** Cached IGDB games for one pre-established saga (same pools as Guerra de OSTs), used by preset Tier Lists. */
export async function getSagaGames(userId: number, rawSagaId: any): Promise<{ saga: { id: string }; games: PlaygroundGame[] }> {
  const sagaId = String(rawSagaId ?? '');
  if (!/^[a-z0-9_]{2,32}$/.test(sagaId)) throw new PlaygroundError('Invalid saga', 400, 'invalid_input');
  if (!hasCloudSync(userId)) return { saga: { id: sagaId }, games: [] };
  const r = await getCloudSagaGames(userId, sagaId).catch(() => null);
  if (!r?.ok) {
    if (r?.status === 404) throw new PlaygroundError('Unknown saga', 404, 'not_found');
    throw new PlaygroundError('Could not load saga games', 502, 'saga_games_failed');
  }
  const rawGames = Array.isArray(r.data?.games) ? r.data.games : [];
  const seen = new Set<string>();
  const games: PlaygroundGame[] = [];
  for (const raw of rawGames) {
    const g = normalizeFavoriteItem(raw);
    if (!g || seen.has(g.key)) continue;
    seen.add(g.key);
    games.push(g);
    if (games.length >= 50) break;
  }
  return { saga: { id: sagaId }, games };
}

/** Creates or refreshes the unlisted share code for a tier list (pushes the latest local version first). */
export async function shareTierList(userId: number, rawId: any): Promise<{ code: string; synced: boolean }> {
  const id = String(rawId ?? '');
  if (!/^pgt_[a-z0-9]{8,40}$/.test(id)) throw new PlaygroundError('Invalid tier list id', 400, 'invalid_input');
  const localRow = get('SELECT uid, data, created_at, updated_at FROM playground_tierlists WHERE user_id = ? AND uid = ?', userId, id) as any;
  if (!localRow) throw new PlaygroundError('Tier list not found', 404, 'not_found');
  if (!hasCloudSync(userId)) throw new PlaygroundError('cloud_unlinked', 409, 'cloud_unlinked');
  const localTl = mapTierListRow(localRow);
  let synced = false;
  if (localTl) {
    const push = await saveCloudPlaygroundTierList(userId, { id: localTl.id, name: localTl.name, tiers: localTl.tiers, games: localTl.games, placements: localTl.placements, order: localTl.order }).catch(() => null);
    const pushed = push?.ok ? mapCloudTierList(push.data?.tierlist) : null;
    if (pushed) { writeLocalTierList(userId, pushed); synced = true; }
  }
  const r = await shareCloudTierList(userId, id).catch(() => null);
  const code = r?.ok && r.data?.code ? String(r.data.code) : '';
  if (!code) {
    if (r?.unlinked || r?.status === 401) throw new PlaygroundError('cloud_unlinked', 409, 'cloud_unlinked');
    if (r?.status === 404) throw new PlaygroundError('Tier list not found', 404, 'not_found');
    throw new PlaygroundError('Could not create share code', 502, 'share_failed');
  }
  return { code, synced };
}

/** Revokes the share code for a tier list (the list itself is untouched). */
export async function revokeTierListShare(userId: number, rawId: any): Promise<{ revoked: boolean; synced: boolean }> {
  const id = String(rawId ?? '');
  if (!/^pgt_[a-z0-9]{8,40}$/.test(id)) throw new PlaygroundError('Invalid tier list id', 400, 'invalid_input');
  if (!hasCloudSync(userId)) throw new PlaygroundError('cloud_unlinked', 409, 'cloud_unlinked');
  const r = await deleteCloudTierListShare(userId, id).catch(() => null);
  if (!r?.ok) {
    if (r?.unlinked || r?.status === 401) throw new PlaygroundError('cloud_unlinked', 409, 'cloud_unlinked');
    throw new PlaygroundError('Could not revoke share code', 502, 'share_failed');
  }
  return { revoked: true, synced: true };
}

/** Redeems a share code into a new tier list owned by this user (saved local + cloud). */
export async function redeemTierListShare(userId: number, rawCode: any): Promise<{ tierlist: PlaygroundTierList; synced: boolean }> {
  const code = normalizeTierShareCode(rawCode);
  if (!code) throw new PlaygroundError('Invalid code', 400, 'invalid_input');
  if (!hasCloudSync(userId)) throw new PlaygroundError('cloud_unlinked', 409, 'cloud_unlinked');
  const r = await redeemCloudTierList(userId, code).catch(() => null);
  if (!r?.ok) {
    if (r?.unlinked || r?.status === 401) throw new PlaygroundError('cloud_unlinked', 409, 'cloud_unlinked');
    if (r?.status === 404 || r?.code === 'tierlist_share_not_found') throw new PlaygroundError('Tier list code not found', 404, 'tierlist_share_not_found');
    throw new PlaygroundError('Could not redeem code', 502, 'share_failed');
  }
  const snap = r.data?.tierlist;
  if (!snap || typeof snap !== 'object') throw new PlaygroundError('Could not redeem code', 502, 'share_failed');
  return saveTierList(userId, {
    id: randomLocalTierListId(),
    name: snap.name, tiers: snap.tiers, games: snap.games, placements: snap.placements, order: snap.order,
  });
}

export async function saveOstTournament(userId: number, body: any): Promise<{ ost: OstTournament; synced: boolean }> {
  const input = normalizeOstInput(body);
  const existing = get('SELECT created_at, updated_at FROM playground_ost WHERE user_id = ? AND uid = ?', userId, input.id) as any;
  if (!existing) {
    const countRow = get('SELECT COUNT(*) AS c FROM playground_ost WHERE user_id = ?', userId) as any;
    if (Number(countRow?.c || 0) >= PLAYGROUND_OST_LIMIT) {
      throw new PlaygroundError('OST tournament limit reached (max 12)', 400, 'ost_limit_reached');
    }
  }
  const now = nowSec();
  const createdAt = Math.trunc(Number(existing?.created_at || now));
  let ost: OstTournament = {
    ...input,
    completed: !!input.champion,
    createdAt,
    updatedAt: nextTs(existing?.updated_at),
  };
  let synced = false;
  if (hasCloudSync(userId)) {
    const r = await saveCloudPlaygroundOst(userId, { ...input, saga: input.filter === 'saga' ? input.saga : null }).catch(() => null);
    const co = r?.ok ? mapCloudOst(r.data?.ost) : null;
    if (co) {
      ost = co;
      synced = true;
    }
  }
  writeLocalOst(userId, ost);
  return { ost, synced };
}

export async function deleteOstTournament(userId: number, rawId: any): Promise<{ deleted: true; synced: boolean }> {
  const id = String(rawId ?? '');
  if (!/^pgo_[a-z0-9]{8,40}$/.test(id)) throw new PlaygroundError('Invalid OST tournament id', 400, 'invalid_input');
  const existing = get('SELECT updated_at FROM playground_ost WHERE user_id = ? AND uid = ?', userId, id) as any;
  const deletedAt = nextTs(existing?.updated_at);
  run('DELETE FROM playground_ost WHERE user_id = ? AND uid = ?', userId, id);
  const linked = hasCloudSync(userId);
  let synced = false;
  if (linked) {
    const r = await deleteCloudPlaygroundOst(userId, id, deletedAt).catch(() => null);
    synced = !!r?.ok;
  }
  if (linked && !synced) setTombstone(userId, 'ost', id, deletedAt);
  else clearTombstone(userId, 'ost', id);
  return { deleted: true, synced };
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

type PersonalRatings = { appids: Record<string, number>; gameKeys: Record<string, number> };

/** Personal 1–10 scores (Steam library reviews + catalog reviews + collection ratings), cached for a few hours. */
async function loadPersonalRatings(userId: number): Promise<PersonalRatings> {
  const cacheKey = `pgratings:${userId}`;
  const cached = cacheGet(cacheKey, 6 * 3600) as PersonalRatings | null;
  if (!hasCloudSync(userId)) return { appids: {}, gameKeys: {} };
  const r = await getCloudPlaygroundRatings(userId).catch(() => null);
  if (r?.ok && r.data) {
    const ratings: PersonalRatings = {
      appids: r.data.appids && typeof r.data.appids === 'object' ? r.data.appids : {},
      gameKeys: r.data.gameKeys && typeof r.data.gameKeys === 'object' ? r.data.gameKeys : {},
    };
    cacheSet(cacheKey, ratings);
    return ratings;
  }
  if (cached) return cached;
  throw new PlaygroundError('Could not load your personal ratings.', 502, 'server_error');
}

/**
 * Draws 16 or 32 games from the user's whole repertoire (Steam library + external collection).
 * filter: 'random' (any games), 'hours' (top by playtime) or 'rating' (top by personal score).
 * Top-N lists are seeded in random order once selected, so the bracket is not simply 1 vs N.
 */
type RepertoirePoolEntry = { game: PlaygroundGame; hours: number; rating: number | null };

function buildRepertoirePool(userId: number, ratings: PersonalRatings): RepertoirePoolEntry[] {
  const collRows = all(
    `SELECT source, source_id, steam_appid, igdb_id, name, cover_url, header_url, icon_url, external, hours, hours_offset, rating
     FROM collection_entries WHERE user_id = ?`,
    userId
  ) as any[];
  const ownedOffsets = new Map<number, number>();
  const ownedFallbackRatings = new Map<number, number>();
  const extRows: any[] = [];
  for (const r of collRows) {
    if (Number(r.external) === 1) { extRows.push(r); continue; }
    if (r.source === 'steam') {
      const appid = Number(r.source_id || r.steam_appid || 0);
      if (!appid) continue;
      const offset = Number(r.hours_offset);
      if (Number.isFinite(offset)) ownedOffsets.set(appid, offset);
      const rt = Number(r.rating);
      if (Number.isFinite(rt) && rt > 0) ownedFallbackRatings.set(appid, rt);
    }
  }
  const ownedRows = all(
    `SELECT ug.appid, g.name, g.cover_image, g.header_image, g.icon_url, COALESCE(ug.playtime_forever, 0) AS playtime_forever
     FROM user_games ug JOIN games g ON g.appid = ug.appid WHERE ug.user_id = ?`,
    userId
  ) as any[];
  const ownedAppids = new Set<number>();
  const pool: RepertoirePoolEntry[] = [];
  for (const row of ownedRows) {
    const appid = Number(row.appid);
    if (!Number.isInteger(appid) || appid <= 0) continue;
    ownedAppids.add(appid);
    const game = normalizeFavoriteItem({
      owned: true, source: 'steam', sourceId: String(appid), name: row.name || `App ${appid}`,
      coverImage: row.cover_image, headerImage: row.header_image, iconUrl: row.icon_url,
    });
    if (!game) continue;
    const minutes = Math.max(0, Number(row.playtime_forever || 0));
    const hours = Math.max(0, minutes / 60 + (ownedOffsets.get(appid) || 0));
    const rawRating = ratings.appids[String(appid)];
    const rating = rawRating != null && Number.isFinite(Number(rawRating))
      ? Number(rawRating)
      : (ownedFallbackRatings.get(appid) ?? null);
    pool.push({ game, hours, rating });
  }
  for (const r of extRows) {
    const appid = Number(r.steam_appid || (r.source === 'steam' ? r.source_id : 0));
    if (appid && ownedAppids.has(appid)) continue;
    const game = normalizeFavoriteItem({
      owned: false, source: r.source, sourceId: r.source_id, name: r.name,
      coverImage: r.cover_url, headerImage: r.header_url, iconUrl: r.icon_url,
      steamAppid: r.steam_appid, igdbId: r.igdb_id,
    });
    if (!game) continue;
    const hours = Math.max(0, Number(r.hours ?? r.hours_offset ?? 0) || 0);
    const keys: string[] = [];
    if (appid) keys.push(`steam:${appid}`);
    keys.push(r.source === 'igdb' ? `igdb:${r.source_id}` : `steam:${r.source_id}`);
    let rating: number | null = null;
    for (const k of keys) {
      const v = ratings.gameKeys[k];
      if (v != null && Number.isFinite(Number(v))) { rating = Number(v); break; }
    }
    if (rating == null && appid && ratings.appids[String(appid)] != null && Number.isFinite(Number(ratings.appids[String(appid)]))) {
      rating = Number(ratings.appids[String(appid)]);
    }
    if (rating == null && r.rating != null && Number.isFinite(Number(r.rating))) rating = Number(r.rating);
    pool.push({ game, hours, rating });
  }
  const seen = new Set<string>();
  return pool.filter((it) => (seen.has(it.game.key) ? false : (seen.add(it.game.key), true)));
}

export async function randomRepertoireGames(userId: number, rawSize: any, rawFilter: any): Promise<{
  games: PlaygroundGame[]; total: number; eligible: number; size: 8 | 16 | 32; filter: VersusFilter;
}> {
  const sizeNum = Number(rawSize);
  const size: 8 | 16 | 32 = sizeNum === 32 ? 32 : (sizeNum === 16 ? 16 : (sizeNum === 8 ? 8 : 16));
  const filter = cleanVersusFilter(rawFilter);
  const ratings = filter === 'rating' ? await loadPersonalRatings(userId) : { appids: {}, gameKeys: {} };
  const unique = buildRepertoirePool(userId, ratings);
  let eligible = unique;
  if (filter === 'hours') {
    eligible = unique.filter((it) => it.hours > 0)
      .sort((a, b) => b.hours - a.hours || a.game.name.localeCompare(b.game.name, 'es', { sensitivity: 'base', numeric: true }));
  } else if (filter === 'rating') {
    eligible = unique.filter((it) => it.rating != null && it.rating > 0)
      .sort((a, b) => Number(b.rating) - Number(a.rating) || b.hours - a.hours || a.game.name.localeCompare(b.game.name, 'es', { sensitivity: 'base', numeric: true }));
  }
  const total = unique.length;
  const eligibleTotal = eligible.length;
  if (eligibleTotal < size) return { games: [], total, eligible: eligibleTotal, size, filter };
  const chosen = (filter === 'random' ? unique : eligible.slice(0, size)).map((it) => it.game);
  for (let i = chosen.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [chosen[i], chosen[j]] = [chosen[j], chosen[i]];
  }
  return { games: chosen.slice(0, size), total, eligible: eligibleTotal, size, filter };
}

/** Priority list of up to 32 candidate games for Guerra de OSTs auto modes (random / hours / rating / top). */
export async function ostAutoCandidates(userId: number, rawFilter: any): Promise<PlaygroundGame[]> {
  const filter = rawFilter === 'random' ? 'random' : (rawFilter === 'hours' ? 'hours' : (rawFilter === 'rating' ? 'rating' : (rawFilter === 'top' ? 'top' : null)));
  if (!filter) return [];
  if (filter === 'top') {
    // "Mejores OSTs": the highest-rated IGDB games of all time, in rating order. Each device keeps
    // its own candidate order; the cloud draw walks it and skips games with no YouTube songs.
    if (!hasCloudSync(userId)) return [];
    const r = await searchCloudIgdbTop(userId, 40).catch(() => null);
    const rawGames: any[] = Array.isArray(r?.data?.games) ? r.data.games : [];
    const out: PlaygroundGame[] = [];
    for (const raw of rawGames) {
      const g = normalizeFavoriteItem({
        source: 'igdb', sourceId: String(raw?.sourceId ?? raw?.igdbId ?? ''), owned: false,
        name: raw?.name, coverImage: raw?.coverImage ?? null, headerImage: raw?.headerImage ?? null, iconUrl: raw?.iconUrl ?? null,
        steamAppid: raw?.steamAppid ?? null, igdbId: raw?.igdbId ?? raw?.sourceId ?? null,
      });
      if (g) out.push(g);
      if (out.length >= 32) break;
    }
    return out;
  }
  const ratings: PersonalRatings = filter === 'rating' ? await loadPersonalRatings(userId) : { appids: {}, gameKeys: {} };
  const unique = buildRepertoirePool(userId, ratings);
  let list: RepertoirePoolEntry[];
  if (filter === 'hours') {
    list = unique.filter((it) => it.hours > 0)
      .sort((a, b) => b.hours - a.hours || a.game.name.localeCompare(b.game.name, 'es', { sensitivity: 'base', numeric: true }));
  } else if (filter === 'rating') {
    list = unique.filter((it) => it.rating != null && it.rating > 0)
      .sort((a, b) => Number(b.rating) - Number(a.rating) || b.hours - a.hours || a.game.name.localeCompare(b.game.name, 'es', { sensitivity: 'base', numeric: true }));
  } else {
    list = [...unique];
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
  }
  return list.slice(0, 32).map((it) => it.game);
}

/* ------------------------------------------------------------------ */
/* Guerra de OSTs: full-auto YouTube search + random song draw          */
/* ------------------------------------------------------------------ */

type OstCandidate = { v: string; title: string; channel: string; duration: number };
const OST_POOL_MAX = 32;
const OST_CACHE_TTL = 14 * 86400;
const OST_CACHE_EMPTY_TTL = 6 * 3600;
const OST_YT_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
// The desktop window runs at http://localhost:<port>; YouTube rejects many music videos when the
// Referer is an IP address such as 127.0.0.1, so the embed check uses the localhost origin.
const OST_EMBED_REFERER = 'http://localhost/';
const OST_EMBED_ORIGIN = 'http://localhost';
const OST_NEG_RE = /\b(full (ost|album|soundtrack|game soundtrack|original soundtrack)|complete (ost|soundtrack|album|original soundtrack)|all (tracks|songs|themes|boss|vocal)|compilation|playlist|extended|extension|1 ?hour|hour version|\d+\s*hours?|loop|looped|mega ?mix|medley|relax(ing)?|study|sleep|cover|piano|remix|lofi|lo-fi|reverb|slowed|nightcore|bass boosted|chiptune|n163|8 ?bit|16 ?bit|reaction|reviews?|analysis|ranking|ranked|tier list|trailer|teaser|gameplay|walkthrough|cutscene|cinematic|opening movie|opening cinematic|but it s|but all|in the style of|version|reupload|re-upload|epic version|orchestra|orchestral|live|concert|acoustic|metal|sound edit|got me like|be like|meme|parody|musical|nunca termina|lyrics?|letra|legendado|vocal songs|vocal collection|best of|best tracks|game awards|performance at|performed live|reimagined)\b/i;
const OST_CHANNEL_NEG_RE = /\b(violin|piano|cover|orchestra|orchestral|metal|jazz|lofi|lo-fi|remix|reverb|nightcore|8d|karaoke|instrumental|tutorial|reaction|reacts?|musical|parody|meme)\b/i;
const OST_STOP = new Set(['the', 'and', 'of', 'with', 'from', 'edition', 'complete', 'deluxe', 'remastered', 'remake', 'original', 'soundtrack', 'game', 'vol', 'part']);

function ostEscapeRe(s: string): string { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function ostNormText(s: any): string {
  return String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}
function ostCleanGameName(name: any): string {
  return String(name ?? '').replace(/[\u2122\u00ae\u00a9]/g, '').replace(/\s+/g, ' ').trim().slice(0, 120);
}
function ostParseLen(text: any): number {
  const parts = String(text ?? '').split(':').map(Number);
  if (!parts.length || parts.some((n) => !Number.isFinite(n))) return 0;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}
function ostShuffleList<T>(list: T[]): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
async function ostMapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let idx = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (idx < items.length) { const i = idx++; out[i] = await fn(items[i]); }
  });
  await Promise.all(workers);
  return out;
}
function ostExtractJson(html: string, marker: string): any {
  const at = String(html || '').indexOf(marker);
  if (at < 0) return null;
  const start = html.indexOf('{', at + marker.length - 1);
  if (start < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let k = start; k < html.length; k++) {
    const c = html.charAt(k);
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return parseJson<any>(html.slice(start, k + 1), null); }
  }
  return null;
}
function ostExtractVideos(data: any): { id: string; title: string; channel: string; length: string; views: number; verified: boolean }[] {
  const videos: { id: string; title: string; channel: string; length: string; views: number; verified: boolean }[] = [];
  const walk = (o: any) => {
    if (!o || typeof o !== 'object') return;
    if (o.videoRenderer) {
      const v = o.videoRenderer;
      const title = v.title?.runs?.map((x: any) => x.text).join('') || v.title?.simpleText || '';
      const channel = v.ownerText?.runs?.[0]?.text || v.longBylineText?.runs?.[0]?.text || '';
      const badges = (v.ownerBadges || []).map((b: any) => b?.metadataBadgeRenderer?.style || '').join(' ');
      const views = Number(String(v.viewCountText?.simpleText || '').replace(/[^\d]/g, '')) || 0;
      videos.push({ id: String(v.videoId || ''), title, channel, length: v.lengthText?.simpleText || '', views, verified: /VERIFIED/.test(badges) });
      return;
    }
    for (const k of Object.keys(o)) walk(o[k]);
  };
  walk(data);
  return videos;
}
function ostCleanPoolLocal(value: any): OstCandidate[] {
  if (!Array.isArray(value)) return [];
  const out: OstCandidate[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    const v = String(raw?.v ?? '');
    if (!/^[A-Za-z0-9_-]{11}$/.test(v) || seen.has(v)) continue;
    seen.add(v);
    out.push({
      v,
      title: String(raw?.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 200),
      channel: String(raw?.channel ?? '').replace(/\s+/g, ' ').trim().slice(0, 100),
      duration: Math.min(43200, Math.max(0, Math.trunc(Number(raw?.duration) || 0))),
    });
  }
  return out.slice(0, OST_POOL_MAX);
}
function ostBuildPool(videos: any[], gameName: string): OstCandidate[] {
  const clean = ostCleanGameName(gameName);
  const ng = ostNormText(clean);
  if (!ng) return [];
  let tokens = ng.split(' ').filter((w) => w.length >= 4 && !OST_STOP.has(w));
  if (!tokens.length) tokens = ng.split(' ').filter((w) => w.length >= 2);
  const seenRaw = new Set<string>();
  const raw: { id: string; title: string; channel: string; length: string; views: number; verified: boolean }[] = [];
  for (const v of Array.isArray(videos) ? videos : []) {
    const id = String(v?.id ?? '');
    if (!/^[A-Za-z0-9_-]{11}$/.test(id) || seenRaw.has(id)) continue;
    seenRaw.add(id);
    raw.push({
      id,
      title: String(v.title || '').replace(/\s+/g, ' ').trim().slice(0, 200),
      channel: String(v.channel || '').replace(/\s+/g, ' ').trim().slice(0, 100),
      length: String(v.length || ''),
      views: Number(v.views || 0) || 0,
      verified: !!v.verified,
    });
  }
  const freq = new Map<string, number>();
  for (const v of raw) { const key = ostNormText(v.channel); if (key) freq.set(key, (freq.get(key) || 0) + 1); }
  const escNg = ostEscapeRe(ng);
  const sequelRe = /\b(ii|iii|iv|vi|vii|viii|ix|x|\d+)\s*$/.test(ng) ? null : new RegExp(`(?:^|\\s)${escNg}\\s+(?:ii|iii|iv|vi|vii|viii|ix|2|3|4|5|6|7|8|9)(?:\\s|$)`);
  const out: (OstCandidate & { score: number; views: number })[] = [];
  for (const v of raw) {
    const secs = ostParseLen(v.length);
    if (secs < 60 || secs > 12 * 60) continue;
    const nt = ostNormText(v.title);
    const nc = ostNormText(v.channel);
    if (sequelRe && sequelRe.test(nt)) continue;
    const tneg = (' ' + nt + ' ').replace(' ' + ng + ' ', ' ');
    if (OST_NEG_RE.test(tneg) || /#[A-Za-z0-9_]+/.test(v.title) || /\b(tiktok|instagram|fan edit|edit audio)\b/.test(nt)) continue;
    const isTopic = / - topic$/i.test(v.channel.trim());
    const channelCore = v.channel.replace(/ - topic$/i, '');
    if (!isTopic) {
      const dash = channelCore.lastIndexOf(' - ');
      if (dash > 0) {
        const left = ostNormText(channelCore.slice(0, dash));
        const right = ostNormText(channelCore.slice(dash + 3));
        const rel = (s: string) => !!s && (tokens.some((t) => s.includes(t)) || s.includes(ng));
        if (right && !rel(right) && !rel(left)) continue;
      }
    }
    const titleMatch = tokens.some((t) => nt.includes(t)) || (ng.length >= 3 && nt.includes(ng));
    const channelMatch = tokens.some((t) => nc.includes(t)) || nc.includes(ng);
    const titleExact = nt === ng;
    const f = freq.get(nc) || 1;
    if (!(channelMatch || f >= 2 || (titleMatch && !titleExact) || (isTopic && titleMatch))) continue;
    if (!isTopic && OST_CHANNEL_NEG_RE.test(nc) && !channelMatch && f < 2) continue;
    if (/official (music )?video/.test(nt) && !v.verified && !isTopic && f < 2 && !channelMatch) continue;
    if (v.verified && !isTopic && f < 2 && !channelMatch && !/\b(ost|soundtrack|official)\b/.test(nt)) continue;
    let score = 0;
    if (isTopic) score += 6;
    if (v.verified) score += 2;
    if (titleMatch) score += 3;
    if (channelMatch) score += 2;
    if (nt.includes(ng)) score += 2;
    if (/\b(ost|soundtrack|theme|original|official)\b/.test(nt)) score += 1;
    if (f >= 2) score += Math.min(7, 2 + (f - 1) * 2);
    out.push({ v: v.id, title: v.title, channel: v.channel, duration: secs, score, views: v.views });
  }
  out.sort((a, b) => b.score - a.score || b.views - a.views || a.title.localeCompare(b.title));
  return out.slice(0, OST_POOL_MAX).map(({ v, title, channel, duration }) => ({ v, title, channel, duration }));
}
async function ostFetchYtQuery(query: string): Promise<{ ok: boolean; videos: any[] }> {
  try {
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=en&gl=US`;
    const r = await fetch(url, {
      headers: {
        'user-agent': OST_YT_UA, 'accept-language': 'en-US,en;q=0.9', accept: 'text/html,application/xhtml+xml',
        cookie: 'CONSENT=YES+1; SOCS=CAI',
      },
      signal: AbortSignal.timeout(9000),
    });
    if (!r.ok) return { ok: false, videos: [] };
    const html = await r.text();
    const data = ostExtractJson(html, 'ytInitialData');
    if (!data) return { ok: false, videos: [] };
    return { ok: true, videos: ostExtractVideos(data) };
  } catch { return { ok: false, videos: [] }; }
}
async function ostFetchPoolQuery(gameName: string, variant: number): Promise<{ ok: boolean; pool: OstCandidate[] }> {
  const clean = ostCleanGameName(gameName);
  if (!clean) return { ok: false, pool: [] };
  const res = await ostFetchYtQuery(`${clean} ${variant === 1 ? 'soundtrack' : 'OST'}`);
  if (!res.ok) return { ok: false, pool: [] };
  return { ok: true, pool: ostBuildPool(res.videos, clean) };
}
async function getOstPoolLocal(gameKey: string, gameName: string): Promise<{ pool: OstCandidate[]; fetches: number; error: boolean }> {
  const cacheKey = `ostsongs:v1:${gameKey}`;
  const cachedLong = cacheGet(cacheKey, OST_CACHE_TTL);
  const cached = Array.isArray(cachedLong) ? ostCleanPoolLocal(cachedLong) : null;
  if (cached && cached.length) return { pool: cached, fetches: 0, error: false };
  const cachedEmpty = cacheGet(cacheKey, OST_CACHE_EMPTY_TTL);
  if (Array.isArray(cachedEmpty) && cachedEmpty.length === 0) return { pool: [], fetches: 0, error: false };
  let fetches = 0;
  const r = await ostFetchPoolQuery(gameName, 0); fetches++;
  let ok = r.ok;
  let pool = r.pool;
  if (ok && !pool.length) {
    const r2 = await ostFetchPoolQuery(gameName, 1); fetches++;
    if (r2.ok) { ok = true; pool = r2.pool; }
  }
  if (ok) {
    if (pool.length || !cached) cacheSet(cacheKey, pool.length ? pool : (cached || []));
    return { pool: pool.length ? pool : (cached || []), fetches, error: false };
  }
  return { pool: cached || [], fetches, error: true };
}
async function enrichOstPoolLocal(gameKey: string, gameName: string, existing: OstCandidate[]): Promise<{ pool: OstCandidate[]; fetches: number; error: boolean }> {
  const r = await ostFetchPoolQuery(gameName, 1);
  if (!r.ok) return { pool: existing, fetches: 1, error: true };
  const seen = new Set(existing.map((x) => x.v));
  const merged = [...existing];
  for (const c of r.pool) { if (!seen.has(c.v)) { seen.add(c.v); merged.push(c); } }
  const pool = merged.slice(0, OST_POOL_MAX);
  if (pool.length > existing.length) cacheSet(`ostsongs:v1:${gameKey}`, pool);
  return { pool, fetches: 1, error: false };
}
function ostParseEmbeddedPlayerLocal(html: string): any {
  const s = String(html || '');
  const marker = '"embedded_player_response":"';
  const at = s.indexOf(marker);
  if (at < 0) return null;
  let raw = '';
  for (let i = at + marker.length; i < s.length; i++) {
    const ch = s.charAt(i);
    if (ch === '\\') {
      const nx = s.charAt(i + 1);
      if (!nx) break;
      raw += '\\' + nx;
      i++;
      continue;
    }
    if (ch === '"') break;
    raw += ch;
  }
  if (!raw) return null;
  const decoded = parseJson<any>('"' + raw + '"', null);
  if (typeof decoded !== 'string') return null;
  return parseJson<any>(decoded, null);
}
function ostEmbedVerdictLocal(pr: any): 'ok' | 'bad' | 'unknown' {
  if (!pr || typeof pr !== 'object') return 'unknown';
  const p = pr.previewPlayabilityStatus && typeof pr.previewPlayabilityStatus === 'object' ? pr.previewPlayabilityStatus : null;
  const flags = pr.videoFlags && typeof pr.videoFlags === 'object' ? pr.videoFlags : null;
  if (flags && flags.playableInEmbed === false) return 'bad';
  if (!p) return 'unknown';
  if (p.status === 'OK') return p.playableInEmbed === false ? 'bad' : 'ok';
  if (p.status === 'ERROR' && /configuration error/i.test(String(p.reason || ''))) return 'unknown';
  if (p.status) return 'bad';
  return 'unknown';
}
async function ostCheckEmbedLocal(v: string): Promise<'ok' | 'bad' | 'unknown'> {
  // Check the real embed player preview (not just oEmbed, which returns 200 for many label-blocked
  // videos). Running locally also reflects the user's region, catching region-locked embeds.
  try {
    const r = await fetch(`https://www.youtube-nocookie.com/embed/${encodeURIComponent(v)}?autoplay=1&rel=0&playsinline=1&modestbranding=1`, {
      headers: {
        'user-agent': OST_YT_UA, 'accept-language': 'en-US,en;q=0.9', accept: 'text/html,application/xhtml+xml',
        cookie: 'CONSENT=YES+1; SOCS=CAI', referer: OST_EMBED_REFERER, origin: OST_EMBED_ORIGIN,
      },
      signal: AbortSignal.timeout(8000),
    });
    if (r.status === 404 || r.status === 410) return 'bad';
    if (r.ok) {
      const verdict = ostEmbedVerdictLocal(ostParseEmbeddedPlayerLocal(await r.text()));
      if (verdict !== 'unknown') return verdict;
    }
  } catch { /* fall through to oEmbed */ }
  try {
    const r = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${v}`)}&format=json`, {
      headers: { 'user-agent': OST_YT_UA, accept: 'application/json' }, signal: AbortSignal.timeout(5000),
    });
    if (r.ok) return 'unknown';
    if (r.status === 400 || r.status === 401 || r.status === 403 || r.status === 404) return 'bad';
    return 'unknown';
  } catch { return 'unknown'; }
}
function ostCachePurgeLocal(gameKey: string, badIds: Set<string>): void {
  if (!badIds.size) return;
  const key = `ostsongs:v1:${gameKey}`;
  const cached = cacheGet(key, OST_CACHE_TTL);
  if (!Array.isArray(cached)) return;
  const pool = ostCleanPoolLocal(cached);
  const next = pool.filter((c) => !badIds.has(c.v));
  if (next.length !== pool.length) cacheSet(key, next);
}

function normalizeOstDrawInput(body: any): { size: 16 | 32; filter: OstFilter; games: PlaygroundGame[]; saga: string | null } {
  const size = Number(body?.size) === 32 ? 32 : (Number(body?.size) === 16 ? 16 : null);
  if (!size) throw new PlaygroundError('Invalid song count', 400, 'invalid_input');
  const filter = PLAYGROUND_OST_FILTERS.includes(body?.filter) ? body.filter as OstFilter : 'manual';
  if (filter === 'saga') {
    const saga = String(body?.saga ?? '');
    if (!/^[a-z0-9_]{2,32}$/.test(saga)) throw new PlaygroundError('Invalid saga', 400, 'invalid_input');
    return { size: size as 16 | 32, filter, games: [], saga };
  }
  const rawGames = Array.isArray(body?.games) ? body.games.slice(0, 40) : [];
  const games: PlaygroundGame[] = [];
  const keys = new Set<string>();
  for (const raw of rawGames) {
    const g = normalizeFavoriteItem(raw);
    if (!g) throw new PlaygroundError('Invalid game', 400, 'invalid_input');
    if (keys.has(g.key)) continue;
    keys.add(g.key);
    games.push(g);
  }
  if (filter === 'manual') {
    if (!games.length) throw new PlaygroundError('Pick at least one game', 400, 'invalid_input');
    if (games.length > size) throw new PlaygroundError(`You can pick up to ${size} games for ${size} songs.`, 400, 'ost_too_many_games');
    return { size: size as 16 | 32, filter, games, saga: null };
  }
  // Auto modes: the caller doesn't send games; candidates come from the user's repertoire.
  return { size: size as 16 | 32, filter, games: [], saga: null };
}

async function drawOstSongsLocal(size: 16 | 32, games: PlaygroundGame[], filter: OstFilter = 'manual', exclude: string[] = []): Promise<{ songs: OstSong[]; games: PlaygroundGame[] }> {
  const auto = filter !== 'manual';
  const excluded = new Set(exclude.map((v) => String(v || '')).filter((v) => /^[A-Za-z0-9_-]{11}$/.test(v)).slice(0, 100));
  const active: { game: PlaygroundGame; pool: OstCandidate[] }[] = [];
  const queues: { game: PlaygroundGame; items: OstCandidate[] }[] = [];
  const queueByKey = new Map<string, { game: PlaygroundGame; items: OstCandidate[] }>();
  const used = new Set<string>();
  const badEmbed = new Set<string>();
  const dirtyKeys = new Set<string>();
  const enrichedKeys = new Set<string>();
  let fetches = 0;
  let hadError = false;
  let idx = 0;

  const addGame = (game: PlaygroundGame, pool: OstCandidate[]) => {
    active.push({ game, pool });
    const q = { game, items: ostShuffleList(pool.filter((s) => !excluded.has(s.v))) };
    queues.push(q);
    queueByKey.set(game.key, q);
  };
  const nextFrom = (q: { game: PlaygroundGame; items: OstCandidate[] } | undefined): OstCandidate | null => {
    while (q && q.items.length) {
      const c = q.items.shift();
      if (!c) continue;
      if (used.has(c.v) || excluded.has(c.v) || badEmbed.has(c.v)) continue;
      return c;
    }
    return null;
  };
  const markBad = (videoId: string, gameKey: string | null) => {
    if (!videoId || excluded.has(videoId)) return;
    badEmbed.add(videoId);
    if (gameKey) dirtyKeys.add(gameKey);
  };
  const pendingCount = () => queues.reduce((n, q) => n + q.items.length, 0);

  if (!auto) {
    const loaded = await ostMapLimit(games, 4, async (g) => ({ game: g, ...(await getOstPoolLocal(g.key, g.name)) }));
    for (const r of loaded) {
      fetches += r.fetches;
      if (!r.pool.length) {
        if (r.error) throw new PlaygroundError('Could not search songs on YouTube right now.', 502, 'ost_search_failed');
        throw new PlaygroundError(`No songs found for "${r.game.name}" on YouTube.`, 400, 'ost_no_songs');
      }
      addGame(r.game, r.pool);
    }
  } else {
    const target = Math.min(OST_AUTO_GAMES, size);
    while (idx < games.length) {
      if (active.length >= target && pendingCount() >= size) break;
      if (active.length >= size) break;
      const batch = games.slice(idx, idx + Math.min(4, size - active.length));
      idx += batch.length;
      const loaded = await ostMapLimit(batch, 4, async (g) => ({ game: g, ...(await getOstPoolLocal(g.key, g.name)) }));
      for (const r of loaded) {
        fetches += r.fetches;
        if (r.pool.length) addGame(r.game, r.pool);
        else if (r.error) hadError = true;
      }
    }
    if (!active.length) {
      if (hadError) throw new PlaygroundError('Could not search songs on YouTube right now.', 502, 'ost_search_failed');
      throw new PlaygroundError('Not enough songs found in this mode.', 400, 'ost_not_enough');
    }
  }

  // Pick one candidate per game in round-robin order (every active game contributes at least one),
  // verify the picked videos in the real embed player and replace any non-playable one with the next
  // candidate of the same game (or another game if that pool runs out).
  const slots: (OstSong | null)[] = new Array(size).fill(null);
  const slotGame: (string | null)[] = new Array(size).fill(null);
  let filled = 0;
  while (filled < size) {
    let added = false;
    for (const q of queues) {
      if (filled >= size) break;
      const c = nextFrom(q);
      if (!c) continue;
      used.add(c.v);
      slots[filled] = { ...c, gameKey: q.game.key };
      slotGame[filled] = q.game.key;
      filled++;
      added = true;
    }
    if (!added) break;
  }

  const initialIdx: number[] = [];
  for (let i = 0; i < size; i++) if (slots[i]) initialIdx.push(i);
  if (initialIdx.length) {
    const checks = await ostMapLimit(initialIdx, 6, async (i) => ({ i, verdict: await ostCheckEmbedLocal(slots[i]!.v) }));
    for (const c of checks) {
      if (c.verdict !== 'bad') continue;
      const s = slots[c.i]!;
      markBad(s.v, s.gameKey);
      slots[c.i] = null;
    }
  }
  const missingCount = () => slots.reduce((n, s) => n + (s ? 0 : 1), 0);
  const tryQueue = async (q: { game: PlaygroundGame; items: OstCandidate[] } | undefined, maxTries: number): Promise<OstSong | null> => {
    let tries = 0;
    while (q && q.items.length) {
      const c = nextFrom(q);
      if (!c) break;
      used.add(c.v);
      const verdict = await ostCheckEmbedLocal(c.v);
      tries++;
      if (verdict !== 'bad') return { ...c, gameKey: q.game.key };
      markBad(c.v, q.game.key);
      if (maxTries && tries >= maxTries) break;
    }
    return null;
  };
  const fillMissing = async () => {
    for (let i = 0; i < size; i++) {
      if (slots[i]) continue;
      const prefKey = slotGame[i];
      let pick: OstSong | null = null;
      if (prefKey) pick = await tryQueue(queueByKey.get(prefKey), 6);
      if (!pick) {
        for (const q of queues) {
          if (prefKey && q.game.key === prefKey) continue;
          pick = await tryQueue(q, 0);
          if (pick) break;
        }
      }
      if (!pick && prefKey) pick = await tryQueue(queueByKey.get(prefKey), 0);
      if (pick) slots[i] = pick;
    }
  };

  await fillMissing();
  for (let round = 0; round < 16 && missingCount() > 0; round++) {
    let progressed = false;
    const targets = active.filter((a) => !enrichedKeys.has(a.game.key) && a.pool.length < OST_POOL_MAX);
    if (targets.length) {
      progressed = true;
      await ostMapLimit(targets, 4, async (a) => {
        enrichedKeys.add(a.game.key);
        const r = await enrichOstPoolLocal(a.game.key, a.game.name, a.pool);
        fetches += r.fetches;
        const q = queueByKey.get(a.game.key);
        if (q && r.pool.length > a.pool.length) {
          const known = new Set<string>([...a.pool.map((x) => x.v), ...q.items.map((x) => x.v), ...used, ...badEmbed, ...excluded]);
          a.pool = r.pool;
          q.items.push(...ostShuffleList(r.pool.filter((x) => !known.has(x.v))));
        }
      });
      await fillMissing();
      if (missingCount() === 0) break;
    }
    if (auto && idx < games.length && active.length < size) {
      const batch = games.slice(idx, idx + Math.min(4, size - active.length));
      idx += batch.length;
      const loaded = await ostMapLimit(batch, 4, async (g) => ({ game: g, ...(await getOstPoolLocal(g.key, g.name)) }));
      let addedGames = 0;
      for (const r of loaded) {
        fetches += r.fetches;
        if (r.pool.length) { addGame(r.game, r.pool); addedGames++; }
        else if (r.error) hadError = true;
      }
      if (addedGames) {
        progressed = true;
        await fillMissing();
      }
    }
    if (!progressed) break;
  }

  if (dirtyKeys.size && badEmbed.size) {
    for (const k of dirtyKeys) ostCachePurgeLocal(k, badEmbed);
  }
  const available = size - missingCount();
  if (missingCount() > 0) throw new PlaygroundError(`Only found ${available} playable songs for those games.`, 400, 'ost_not_enough');
  const picked = slots as OstSong[];
  const usedKeys = new Set(picked.map((s) => s.gameKey));
  return { songs: ostShuffleList(picked), games: active.filter((a) => usedKeys.has(a.game.key)).map((a) => a.game) };
}

/**
 * Draws songs for a Guerra de OSTs.
 * filter: 'manual' (caller sends games), 'random' (random games from the whole repertoire),
 * 'hours' (top games by playtime), 'rating' (top games by personal score), 'top' (IGDB all-time best)
 * or 'saga' (pre-established saga battle resolved by the cloud from IGDB collections).
 * Cloud does the YouTube search when linked; local fallback otherwise (except 'top'/'saga', cloud only).
 */
export async function drawOstSongs(userId: number, body: any): Promise<{ songs: OstSong[]; games: PlaygroundGame[] }> {
  const input = normalizeOstDrawInput(body);
  const isSaga = input.filter === 'saga';
  const isAuto = input.filter !== 'manual' && !isSaga;
  if (isSaga && !hasCloudSync(userId)) throw new PlaygroundError('cloud_unlinked', 409, 'cloud_unlinked');
  let candidates = input.games;
  if (isAuto) {
    candidates = await ostAutoCandidates(userId, input.filter);
    if (!candidates.length) throw new PlaygroundError('No games available for this mode.', 400, 'ost_no_games');
  }
  if (hasCloudSync(userId)) {
    const exclude: string[] = [];
    let fallback: { songs: OstSong[]; games: PlaygroundGame[] } | null = null;
    let lastErr: { status: number; code: string; message: string } | null = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      const payload: Record<string, any> = isSaga
        ? { size: input.size, filter: 'saga', saga: input.saga }
        : { size: input.size, games: candidates, filter: input.filter };
      if (exclude.length) payload.exclude = exclude.slice(0, 100);
      const r = await drawCloudPlaygroundOst(userId, payload).catch(() => null);
      if (r?.ok && Array.isArray(r.data?.songs)) {
        const rawGames = Array.isArray(r.data.games) ? r.data.games : candidates;
        const games = rawGames.map((g: any) => normalizeFavoriteItem(g)).filter(Boolean) as PlaygroundGame[];
        const keys = new Set(games.map((g) => g.key));
        const songs = r.data.songs.map((s: any) => cleanOstSong(s, keys)).filter(Boolean) as OstSong[];
        const ids = new Set(songs.map((s) => s.v));
        const usedKeys = new Set(songs.map((s) => s.gameKey));
        const usedGames = games.filter((g) => usedKeys.has(g.key));
        if (songs.length === input.size && ids.size === input.size && usedGames.length > 0) {
          const result = { songs, games: usedGames };
          fallback = result;
          // Re-check in the user's own region/origin: Cloudflare's egress may not see region-locked
          // embeds (e.g. label blocks that only apply in the user's country). Bad videos are excluded
          // from the next cloud draw so the tournament that reaches the UI is fully playable.
          const checks = await ostMapLimit(songs, 6, async (s) => ({ v: s.v, verdict: await ostCheckEmbedLocal(s.v) }));
          const bad = checks.filter((c) => c.verdict === 'bad').map((c) => c.v);
          if (!bad.length) return result;
          for (const v of bad) if (!exclude.includes(v)) exclude.push(v);
          continue;
        }
      }
      if (r?.unlinked || r?.status === 401) throw new PlaygroundError('cloud_unlinked', 409, 'cloud_unlinked');
      // CloudResult carries code/error at the top level on failures (not nested under data).
      const code = String(r?.code || r?.data?.code || '');
      if (code.startsWith('ost_')) {
        const status = r?.status && r.status >= 400 && r.status < 600 ? r.status : 400;
        lastErr = { status, code, message: String(r?.error || r?.data?.error || 'Could not draw songs.') };
        break;
      }
      if (r?.status === 429) { lastErr = { status: 429, code: 'rate_limited', message: 'Too many requests' }; break; }
      break;
    }
    if (fallback) return fallback;
    if (lastErr) throw new PlaygroundError(lastErr.message, lastErr.status, lastErr.code);
    if (isSaga) throw new PlaygroundError('Could not draw songs.', 502, 'ost_search_failed');
  }
  return drawOstSongsLocal(input.size, candidates, input.filter);
}
