import { all, get, run, nowSec } from './db.ts';
import { getCloudReleasesAgenda, hasCloudSync, toggleCloudReleasesAgenda } from './cloud.ts';

/**
 * Lanzamientos — "Mi agenda" (1.2.13-next.30): release calendar saved across devices.
 *
 * Local SQLite is the desktop cache/offline store and Güire Cloud (`releases_agenda` D1 table) is
 * the shared source of truth. Each game has its own row so concurrent edits on two devices merge:
 * live entries have addedAt > 0 / removedAt = 0, removals keep a tombstone (removedAt > 0) so a
 * stale offline copy cannot resurrect a deleted game, and last write wins per game by updatedAt.
 */
export type ReleaseAgendaEntry = {
  id: string;
  addedAt: number;
  removedAt: number;
  updatedAt: number;
};

export type ReleaseAgendaState = {
  entries: ReleaseAgendaEntry[];
  ids: string[];
  version: number;
  linked: boolean;
  cloudOk: boolean;
};

export class ReleasesAgendaError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = 'invalid_input') {
    super(message);
    this.name = 'ReleasesAgendaError';
    this.status = status;
    this.code = code;
  }
}

const MAX_AGENDA_ROWS = 4000;
const MAX_FUTURE_SKEW_SEC = 300;

function cleanTs(value: any): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.max(0, Math.trunc(n));
}

export function normalizeReleaseAgendaId(raw: any): string | null {
  const m = /^igdb:([1-9]\d{0,8})$/.exec(String(raw ?? '').trim());
  if (!m) return null;
  const id = Number(m[1]);
  return id > 0 && id <= 900000000 ? `igdb:${id}` : null;
}

function normalizeCloudEntry(raw: any): ReleaseAgendaEntry | null {
  const id = normalizeReleaseAgendaId(raw?.id);
  if (!id) return null;
  const updatedAt = cleanTs(raw?.updatedAt);
  if (!updatedAt) return null;
  return {
    id,
    addedAt: cleanTs(raw?.addedAt),
    removedAt: cleanTs(raw?.removedAt),
    updatedAt,
  };
}

function rowToEntry(row: any): ReleaseAgendaEntry {
  return {
    id: String(row?.game_id || ''),
    addedAt: cleanTs(row?.added_at),
    removedAt: cleanTs(row?.removed_at),
    updatedAt: cleanTs(row?.updated_at),
  };
}

function buildState(entries: ReleaseAgendaEntry[], linked: boolean, cloudOk: boolean): ReleaseAgendaState {
  const valid = entries.filter((e) => e.id && e.updatedAt > 0);
  const ids = valid
    .filter((e) => e.removedAt === 0 && e.addedAt > 0)
    .sort((a, b) => (a.addedAt - b.addedAt) || a.id.localeCompare(b.id))
    .map((e) => e.id);
  const version = valid.reduce((max, e) => Math.max(max, e.updatedAt), 0);
  return { entries: valid, ids, version, linked, cloudOk };
}

function loadLocalEntries(userId: number): ReleaseAgendaEntry[] {
  return (all(
    'SELECT game_id, added_at, removed_at, updated_at FROM releases_agenda WHERE user_id = ? ORDER BY updated_at DESC LIMIT ?',
    userId, MAX_AGENDA_ROWS
  ) as any[]).map(rowToEntry).filter((e) => e.id && e.updatedAt > 0);
}

function writeLocalEntry(userId: number, entry: ReleaseAgendaEntry): void {
  run(
    `INSERT INTO releases_agenda (user_id, game_id, added_at, removed_at, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id, game_id) DO UPDATE SET added_at = excluded.added_at, removed_at = excluded.removed_at, updated_at = excluded.updated_at`,
    userId, entry.id, entry.addedAt, entry.removedAt, entry.updatedAt
  );
}

export function loadLocalReleasesAgenda(userId: number): ReleaseAgendaState {
  return buildState(loadLocalEntries(userId), false, false);
}

/**
 * Syncs with Güire Cloud when linked: newer cloud rows win locally, and local rows newer than the
 * cloud (offline edits) are pushed with their original timestamp. Falls back to local state when
 * the cloud is unreachable so the desktop app still works offline.
 */
