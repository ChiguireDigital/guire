import { randomBytes } from 'node:crypto';
import { all, get, run, tx, nowSec } from './db.ts';
import { safeAssetUrl } from './assets.ts';
import {
  MAX_LISTS, MAX_LIST_ITEMS, cleanListName, normalizeListItem, normalizeListItems, parseListData,
} from './listModel.ts';
import type { ListGameItem } from './listModel.ts';

export class ListError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function newListSyncId(): string {
  return randomBytes(16).toString('hex');
}

export type UserList = {
  id: number;
  syncId: string;
  name: string;
  items: ListGameItem[];
  createdAt: number;
  updatedAt: number;
};

function mapListRow(row: any): UserList {
  return {
    id: Number(row.id),
    syncId: String(row.sync_id || ''),
    name: String(row.name || ''),
    items: parseListData(row.data),
    createdAt: Number(row.created_at || 0),
    updatedAt: Number(row.updated_at || 0),
  };
}

function findListRow(userId: number, id: number): any | null {
  return get('SELECT * FROM user_lists WHERE user_id = ? AND id = ?', userId, id) as any || null;
}

export function listLists(userId: number): UserList[] {
  const rows = all('SELECT * FROM user_lists WHERE user_id = ? ORDER BY created_at DESC, id DESC', userId);
  return rows.map(mapListRow);
}

export function getList(userId: number, id: number): UserList | null {
  const row = findListRow(userId, id);
  return row ? mapListRow(row) : null;
}

export function createList(userId: number, payload: any): UserList {
  const name = cleanListName(payload?.name);
  if (!name) throw new ListError('List name is required', 400);
  const countRow: any = get('SELECT COUNT(*) AS c FROM user_lists WHERE user_id = ?', userId);
  if (Number(countRow?.c || 0) >= MAX_LISTS) throw new ListError(`You can have at most ${MAX_LISTS} lists`, 400);
  const now = nowSec();
  const syncId = newListSyncId();
  const res: any = run(
    'INSERT INTO user_lists (user_id, sync_id, name, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    userId, syncId, name, '[]', now, now
  );
  const id = Number(res?.lastInsertRowid || 0);
  return getList(userId, id) as UserList;
}

export function updateList(userId: number, id: number, payload: any): UserList {
  const row = findListRow(userId, id);
  if (!row) throw new ListError('List not found', 404);
  const name = cleanListName(payload?.name ?? row.name);
  if (!name) throw new ListError('List name is required', 400);
  const syncId = String(row.sync_id || newListSyncId());
  const tomb: any = get('SELECT deleted_at FROM list_tombstones WHERE user_id = ? AND sync_id = ?', userId, syncId);
  const updatedAt = Math.max(nowSec(), Number(row.updated_at || 0) + 1, Number(tomb?.deleted_at || 0) + 1);
  tx(() => {
    run(
      'UPDATE user_lists SET sync_id = ?, name = ?, updated_at = ? WHERE id = ? AND user_id = ?',
      syncId, name, updatedAt, id, userId
    );
    run('DELETE FROM list_tombstones WHERE user_id = ? AND sync_id = ? AND deleted_at <= ?', userId, syncId, updatedAt);
  });
  return getList(userId, id) as UserList;
}

export function deleteList(userId: number, id: number): boolean {
  const row = findListRow(userId, id);
  if (!row) return false;
  const syncId = String(row.sync_id || newListSyncId());
  const tomb: any = get('SELECT deleted_at FROM list_tombstones WHERE user_id = ? AND sync_id = ?', userId, syncId);
  const deletedAt = Math.max(nowSec(), Number(row.updated_at || 0) + 1, Number(tomb?.deleted_at || 0) + 1);
  let deleted = false;
  tx(() => {
    const res: any = run('DELETE FROM user_lists WHERE id = ? AND user_id = ?', id, userId);
    deleted = Number(res?.changes || 0) > 0;
    if (deleted) {
      run(
        `INSERT INTO list_tombstones (user_id, sync_id, deleted_at) VALUES (?, ?, ?)
         ON CONFLICT(user_id, sync_id) DO UPDATE SET deleted_at = MAX(list_tombstones.deleted_at, excluded.deleted_at)`,
        userId, syncId, deletedAt
      );
    }
  });
  return deleted;
}

