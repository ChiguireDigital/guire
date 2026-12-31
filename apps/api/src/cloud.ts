import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { CLOUD_URL, DATA_DIR } from './env.ts';
import { desktopCloudHeaders } from './clientInfo.ts';
import { get, all, run, tx, nowSec, todayInTz, effectiveTz, cacheGet, cacheSet } from './db.ts';
import { LIST_UID_RE, cleanListName, normalizeListItems, parseListData } from './listModel.ts';
import { isLauncherHelperApp } from './localsteam.ts';

/** Cloud sync (Güire Cloud): account linking, canonical events, and deletion. */

const CLOUD_TOKEN_KEY_FILE = path.join(DATA_DIR, '.cloud-token.key');
let cachedCloudTokenKey: Buffer | null = null;

/** Local AES-256-GCM key for the Cloud bearer stored in SQLite (never included in backups). */
function cloudTokenKey(): Buffer {
  if (cachedCloudTokenKey) return cachedCloudTokenKey;
  try {
    const existing = fs.readFileSync(CLOUD_TOKEN_KEY_FILE);
    if (existing.length === 32) { cachedCloudTokenKey = existing; return existing; }
  } catch { /* first run */ }
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const key = crypto.randomBytes(32);
  try {
    fs.writeFileSync(CLOUD_TOKEN_KEY_FILE, key, { mode: 0o600 });
    try { fs.chmodSync(CLOUD_TOKEN_KEY_FILE, 0o600); } catch { /* best effort on Windows */ }
  } catch (e) {
    // If the key cannot be persisted, keep it only for this process instead of writing plaintext.
    console.warn('[cloud] could not persist token encryption key', e);
  }
  cachedCloudTokenKey = key;
  return key;
}

