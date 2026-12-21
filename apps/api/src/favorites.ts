import { get, run, nowSec } from './db.ts';
import { hasCloudSync, syncCloudFavorites } from './cloud.ts';

/**
 * Top 5 favorite games shown on the Güire profile. Each user has a single ordered list (max 5)
 * and optionally one all-time favorite; the whole list syncs to Güire Cloud with LWW by updatedAt.
 */
export type FavoriteGame = {
  key: string;
  owned: boolean;
  source: 'steam' | 'igdb';
  sourceId: string;
  name: string;
  coverImage: string | null;
  headerImage: string | null;
  iconUrl: string | null;
  steamAppid: number | null;
  igdbId: number | null;
};

export type FavoritesState = {
  items: FavoriteGame[];
  favoriteKey: string | null;
  updatedAt: number;
};

export class FavoritesError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export const MAX_FAVORITES = 5;

export function favoriteKeyFor(owned: boolean, source: string, sourceId: string): string {
  return owned ? `owned:steam:${sourceId}` : `ext:${source}:${sourceId}`;
}

function safeAssetUrl(value: any): string | null {
  const s = String(value ?? '').trim();
  if (!s || s.length > 500 || !/^https:\/\/[^\s"'<>]+$/i.test(s)) return null;
  return s;
}

function cleanInt(value: any, min: number, max: number): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) return null;
  return n;
}

export function normalizeFavoriteItem(raw: any): FavoriteGame | null {
  if (!raw || typeof raw !== 'object') return null;
  const source = raw.source === 'igdb' ? 'igdb' : (raw.source === 'steam' ? 'steam' : null);
  if (!source) return null;
  const owned = raw.owned === true || raw.owned === 1 || raw.owned === 'true';
  if (owned && source !== 'steam') return null;
  const sourceId = String(raw.sourceId ?? raw.source_id ?? '').trim();
  if (!/^[1-9]\d{0,8}$/.test(sourceId) || Number(sourceId) >= 900000000) return null;
  const name = String(raw.name ?? '').trim().replace(/\s+/g, ' ').slice(0, 200);
  if (!name) return null;
  const appidFromSource = source === 'steam' ? Number(sourceId) : null;
  const steamAppid = cleanInt(raw.steamAppid ?? raw.steam_appid, 1, 899999999) ?? (appidFromSource && appidFromSource < 900000000 ? appidFromSource : null);
  const igdbId = cleanInt(raw.igdbId ?? raw.igdb_id, 1, 899999999) ?? (source === 'igdb' ? Number(sourceId) : null);
  return {
    key: favoriteKeyFor(owned, source, sourceId),
    owned,
    source,
    sourceId,
    name,
    coverImage: safeAssetUrl(raw.coverImage ?? raw.cover_url),
    headerImage: safeAssetUrl(raw.headerImage ?? raw.header_url),
    iconUrl: safeAssetUrl(raw.iconUrl ?? raw.icon_url),
    steamAppid,
    igdbId,
  };
}

export function normalizeFavorites(itemsRaw: any, favoriteKeyRaw: any): { items: FavoriteGame[]; favoriteKey: string | null } {
  if (!Array.isArray(itemsRaw)) throw new FavoritesError('Invalid favorites list', 400);
  if (itemsRaw.length > MAX_FAVORITES) throw new FavoritesError('Top 5 allows at most 5 games', 400);
  const items: FavoriteGame[] = [];
  const seen = new Set<string>();
  for (const raw of itemsRaw) {
    const item = normalizeFavoriteItem(raw);
    if (!item) throw new FavoritesError('Invalid favorite game', 400);
    if (seen.has(item.key)) continue;
    seen.add(item.key);
    items.push(item);
  }
  let favoriteKey = favoriteKeyRaw != null ? String(favoriteKeyRaw) : null;
  if (favoriteKey && !seen.has(favoriteKey)) favoriteKey = null;
  return { items, favoriteKey };
}