/** Validates a game snapshot against the local library/collection before adding it to a list. */
function hydrateListItem(userId: number, raw: any): ListGameItem {
  const now = nowSec();
  const item = normalizeListItem(raw, now);
  if (!item) throw new ListError('Invalid list game', 400);
  if (!item.external) {
    const appid = Number(item.sourceId);
    const owned: any = get(
      `SELECT ug.appid, g.name, g.cover_image, g.header_image, g.icon_url
       FROM user_games ug LEFT JOIN games g ON g.appid = ug.appid
       WHERE ug.user_id = ? AND ug.appid = ?`, userId, appid
    );
    if (!owned) throw new ListError('Game not found in your library', 404);
    return {
      ...item,
      source: 'steam', sourceId: String(owned.appid), external: false,
      steamAppid: Number(owned.appid), igdbId: null,
      name: String(owned.name || item.name || `App ${owned.appid}`).slice(0, 200),
      coverImage: safeAssetUrl(owned.cover_image) || item.coverImage,
      headerImage: safeAssetUrl(owned.header_image) || item.headerImage,
      iconUrl: safeAssetUrl(owned.icon_url) || item.iconUrl,
    };
  }
  // External catalog games can be added even if they are not in Mis juegos yet; enrich from a saved
  // external copy when one exists, otherwise keep the sanitized snapshot from the catalog picker.
  const saved: any = get(
    `SELECT name, cover_url, header_url, icon_url, steam_appid FROM collection_entries
     WHERE user_id = ? AND source = ? AND source_id = ? AND external = 1 LIMIT 1`,
    userId, item.source, item.sourceId
  );
  if (saved) {
    return {
      ...item,
      name: String(saved.name || item.name).slice(0, 200),
      coverImage: safeAssetUrl(saved.cover_url) || item.coverImage,
      headerImage: safeAssetUrl(saved.header_url) || item.headerImage,
      iconUrl: safeAssetUrl(saved.icon_url) || item.iconUrl,
      steamAppid: item.steamAppid || (saved.steam_appid ? Number(saved.steam_appid) : null),
    };
  }
  return item;
}

export function addListItem(userId: number, listId: number, payload: any): { list: UserList; item: ListGameItem; added: boolean } {
  const row = findListRow(userId, listId);
  if (!row) throw new ListError('List not found', 404);
  const items = parseListData(row.data);
  const item = hydrateListItem(userId, payload);
  const existing = items.find((x) => x.key === item.key);
  if (existing) return { list: mapListRow(row), item: existing, added: false };
  if (items.length >= MAX_LIST_ITEMS) throw new ListError(`A list can hold at most ${MAX_LIST_ITEMS} games`, 400);
  const now = nowSec();
  const addedItem: ListGameItem = { ...item, addedAt: now };
  const next = [...items, addedItem];
  const updatedAt = Math.max(now, Number(row.updated_at || 0) + 1);
  run(
    'UPDATE user_lists SET data = ?, updated_at = ? WHERE id = ? AND user_id = ?',
    JSON.stringify(next), updatedAt, listId, userId
  );
  return { list: getList(userId, listId) as UserList, item: addedItem, added: true };
}

export function removeListItem(userId: number, listId: number, keyRaw: any): UserList {
  const row = findListRow(userId, listId);
  if (!row) throw new ListError('List not found', 404);
  const key = String(keyRaw || '').trim();
  if (!key) throw new ListError('Invalid list game', 400);
  const items = parseListData(row.data);
  const next = items.filter((x) => x.key !== key);
  if (next.length === items.length) throw new ListError('Game not found in this list', 404);
  const updatedAt = Math.max(nowSec(), Number(row.updated_at || 0) + 1);
  run(
    'UPDATE user_lists SET data = ?, updated_at = ? WHERE id = ? AND user_id = ?',
    JSON.stringify(next), updatedAt, listId, userId
  );
  return getList(userId, listId) as UserList;
}