export function encryptCloudToken(token: string): string {
  const raw = String(token || '');
  if (!raw || raw.startsWith('enc:v1:')) return raw;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', cloudTokenKey(), iv);
  const enc = Buffer.concat([cipher.update(raw, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
}

export function decryptCloudToken(stored: string): string | null {
  const raw = String(stored || '');
  if (!raw) return null;
  if (!raw.startsWith('enc:v1:')) return raw; // legacy plaintext row; migrated on startup/first read
  const parts = raw.split(':');
  if (parts.length !== 5) return null;
  try {
    const iv = Buffer.from(parts[2], 'base64');
    const tag = Buffer.from(parts[3], 'base64');
    const data = Buffer.from(parts[4], 'base64');
    if (iv.length !== 12 || tag.length !== 16) return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', cloudTokenKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch (e) {
    console.warn('[cloud] could not decrypt stored sync token', e);
    return null;
  }
}

/** One-time / startup migration: encrypt legacy plaintext cloud_sync tokens at rest (issue #74). */
export function encryptLegacyCloudTokens(): number {
  let rows: any[] = [];
  try { rows = all("SELECT user_id, token FROM cloud_sync WHERE token IS NOT NULL AND token != '' AND token NOT LIKE 'enc:v1:%'"); } catch { return 0; }
  let updated = 0;
  for (const row of rows) {
    const token = String(row?.token || '');
    if (!token) continue;
    try {
      run('UPDATE cloud_sync SET token = ? WHERE user_id = ?', encryptCloudToken(token), Number(row.user_id));
      updated += 1;
    } catch (e) { console.warn('[cloud] could not encrypt legacy token', e); }
  }
  if (updated) console.log(`[cloud] encrypted ${updated} legacy sync token(s) at rest`);
  return updated;
}

export function cloudEnabled(): boolean {
  return !!CLOUD_URL;
}

export function getCloudSync(userId: number): { token: string; steamid: string } | null {
  if (!CLOUD_URL) return null;
  const row = get('SELECT token, steamid FROM cloud_sync WHERE user_id = ?', userId) as any;
  if (!row?.token || !row?.steamid) return null;
  const stored = String(row.token);
  const token = decryptCloudToken(stored);
  if (!token) return null;
  if (!stored.startsWith('enc:v1:')) {
    try { run('UPDATE cloud_sync SET token = ? WHERE user_id = ?', encryptCloudToken(token), userId); } catch { /* lazy migration best effort */ }
  }
  return { token, steamid: String(row.steamid) };
}

export function hasCloudSync(userId: number): boolean {
  return !!getCloudSync(userId);
}

export function getCloudSteamId(userId: number): string | null {
  return getCloudSync(userId)?.steamid || null;
}

function openIdFields(query: Record<string, any>): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const [k, v] of Object.entries(query || {})) {
    if (k.startsWith('openid.') && v != null) fields[k] = String(v);
  }
  return fields;
}

export type CloudOpenIdResult =
  | { status: 'ok'; steamid: string; token: string }
  | { status: 'invalid' }
  | { status: 'unavailable' };

/**
 * Asks Güire Cloud to validate the OpenID assertion against Steam and issue the sync token.
 * The Worker performs the only verification against Steam (avoids reusing the assertion twice).
 */
export async function linkCloudFromOpenId(query: Record<string, any>): Promise<CloudOpenIdResult> {
  if (!CLOUD_URL) return { status: 'unavailable' };
  try {
    const res = await fetch(CLOUD_URL + '/auth/link', {
      method: 'POST',
      headers: desktopCloudHeaders({ 'content-type': 'application/json' }),
      body: JSON.stringify({ fields: openIdFields(query) }),
      signal: AbortSignal.timeout(15000),
    });
    if (res.status === 400 || res.status === 401 || res.status === 403) return { status: 'invalid' };
    if (!res.ok) {
      console.warn('[cloud] link failed:', res.status);
      return { status: 'unavailable' };
    }
    const j: any = await res.json();
    const steamid = String(j?.steamid || '');
    const token = String(j?.token || '');
    if (!j?.ok || !/^\d{17}$/.test(steamid) || !token.startsWith('gsc_')) {
      console.warn('[cloud] unexpected link response');
      return { status: 'unavailable' };
    }
    return { status: 'ok', steamid, token };
  } catch (e: any) {
    console.warn('[cloud] link error:', e?.message || e);
    return { status: 'unavailable' };
  }
}

/** Stores the sync token issued by Güire Cloud for the local user. */
export function saveCloudLink(userId: number, steamid: string, token: string): void {
  run(
    `INSERT INTO cloud_sync (user_id, steamid, token, linked_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET steamid = excluded.steamid, token = excluded.token, linked_at = excluded.linked_at`,
    userId, steamid, encryptCloudToken(token), nowSec()
  );
}

/**
 * Uploads current library totals and local events; the Worker computes canonical deltas
 * (without duplicating across devices) and returns all of the user's events.
 * Then replaces local play_events with the cloud events.
 */
export async function syncCloudPlaytime(userId: number, expectedSteamId?: string, opts: { skipDeltas?: boolean } = {}): Promise<boolean> {
  const sync = getCloudSync(userId);
  if (!CLOUD_URL || !sync) return false;
  if (expectedSteamId && String(expectedSteamId) !== sync.steamid) return false;
  try {
    const games = all('SELECT appid, playtime_forever, rtime_last_played FROM user_games WHERE user_id = ?', userId).map((g: any) => ({
      appid: Number(g.appid),
      minutes: Math.max(0, Math.trunc(Number(g.playtime_forever || 0))),
      lastPlayed: Math.max(0, Math.trunc(Number(g.rtime_last_played || 0))),
    })).filter((g: any) => Number.isFinite(g.appid) && g.appid > 0);
    // Incremental playtime sync: after a successful sync, upload only events from the cursor (minus
    // a 2-day overlap for late-arriving deltas) and ask the Worker for events since that date. Older
    // local events stay untouched; the first sync (no cursor) still sends the full history.
    const cursorRaw = cacheGet(`playtimeCursor:v1:${userId}`, 400 * 86400);
    const cursor = typeof cursorRaw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(cursorRaw) ? cursorRaw : null;
    let sinceDate: string | null = null;
    if (cursor) {
      const d = new Date(cursor + 'T00:00:00Z');
      d.setUTCDate(d.getUTCDate() - 2);
      sinceDate = d.toISOString().slice(0, 10);
    }
    const localEvents = all('SELECT appid, date, minutes_delta FROM play_events WHERE user_id = ?', userId)
      .map((e: any) => ({
        appid: Number(e.appid), date: String(e.date), minutes: Math.max(0, Math.trunc(Number(e.minutes_delta || 0))),
      }))
      .filter((e: any) => !sinceDate || e.date >= sinceDate);
    const res = await fetch(CLOUD_URL + '/sync/playtime', {
      method: 'POST',
      headers: desktopCloudHeaders({ 'content-type': 'application/json', authorization: `Bearer ${sync.token}` }),
      // skipDeltas: the first upload after recovering hidden hours sets the baseline without counting history as today's hours.
      body: JSON.stringify({ date: todayInTz(effectiveTz()), timezone: effectiveTz(), games, events: localEvents, skipDeltas: opts.skipDeltas === true ? true : undefined, since: sinceDate || undefined }),
      signal: AbortSignal.timeout(8000),
    });
    if (res.status === 401) {
      // Token revoked (for example, the account was deleted from another device): must link again.
      run('DELETE FROM cloud_sync WHERE user_id = ?', userId);
      console.warn('[cloud] token revoked; sign-in is required again');
      return false;
    }
    if (!res.ok) {
      console.warn('[cloud] sync failed:', res.status);
      return false;
    }
    const j: any = await res.json();
    const events: any[] = Array.isArray(j?.events) ? j.events : [];
    const incremental = j?.incremental === true && typeof j?.since === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(j.since);
    tx(() => {
      if (incremental) run('DELETE FROM play_events WHERE user_id = ? AND date >= ?', userId, j.since);
      else run('DELETE FROM play_events WHERE user_id = ?', userId);
      for (const ev of events) {
        const appid = Number(ev?.appid);
        const minutes = Math.trunc(Number(ev?.minutes || 0));
        const date = String(ev?.date || '');
        if (!appid || minutes <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
        run('INSERT OR REPLACE INTO play_events (user_id, appid, date, minutes_delta) VALUES (?, ?, ?, ?)', userId, appid, date, minutes);
      }
    });
    try {
      const maxRow: any = get('SELECT MAX(date) AS d FROM play_events WHERE user_id = ?', userId);
      if (maxRow?.d && /^\d{4}-\d{2}-\d{2}$/.test(String(maxRow.d))) cacheSet(`playtimeCursor:v1:${userId}`, String(maxRow.d));
    } catch { /* cursor is best-effort */ }
    return true;
  } catch (e: any) {
    console.warn('[cloud] sync error:', e?.message || e);
    return false;
  }
}

// ---------- Personal collection sync (library + external games across devices) ----------

function cloudJsonArray(value: any): string[] {
  let arr: any = value;
  if (typeof value === 'string') {
    try { arr = JSON.parse(value); } catch { arr = []; }
  }
  return Array.isArray(arr) ? arr.map((x) => String(x)).filter(Boolean) : [];
}

function cloudCollectionPayload(row: any): any {
  return {
    source: row.source === 'igdb' ? 'igdb' : 'steam',
    sourceId: String(row.source_id),
    external: !!Number(row.external),
    steamAppid: row.steam_appid != null ? Number(row.steam_appid) : null,
    igdbId: row.igdb_id != null ? Number(row.igdb_id) : null,
    name: String(row.name || ''),
    coverImage: row.cover_url || null,
    headerImage: row.header_url || null,
    iconUrl: row.icon_url || null,
    releaseYear: row.release_year != null ? Number(row.release_year) : null,
    genres: cloudJsonArray(row.genres),
    platforms: cloudJsonArray(row.platforms),
    summary: String(row.summary || ''),
    sourceUrl: row.source_url || null,
    status: String(row.status || 'played'),
    rating: row.rating != null ? Number(row.rating) : null,
    review: String(row.review || ''),
    notes: String(row.notes || ''),
    platform: String(row.platform || ''),
    hours: row.hours != null ? Number(row.hours) : null,
    hoursOffset: !Number(row.external) && row.hours_offset != null ? Number(row.hours_offset) : null,
    completedDate: row.completed_date || null,
    completedMonthOnly: !!Number(row.completed_month_only),
    createdAt: Number(row.created_at || 0),
    updatedAt: Number(row.updated_at || 0),
  };
}

function normalizeCloudCollectionEntry(raw: any): any | null {
  if (!raw || typeof raw !== 'object') return null;
  const source = raw.source === 'igdb' ? 'igdb' : (raw.source === 'steam' ? 'steam' : null);
  const sourceId = String(raw.sourceId ?? '').trim();
  const name = String(raw.name ?? '').trim().slice(0, 200);
  if (!source || !/^\d+$/.test(sourceId) || !name) return null;
  const updatedAt = Math.trunc(Number(raw.updatedAt || 0));
  if (!Number.isFinite(updatedAt) || updatedAt < 1) return null;
  const numOrNull = (v: any) => (v != null && Number.isFinite(Number(v)) ? Number(v) : null);
  const external = !!raw.external;
  const hoursOffset = numOrNull(raw.hoursOffset ?? raw.hours_offset);
  return {
    source, sourceId,
    external,
    steamAppid: numOrNull(raw.steamAppid),
    igdbId: numOrNull(raw.igdbId),
    name,
    coverImage: raw.coverImage ? String(raw.coverImage) : null,
    headerImage: raw.headerImage ? String(raw.headerImage) : null,
    iconUrl: raw.iconUrl ? String(raw.iconUrl) : null,
    releaseYear: numOrNull(raw.releaseYear),
    genres: Array.isArray(raw.genres) ? raw.genres.map((x: any) => String(x)).filter(Boolean) : [],
    platforms: Array.isArray(raw.platforms) ? raw.platforms.map((x: any) => String(x)).filter(Boolean) : [],
    summary: String(raw.summary || ''),
    sourceUrl: raw.sourceUrl ? String(raw.sourceUrl) : null,
    status: String(raw.status || 'played'),
    rating: numOrNull(raw.rating),
    review: String(raw.review || ''),
    notes: String(raw.notes || ''),
    platform: String(raw.platform || ''),
    hours: numOrNull(raw.hours),
    hoursOffset: external ? null : (hoursOffset != null ? Math.round(hoursOffset * 10) / 10 : null),
    completedDate: raw.completedDate ? String(raw.completedDate) : null,
    completedMonthOnly: !!raw.completedMonthOnly,
    createdAt: Math.max(0, Math.trunc(Number(raw.createdAt || 0))),
    updatedAt,
  };
}

function normalizeCloudCollectionTombstone(raw: any): any | null {
  if (!raw || typeof raw !== 'object') return null;
  const source = raw.source === 'igdb' ? 'igdb' : (raw.source === 'steam' ? 'steam' : null);
  const sourceId = String(raw.sourceId ?? '').trim();
  const deletedAt = Math.trunc(Number(raw.deletedAt || 0));
  if (!source || !/^\d+$/.test(sourceId) || !Number.isFinite(deletedAt) || deletedAt < 1) return null;
  return { source, sourceId, external: !!raw.external, deletedAt };
}

const LOCAL_COLLECTION_UPSERT = `INSERT INTO collection_entries (
  user_id, source, source_id, steam_appid, igdb_id, name, cover_url, header_url, icon_url,
  release_year, genres, platforms, summary, source_url, external, status, rating, review, notes, platform, hours,
  hours_offset, completed_date, completed_month_only, created_at, updated_at
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(user_id, source, source_id, external) DO UPDATE SET
  steam_appid = excluded.steam_appid, igdb_id = excluded.igdb_id, name = excluded.name,
  cover_url = excluded.cover_url, header_url = excluded.header_url, icon_url = excluded.icon_url,
  release_year = excluded.release_year, genres = excluded.genres, platforms = excluded.platforms,
  summary = excluded.summary, source_url = excluded.source_url, status = excluded.status,
  rating = excluded.rating, review = excluded.review, notes = excluded.notes, platform = excluded.platform,
  hours = excluded.hours, hours_offset = excluded.hours_offset,
  completed_date = excluded.completed_date, completed_month_only = excluded.completed_month_only,
  created_at = excluded.created_at, updated_at = excluded.updated_at`;

const collectionSyncStates = new Map<number, { queued: boolean; promise: Promise<boolean> }>();
const lastCollectionSyncAt = new Map<number, number>();
const lastCollectionAttemptAt = new Map<number, number>();
// Minimum gap between automatic (stale-while-revalidate) attempts after a failure, so offline devices
// do not hammer the Worker on every page read.
const SYNC_RETRY_BACKOFF_MS = 5000;
// A forced revalidation (page opened with fresh=1) skips the normal TTL but will not re-hit the
// cloud if this family synced successfully within the last few seconds (also stops retry loops).
const FORCE_FRESH_MS = 3000;

function markSynced(kind: 'coll' | 'goals' | 'sessions' | 'lists', userId: number): void {
  // Never recreate a sync marker for an account that was deleted while a sync was in flight.
  try {
    if (!get('SELECT 1 AS x FROM users WHERE id = ?', userId)) return;
    cacheSet(`syncmark:v1:${kind}:${userId}`, 1);
  } catch { /* cache is best-effort */ }
}

/** True once this device has completed at least one cloud sync of that family (cached across restarts). */
export function hasSyncMarker(kind: 'coll' | 'goals' | 'sessions' | 'lists', userId: number): boolean {
  try { return !!cacheGet(`syncmark:v1:${kind}:${userId}`, 90 * 86400); } catch { return false; }
}

async function doSyncCloudCollection(userId: number): Promise<boolean> {
  const sync = getCloudSync(userId);
  if (!CLOUD_URL || !sync) return false;
  try {
    const entries = all('SELECT * FROM collection_entries WHERE user_id = ?', userId).map(cloudCollectionPayload);
    const tombstones = all('SELECT * FROM collection_tombstones WHERE user_id = ?', userId).map((r: any) => ({
      source: r.source === 'igdb' ? 'igdb' : 'steam', sourceId: String(r.source_id), external: !!Number(r.external), deletedAt: Number(r.deleted_at || 0),
    }));
    // Incremental sync: push only entries/tombstones changed since the last successful push, and ask
    // the cloud only for rows changed after our cursor (`since`, with a 5 s overlap). The cloud charges
    // only rows that really change, so frequent light syncs no longer burn the daily sync quota.
    const ckey = (e: any) => `${e.source}:${e.sourceId}:${e.external ? 1 : 0}`;
    const prevPush: Record<string, number> = (cacheGet(`collpush:v1:${userId}`, 400 * 86400) as any) || {};
    const prevTomb: Record<string, number> = (cacheGet(`colltombpush:v1:${userId}`, 400 * 86400) as any) || {};
    const changedEntries = entries.filter((e: any) => Number(prevPush[ckey(e)] || 0) !== Number(e.updatedAt || 0));
    const changedTombs = tombstones.filter((t: any) => Number(prevTomb[ckey(t)] || 0) !== Number(t.deletedAt || 0));
    const cursorRaw = cacheGet(`collcursor:v1:${userId}`, 400 * 86400);
    const since = typeof cursorRaw === 'number' && cursorRaw > 0 ? Math.max(0, Math.floor(cursorRaw) - 5) : null;
    const res = await fetch(CLOUD_URL + '/sync/collection', {
      method: 'POST',
      headers: desktopCloudHeaders({ 'content-type': 'application/json', authorization: `Bearer ${sync.token}` }),
      body: JSON.stringify({ entries: changedEntries, tombstones: changedTombs, ...(since != null ? { since } : {}) }),
      // Large imports can carry hundreds of entries; give the Worker enough time to persist and merge them.
      signal: AbortSignal.timeout(25000),
    });
    if (res.status === 401) {
      run('DELETE FROM cloud_sync WHERE user_id = ?', userId);
      console.warn('[cloud] token revoked; sign-in is required again');
      return false;
    }
    if (!res.ok) {
      console.warn('[cloud] collection sync failed:', res.status);
      return false;
    }
    const j: any = await res.json();
    if (!j?.ok) return false;
    const remoteEntries = Array.isArray(j.entries) ? j.entries : [];
    const remoteTombstones = Array.isArray(j.tombstones) ? j.tombstones : [];
    let changed = 0;
    tx(() => {
      for (const raw of remoteEntries) {
        const e = normalizeCloudCollectionEntry(raw);
        if (!e) continue;
        const ext = e.external ? 1 : 0;
        const localRow = get('SELECT * FROM collection_entries WHERE user_id = ? AND source = ? AND source_id = ? AND external = ?', userId, e.source, e.sourceId, ext) as any;
        const localTomb = get('SELECT deleted_at FROM collection_tombstones WHERE user_id = ? AND source = ? AND source_id = ? AND external = ?', userId, e.source, e.sourceId, ext) as any;
        if (localTomb && Number(localTomb.deleted_at || 0) > e.updatedAt) continue;
        if (localRow && Number(localRow.updated_at || 0) > e.updatedAt) continue;
        if (!e.createdAt) e.createdAt = Number(localRow?.created_at || 0) || nowSec();
        const localPayload = localRow ? cloudCollectionPayload(localRow) : null;
        const same = !!localPayload && localPayload.updatedAt === e.updatedAt
          && JSON.stringify(localPayload) === JSON.stringify(e);
        // Keep a locally migrated growing-hours offset when the cloud still has the same version without it
        // (for example, another device running an older build pushed the legacy snapshot first).
        let keepLocalOffset = false;
        if (!same && localPayload && localPayload.updatedAt === e.updatedAt && localRow.hours_offset != null && e.hoursOffset == null) {
          const { hoursOffset: _localOffset, ...localRest } = localPayload;
          const { hoursOffset: _remoteOffset, ...remoteRest } = e;
          keepLocalOffset = JSON.stringify(localRest) === JSON.stringify(remoteRest);
        }
        if (!same && !keepLocalOffset) {
          run(
            LOCAL_COLLECTION_UPSERT,
            userId, e.source, e.sourceId, e.steamAppid, e.igdbId, e.name, e.coverImage, e.headerImage, e.iconUrl,
            e.releaseYear, JSON.stringify(e.genres), JSON.stringify(e.platforms), e.summary, e.sourceUrl,
            ext, e.status, e.rating, e.review, e.notes, e.platform, e.hours, e.hoursOffset,
            e.completedDate, e.completedMonthOnly ? 1 : 0, e.createdAt, e.updatedAt
          );
          changed++;
        }
        if (localTomb) {
          run('DELETE FROM collection_tombstones WHERE user_id = ? AND source = ? AND source_id = ? AND external = ? AND deleted_at <= ?', userId, e.source, e.sourceId, ext, e.updatedAt);
        }
      }
      for (const raw of remoteTombstones) {
        const t = normalizeCloudCollectionTombstone(raw);
        if (!t) continue;
        const ext = t.external ? 1 : 0;
        const localRow = get('SELECT updated_at FROM collection_entries WHERE user_id = ? AND source = ? AND source_id = ? AND external = ?', userId, t.source, t.sourceId, ext) as any;
        if (localRow && Number(localRow.updated_at || 0) <= t.deletedAt) {
          run('DELETE FROM collection_entries WHERE user_id = ? AND source = ? AND source_id = ? AND external = ?', userId, t.source, t.sourceId, ext);
          changed++;
        }
        // Keep remote tombstones locally as version markers: a future re-add on this device must get a
        // strictly newer updatedAt than the deletion (otherwise another device's deletion would win).
        run(
          `INSERT INTO collection_tombstones (user_id, source, source_id, external, deleted_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(user_id, source, source_id, external) DO UPDATE SET deleted_at = MAX(collection_tombstones.deleted_at, excluded.deleted_at)`,
          userId, t.source, t.sourceId, ext, t.deletedAt
        );
      }
    });
    // Old desktop builds (1.2.12 and earlier) always get the full merged collection (no `since`),
    // which still works; this client gets only changed rows after `since` and advances its cursor.
    // Remember exactly what the cloud has now (local rows incl. remote changes just applied) so the
    // next sync only uploads real local edits.
    try {
      const pushMap: Record<string, number> = {};
      for (const r of all('SELECT source, source_id, external, updated_at FROM collection_entries WHERE user_id = ?', userId) as any[]) {
        pushMap[ckey({ source: r.source === 'igdb' ? 'igdb' : 'steam', sourceId: String(r.source_id), external: !!Number(r.external) })] = Number(r.updated_at || 0);
      }
      cacheSet(`collpush:v1:${userId}`, pushMap);
      const tombMap: Record<string, number> = {};
      for (const r of tombstones as any[]) tombMap[ckey(r)] = Number(r.deletedAt || 0);
      cacheSet(`colltombpush:v1:${userId}`, tombMap);
      if (j?.incremental === true && Number.isFinite(Number(j.cursor))) {
        cacheSet(`collcursor:v1:${userId}`, Number(j.cursor));
      } else {
        let maxTs = 0;
        for (const e of remoteEntries) maxTs = Math.max(maxTs, Number(e.updatedAt || 0));
        for (const t of remoteTombstones) maxTs = Math.max(maxTs, Number(t.deletedAt || 0));
        if (maxTs > 0) cacheSet(`collcursor:v1:${userId}`, maxTs);
      }
    } catch { /* push cursors are best effort */ }
    lastCollectionSyncAt.set(userId, Date.now());
    markSynced('coll', userId);
    if (changed > 0) console.log(`[cloud] collection synced (${changed} local changes)`);
    return true;
  } catch (e: any) {
    console.warn('[cloud] collection sync error:', e?.message || e);
    return false;
  }
}

/**
 * Pushes local collection entries/tombstones and applies the merged cloud result (LWW by updatedAt).
 * Concurrent callers share the in-flight loop; a caller arriving while it runs queues one extra pass
 * so changes committed mid-sync are included.
 */
export async function syncCloudCollection(userId: number): Promise<boolean> {
  const existing = collectionSyncStates.get(userId);
  if (existing) {
    existing.queued = true;
    return existing.promise;
  }
  const state: { queued: boolean; promise: Promise<boolean> } = { queued: false, promise: Promise.resolve(false) };
  state.promise = (async () => {
    let ok = false;
    do {
      state.queued = false;
      lastCollectionAttemptAt.set(userId, Date.now());
      ok = await doSyncCloudCollection(userId);
    } while (ok && state.queued);
    return ok;
  })().finally(() => {
    if (collectionSyncStates.get(userId) === state) collectionSyncStates.delete(userId);
  });
  collectionSyncStates.set(userId, state);
  return state.promise;
}

/** Fire-and-forget collection sync after local collection edits (light sync retries if offline). */
export function kickCloudCollectionSync(userId: number): void {
  if (!CLOUD_URL || !hasCloudSync(userId)) return;
  void syncCloudCollection(userId).catch(() => false);
}

export type FreshEnsureResult = { pending: boolean };

/**
 * Local-first freshness for collection-dependent reads.
 * - Fresh (within maxAgeSec): returns immediately, pending=false.
 * - Stale: starts ONE coalesced background sync and returns immediately with pending=true, so the
 *   screen paints from local SQLite right away; callers can revalidate once the sync finishes.
 * - wait=true (new device / empty local data / explicit tests): awaits the sync and returns pending=false.
 */
export type EnsureOptions = { wait?: boolean; force?: boolean };

export async function ensureCloudCollectionFresh(userId: number, maxAgeSec = 10, opts: EnsureOptions = {}): Promise<FreshEnsureResult> {
  if (!CLOUD_URL || !hasCloudSync(userId)) return { pending: false };
  const existing = collectionSyncStates.get(userId);
  if (existing) {
    if (opts.wait) { await existing.promise.catch(() => false); return { pending: false }; }
    return { pending: true };
  }
  const sinceSync = Date.now() - (lastCollectionSyncAt.get(userId) || 0);
  if (!opts.force) {
    if (sinceSync < maxAgeSec * 1000) return { pending: false };
  } else if (sinceSync < FORCE_FRESH_MS) {
    return { pending: false };
  }
  const lastAttempt = lastCollectionAttemptAt.get(userId) || 0;
  // Back off only when the previous attempt failed (no fresh lastCollectionSyncAt after it).
  if (lastAttempt > (lastCollectionSyncAt.get(userId) || 0) && Date.now() - lastAttempt < SYNC_RETRY_BACKOFF_MS) return { pending: false };
  const task = syncCloudCollection(userId).catch(() => false);
  if (opts.wait) { await task; return { pending: false }; }
  return { pending: true };
}

// ---------- Goals + recent desktop sessions sync (Worker 1.5.19) ----------
type CloudSyncRunner = {
  sync: (userId: number) => Promise<boolean>;
  kick: (userId: number) => void;
  ensure: (userId: number, maxAgeSec?: number, opts?: EnsureOptions) => Promise<FreshEnsureResult>;
  forget: (userId: number) => void;
};

function createCloudSyncRunner(kind: 'goals' | 'sessions' | 'lists', doSync: (userId: number) => Promise<boolean>): CloudSyncRunner {
  const states = new Map<number, { queued: boolean; promise: Promise<boolean> }>();
  const lastAt = new Map<number, number>();
  const lastAttemptAt = new Map<number, number>();
  async function sync(userId: number): Promise<boolean> {
    const existing = states.get(userId);
    if (existing) {
      existing.queued = true;
      return existing.promise;
    }
    const state: { queued: boolean; promise: Promise<boolean> } = { queued: false, promise: Promise.resolve(false) };
    state.promise = (async () => {
      let ok = false;
      do {
        state.queued = false;
        lastAttemptAt.set(userId, Date.now());
        ok = await doSync(userId);
      } while (ok && state.queued);
      if (ok) {
        lastAt.set(userId, Date.now());
        markSynced(kind, userId);
      }
      return ok;
    })().finally(() => {
      if (states.get(userId) === state) states.delete(userId);
    });
    states.set(userId, state);
    return state.promise;
  }
  function kick(userId: number): void {
    if (!CLOUD_URL || !hasCloudSync(userId)) return;
    void sync(userId).catch(() => false);
  }
  async function ensure(userId: number, maxAgeSec = 10, opts: EnsureOptions = {}): Promise<FreshEnsureResult> {
    if (!CLOUD_URL || !hasCloudSync(userId)) return { pending: false };
    const existing = states.get(userId);
    if (existing) {
      if (opts.wait) { await existing.promise.catch(() => false); return { pending: false }; }
      return { pending: true };
    }
    const lastSync = lastAt.get(userId) || 0;
    const sinceSync = Date.now() - lastSync;
    if (!opts.force) {
      if (sinceSync < maxAgeSec * 1000) return { pending: false };
    } else if (sinceSync < FORCE_FRESH_MS) {
      return { pending: false };
    }
    const lastAttempt = lastAttemptAt.get(userId) || 0;
    if (lastAttempt > lastSync && Date.now() - lastAttempt < SYNC_RETRY_BACKOFF_MS) return { pending: false };
    const task = sync(userId).catch(() => false);
    if (opts.wait) { await task; return { pending: false }; }
    return { pending: true };
  }
  function forget(userId: number): void {
    states.delete(userId);
    lastAt.delete(userId);
    lastAttemptAt.delete(userId);
  }
  return { sync, kick, ensure, forget };
}

const GOAL_SYNC_UID_RE = /^[A-Za-z0-9_-]{8,64}$/;

function cloudGoalPayload(row: any) {
  return {
    uid: String(row.sync_id || ''),
    title: String(row.title || ''),
    startDate: String(row.start_date || ''),
    endDate: String(row.end_date || ''),
    targetCount: Number(row.target_count || 1),
    createdAt: Number(row.created_at || 0),
    updatedAt: Number(row.updated_at || 0),
  };
}

function normalizeCloudGoal(raw: any) {
  if (!raw || typeof raw !== 'object') return null;
  const uid = String(raw.uid ?? raw.syncId ?? '').trim();
  if (!GOAL_SYNC_UID_RE.test(uid)) return null;
  const title = String(raw.title ?? '').replace(/\u0000/g, '').trim().slice(0, 120);
  if (!title) return null;
  const startDate = String(raw.startDate ?? raw.start_date ?? '').trim();
  const endDate = String(raw.endDate ?? raw.end_date ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) || startDate > endDate) return null;
  const targetCount = Math.trunc(Number(raw.targetCount ?? raw.target_count));
  if (!Number.isFinite(targetCount) || targetCount < 1 || targetCount > 100000) return null;
  const createdAt = Math.max(0, Math.trunc(Number(raw.createdAt ?? raw.created_at ?? 0)));
  const updatedAt = Math.max(1, Math.trunc(Number(raw.updatedAt ?? raw.updated_at ?? 0)));
  return { uid, title, startDate, endDate, targetCount, createdAt, updatedAt };
}

function normalizeCloudGoalTombstone(raw: any) {
  if (!raw || typeof raw !== 'object') return null;
  const uid = String(raw.uid ?? raw.syncId ?? '').trim();
  const deletedAt = Math.max(0, Math.trunc(Number(raw.deletedAt ?? raw.deleted_at ?? 0)));
  if (!GOAL_SYNC_UID_RE.test(uid) || deletedAt < 1) return null;
  return { uid, deletedAt };
}

async function doSyncCloudGoals(userId: number): Promise<boolean> {
  const sync = getCloudSync(userId);
  if (!CLOUD_URL || !sync) return false;
  try {
    run("UPDATE goals SET sync_id = lower(hex(randomblob(16))) WHERE user_id = ? AND (sync_id IS NULL OR sync_id = '')", userId);
    const goals = all('SELECT * FROM goals WHERE user_id = ?', userId).map(cloudGoalPayload).filter((g) => GOAL_SYNC_UID_RE.test(g.uid));
    const tombstones = all('SELECT * FROM goal_tombstones WHERE user_id = ?', userId).map((r: any) => ({
      uid: String(r.sync_id), deletedAt: Number(r.deleted_at || 0),
    })).filter((t) => GOAL_SYNC_UID_RE.test(t.uid) && t.deletedAt > 0);
    const res = await fetch(CLOUD_URL + '/sync/goals', {
      method: 'POST',
      headers: desktopCloudHeaders({ 'content-type': 'application/json', authorization: `Bearer ${sync.token}` }),
      body: JSON.stringify({ goals, tombstones }),
      signal: AbortSignal.timeout(15000),
    });
    if (res.status === 401) {
      run('DELETE FROM cloud_sync WHERE user_id = ?', userId);
      console.warn('[cloud] token revoked; sign-in is required again');
      return false;
    }
    if (!res.ok) {
      console.warn('[cloud] goals sync failed:', res.status);
      return false;
    }
    const j: any = await res.json().catch(() => null);
    if (!j?.ok) return false;
    const remoteGoals = Array.isArray(j.goals) ? j.goals : [];
    const remoteTombstones = Array.isArray(j.tombstones) ? j.tombstones : [];
    let changed = 0;
    tx(() => {
      for (const raw of remoteGoals) {
        const g = normalizeCloudGoal(raw);
        if (!g) continue;
        const localRow: any = get('SELECT * FROM goals WHERE user_id = ? AND sync_id = ?', userId, g.uid);
        const localTomb: any = get('SELECT deleted_at FROM goal_tombstones WHERE user_id = ? AND sync_id = ?', userId, g.uid);
        if (localTomb && Number(localTomb.deleted_at || 0) > g.updatedAt) continue;
        if (localRow && Number(localRow.updated_at || 0) > g.updatedAt) continue;
        const createdAt = g.createdAt || Number(localRow?.created_at || 0) || nowSec();
        if (localRow) {
          const same = Number(localRow.updated_at || 0) === g.updatedAt && String(localRow.title || '') === g.title
            && String(localRow.start_date || '') === g.startDate && String(localRow.end_date || '') === g.endDate
            && Number(localRow.target_count || 1) === g.targetCount;
          if (!same) {
            run(
              'UPDATE goals SET title = ?, start_date = ?, end_date = ?, target_count = ?, created_at = ?, updated_at = ? WHERE id = ? AND user_id = ?',
              g.title, g.startDate, g.endDate, g.targetCount, createdAt, g.updatedAt, Number(localRow.id), userId
            );
            changed++;
          }
        } else {
          run(
            'INSERT INTO goals (user_id, sync_id, title, start_date, end_date, target_count, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            userId, g.uid, g.title, g.startDate, g.endDate, g.targetCount, createdAt, g.updatedAt
          );
          changed++;
        }
        if (localTomb) run('DELETE FROM goal_tombstones WHERE user_id = ? AND sync_id = ? AND deleted_at <= ?', userId, g.uid, g.updatedAt);
      }
      for (const raw of remoteTombstones) {
        const t = normalizeCloudGoalTombstone(raw);
        if (!t) continue;
        const localRow: any = get('SELECT id, updated_at FROM goals WHERE user_id = ? AND sync_id = ?', userId, t.uid);
        if (localRow && Number(localRow.updated_at || 0) <= t.deletedAt) {
          run('DELETE FROM goals WHERE id = ? AND user_id = ?', Number(localRow.id), userId);
          changed++;
        }
        run(
          `INSERT INTO goal_tombstones (user_id, sync_id, deleted_at) VALUES (?, ?, ?)
           ON CONFLICT(user_id, sync_id) DO UPDATE SET deleted_at = MAX(goal_tombstones.deleted_at, excluded.deleted_at)`,
          userId, t.uid, t.deletedAt
        );
      }
    });
    if (changed > 0) console.log(`[cloud] goals synced (${changed} local changes)`);
    return true;
  } catch (e: any) {
    console.warn('[cloud] goals sync error:', e?.message || e);
    return false;
  }
}

// ---------- Custom lists sync (Worker 1.5.25) ----------
function normalizeCloudList(raw: any, fallbackTime: number, now: number) {
  if (!raw || typeof raw !== 'object') return null;
  const uid = String(raw.uid ?? raw.syncId ?? raw.sync_id ?? '').trim();
  if (!LIST_UID_RE.test(uid)) return null;
  const name = cleanListName(raw.name);
  if (!name) return null;
  const items = normalizeListItems(raw.items, now, fallbackTime) ?? [];
  const createdRaw = Math.trunc(Number(raw.createdAt ?? raw.created_at ?? 0));
  const updatedRaw = Math.trunc(Number(raw.updatedAt ?? raw.updated_at ?? 0));
  const createdAt = Number.isFinite(createdRaw) && createdRaw > 0 ? Math.min(createdRaw, now + 300) : fallbackTime;
  const updatedAt = Number.isFinite(updatedRaw) && updatedRaw > 0 ? Math.min(updatedRaw, now + 300) : fallbackTime;
  return { uid, name, items, createdAt, updatedAt };
}

function normalizeCloudListTombstone(raw: any, now: number) {
  if (!raw || typeof raw !== 'object') return null;
  const uid = String(raw.uid ?? raw.syncId ?? raw.sync_id ?? '').trim();
  const deletedRaw = Math.trunc(Number(raw.deletedAt ?? raw.deleted_at ?? 0));
  const deletedAt = Number.isFinite(deletedRaw) && deletedRaw > 0 ? Math.min(deletedRaw, now + 300) : 0;
  if (!LIST_UID_RE.test(uid) || deletedAt < 1) return null;
  return { uid, deletedAt };
}

async function doSyncCloudLists(userId: number): Promise<boolean> {
  const sync = getCloudSync(userId);
  if (!CLOUD_URL || !sync) return false;
  try {
    run("UPDATE user_lists SET sync_id = lower(hex(randomblob(16))) WHERE user_id = ? AND (sync_id IS NULL OR sync_id = '')", userId);
    const lists = all('SELECT * FROM user_lists WHERE user_id = ?', userId).map((r: any) => ({
      uid: String(r.sync_id || ''), name: cleanListName(r.name), items: parseListData(r.data),
      createdAt: Number(r.created_at || 0), updatedAt: Number(r.updated_at || 0),
    })).filter((l: any) => LIST_UID_RE.test(l.uid));
    const tombstones = all('SELECT * FROM list_tombstones WHERE user_id = ?', userId).map((r: any) => ({
      uid: String(r.sync_id || ''), deletedAt: Number(r.deleted_at || 0),
    })).filter((t: any) => LIST_UID_RE.test(t.uid) && t.deletedAt > 0);
    const res = await fetch(CLOUD_URL + '/sync/lists', {
      method: 'POST',
      headers: desktopCloudHeaders({ 'content-type': 'application/json', authorization: `Bearer ${sync.token}` }),
      body: JSON.stringify({ lists, tombstones }),
      signal: AbortSignal.timeout(15000),
    });
    if (res.status === 401) {
      run('DELETE FROM cloud_sync WHERE user_id = ?', userId);
      console.warn('[cloud] token revoked; sign-in is required again');
      return false;
    }
    if (!res.ok) {
      console.warn('[cloud] lists sync failed:', res.status);
      return false;
    }
    const j: any = await res.json().catch(() => null);
    if (!j?.ok) return false;
    const remoteLists = Array.isArray(j.lists) ? j.lists : [];
    const remoteTombstones = Array.isArray(j.tombstones) ? j.tombstones : [];
    const now = nowSec();
    let changed = 0;
    tx(() => {
      for (const raw of remoteLists) {
        const g = normalizeCloudList(raw, now, now);
        if (!g) continue;
        const localRow: any = get('SELECT * FROM user_lists WHERE user_id = ? AND sync_id = ?', userId, g.uid);
        const localTomb: any = get('SELECT deleted_at FROM list_tombstones WHERE user_id = ? AND sync_id = ?', userId, g.uid);
        if (localTomb && Number(localTomb.deleted_at || 0) > g.updatedAt) continue;
        if (localRow && Number(localRow.updated_at || 0) > g.updatedAt) continue;
        const createdAt = g.createdAt || Number(localRow?.created_at || 0) || now;
        const data = JSON.stringify(g.items);
        if (localRow) {
          const same = Number(localRow.updated_at || 0) === g.updatedAt && String(localRow.name || '') === g.name
            && String(localRow.data || '[]') === data;
          if (!same) {
            run(
              'UPDATE user_lists SET name = ?, data = ?, created_at = ?, updated_at = ? WHERE id = ? AND user_id = ?',
              g.name, data, createdAt, g.updatedAt, Number(localRow.id), userId
            );
            changed++;
          }
        } else {
          run(
            'INSERT INTO user_lists (user_id, sync_id, name, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
            userId, g.uid, g.name, data, createdAt, g.updatedAt
          );
          changed++;
        }
        if (localTomb) run('DELETE FROM list_tombstones WHERE user_id = ? AND sync_id = ? AND deleted_at <= ?', userId, g.uid, g.updatedAt);
      }
      for (const raw of remoteTombstones) {
        const t = normalizeCloudListTombstone(raw, now);
        if (!t) continue;
        const localRow: any = get('SELECT id, updated_at FROM user_lists WHERE user_id = ? AND sync_id = ?', userId, t.uid);
        if (localRow && Number(localRow.updated_at || 0) <= t.deletedAt) {
          run('DELETE FROM user_lists WHERE id = ? AND user_id = ?', Number(localRow.id), userId);
          changed++;
        }
        run(
          `INSERT INTO list_tombstones (user_id, sync_id, deleted_at) VALUES (?, ?, ?)
           ON CONFLICT(user_id, sync_id) DO UPDATE SET deleted_at = MAX(list_tombstones.deleted_at, excluded.deleted_at)`,
          userId, t.uid, t.deletedAt
        );
      }
    });
    if (changed > 0) console.log(`[cloud] lists synced (${changed} local changes)`);
    return true;
  } catch (e: any) {
    console.warn('[cloud] lists sync error:', e?.message || e);
    return false;
  }
}

function normalizeCloudRecentSession(raw: any) {
  if (!raw || typeof raw !== 'object') return null;
  const appid = Math.trunc(Number(raw.appid));
  if (!Number.isInteger(appid) || appid <= 0 || appid >= 900000000) return null;
  const startedAt = Math.max(0, Math.trunc(Number(raw.startedAt ?? raw.started_at ?? 0)));
  const endedAt = Math.max(0, Math.trunc(Number(raw.endedAt ?? raw.ended_at ?? 0)));
  if (startedAt < 1 || endedAt < startedAt) return null;
  const minutesRaw = Math.trunc(Number(raw.minutes ?? 0));
  if (!Number.isFinite(minutesRaw) || minutesRaw < 1) return null;
  const minutes = Math.min(100000, minutesRaw);
  const gameName = String(raw.gameName ?? raw.game_name ?? '').replace(/\u0000/g, '').trim().slice(0, 200);
  const source = String(raw.source ?? 'desktop').replace(/\u0000/g, '').trim().slice(0, 20) || 'desktop';
  const updatedAt = Math.max(1, Math.trunc(Number(raw.updatedAt ?? raw.updated_at ?? endedAt)));
  return { appid, startedAt, endedAt, minutes, gameName, source, updatedAt };
}

async function doSyncCloudSessions(userId: number): Promise<boolean> {
  const sync = getCloudSync(userId);
  if (!CLOUD_URL || !sync) return false;
  try {
    const rows = all(
      'SELECT appid, game_name, started_at, ended_at, minutes, source, updated_at FROM desktop_sessions WHERE user_id = ? AND ended_at IS NOT NULL ORDER BY started_at DESC LIMIT 500',
      userId
    );
    const byKey = new Map<string, any>();
    for (const r of rows) {
      const appid = Math.trunc(Number((r as any).appid || 0));
      const startedAt = Math.trunc(Number((r as any).started_at || 0));
      const endedAt = Math.trunc(Number((r as any).ended_at || 0));
      if (appid <= 0 || appid >= 900000000 || startedAt < 1 || endedAt < startedAt) continue;
      if (isLauncherHelperApp(appid, (r as any).game_name)) continue;
      const minutes = Math.max(1, Math.min(100000, Math.round(Number((r as any).minutes || 1))));
      const updatedAt = Math.max(1, Math.trunc(Number((r as any).updated_at || endedAt || startedAt)));
      const key = `${appid}|${startedAt}`;
      const item = {
        appid, gameName: String((r as any).game_name || '').slice(0, 200), startedAt, endedAt, minutes,
        source: String((r as any).source || 'desktop').slice(0, 20), updatedAt,
      };
      const prev = byKey.get(key);
      if (!prev || item.updatedAt > prev.updatedAt) byKey.set(key, item);
    }
    const sessions = [...byKey.values()];
    const res = await fetch(CLOUD_URL + '/sync/sessions', {
      method: 'POST',
      headers: desktopCloudHeaders({ 'content-type': 'application/json', authorization: `Bearer ${sync.token}` }),
      body: JSON.stringify({ sessions }),
      signal: AbortSignal.timeout(15000),
    });
    if (res.status === 401) {
      run('DELETE FROM cloud_sync WHERE user_id = ?', userId);
      console.warn('[cloud] token revoked; sign-in is required again');
      return false;
    }
    if (!res.ok) {
      console.warn('[cloud] sessions sync failed:', res.status);
      return false;
    }
    const j: any = await res.json().catch(() => null);
    if (!j?.ok) return false;
    const remoteSessions = Array.isArray(j.sessions) ? j.sessions : [];
    let changed = 0;
    tx(() => {
      for (const raw of remoteSessions) {
        const s = normalizeCloudRecentSession(raw);
        if (!s) continue;
        if (isLauncherHelperApp(s.appid, s.gameName)) continue;
        const localRow: any = get(
          'SELECT * FROM desktop_sessions WHERE user_id = ? AND appid = ? AND started_at = ? AND ended_at IS NOT NULL ORDER BY id LIMIT 1',
          userId, s.appid, s.startedAt
        );
        if (localRow) {
          if (Number(localRow.updated_at || 0) > s.updatedAt) continue;
          const same = String(localRow.game_name || '') === s.gameName && Number(localRow.ended_at || 0) === s.endedAt
            && Number(localRow.minutes || 0) === s.minutes && (String(localRow.source || 'desktop') === s.source);
          if (!same) {
            run(
              'UPDATE desktop_sessions SET game_name = ?, ended_at = ?, minutes = ?, source = ?, updated_at = ? WHERE id = ? AND user_id = ?',
              s.gameName, s.endedAt, s.minutes, s.source, s.updatedAt, Number(localRow.id), userId
            );
            changed++;
          }
        } else {
          const openRow: any = get('SELECT id FROM desktop_sessions WHERE user_id = ? AND appid = ? AND started_at = ? AND ended_at IS NULL LIMIT 1', userId, s.appid, s.startedAt);
          if (openRow) continue;
          run(
            'INSERT INTO desktop_sessions (user_id, appid, game_name, started_at, ended_at, minutes, source, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            userId, s.appid, s.gameName, s.startedAt, s.endedAt, s.minutes, s.source, s.updatedAt
          );
          changed++;
        }
      }
    });
    if (changed > 0) console.log(`[cloud] recent sessions synced (${changed} local changes)`);
    return true;
  } catch (e: any) {
    console.warn('[cloud] sessions sync error:', e?.message || e);
    return false;
  }
}

const goalsSyncRunner = createCloudSyncRunner('goals', doSyncCloudGoals);
const listsSyncRunner = createCloudSyncRunner('lists', doSyncCloudLists);
const sessionsSyncRunner = createCloudSyncRunner('sessions', doSyncCloudSessions);

export const syncCloudGoals = goalsSyncRunner.sync;
export const kickCloudGoalsSync = goalsSyncRunner.kick;
export const ensureCloudGoalsFresh = goalsSyncRunner.ensure;
export const syncCloudLists = listsSyncRunner.sync;
export const kickCloudListsSync = listsSyncRunner.kick;
export const ensureCloudListsFresh = listsSyncRunner.ensure;
export const syncCloudSessions = sessionsSyncRunner.sync;
export const kickCloudSessionsSync = sessionsSyncRunner.kick;
export const ensureCloudSessionsFresh = sessionsSyncRunner.ensure;

/** Drops in-memory per-user cloud sync state after an account is deleted. */
export function forgetCloudUser(userId: number): void {
  const id = Number(userId);
  collectionSyncStates.delete(id);
  lastCollectionSyncAt.delete(id);
  lastCollectionAttemptAt.delete(id);
  goalsSyncRunner.forget(id);
  listsSyncRunner.forget(id);
  sessionsSyncRunner.forget(id);
  presenceQueues.delete(id);
}

/**
 * Revokes this device's cloud token (on local sign-out). The local cloud_sync row (encrypted bearer)
 * is always removed, even if Cloud is unreachable; a token-free pending marker is kept for diagnostics
 * so a failed revocation is visible without retaining a usable bearer (issue #74).
 */
export async function revokeCloudToken(userId: number): Promise<boolean> {
  const sync = getCloudSync(userId);
  if (!CLOUD_URL || !sync) {
    try { run('DELETE FROM cloud_sync WHERE user_id = ?', userId); } catch { /* noop */ }
    return true;
  }
  let revoked = false;
  try {
    const res = await fetch(CLOUD_URL + '/auth/revoke', {
      method: 'POST',
      headers: desktopCloudHeaders({ authorization: `Bearer ${sync.token}` }),
      signal: AbortSignal.timeout(6000),
    });
    if (res.ok || res.status === 401) revoked = true;
    else console.warn('[cloud] revoke failed:', res.status);
  } catch (e: any) {
    console.warn('[cloud] revoke error:', e?.message || e);
  }
  // Never keep the bearer locally after sign-out, even when revocation could not be confirmed.
  try { run('DELETE FROM cloud_sync WHERE user_id = ?', userId); } catch { /* noop */ }
  try { run('DELETE FROM app_cache WHERE key LIKE ?', `cloudRevokePending:v1:${userId}%`); } catch { /* noop */ }
  if (!revoked) {
    try { cacheSet(`cloudRevokePending:v1:${userId}`, { steamid: sync.steamid, at: nowSec() }, 180 * 86400); } catch { /* noop */ }
  }
  return revoked;
}

export type CloudDeleteResult = { ok: boolean; unlinked: boolean; error?: string };

/**
 * Deletes the user's cloud sync data (when deleting the account).
 * Returns ok=false if the cloud could not be reached so the caller can avoid deleting only the local copy.
 */
export async function deleteCloudAccount(userId: number): Promise<CloudDeleteResult> {
  const sync = getCloudSync(userId);
  if (!CLOUD_URL || !sync) return { ok: true, unlinked: true };
  try {
    const res = await fetch(CLOUD_URL + '/sync/delete', {
      method: 'POST',
      headers: desktopCloudHeaders({ authorization: `Bearer ${sync.token}` }),
      signal: AbortSignal.timeout(12000),
    });
    if (res.status === 401) {
      run('DELETE FROM cloud_sync WHERE user_id = ?', userId);
      return { ok: true, unlinked: true };
    }
    if (!res.ok) return { ok: false, unlinked: false, error: `HTTP ${res.status}` };
    run('DELETE FROM cloud_sync WHERE user_id = ?', userId);
    return { ok: true, unlinked: false };
  } catch (e: any) {
    console.warn('[cloud] delete error:', e?.message || e);
    return { ok: false, unlinked: false, error: e?.message || 'network error' };
  }
}

// ---------- Social layer (reviews, challenges, presence, friends' sessions) ----------
export type CloudResult = { ok: boolean; status: number; data?: any; error?: string; code?: string; unlinked?: boolean };

async function socialRequest(userId: number, path: string, opts: { method?: string; body?: any; timeoutMs?: number } = {}): Promise<CloudResult> {
  const sync = getCloudSync(userId);
  if (!CLOUD_URL || !sync) return { ok: false, status: 0, error: 'cloud_unlinked', unlinked: true };
  try {
    const method = (opts.method || 'GET').toUpperCase();
    const headers: Record<string, string> = desktopCloudHeaders({ authorization: `Bearer ${sync.token}` });
    let body: string | undefined;
    if (opts.body !== undefined) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(opts.body);
    }
    const res = await fetch(CLOUD_URL + path, {
      method, headers, body,
      signal: AbortSignal.timeout(opts.timeoutMs || 8000),
    });
    if (res.status === 401) {
      run('DELETE FROM cloud_sync WHERE user_id = ?', userId);
      return { ok: false, status: 401, error: 'unauthorized' };
    }
    let data: any = null;
    try { data = await res.json(); } catch { /* noop */ }
    if (!res.ok) return { ok: false, status: res.status, error: String(data?.error || `HTTP ${res.status}`), code: data?.code ? String(data.code) : undefined };
    return { ok: true, status: res.status, data };
  } catch (e: any) {
    return { ok: false, status: 0, error: e?.message || 'network error' };
  }
}