export function loadLocalFavorites(userId: number): FavoritesState {
  const row = get('SELECT data, favorite_key, updated_at FROM profile_favorites WHERE user_id = ?', userId) as any;
  if (!row) return { items: [], favoriteKey: null, updatedAt: 0 };
  let items: FavoriteGame[] = [];
  try {
    const parsed = JSON.parse(String(row.data || '[]'));
    const normalized = normalizeFavorites(Array.isArray(parsed) ? parsed : [], row.favorite_key);
    items = normalized.items;
    return { items, favoriteKey: normalized.favoriteKey, updatedAt: Number(row.updated_at || 0) };
  } catch {
    return { items: [], favoriteKey: null, updatedAt: Number(row.updated_at || 0) };
  }
}

function saveLocalFavorites(userId: number, state: FavoritesState): void {
  run(
    `INSERT INTO profile_favorites (user_id, data, favorite_key, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, favorite_key = excluded.favorite_key, updated_at = excluded.updated_at`,
    userId, JSON.stringify(state.items), state.favoriteKey, state.updatedAt
  );
}

/** Stores a cloud favorites snapshot locally when it is at least as new as the local one. */
export function applyCloudFavorites(userId: number, cloudFavorites: any): FavoritesState | null {
  try {
    if (!cloudFavorites || !Array.isArray(cloudFavorites.items)) return null;
    const normalized = normalizeFavorites(cloudFavorites.items, cloudFavorites.favoriteKey);
    const updatedAt = Math.max(0, Math.trunc(Number(cloudFavorites.updatedAt || 0)));
    const local = loadLocalFavorites(userId);
    if (updatedAt > local.updatedAt) {
      const state = { ...normalized, updatedAt };
      saveLocalFavorites(userId, state);
      return state;
    }
    // Equal snapshots need no write; both empty (updatedAt 0) must not create a local row on a fresh profile.
    return local;
  } catch {
    return null;
  }
}

export async function getFavorites(userId: number): Promise<FavoritesState> {
  const local = loadLocalFavorites(userId);
  if (!hasCloudSync(userId)) return local;
  try {
    const res = await syncCloudFavorites(userId, { items: local.items, favoriteKey: local.favoriteKey, updatedAt: local.updatedAt });
    if (res.unlinked) return local;
    if (res.ok && res.data && Array.isArray(res.data.items)) {
      const normalized = normalizeFavorites(res.data.items, res.data.favoriteKey);
      const updatedAt = Math.max(0, Math.trunc(Number(res.data.updatedAt || 0)));
      const state = { ...normalized, updatedAt };
      if (updatedAt > local.updatedAt) {
        saveLocalFavorites(userId, state);
        return state;
      }
      return local;
    }
  } catch { /* fall back to local cache */ }
  return local;
}

export async function updateFavorites(userId: number, body: any): Promise<FavoritesState & { synced: boolean }> {
  const normalized = normalizeFavorites(body?.items, body?.favoriteKey);
  // Pull the canonical cloud snapshot first so an explicit edit made on another device always
  // gets a timestamp newer than the remote copy and is not discarded by last-write-wins.
  if (hasCloudSync(userId)) {
    try { await getFavorites(userId); } catch { /* keep local state */ }
  }
  const local = loadLocalFavorites(userId);
  const updatedAt = Math.max(nowSec(), Number(local.updatedAt || 0) + 1);
  const next: FavoritesState = { ...normalized, updatedAt };
  saveLocalFavorites(userId, next);
  if (!hasCloudSync(userId)) return { ...next, synced: false };
  try {
    const res = await syncCloudFavorites(userId, { items: next.items, favoriteKey: next.favoriteKey, updatedAt });
    if (res.ok && res.data && Array.isArray(res.data.items)) {
      const remote = normalizeFavorites(res.data.items, res.data.favoriteKey);
      const remoteUpdated = Math.max(0, Math.trunc(Number(res.data.updatedAt || 0)));
      if (remoteUpdated >= updatedAt) {
        const state: FavoritesState = { ...remote, updatedAt: remoteUpdated };
        saveLocalFavorites(userId, state);
        return { ...state, synced: true };
      }
    }
    if (res.unlinked) return { ...next, synced: false };
  } catch { /* keep local changes; next sync will retry */ }
  return { ...next, synced: false };
}
