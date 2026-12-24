import { all, get } from './db.ts';
import {
  CollectionError, COLLECTION_STATUSES, listCollection, upsertCollectionEntry, searchCatalog, resolveExternalGame,
} from './collection.ts';
import type { CollectionEntry } from './collection.ts';
import { GoalError, listGoals, createGoal } from './goals.ts';
import { listLists } from './lists.ts';

/**
 * Personal data export/import (0.16.0): JSON backup, CSV export and a flexible CSV/JSON importer
 * designed for Backloggd-style exports (title, rating, status, platform, hours, completion date,
 * review, notes). Everything is processed locally; nothing is sent to Backloggd.
 */

export class TransferError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function normHeader(value: any): string {
  return String(value || '')
    .replace(/^\uFEFF/, '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

/** Normalized game title for matching (case/diacritics/trademark-insensitive). */
export function normalizeTitle(value: any): string {
  return String(value || '')
    .replace(/[™®©]/g, ' ')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function parseCsvRows(text: string): string[][] {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  if (!clean.trim()) return [];
  // Detect delimiter from the first non-empty line (outside quotes).
  const firstLine = clean.split(/\r?\n/).find((l) => l.trim().length > 0) || '';
  let inQ = false;
  const counts: Record<string, number> = { ',': 0, ';': 0, '\t': 0 };
  for (const ch of firstLine) {
    if (ch === '"') inQ = !inQ;
    else if (!inQ && ch in counts) counts[ch]++;
  }
  const delimiter = (Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0]) || ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"') {
        if (clean[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === '') {
      quoted = true;
    } else if (ch === delimiter) {
      row.push(cell); cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    if (row.some((c) => c.trim() !== '')) rows.push(row);
  }
  return rows;
}

const HEADER_ALIASES: Record<string, string[]> = {
  title: ['title', 'name', 'game', 'gametitle', 'juego', 'titulo', 'nombre'],
  rating: ['rating', 'score', 'puntuacion', 'nota', 'stars', 'calificacion', 'nota10', 'estrellas', 'valoracion'],
  status: ['status', 'estado', 'shelf', 'estanteria', 'state'],
  platform: ['platform', 'platforms', 'plataforma', 'plataformas'],
  hours: ['hours', 'hoursplayed', 'playtime', 'playtimehours', 'tiempo', 'horas', 'horasjugadas'],
  completedDate: ['completeddate', 'completiondate', 'finished', 'finisheddate', 'datecompleted', 'fecha', 'fechafin', 'fechaterminado', 'completed', 'completion'],
  review: ['review', 'reviews', 'resena', 'opinion'],
  notes: ['notes', 'note', 'notas', 'notapersonal', 'privatenotes'],
  steamAppid: ['steamappid', 'appid', 'steamidapp', 'steam', 'steamid'],
  igdbId: ['igdbid', 'igdb'],
  source: ['source', 'fuente', 'origen'],
  sourceId: ['sourceid'],
  external: ['external', 'externo', 'externa'],
  completedMonthOnly: ['completedmonthonly'],
  ratingScale: ['ratingscale'],
  releaseYear: ['releaseyear', 'year', 'ano'],
  coverImage: ['coverimage', 'cover', 'coverurl'],
  headerImage: ['headerimage', 'header', 'headerurl'],
  summary: ['summary', 'description', 'descripcion'],
  genres: ['genres', 'generos'],
  platforms: ['allplatforms'],
  sourceUrl: ['sourceurl'],
  favorite: ['favorite', 'favourite', 'favorito'],
};

function mapHeaders(headerRow: string[]): { map: Record<number, string>; known: Set<string>; isGuireExport: boolean } {
  const map: Record<number, string> = {};
  const known = new Set<string>();
  let isGuireExport = false;
  headerRow.forEach((raw, i) => {
    const h = normHeader(raw);
    if (h === 'completedmonthonly' || h === 'guirebackup') isGuireExport = true;
    for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
      if (aliases.includes(h) && !known.has(field)) {
        map[i] = field;
        known.add(field);
        break;
      }
    }
  });
  return { map, known, isGuireExport };
}

function parseRating(value: any, alreadyTenScale: boolean): number | null {
  const s = String(value ?? '').trim().replace(',', '.');
  if (!s) return null;
  const m = s.match(/-?\d+(?:\.\d+)?/);
  if (!m) return null;
  let n = Number(m[0]);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (!alreadyTenScale && n <= 5) n *= 2;
  if (n < 1) n = 1;
  if (n > 10) n = 10;
  return Math.round(n * 10) / 10;
}

function parseHours(value: any): number | null {
  const s = String(value ?? '').trim().replace(',', '.');
  if (!s) return null;
  const m = s.match(/-?\d+(?:\.\d+)?/);
  if (!m) return null;
  const n = Number(m[0]);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(Math.min(1000000, n) * 10) / 10;
}

const STATUS_WORDS: Record<string, string> = {
  played: 'played', jugado: 'played', jogado: 'played', joue: 'played', gespielt: 'played',
  playing: 'playing', jugando: 'playing', jogando: 'playing', encurso: 'playing', enprogreso: 'playing', currentlyplaying: 'playing', jouant: 'playing', spielend: 'playing',
  completed: 'completed', complete: 'completed', completed: 'completed', beaten: 'completed', finished: 'completed', terminado: 'completed', completado: 'completed', zerado: 'completed', terminé: 'completed', termine: 'completed', abgeschlossen: 'completed',
  backlog: 'backlog', pendiente: 'backlog', porjugar: 'backlog', backloggd: 'backlog', 'ajouer': 'backlog', 'spater': 'backlog', 'abandonne': 'dropped',
  wishlist: 'wishlist', deseado: 'wishlist', listadedeseos: 'wishlist', listadedesejos: 'wishlist', wishlisted: 'wishlist',
  dropped: 'dropped', abandoned: 'dropped', abandonado: 'dropped', abandonné: 'dropped', abbandonato: 'dropped', abgebrochen: 'dropped', desistiu: 'dropped',
};

function parseStatus(value: any): string | undefined {
  const key = normHeader(value);
  if (!key) return undefined;
  if (COLLECTION_STATUSES.includes(key)) return key;
  return STATUS_WORDS[key];
}

const MONTH_NAMES: Record<string, number> = {
  jan: 1, january: 1, ene: 1, enero: 1, janeiro: 1, janvier: 1, januar: 1,
  feb: 2, february: 2, febrero: 2, fevereiro: 2, fevrier: 2, février: 2, februar: 2,
  mar: 3, march: 3, marzo: 3, marco: 3, março: 3, mars: 3, marz: 3, maerz: 3,
  apr: 4, april: 4, abril: 4, avril: 4,
  may: 5, mayo: 5, maio: 5, mai: 5,
  jun: 6, june: 6, junio: 6, junho: 6, juin: 6, juni: 6,
  jul: 7, july: 7, julio: 7, julho: 7, juillet: 7, juli: 7,
  aug: 8, august: 8, agosto: 8, aout: 8, août: 8,
  sep: 9, sept: 9, september: 9, septiembre: 9, setiembre: 9, setembro: 9, septembre: 9,
  oct: 10, october: 10, octubre: 10, outubro: 10, octobre: 10, oktober: 10,
  nov: 11, november: 11, noviembre: 11, novembro: 11, novembre: 11,
  dec: 12, december: 12, diciembre: 12, dezembro: 12, decembre: 12, décembre: 12, dezember: 12,
};

function validYmd(y: number, m: number, d: number): string | null {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
  if (y < 1950 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Parses a completion date from common formats; returns YYYY-MM (month-only) or YYYY-MM-DD, or null. */
export function parseImportDate(value: any): string | null {
  const s = String(value ?? '').trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return validYmd(Number(m[1]), Number(m[2]), Number(m[3]));
  m = s.match(/^(\d{4})-(\d{1,2})$/);
  if (m) {
    const y = Number(m[1]); const mo = Number(m[2]);
    if (y < 1950 || y > 2100 || mo < 1 || mo > 12) return null;
    return `${y}-${String(mo).padStart(2, '0')}`;
  }
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) {
    let a = Number(m[1]); let b = Number(m[2]); const y = Number(m[3]);
    if (a > 12 && b <= 12) return validYmd(y, b, a);
    // Default day/month (Backloggd and most LatAm/European sheets); if impossible, try month/day.
    const dmy = validYmd(y, b, a);
    if (dmy) return dmy;
    return validYmd(y, a, b);
  }
  m = s.match(/^(\d{1,2})[/.-](\d{4})$/);
  if (m) {
    const mo = Number(m[1]); const y = Number(m[2]);
    if (y < 1950 || y > 2100 || mo < 1 || mo > 12) return null;
    return `${y}-${String(mo).padStart(2, '0')}`;
  }
  // Month name formats: "Mar 2027", "March 2027", "12 Mar 2027", "Mar 12, 2027", "marzo de 2027"
  const cleaned = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[.,]/g, ' ').replace(/\bde\b|\bdel\b|\bof\b/g, ' ').replace(/\s+/g, ' ').trim();
  const parts = cleaned.split(' ');
  const mi = parts.findIndex((p) => MONTH_NAMES[p] !== undefined);
  if (mi >= 0) {
    const mo = MONTH_NAMES[parts[mi]];
    const nums = parts.filter((p, i) => i !== mi && /^\d+$/.test(p)).map(Number);
    const year = nums.find((n) => n >= 1950 && n <= 2100);
    const day = nums.find((n) => n >= 1 && n <= 31 && n !== year);
    if (year) {
      if (day) return validYmd(year, mo, day);
      return `${year}-${String(mo).padStart(2, '0')}`;
    }
  }
  return null;
}

function csvCell(value: any): string {
  let s = value === null || value === undefined ? '' : String(value);
  // Neutralize spreadsheet formula injection (Excel/Calc DDE and HYPERLINK payloads that can arrive
  // through imported CSV text): cells beginning with =, +, -, @, TAB or CR are prefixed with an apostrophe.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV export of the personal collection (UTF-8 with BOM, Excel friendly). */
export function buildCollectionCsv(entries: CollectionEntry[]): string {
  const cols = [
    'title', 'status', 'rating', 'platform', 'hours', 'completed_date', 'completed_month_only', 'review', 'notes',
    'steam_appid', 'igdb_id', 'source', 'source_id', 'external', 'release_year', 'genres', 'platforms',
    'summary', 'cover_image', 'header_image', 'icon_url', 'source_url',
  ];
  const lines = [cols.join(',')];
  for (const e of entries) {
    const row = [
      e.name, e.status, e.rating ?? '', e.platform ?? '', e.hours ?? '', e.completedDate ?? '', e.completedMonthOnly ? '1' : '0',
      e.review ?? '', e.notes ?? '', e.steamAppid ?? '', e.igdbId ?? '', e.source, e.sourceId, e.external ? '1' : '0',
      e.releaseYear ?? '', (e.genres || []).join('; '), (e.platforms || []).join('; '), e.summary ?? '',
      e.coverImage ?? '', e.headerImage ?? '', e.iconUrl ?? '', e.sourceUrl ?? '',
    ];
    lines.push(row.map(csvCell).join(','));
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

export function buildExportJson(userId: number, extra: { prefs?: any } = {}): any {
  const entries = listCollection(userId);
  const goals = listGoals(userId);
  return {
    app: 'Güire',
    guireBackup: 1,
    version: 2,
    exportedAt: new Date().toISOString(),
    collection: entries,
    goals: goals.map((g: any) => ({
      title: g.title, startMonth: g.startMonth, endMonth: g.endMonth, targetCount: g.targetCount,
    })),
    ...(extra.prefs ? { prefs: extra.prefs } : {}),
  };
}

type ImportFields = Record<string, any>;
type ImportTarget = {
  kind: 'owned' | 'existing' | 'new';
  source: 'steam' | 'igdb';
  sourceId: string;
  name: string;
  steamAppid?: number | null;
  igdbId?: number | null;
  coverImage?: string | null;
  headerImage?: string | null;
  iconUrl?: string | null;
  releaseYear?: number | null;
  genres?: string[];
  platforms?: string[];
  summary?: string;
  sourceUrl?: string | null;
};

type PreviewRow = {
  index: number;
  title: string;
  fields: ImportFields;
  target: ImportTarget | null;
  action: 'update' | 'create' | 'skip';
  reason?: string;
};

function titleScore(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.includes(b) || b.includes(a)) {
    const ratio = Math.min(a.length, b.length) / Math.max(a.length, b.length);
    return ratio >= 0.6 ? ratio : 0;
  }
  return 0;
}

/** Parses a Backloggd-style CSV into normalized rows (header mapping + value parsing). */
function parseCsvImport(text: string): {
  rows: { title: string; fields: ImportFields }[];
  isGuireExport: boolean;
  skipped: number;
  /** Pure review CSV (title + stars/review only, e.g. juego,estrellas,reseña,url): belongs to Mis juegos -> Import reviews. */
  reviewCsv: boolean;
  /** Non-Güire CSV that mixes collection columns with stars/review columns. */
  legacyReviewColumns: boolean;
} {
  const table = parseCsvRows(text);
  if (table.length < 2) throw new TransferError('The CSV has no data rows.');
  const headerIdx = table.findIndex((r) => r.length > 1 && r.some((c) => normHeader(c) === 'title' || normHeader(c) === 'name' || normHeader(c) === 'game' || normHeader(c) === 'juego'));
  if (headerIdx < 0) throw new TransferError('No title column found. Expected a header like title, name or game.');
  const header = table[headerIdx];
  const { map, known, isGuireExport } = mapHeaders(header);
  if (!known.has('title')) throw new TransferError('No title column found. Expected a header like title, name or game.');
  // A CSV with only title + stars/review (for example juego,estrellas,reseña,url) is the review-import format:
  // Settings -> Import CSV / JSON must not swallow its stars into the hidden legacy fields.
  const reviewImportFields = ['rating', 'review'];
  const hasReviewImportCols = reviewImportFields.some((f) => known.has(f));
  const hasCollectionCols = [...known].some((f) => f !== 'title' && f !== 'notes' && !reviewImportFields.includes(f));
  const reviewCsv = !isGuireExport && hasReviewImportCols && !hasCollectionCols;
  const legacyReviewColumns = !isGuireExport && hasReviewImportCols && hasCollectionCols;
  const out: { title: string; fields: ImportFields }[] = [];
  let skipped = 0;
  for (let r = headerIdx + 1; r < table.length; r++) {
    const raw = table[r];
    const rec: Record<string, string> = {};
    raw.forEach((cell, i) => { const f = map[i]; if (f) rec[f] = String(cell ?? '').trim(); });
    const title = rec.title || '';
    if (!title) { skipped++; continue; }
    const fields: ImportFields = {};
    const status = parseStatus(rec.status);
    if (status) fields.status = status;
    const rating = parseRating(rec.rating, isGuireExport || rec.ratingScale === '10');
    if (rating != null) fields.rating = rating;
    const hours = parseHours(rec.hours);
    if (hours != null) fields.hours = hours;
    if (rec.platform) fields.platform = rec.platform.slice(0, 60);
    const cd = parseImportDate(rec.completedDate);
    if (cd) {
      fields.completedDate = cd;
      fields.completedMonthOnly = cd.length === 7 || rec.completedMonthOnly === '1';
    }
    if (rec.review) fields.review = rec.review.slice(0, 4000);
    if (rec.notes) fields.notes = rec.notes.slice(0, 2000);
    const steamAppid = Number(String(rec.steamAppid || '').replace(/\D/g, ''));
    if (Number.isInteger(steamAppid) && steamAppid > 0 && steamAppid < 900000000) fields.steamAppid = steamAppid;
    const igdbId = Number(String(rec.igdbId || '').replace(/\D/g, ''));
    if (Number.isInteger(igdbId) && igdbId > 0 && igdbId < 900000000) fields.igdbId = igdbId;
    if (rec.completedMonthOnly === '1' && fields.completedDate) fields.completedMonthOnly = true;
    // Extra columns from a Güire CSV export (keeps the round-trip lossless enough).
    if (rec.summary) fields.summary = rec.summary.slice(0, 2000);
    if (rec.sourceUrl) fields.sourceUrl = rec.sourceUrl.slice(0, 300);
    if (rec.coverImage) fields.coverImage = rec.coverImage;
    if (rec.headerImage) fields.headerImage = rec.headerImage;
    if (rec.genres) fields.genres = rec.genres.split(/[;|]/).map((x) => x.trim()).filter(Boolean).slice(0, 12);
    if (rec.releaseYear && Number.isFinite(Number(rec.releaseYear))) fields.releaseYear = Number(rec.releaseYear);
    if (rec.source === 'igdb' || rec.source === 'steam') fields._sourceHint = rec.source;
    if (rec.sourceId && /^\d+$/.test(rec.sourceId)) fields._sourceIdHint = rec.sourceId;
    if (rec.external === '1' || rec.external === 'true') fields._externalHint = true;
    else if (rec.external === '0' || rec.external === 'false') fields._externalHint = false;
    out.push({ title, fields });
  }
  return { rows: out, isGuireExport, skipped, reviewCsv, legacyReviewColumns };
}

function ownedMaps(userId: number) {
  const rows = all(
    `SELECT ug.appid AS appid, g.name AS name FROM user_games ug JOIN games g ON g.appid = ug.appid WHERE ug.user_id = ?`,
    userId
  );
  const byName = new Map<string, { appid: number; name: string }>();
  const byAppid = new Map<number, string>();
  for (const r of rows) {
    const appid = Number(r.appid);
    const name = String(r.name || `App ${appid}`);
    byAppid.set(appid, name);
    const key = normalizeTitle(name);
    if (key && !byName.has(key)) byName.set(key, { appid, name });
  }
  return { byName, byAppid };
}

function targetFromEntry(e: CollectionEntry, kind: 'owned' | 'existing'): ImportTarget {
  return {
    kind, source: e.source, sourceId: e.sourceId, name: e.name,
    steamAppid: e.steamAppid ?? null, igdbId: e.igdbId ?? null,
    coverImage: e.coverImage, headerImage: e.headerImage, iconUrl: e.iconUrl,
    releaseYear: e.releaseYear, genres: e.genres, platforms: e.platforms, summary: e.summary, sourceUrl: e.sourceUrl,
  };
}

function targetFromCatalog(result: any, owned: { byName: Map<string, any>; byAppid: Map<number, string> }): ImportTarget | null {
  const appid = result?.steamAppid ? Number(result.steamAppid) : null;
  if (result?.owned && appid && owned.byAppid.has(appid)) {
    return { kind: 'owned', source: 'steam', sourceId: String(appid), name: owned.byAppid.get(appid) || result.name, steamAppid: appid, igdbId: result.igdbId || null };
  }
  if (result?.source === 'igdb' && result?.sourceId) {
    return {
      kind: 'new', source: 'igdb', sourceId: String(result.sourceId), name: String(result.name || ''),
      steamAppid: appid, igdbId: Number(result.igdbId || result.sourceId) || null,
      coverImage: result.coverImage || null, headerImage: result.headerImage || null, iconUrl: result.iconUrl || null,
      releaseYear: result.releaseYear || null, genres: result.genres || [], platforms: result.platforms || [],
      summary: result.summary || '', sourceUrl: result.sourceUrl || null,
    };
  }
  if (result?.source === 'steam' && result?.sourceId) {
    return {
      kind: 'new', source: 'steam', sourceId: String(result.sourceId), name: String(result.name || ''),
      steamAppid: appid || Number(result.sourceId), igdbId: null,
      coverImage: result.coverImage || null, headerImage: result.headerImage || null, iconUrl: result.iconUrl || null,
      releaseYear: result.releaseYear || null, genres: result.genres || [], platforms: result.platforms || [],
      summary: result.summary || '', sourceUrl: result.sourceUrl || null,
    };
  }
  return null;
}

export async function previewImport(user: any, payload: any, lang: string, country: string) {
  const userId = Number(user.id);
  const content = String(payload?.content || '');
  if (!content.trim()) throw new TransferError('The file is empty.');
  if (content.length > 1_500_000) throw new TransferError('The file is too large (maximum ~1.5 MB).');
  const hint = String(payload?.kind || 'auto').toLowerCase();
  let kind: 'json' | 'csv' = hint === 'json' ? 'json' : hint === 'csv' ? 'csv' : (/^\s*[\[{]/.test(content) ? 'json' : 'csv');

  if (kind === 'json') {
    let parsed: any = null;
    try { parsed = JSON.parse(content); } catch { throw new TransferError('The JSON file is not valid.'); }
    // Single-entry or full backup detection.
    const entries: any[] = Array.isArray(parsed?.collection) ? parsed.collection : (Array.isArray(parsed) ? parsed : []);
    if (!entries.length) throw new TransferError('The JSON has no collection entries.');
    const existing = listCollection(userId);
    const extKey = (source: string, sourceId: string, external: boolean) => `${source}:${sourceId}:${external ? 1 : 0}`;
    const existingByKey = new Map(existing.map((e) => [extKey(e.source, e.sourceId, e.external), e]));
    const rows: PreviewRow[] = [];
    let idx = 0;
    for (const raw of entries) {
      if (!raw || typeof raw !== 'object') { rows.push({ index: idx++, title: String(raw?.name || '—'), fields: {}, target: null, action: 'skip', reason: 'invalid' }); continue; }
      const source = raw.source === 'igdb' ? 'igdb' : (raw.source === 'steam' ? 'steam' : null);
      const sourceId = String(raw.sourceId ?? '');
      const name = String(raw.name || '').trim();
      if (!source || !/^\d+$/.test(sourceId) || !name) {
        rows.push({ index: idx++, title: name || '—', fields: {}, target: null, action: 'skip', reason: 'invalid' });
        continue;
      }
      const fields: ImportFields = {
        name, status: raw.status, rating: raw.rating ?? null, review: raw.review ?? '', notes: raw.notes ?? '',
        completedDate: raw.completedDate ?? null, completedMonthOnly: !!raw.completedMonthOnly,
        coverImage: raw.coverImage ?? null, headerImage: raw.headerImage ?? null, iconUrl: raw.iconUrl ?? null,
        releaseYear: raw.releaseYear ?? null, genres: Array.isArray(raw.genres) ? raw.genres : [],
        platforms: Array.isArray(raw.platforms) ? raw.platforms : [], summary: raw.summary ?? '',
        sourceUrl: raw.sourceUrl ?? null, steamAppid: raw.steamAppid ?? null, igdbId: raw.igdbId ?? null,
      };
      const target: ImportTarget = {
        kind: 'existing',
        source, sourceId, name,
        steamAppid: raw.steamAppid ?? (source === 'steam' ? Number(sourceId) : null),
        igdbId: raw.igdbId ?? (source === 'igdb' ? Number(sourceId) : null),
      };
      if (source === 'steam' && raw.external !== true) {
        // Could be an owned Steam game; check against the library.
        const owned = get('SELECT 1 AS x FROM user_games WHERE user_id = ? AND appid = ?', userId, Number(sourceId));
        fields.platform = raw.platform ?? '';
        fields.hours = raw.hours ?? null;
        if (owned) {
          target.kind = 'owned';
          // Owned Steam games keep Steam's platform/hours; only personal fields are restored.
          delete fields.platform; delete fields.hours;
        } else {
          target.kind = existingByKey.has(extKey(source, sourceId, true)) ? 'existing' : 'new';
        }
      } else {
        fields.platform = raw.platform ?? '';
        fields.hours = raw.hours ?? null;
        const ext = raw.external === true || (source === 'igdb' && raw.external !== false);
        target.kind = existingByKey.has(extKey(source, sourceId, ext)) ? 'existing' : 'new';
      }
      const targetExternal = target.kind !== 'owned';
      rows.push({ index: idx++, title: name, fields, target, action: existingByKey.has(extKey(target.source, target.sourceId, targetExternal)) ? 'update' : 'create' });
    }
    const existingGoals = listGoals(userId);
    const goals = (Array.isArray(parsed?.goals) ? parsed.goals : []).map((g: any, i: number) => {
      const title = String(g?.title || '').trim().slice(0, 120);
      const startMonth = String(g?.startMonth || '').slice(0, 7);
      const endMonth = String(g?.endMonth || '').slice(0, 7);
      const targetCount = Math.trunc(Number(g?.targetCount || 0));
      const valid = !!title && /^\d{4}-\d{2}$/.test(startMonth) && /^\d{4}-\d{2}$/.test(endMonth) && targetCount >= 1 && targetCount <= 100000;
      const dup = existingGoals.some((x: any) => x.title === title && x.startMonth === startMonth && x.endMonth === endMonth && x.targetCount === targetCount);
      return { index: i, title, startMonth, endMonth, targetCount, action: !valid ? 'skip' : (dup ? 'skip' : 'create') };
    });
    return {
      ok: true, kind: 'guire-json', format: parsed?.guireBackup ? 'guire-backup' : 'json', rows, goals,
      reviewCsv: false, legacyReviewColumns: false,
      summary: {
        total: rows.length,
        create: rows.filter((r) => r.action === 'create').length,
        update: rows.filter((r) => r.action === 'update').length,
        skip: rows.filter((r) => r.action === 'skip').length,
        goalsCreate: goals.filter((g: any) => g.action === 'create').length,
      },
    };
  }

  // CSV (flexible / Backloggd-style)
  const parsed = parseCsvImport(content);
  if (parsed.reviewCsv) {
    // Review-format CSV (stars + optional review, no collection columns): redirect to Mis juegos -> Import reviews.
    // No catalog searches or writes happen here; stars are never stored in the hidden legacy collection fields.
    const total = parsed.rows.length + parsed.skipped;
    return {
      ok: true, kind: 'csv', format: 'review-csv', reviewCsv: true, legacyReviewColumns: false, rows: [], goals: [],
      summary: { total, create: 0, update: 0, skip: total, goalsCreate: 0 },
    };
  }
  const owned = ownedMaps(userId);
  const entries = listCollection(userId);
  const entriesByTitle = new Map<string, CollectionEntry>();
  const entriesByKey = new Map<string, CollectionEntry>();
  const entriesByKeyExt = new Map<string, CollectionEntry>();
  const entriesBySteam = new Map<number, CollectionEntry>();
  for (const e of entries) {
    entriesByKey.set(`${e.source}:${e.sourceId}`, e);
    entriesByKeyExt.set(`${e.source}:${e.sourceId}:${e.external ? 1 : 0}`, e);
    const key = normalizeTitle(e.name);
    if (key && !entriesByTitle.has(key)) entriesByTitle.set(key, e);
    if (e.steamAppid && e.external) entriesBySteam.set(Number(e.steamAppid), e);
  }
  const rows: PreviewRow[] = [];
  let catalogBudget = 30;
  let idx = 0;
  for (const item of parsed.rows) {
    const fields: ImportFields = { ...item.fields };
    const sourceHint = fields._sourceHint; delete fields._sourceHint;
    const sourceIdHint = fields._sourceIdHint; delete fields._sourceIdHint;
    const extHint = fields._externalHint === true || fields._externalHint === false ? fields._externalHint : undefined;
    delete fields._externalHint;
    const title = item.title.slice(0, 200);
    const nt = normalizeTitle(title);
    let target: ImportTarget | null = null;
    let action: 'update' | 'create' | 'skip' = 'create';
    let reason: string | undefined;

    // 0) Explicit source/sourceId from a Güire CSV export
    if (sourceHint && sourceIdHint) {
      if (extHint === true) {
        // External copy row (can coexist with an owned personal note of the same Steam game).
        const ex = entriesByKeyExt.get(`${sourceHint}:${sourceIdHint}:1`);
        if (ex) target = targetFromEntry(ex, 'existing');
        else {
          target = {
            kind: 'new', source: sourceHint, sourceId: sourceIdHint, name: title,
            steamAppid: fields.steamAppid ?? (sourceHint === 'steam' ? Number(sourceIdHint) : null),
            igdbId: fields.igdbId ?? (sourceHint === 'igdb' ? Number(sourceIdHint) : null),
          };
        }
      } else {
        const ex = extHint === false ? entriesByKeyExt.get(`${sourceHint}:${sourceIdHint}:0`) : entriesByKey.get(`${sourceHint}:${sourceIdHint}`);
        if (ex) target = targetFromEntry(ex, ex.source === 'steam' && !ex.external ? 'owned' : 'existing');
        else if (sourceHint === 'steam' && owned.byAppid.has(Number(sourceIdHint))) {
          target = { kind: 'owned', source: 'steam', sourceId: sourceIdHint, name: owned.byAppid.get(Number(sourceIdHint)) || title, steamAppid: Number(sourceIdHint) };
        }
      }
    }
    // 1) Explicit steam appid
    if (!target && fields.steamAppid) {
      const appid = Number(fields.steamAppid);
      if (owned.byAppid.has(appid)) {
        target = { kind: 'owned', source: 'steam', sourceId: String(appid), name: owned.byAppid.get(appid) || title, steamAppid: appid };
      } else if (entriesBySteam.has(appid)) {
        target = targetFromEntry(entriesBySteam.get(appid)!, 'existing');
      } else if (entriesByKey.has(`steam:${appid}`)) {
        target = targetFromEntry(entriesByKey.get(`steam:${appid}`)!, 'existing');
      } else {
        target = { kind: 'new', source: 'steam', sourceId: String(appid), name: title, steamAppid: appid };
      }
    }
    // 2) Explicit igdb id
    if (!target && fields.igdbId) {
      const igdbId = Number(fields.igdbId);
      if (entriesByKey.has(`igdb:${igdbId}`)) target = targetFromEntry(entriesByKey.get(`igdb:${igdbId}`)!, 'existing');
      else if (entriesByKey.has(`steam:${igdbId}`)) target = targetFromEntry(entriesByKey.get(`steam:${igdbId}`)!, 'existing');
      else {
        // Try to resolve metadata (may fold into an owned Steam game).
        try {
          const res = await resolveExternalGame(user, 'igdb', String(igdbId), lang, country);
          if (res.steamOwned && res.steamAppid && owned.byAppid.has(res.steamAppid)) {
            target = { kind: 'owned', source: 'steam', sourceId: String(res.steamAppid), name: owned.byAppid.get(res.steamAppid) || title, steamAppid: res.steamAppid };
          } else if (res.game) {
            target = {
              kind: 'new', source: 'igdb', sourceId: String(igdbId), name: String(res.game.name || title),
              steamAppid: res.steamAppid || null, igdbId, coverImage: res.game.coverImage || null, headerImage: res.game.headerImage || null,
              iconUrl: res.game.iconUrl || null, releaseYear: res.game.releaseYear || null, genres: res.game.genres || [],
              platforms: res.game.platforms || [], summary: res.game.summary || '', sourceUrl: res.game.sourceUrl || null,
            };
          } else {
            target = { kind: 'new', source: 'igdb', sourceId: String(igdbId), name: title, steamAppid: null, igdbId };
          }
        } catch {
          target = { kind: 'new', source: 'igdb', sourceId: String(igdbId), name: title, steamAppid: null, igdbId };
        }
      }
    }
    // 3) Title match against the Steam library
    if (!target && nt && owned.byName.has(nt)) {
      const o = owned.byName.get(nt)!;
      target = { kind: 'owned', source: 'steam', sourceId: String(o.appid), name: o.name, steamAppid: o.appid };
    }
    // 4) Title match against existing personal entries
    if (!target && nt && entriesByTitle.has(nt)) {
      const ex = entriesByTitle.get(nt)!;
      target = targetFromEntry(ex, ex.source === 'steam' && !ex.external ? 'owned' : 'existing');
    }
    // 5) Global catalog search (IGDB + Steam) — bounded to keep the preview responsive.
    if (!target) {
      if (catalogBudget <= 0) {
        action = 'skip'; reason = 'limit';
      } else {
        catalogBudget--;
        try {
          const search = await searchCatalog(user, title, lang, country);
          const results: any[] = Array.isArray(search?.games) ? search.games : [];
          let best: any = null; let bestScore = 0;
          for (const r of results) {
            const score = titleScore(nt, normalizeTitle(r.name));
            if (score > bestScore) { best = r; bestScore = score; }
            if (bestScore === 1) break;
          }
          if (best && bestScore >= 0.75) {
            const ownedTarget = targetFromCatalog(best, owned);
            if (ownedTarget) {
              if (ownedTarget.kind === 'owned') target = ownedTarget;
              else if (entriesByKeyExt.has(`${ownedTarget.source}:${ownedTarget.sourceId}:1`)) {
                target = targetFromEntry(entriesByKeyExt.get(`${ownedTarget.source}:${ownedTarget.sourceId}:1`)!, 'existing');
              } else target = ownedTarget;
            }
          }
          if (!target) { action = 'skip'; reason = 'no_match'; }
        } catch {
          action = 'skip'; reason = 'catalog_error';
        }
      }
    }
    if (target) {
      if (target.kind === 'existing') action = 'update';
      else if (target.kind === 'owned') {
        action = entriesByKeyExt.has(`steam:${target.sourceId}:0`) ? 'update' : 'create';
      } else action = 'create';
    }
    // Sanity: owned Steam games do not import platform/hours (Steam provides those).
    if (target?.kind === 'owned') { delete fields.platform; delete fields.hours; }
    rows.push({ index: idx++, title, fields, target, action, ...(reason ? { reason } : {}) });
  }
  return {
    ok: true, kind: 'csv', format: parsed.isGuireExport ? 'guire-csv' : 'csv', rows, goals: [],
    reviewCsv: false, legacyReviewColumns: parsed.legacyReviewColumns,
    summary: {
      total: parsed.rows.length + parsed.skipped,
      create: rows.filter((r) => r.action === 'create').length,
      update: rows.filter((r) => r.action === 'update').length,
      skip: rows.filter((r) => r.action === 'skip').length + parsed.skipped,
      goalsCreate: 0,
    },
  };
}

/** Applies the rows approved in the preview. Re-validates everything through upsertCollectionEntry. */
export function applyImport(userId: number, payload: any) {
  const rows: any[] = Array.isArray(payload?.rows) ? payload.rows : [];
  const goals: any[] = Array.isArray(payload?.goals) ? payload.goals : [];
  let imported = 0, updated = 0, created = 0, skipped = 0, goalsCreated = 0;
  const errors: { index: number; title: string; error: string }[] = [];
  for (const row of rows) {
    if (!row || row.action === 'skip' || !row.target) { skipped++; continue; }
    const t = row.target || {};
    const f: any = { ...(row.fields || {}) };
    try {
      let body: any;
      if (t.kind === 'owned') {
        if (t.source !== 'steam' || !/^\d+$/.test(String(t.sourceId))) throw new CollectionError('Invalid Steam game');
        // Owned Steam games: preserve note/review/rating/status/completion date; keep Steam platform/hours.
        delete f.platform; delete f.hours; delete f.external;
        body = {
          ...f,
          source: 'steam', sourceId: String(t.sourceId), steamAppid: Number(t.sourceId),
          name: t.name || f.name || `App ${t.sourceId}`,
          external: false,
        };
        if (t.igdbId && body.igdbId == null) body.igdbId = t.igdbId;
      } else {
        if ((t.source !== 'steam' && t.source !== 'igdb') || !/^\d+$/.test(String(t.sourceId))) throw new CollectionError('Invalid target');
        body = {
          name: t.name,
          coverImage: t.coverImage ?? f.coverImage ?? null,
          headerImage: t.headerImage ?? f.headerImage ?? null,
          iconUrl: t.iconUrl ?? f.iconUrl ?? null,
          releaseYear: t.releaseYear ?? f.releaseYear ?? null,
          genres: t.genres ?? f.genres ?? [],
          platforms: t.platforms ?? f.platforms ?? [],
          summary: t.summary ?? f.summary ?? '',
          sourceUrl: t.sourceUrl ?? f.sourceUrl ?? null,
          steamAppid: t.steamAppid ?? f.steamAppid ?? null,
          igdbId: t.igdbId ?? f.igdbId ?? null,
          ...f,
          source: t.source, sourceId: String(t.sourceId),
        };
        // Imported non-owned rows are external copies (they may coexist with a Steam-owned personal note).
        body.external = true;
        delete body._sourceHint; delete body._sourceIdHint;
      }
      delete body._sourceHint; delete body._sourceIdHint;
      upsertCollectionEntry(userId, body);
      imported++;
      if (row.action === 'update') updated++; else created++;
    } catch (e: any) {
      errors.push({ index: Number(row.index ?? -1), title: String(row.title || ''), error: String(e?.message || e || 'error') });
    }
  }
  for (const g of goals) {
    if (!g || g.action !== 'create') continue;
    try {
      createGoal(userId, { title: g.title, startMonth: g.startMonth, endMonth: g.endMonth, targetCount: g.targetCount });
      goalsCreated++;
    } catch (e: any) {
      if (e instanceof GoalError) errors.push({ index: -1, title: String(g.title || ''), error: e.message });
    }
  }
  return { ok: true, imported, created, updated, skipped, goalsCreated, errors };
}