const presenceQueues = new Map<number, Promise<void>>();

/** Lightweight presence/session update used by the local session tracker (serialized per user so end/start cannot race). */
export function pushCloudPresence(userId: number, payload: Record<string, any>): Promise<void> {
  const prev = presenceQueues.get(userId) || Promise.resolve();
  const next = prev.catch(() => {}).then(async () => {
    await socialRequest(userId, '/social/presence', { method: 'POST', body: payload, timeoutMs: 5000 });
  }).finally(() => {
    if (presenceQueues.get(userId) === next) presenceQueues.delete(userId);
  });
  presenceQueues.set(userId, next);
  return next;
}

export function getCloudFriendsSessions(userId: number): Promise<CloudResult> {
  return socialRequest(userId, '/social/friends-sessions', { timeoutMs: 5000 });
}

/** Combined live payload for Home: friends' sessions + challenge unread counts. */
export function getCloudLive(userId: number): Promise<CloudResult> {
  return socialRequest(userId, '/social/live', { timeoutMs: 6000 });
}

export function getCloudReviews(userId: number, appid: number, opts: { scope?: string; limit?: number; before?: string | number | null } = {}): Promise<CloudResult> {
  const qs = new URLSearchParams({ appid: String(Number(appid)) });
  if (opts.scope) qs.set('scope', opts.scope);
  if (opts.limit) qs.set('limit', String(opts.limit));
  if (opts.before) qs.set('before', String(opts.before));
  return socialRequest(userId, `/social/reviews?${qs.toString()}`);
}