export function moveListItem(userId: number, sourceId: number, payload: any): { source: UserList; target: UserList; item: ListGameItem; alreadyInTarget: boolean } {
  const key = String(payload?.key || '').trim();
  const targetId = Number(payload?.targetListId ?? payload?.targetId);
  if (!key) throw new ListError('Invalid list game', 400);
  if (!Number.isInteger(targetId) || targetId <= 0) throw new ListError('Invalid destination list', 400);
  if (targetId === sourceId) throw new ListError('Choose a different list', 400);
  const sourceRow = findListRow(userId, sourceId);
  if (!sourceRow) throw new ListError('List not found', 404);
  const targetRow = findListRow(userId, targetId);
  if (!targetRow) throw new ListError('Destination list not found', 404);
  const sourceItems = parseListData(sourceRow.data);
  const item = sourceItems.find((x) => x.key === key);
  if (!item) throw new ListError('Game not found in this list', 404);
  const targetItems = parseListData(targetRow.data);
  const alreadyInTarget = targetItems.some((x) => x.key === key);
  if (!alreadyInTarget && targetItems.length >= MAX_LIST_ITEMS) {
    throw new ListError(`A list can hold at most ${MAX_LIST_ITEMS} games`, 400);
  }
  const now = nowSec();
  const sourceTomb: any = get('SELECT deleted_at FROM list_tombstones WHERE user_id = ? AND sync_id = ?', userId, String(sourceRow.sync_id || ''));
  const targetTomb: any = get('SELECT deleted_at FROM list_tombstones WHERE user_id = ? AND sync_id = ?', userId, String(targetRow.sync_id || ''));
  const sourceUpdatedAt = Math.max(now, Number(sourceRow.updated_at || 0) + 1, Number(sourceTomb?.deleted_at || 0) + 1);
  const targetUpdatedAt = Math.max(now, Number(targetRow.updated_at || 0) + 1, Number(targetTomb?.deleted_at || 0) + 1);
  const nextSource = sourceItems.filter((x) => x.key !== key);
  const nextTarget = alreadyInTarget ? targetItems : [...targetItems, { ...item, addedAt: now }];
  tx(() => {
    run(
      'UPDATE user_lists SET data = ?, updated_at = ? WHERE id = ? AND user_id = ?',
      JSON.stringify(nextSource), sourceUpdatedAt, sourceId, userId
    );
    run(
      'UPDATE user_lists SET data = ?, updated_at = ? WHERE id = ? AND user_id = ?',
      JSON.stringify(nextTarget), targetUpdatedAt, targetId, userId
    );
  });
  return {
    source: getList(userId, sourceId) as UserList,
    target: getList(userId, targetId) as UserList,
    item,
    alreadyInTarget,
  };
}

function normSearch(s: any): string {
  try { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  catch { return String(s || '').toLowerCase(); }
}

/**
 * Local picker for the "Añadir juegos" modal: owned Steam library games + external entries from
 * Mis juegos, deduplicated and searchable without any network call.
 */
export function pickerLibrary(userId: number, rawQuery: any, rawYear?: any): { games: (ListGameItem & { releaseYear: number | null })[]; total: number } {
  const q = normSearch(String(rawQuery || '').trim().slice(0, 100));
  const yearNum = Number(rawYear);
  const year = Number.isInteger(yearNum) && yearNum >= 1970 && yearNum <= 2100 ? yearNum : null;
  const yearOf = (v: any): number | null => {
    const m = /\b(19|20)\d{2}\b/.exec(String(v || ''));
    return m ? Number(m[0]) : null;
  };
  const now = nowSec();
  const ownedRows = all(
    `SELECT ug.appid, g.name, g.cover_image, g.header_image, g.icon_url, g.release_date
     FROM user_games ug JOIN games g ON g.appid = ug.appid
     WHERE ug.user_id = ? ORDER BY g.name COLLATE NOCASE ASC`, userId
  );
  const ownedAppids = new Set<number>();
  const items: (ListGameItem & { releaseYear: number | null })[] = [];
  for (const row of ownedRows) {
    const appid = Number((row as any).appid);
    ownedAppids.add(appid);
    const item = normalizeListItem({
      source: 'steam', sourceId: String(appid), external: false, steamAppid: appid, igdbId: null,
      name: (row as any).name || `App ${appid}`,
      coverImage: (row as any).cover_image, headerImage: (row as any).header_image, iconUrl: (row as any).icon_url,
      addedAt: now,
    }, now, now);
    if (item) items.push({ ...item, releaseYear: yearOf((row as any).release_date) });
  }
  const externalRows = all(
    'SELECT source, source_id, steam_appid, igdb_id, name, cover_url, header_url, icon_url, release_year FROM collection_entries WHERE user_id = ? AND external = 1',
    userId
  );
  for (const row of externalRows) {
    const r = row as any;
    const appid = Number(r.steam_appid || (r.source === 'steam' ? r.source_id : 0));
    if (appid && ownedAppids.has(appid)) continue; // the owned Steam card already represents this game
    const item = normalizeListItem({
      source: r.source, sourceId: r.source_id, external: true, steamAppid: r.steam_appid, igdbId: r.igdb_id,
      name: r.name, coverImage: r.cover_url, headerImage: r.header_url, iconUrl: r.icon_url, addedAt: now,
    }, now, now);
    if (item) items.push({ ...item, releaseYear: r.release_year ? Number(r.release_year) : null });
  }
  const seen = new Set<string>();
  const unique = items.filter((it) => (seen.has(it.key) ? false : (seen.add(it.key), true)));
  const byYear = year != null ? unique.filter((it) => it.releaseYear === year) : unique;
  const filtered = q ? byYear.filter((it) => normSearch(it.name).includes(q)) : byYear;
  filtered.sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base', numeric: true }));
  return { games: filtered.slice(0, 80), total: filtered.length };
}

// Re-exported for cloud.ts/tests that need the canonical item shape count limit.
export { MAX_LIST_ITEMS, normalizeListItems };