export async function loadReleasesAgenda(userId: number): Promise<ReleaseAgendaState> {
  const localEntries = loadLocalEntries(userId);
  if (!hasCloudSync(userId)) return buildState(localEntries, false, false);
  const res = await getCloudReleasesAgenda(userId).catch(() => null);
  if (!res || !res.ok || !res.data) return buildState(localEntries, true, false);
  const cloudEntries = (Array.isArray(res.data.entries) ? res.data.entries : [])
    .map(normalizeCloudEntry).filter((e: ReleaseAgendaEntry | null): e is ReleaseAgendaEntry => !!e);
  const cloudMap = new Map<string, ReleaseAgendaEntry>(cloudEntries.map((e) => [e.id, e]));
  const localMap = new Map<string, ReleaseAgendaEntry>(localEntries.map((e) => [e.id, e]));

  // 1) Cloud -> local: newer cloud rows replace local copies.
  for (const ce of cloudEntries) {
    const le = localMap.get(ce.id);
    if (!le || ce.updatedAt > le.updatedAt) {
      writeLocalEntry(userId, ce);
      localMap.set(ce.id, ce);
    }
  }

  // 2) Local -> cloud: push pending local rows (offline edits), oldest first.
  const pending = [...localMap.values()]
    .filter((le) => {
      if (le.updatedAt <= 0) return false;
      const ce = cloudMap.get(le.id);
      return !ce || le.updatedAt > ce.updatedAt;
    })
    .sort((a, b) => a.updatedAt - b.updatedAt);
  let cloudOk = true;
  for (const le of pending) {
    const added = le.addedAt > 0 && le.removedAt === 0;
    const r = await toggleCloudReleasesAgenda(userId, { id: le.id, added, at: le.updatedAt }).catch(() => null);
    if (!r || !r.ok || !r.data) { cloudOk = false; continue; }
    const entry = normalizeCloudEntry(r.data.entry);
    if (entry) {
      const cur = localMap.get(entry.id);
      if (!cur || entry.updatedAt >= cur.updatedAt) {
        writeLocalEntry(userId, entry);
        localMap.set(entry.id, entry);
      }
    }
  }
  return buildState([...localMap.values()], true, cloudOk);
}

/** Adds or removes one game from Mi agenda (locally first, then pushes to Güire Cloud when linked). */
export async function toggleReleasesAgenda(userId: number, body: any): Promise<ReleaseAgendaState & { entry: ReleaseAgendaEntry; kept: boolean; synced: boolean }> {
  const id = normalizeReleaseAgendaId(body?.id);
  if (!id) throw new ReleasesAgendaError('Invalid release id', 400, 'invalid_input');
  if (typeof body?.added !== 'boolean') throw new ReleasesAgendaError('Invalid agenda action', 400, 'invalid_input');

  // Pull the latest cloud state first so a deliberate edit gets a timestamp newer than any remote
  // copy for this game (otherwise an old cloud tombstone could win by last-write-wins).
  if (hasCloudSync(userId)) {
    try { await loadReleasesAgenda(userId); } catch { /* keep local state */ }
  }

  const prev = get('SELECT updated_at FROM releases_agenda WHERE user_id = ? AND game_id = ?', userId, id) as any;
  const prevAt = prev ? cleanTs(prev.updated_at) : 0;
  const now = nowSec();
  const ts = Math.max(now, prevAt + 1);
  const localEntry: ReleaseAgendaEntry = { id, addedAt: body.added ? ts : 0, removedAt: body.added ? 0 : ts, updatedAt: ts };
  writeLocalEntry(userId, localEntry);

  let entry = localEntry;
  let kept = false;
  let synced = false;
  let cloudOk = false;
  if (hasCloudSync(userId)) {
    const r = await toggleCloudReleasesAgenda(userId, { id, added: body.added, at: ts }).catch(() => null);
    if (r && r.ok && r.data) {
      synced = true;
      cloudOk = true;
      const remote = normalizeCloudEntry(r.data.entry);
      if (remote && remote.updatedAt >= localEntry.updatedAt) {
        writeLocalEntry(userId, remote);
        entry = remote;
        kept = !!r.data.kept;
      }
    }
  }
  const state = buildState(loadLocalEntries(userId), hasCloudSync(userId), cloudOk);
  return { ...state, entry, kept, synced };
}