export function setCloudReviewLike(userId: number, payload: Record<string, any>): Promise<CloudResult> {
  return socialRequest(userId, '/social/reviews/likes', { method: 'POST', body: payload });
}

export function getCloudReviewLikes(userId: number, opts: {
  kind: string; appid?: number | null; gameKey?: string | null; steamid: string;
  filter?: 'all' | 'friends'; offset?: number; limit?: number;
}): Promise<CloudResult> {
  const qs = new URLSearchParams({ kind: opts.kind, steamid: opts.steamid });
  if (opts.kind === 'steam') qs.set('appid', String(Number(opts.appid)));
  else qs.set('gameKey', String(opts.gameKey || ''));
  if (opts.filter === 'friends') qs.set('filter', 'friends');
  if (opts.offset != null && opts.offset > 0) qs.set('offset', String(Math.trunc(opts.offset)));
  if (opts.limit != null && opts.limit > 0) qs.set('limit', String(Math.min(50, Math.trunc(opts.limit))));
  return socialRequest(userId, `/social/reviews/likes?${qs.toString()}`);
}

export function getCloudReviewComments(userId: number, opts: {
  kind: string; appid?: number | null; gameKey?: string | null; steamid: string;
  limit?: number; before?: number | null;
}): Promise<CloudResult> {
  const qs = new URLSearchParams({ kind: opts.kind, steamid: opts.steamid });
  if (opts.kind === 'steam') qs.set('appid', String(Number(opts.appid)));
  else qs.set('gameKey', String(opts.gameKey || ''));
  if (opts.limit != null && opts.limit > 0) qs.set('limit', String(Math.min(50, Math.trunc(opts.limit))));
  if (opts.before != null && opts.before > 0) qs.set('before', String(Math.trunc(opts.before)));
  return socialRequest(userId, `/social/reviews/comments?${qs.toString()}`);
}

