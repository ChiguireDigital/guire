import { safeAssetUrl } from './assets.ts';

/** Canonical custom-list game snapshot stored locally and synced through Güire Cloud. */
export type ListGameItem = {
  key: string;
  source: 'steam' | 'igdb';
  sourceId: string;
  external: boolean;
  steamAppid: number | null;
  igdbId: number | null;
  name: string;
  coverImage: string | null;
  headerImage: string | null;
  iconUrl: string | null;
  addedAt: number;
};

export const MAX_LISTS = 50;
export const MAX_LIST_ITEMS = 300;
export const LIST_UID_RE = /^[A-Za-z0-9_-]{8,64}$/;

export function nowUnix(): number {
  return Math.floor(Date.now() / 1000);
}

export function cleanListName(value: any): string {
  return String(value ?? '').replace(/\u0000/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
}

export function cleanListId(value: any): string | null {
  const s = String(value ?? '').trim();
  if (!/^[1-9]\d{0,8}$/.test(s) || Number(s) >= 900000000) return null;
  return s;
}

function cleanPositiveInt(value: any): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n < 900000000 ? n : null;
}

export function canonicalListKey(external: boolean, source: string, sourceId: string): string {
  return external ? `ext:${source}:${sourceId}` : `owned:steam:${sourceId}`;
}

/** Normalizes one game snapshot. external=false is reserved for owned Steam library games. */
export function normalizeListItem(raw: any, now = nowUnix(), fallbackAddedAt = now): ListGameItem | null {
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
    coverImage: safeAssetUrl(raw.coverImage ?? raw.cover_url),
    headerImage: safeAssetUrl(raw.headerImage ?? raw.header_url),
    iconUrl: safeAssetUrl(raw.iconUrl ?? raw.icon_url),
    addedAt,
  };
}

export function normalizeListItems(raw: any, now = nowUnix(), fallbackAddedAt = now): ListGameItem[] | null {
  if (!Array.isArray(raw)) return null;
  const items: ListGameItem[] = [];
  const seen = new Set<string>();
  for (const itemRaw of raw) {
    const item = normalizeListItem(itemRaw, now, fallbackAddedAt);
    if (!item || seen.has(item.key)) continue;
    seen.add(item.key);
    items.push(item);
    if (items.length >= MAX_LIST_ITEMS) break;
  }
  return items;
}

export function parseListData(data: any, now = nowUnix()): ListGameItem[] {
  if (typeof data !== 'string' || !data) return [];
  try {
    const parsed = JSON.parse(data);
    return normalizeListItems(parsed, now) || [];
  } catch { return []; }
}