export function saveCloudReviewComment(userId: number, payload: Record<string, any>): Promise<CloudResult> {
  return socialRequest(userId, '/social/reviews/comments', { method: 'POST', body: payload });
}

export function deleteCloudReviewComment(userId: number, id: number): Promise<CloudResult> {
  return socialRequest(userId, '/social/reviews/comments/delete', { method: 'POST', body: { id: Math.trunc(Number(id)) } });
}

export function getCloudNotifications(userId: number, opts: { limit?: number; before?: string | null } = {}): Promise<CloudResult> {
  const qs = new URLSearchParams();
  if (opts.limit != null && opts.limit > 0) qs.set('limit', String(Math.min(50, Math.trunc(opts.limit))));
  if (opts.before) qs.set('before', String(opts.before));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return socialRequest(userId, `/social/notifications${suffix}`);
}

export function getCloudNotificationsSummary(userId: number): Promise<CloudResult> {
  return socialRequest(userId, '/social/notifications?summary=1');
}

export function markCloudNotificationsSeen(userId: number, payload: { all?: boolean; ids?: number[] }): Promise<CloudResult> {
  return socialRequest(userId, '/social/notifications/seen', { method: 'POST', body: payload });
}

/** Lightweight list of the signed-in user's own review targets (for Mis juegos / Notes Rush). */
export function getCloudReviewKeys(userId: number): Promise<CloudResult> {
  return socialRequest(userId, '/social/reviews/keys');
}

export function saveCloudReview(userId: number, payload: Record<string, any>): Promise<CloudResult> {
  return socialRequest(userId, '/social/reviews', { method: 'POST', body: payload });
}

export function deleteCloudReview(userId: number, appid: number): Promise<CloudResult> {
  return socialRequest(userId, `/social/reviews?appid=${Number(appid)}`, { method: 'DELETE' });
}

// Social reviews for catalog/external games without a Steam appid (keyed by igdb:<id> / steam:<id>).
export function getCloudReviewsFeed(userId: number, opts: { scope?: string; limit?: number; before?: number | null } = {}): Promise<CloudResult> {
  const qs = new URLSearchParams();
  if (opts.scope) qs.set('scope', opts.scope);
  if (opts.limit) qs.set('limit', String(opts.limit));
  if (opts.before) qs.set('before', String(opts.before));
  return socialRequest(userId, `/social/reviews/feed?${qs.toString()}`);
}

export function getCloudProfile(userId: number, steamid: string, opts: { limit?: number; before?: number | null } = {}): Promise<CloudResult> {
  const qs = new URLSearchParams();
  if (opts.limit) qs.set('limit', String(opts.limit));
  if (opts.before) qs.set('before', String(opts.before));
  return socialRequest(userId, `/social/profile/${encodeURIComponent(steamid)}?${qs.toString()}`);
}

export function saveCloudProfileCover(userId: number, payload: { coverUrl: string; zoom: number; x: number; y: number }): Promise<CloudResult> {
  return socialRequest(userId, '/social/profile/cover', { method: 'PUT', body: payload, timeoutMs: 10000 });
}

export function saveCloudProfileAbout(userId: number, payload: { bio: string; links: Array<{ label: string; url: string }> }): Promise<CloudResult> {
  return socialRequest(userId, '/social/profile/about', { method: 'PUT', body: payload, timeoutMs: 10000 });
}

export function syncCloudFavorites(userId: number, payload: Record<string, any>): Promise<CloudResult> {
  return socialRequest(userId, '/social/favorites', { method: 'POST', body: payload, timeoutMs: 10000 });
}

// ---------- Playground (Worker 1.5.30): personal GOTY ballots, favorites by year, versus + suggestions ----------
export function getCloudPlayground(userId: number): Promise<CloudResult> {
  return socialRequest(userId, '/social/playground', { timeoutMs: 10000 });
}

export function saveCloudPlaygroundGoty(userId: number, payload: Record<string, any>): Promise<CloudResult> {
  return socialRequest(userId, '/social/playground/goty', { method: 'POST', body: payload, timeoutMs: 10000 });
}

export function saveCloudPlaygroundGotys(userId: number, payload: Record<string, any>): Promise<CloudResult> {
  return socialRequest(userId, '/social/playground/gotys', { method: 'POST', body: payload, timeoutMs: 10000 });
}

export function saveCloudPlaygroundFavorite(userId: number, payload: Record<string, any>): Promise<CloudResult> {
  return socialRequest(userId, '/social/playground/favorites', { method: 'POST', body: payload, timeoutMs: 10000 });
}

export function saveCloudPlaygroundVersus(userId: number, payload: Record<string, any>): Promise<CloudResult> {
  return socialRequest(userId, '/social/playground/versus', { method: 'POST', body: payload, timeoutMs: 12000 });
}

export function saveCloudPlaygroundSuggestion(userId: number, payload: Record<string, any>): Promise<CloudResult> {
  return socialRequest(userId, '/social/playground/suggestions', { method: 'POST', body: payload, timeoutMs: 10000 });
}

export function getCloudPlaygroundScreenshots(userId: number, payload: Record<string, any>): Promise<CloudResult> {
  return socialRequest(userId, '/social/playground/screenshots', { method: 'POST', body: payload, timeoutMs: 15000 });
}

export function getCloudPlaygroundRatings(userId: number): Promise<CloudResult> {
  return socialRequest(userId, '/social/playground/ratings', { timeoutMs: 10000 });
}

export function saveCloudPlaygroundTierList(userId: number, payload: Record<string, any>): Promise<CloudResult> {
  return socialRequest(userId, '/social/playground/tierlists', { method: 'POST', body: payload, timeoutMs: 15000 });
}

export function deleteCloudPlaygroundTierList(userId: number, id: string, deletedAt?: number): Promise<CloudResult> {
  return socialRequest(userId, '/social/playground/tierlists/delete', { method: 'POST', body: { id, ...(deletedAt != null ? { deletedAt } : {}) }, timeoutMs: 10000 });
}

export function shareCloudTierList(userId: number, id: string): Promise<CloudResult> {
  return socialRequest(userId, '/social/playground/tierlists/share', { method: 'POST', body: { id }, timeoutMs: 15000 });
}

export function deleteCloudTierListShare(userId: number, id: string): Promise<CloudResult> {
  return socialRequest(userId, '/social/playground/tierlists/share/delete', { method: 'POST', body: { id }, timeoutMs: 10000 });
}

export function redeemCloudTierList(userId: number, code: string): Promise<CloudResult> {
  return socialRequest(userId, '/social/playground/tierlists/redeem', { method: 'POST', body: { code }, timeoutMs: 15000 });
}

export function drawCloudPlaygroundOst(userId: number, payload: Record<string, any>): Promise<CloudResult> {
  return socialRequest(userId, '/social/playground/ost/draw', { method: 'POST', body: payload, timeoutMs: 35000 });
}

export function getCloudOstSagas(userId: number): Promise<CloudResult> {
  return socialRequest(userId, '/social/playground/ost/sagas', { timeoutMs: 10000 });
}

export function getCloudSagaGames(userId: number, sagaId: string): Promise<CloudResult> {
  return socialRequest(userId, `/social/playground/sagas/${encodeURIComponent(sagaId)}/games`, { timeoutMs: 20000 });
}

export function saveCloudPlaygroundOst(userId: number, payload: Record<string, any>): Promise<CloudResult> {
  return socialRequest(userId, '/social/playground/ost', { method: 'POST', body: payload, timeoutMs: 15000 });
}

export function deleteCloudPlaygroundOst(userId: number, id: string, deletedAt?: number): Promise<CloudResult> {
  return socialRequest(userId, '/social/playground/ost/delete', { method: 'POST', body: { id, ...(deletedAt != null ? { deletedAt } : {}) }, timeoutMs: 10000 });
}

export function getCloudCatalogReviews(userId: number, gameKey: string, opts: { scope?: string; limit?: number; before?: string | number | null } = {}): Promise<CloudResult> {
  const qs = new URLSearchParams({ gameKey });
  if (opts.scope) qs.set('scope', opts.scope);
  if (opts.limit) qs.set('limit', String(opts.limit));
  if (opts.before) qs.set('before', String(opts.before));
  return socialRequest(userId, `/social/reviews?${qs.toString()}`);
}

export function saveCloudCatalogReview(userId: number, payload: Record<string, any>): Promise<CloudResult> {
  return socialRequest(userId, '/social/reviews', { method: 'POST', body: payload });
}

export function deleteCloudCatalogReview(userId: number, gameKey: string): Promise<CloudResult> {
  return socialRequest(userId, `/social/reviews?gameKey=${encodeURIComponent(gameKey)}`, { method: 'DELETE' });
}

export function getCloudChallenges(userId: number, summaryOnly = false): Promise<CloudResult> {
  return socialRequest(userId, summaryOnly ? '/social/challenges?summary=1' : '/social/challenges');
}

export function createCloudChallenge(userId: number, payload: Record<string, any>): Promise<CloudResult> {
  return socialRequest(userId, '/social/challenges', { method: 'POST', body: payload });
}

export function replyCloudChallenge(userId: number, challengeId: number, payload: Record<string, any>): Promise<CloudResult> {
  return socialRequest(userId, `/social/challenges/${Number(challengeId)}/replies`, { method: 'POST', body: payload, timeoutMs: 15000 });
}

export function markCloudChallengesSeen(userId: number, payload: Record<string, any> = {}): Promise<CloudResult> {
  return socialRequest(userId, '/social/challenges/seen', { method: 'POST', body: payload });
}

export function verifyCloudChallenge(userId: number, challengeId: number): Promise<CloudResult> {
  return socialRequest(userId, `/social/challenges/${Number(challengeId)}/verify`, { method: 'POST', body: {}, timeoutMs: 15000 });
}

export function deleteCloudChallenge(userId: number, challengeId: number): Promise<CloudResult> {
  return socialRequest(userId, `/social/challenges/${Number(challengeId)}`, { method: 'DELETE' });
}

// ---------- Global catalog (IGDB via Worker proxy; credentials stay in the Worker) ----------
export function searchCloudIgdb(userId: number, q: string, limit = 24, year?: number | null, offset?: number | null): Promise<CloudResult> {
  const body: any = { q, limit };
  if (year) body.year = Number(year);
  const off = Number(offset);
  if (Number.isInteger(off) && off > 0) body.offset = off;
  return socialRequest(userId, '/igdb/search', { method: 'POST', body, timeoutMs: 12000 });
}

export function getCloudIgdbGame(userId: number, id: number): Promise<CloudResult> {
  return socialRequest(userId, '/igdb/search', { method: 'POST', body: { id: Number(id) }, timeoutMs: 12000 });
}

export function getCloudIgdbSteamGame(userId: number, steamAppid: number): Promise<CloudResult> {
  return socialRequest(userId, '/igdb/search', { method: 'POST', body: { steamAppid: Number(steamAppid) }, timeoutMs: 12000 });
}

/** Highest-rated IGDB games (for the "Mejores OSTs" Guerra de OSTs mode). */
export function searchCloudIgdbTop(userId: number, limit = 40): Promise<CloudResult> {
  return socialRequest(userId, '/igdb/search', { method: 'POST', body: { top: true, limit }, timeoutMs: 15000 });
}

/** Upcoming releases calendar for Lanzamientos (IGDB via cloud Worker cache). */
export function searchCloudIgdbUpcoming(userId: number, year?: number | null, opts: { meta?: boolean } = {}): Promise<CloudResult> {
  const body: any = { upcoming: true };
  if (year) body.year = Number(year);
  if (opts.meta) body.meta = true;
  return socialRequest(userId, '/igdb/search', { method: 'POST', body, timeoutMs: 15000 });
}

/** Global reviews aggregate for Lanzamientos (counts, top rated, real quotes). */
export function getCloudGlobalReviews(userId: number): Promise<CloudResult> {
  return socialRequest(userId, '/social/reviews/global', { timeoutMs: 15000 });
}

/** Mi agenda (Lanzamientos) shared across devices: all rows incl. removal tombstones. */
export function getCloudReleasesAgenda(userId: number): Promise<CloudResult> {
  return socialRequest(userId, '/social/releases/agenda', { timeoutMs: 8000 });
}

/** Adds or removes one game from Mi agenda (LWW with optional client timestamp for offline edits). */
export function toggleCloudReleasesAgenda(userId: number, payload: { id: string; added: boolean; at?: number }): Promise<CloudResult> {
  return socialRequest(userId, '/social/releases/agenda', { method: 'POST', body: payload, timeoutMs: 8000 });
}

export async function getCloudIgdbStatus(): Promise<{ ok: boolean; configured: boolean }> {
  if (!CLOUD_URL) return { ok: false, configured: false };
  try {
    const res = await fetch(CLOUD_URL + '/igdb/status', { headers: desktopCloudHeaders(), signal: AbortSignal.timeout(5000) });
    let data: any = null;
    try { data = await res.json(); } catch { /* noop */ }
    return { ok: res.ok, configured: !!data?.configured };
  } catch {
    return { ok: false, configured: false };
  }
}

export async function fetchCloudChallengeScreenshot(userId: number, challengeId: number, replyId: number): Promise<{ contentType: string; bytes: Buffer } | null> {
  const sync = getCloudSync(userId);
  if (!CLOUD_URL || !sync) return null;
  try {
    const res = await fetch(CLOUD_URL + `/social/challenges/${Number(challengeId)}/replies/${Number(replyId)}/screenshot`, {
      headers: desktopCloudHeaders({ authorization: `Bearer ${sync.token}` }),
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return null;
    const bytes = Buffer.from(await res.arrayBuffer());
    return { contentType: res.headers.get('content-type') || 'image/jpeg', bytes };
  } catch {
    return null;
  }
}
