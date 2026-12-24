import { all, get, run, cacheGet, cacheSet } from './db.ts';
import {
  CollectionError, listCollection, getCollectionEntry, upsertCollectionEntry, searchCatalog, resolveExternalGame,
} from './collection.ts';
import type { CollectionEntry } from './collection.ts';
import { saveCloudReview, saveCloudCatalogReview, hasCloudSync } from './cloud.ts';
import { normalizeTitle, parseCsvRows, normHeader, TransferError } from './transfer.ts';
import { mapLimit } from './steam.ts';

/**
 * "Exportar juegos" / review CSV importer.
 * Reads a generic CSV (juego/title, estrellas/stars, reseña/review, optional url ignored), matches
 * each game against the user's Steam library first, then existing external entries and the catalog
 * (IGDB + Steam store). Preview returns selectable targets (including edition variants) so the user
 * decides which rows enter and which Steam/external match to use. Apply publishes public reviews
 * (stars × 2 → 1–10) and creates external collection entries when needed. Nothing is fetched from
 * Backloggd or any third-party profile site: only the CSV content uploaded by the user is parsed.
 */

/** Manual reviews keep the 4,000-char limit (UI/API); CSV/Backlog imports accept longer reviews as an exception (up to 50,000). */
export const REVIEW_IMPORT_MAX_CHARS = 50000;

type TargetKind = 'owned' | 'existing' | 'external';

export type ReviewImportTarget = {
  key: string;
  kind: TargetKind;
  source: 'steam' | 'igdb';
  sourceId: string;
  name: string;
  steamAppid: number | null;
  igdbId: number | null;
  coverImage: string | null;
  headerImage: string | null;
  iconUrl: string | null;
  releaseYear: number | null;
  genres: string[];
  platforms: string[];
  summary: string;
  sourceUrl: string | null;
};

type ParsedRow = {
  index: number;
  title: string;
  stars: number | null;
  rating: number | null;
  review: string;
  invalidRating?: boolean;
};

type RawCatalogGame = {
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
};

const EDITION_SUFFIXES = [
  'game of the year edition', 'goty edition', 'digital deluxe edition', 'the definitive experience', 'the fire fades edition',
  'ultimate edition', 'deluxe edition', 'definitive edition', 'complete edition', 'gold edition', 'premium edition',
  'standard edition', 'royal edition', 'special edition', 'collector s edition', 'collectors edition', 'legendary edition',
  'enhanced edition', 'director s cut', 'directors cut', 'master collection version', 'hd edition', 'hd remaster', 'intergrade',
  'remastered',
  // Localized store titles (Steam store returns game names in the UI language): Spanish, French, Portuguese, German.
  'edicion definitiva', 'edicion ultima', 'edicion completa', 'edicion dorada', 'edicion coleccionista', 'edicion especial',
  'edicion legendaria', 'edicion mejorada', 'edicion digital deluxe', 'edicion deluxe', 'edicion estandar',
  'edicion juego del ano', 'version definitiva',
  'edition definitive', 'edition ultime', 'edition complete', 'edition or', 'edition collector', 'edition deluxe',
  'edition digitale deluxe', 'edition speciale', 'edition legendaire', 'edition amelioree',
  'edicao definitiva', 'edicao completa', 'edicao dourada', 'edicao de colecionador', 'edicao deluxe', 'edicao especial',
  'edicao lendaria', 'edicao aprimorada',
  'digitale deluxe edition', 'erweiterte edition', 'sammleredition', 'sonderausgabe',
].sort((a, b) => b.length - a.length);

/** Normalized title with Greek delta written out (Δ/δ in Steam titles such as MGS Δ). */
function looseNormTitle(value: any): string {
  return normalizeTitle(String(value || '').replace(/[Δδ]/g, ' delta '));
}

/** Title without trailing edition markers (Ultimate Edition, Director's Cut, Intergrade, HD Edition...). */
export function editionBaseKey(value: any): string {
  let n = looseNormTitle(value);
  let changed = true;
  while (changed) {
    changed = false;
    for (const suffix of EDITION_SUFFIXES) {
      if (n.length > suffix.length && n.endsWith(' ' + suffix)) {
        n = n.slice(0, -(suffix.length + 1)).trim();
        changed = true;
        break;
      }
    }
  }
  return n;
}

function parseStars(raw: any): { stars: number | null; rating: number | null; invalid: boolean } {
  const s = String(raw ?? '').trim().replace(',', '.');
  if (!s) return { stars: null, rating: null, invalid: false };
  if (!/^\d+(?:\.\d+)?$/.test(s)) return { stars: null, rating: null, invalid: true };
  const n = Number(s);
  if (!Number.isFinite(n)) return { stars: null, rating: null, invalid: true };
  if (n === 0) return { stars: null, rating: null, invalid: false };
  if (n < 0.5 || n > 5) return { stars: null, rating: null, invalid: true };
  const stars = Math.round(n * 10) / 10;
  const rating = Math.round(stars * 20) / 10; // stars × 2 → 1–10 (4.5 → 9, 5 → 10)
  return { stars, rating, invalid: false };
}

const TITLE_HEADERS = ['juego', 'titulo', 'nombre', 'title', 'name', 'game', 'gametitle'];
const STARS_HEADERS = ['estrellas', 'stars', 'puntuacion', 'nota', 'rating', 'score', 'calificacion'];
const REVIEW_HEADERS = ['resena', 'review', 'reviews', 'opinion', 'texto', 'text'];

export function parseReviewCsv(content: string): { rows: ParsedRow[]; skipped: number; hasStarsColumn: boolean; hasReviewColumn: boolean } {
  const table = parseCsvRows(content);
  if (table.length < 2) throw new TransferError('The CSV has no data rows.');
  const headerIdx = table.findIndex((r) => r.some((c) => TITLE_HEADERS.includes(normHeader(c))));
  if (headerIdx < 0) throw new TransferError('No title column found. Expected a header like juego, title or name.');
  const header = table[headerIdx].map((c) => normHeader(c));
  const titleCol = header.findIndex((h) => TITLE_HEADERS.includes(h));
  const starsCol = header.findIndex((h) => STARS_HEADERS.includes(h));
  const reviewCol = header.findIndex((h) => REVIEW_HEADERS.includes(h));
  if (titleCol < 0) throw new TransferError('No title column found. Expected a header like juego, title or name.');
  if (starsCol < 0 && reviewCol < 0) throw new TransferError('No stars or review column found. Expected headers like estrellas and reseña.');
  const rows: ParsedRow[] = [];
  let skipped = 0;
  let index = 0;
  for (let r = headerIdx + 1; r < table.length; r++) {
    const raw = table[r];
    const title = String(raw[titleCol] ?? '').replace(/\u0000/g, '').trim().slice(0, 200);
    if (!title) { skipped++; continue; }
    const parsedStars = parseStars(starsCol >= 0 ? raw[starsCol] : '');
    const review = reviewCol >= 0 ? String(raw[reviewCol] ?? '').replace(/\u0000/g, '').trim().slice(0, REVIEW_IMPORT_MAX_CHARS) : '';
    rows.push({
      index: index++, title,
      stars: parsedStars.stars, rating: parsedStars.rating, review,
      ...(parsedStars.invalid ? { invalidRating: true } : {}),
    });
  }
  return { rows, skipped, hasStarsColumn: starsCol >= 0, hasReviewColumn: reviewCol >= 0 };
}

function optionKey(kind: TargetKind, source: string, sourceId: string): string {
  return `${kind}:${source}:${sourceId}`;
}

function targetFromEntry(e: CollectionEntry): ReviewImportTarget {
  const kind: TargetKind = e.external ? 'existing' : 'owned';
  return {
    key: optionKey(kind, e.source, e.sourceId),
    kind, source: e.source, sourceId: String(e.sourceId), name: e.name,
    steamAppid: e.steamAppid ?? null, igdbId: e.igdbId ?? null,
    coverImage: e.coverImage ?? null, headerImage: e.headerImage ?? null, iconUrl: e.iconUrl ?? null,
    releaseYear: e.releaseYear ?? null, genres: e.genres || [], platforms: e.platforms || [],
    summary: e.summary || '', sourceUrl: e.sourceUrl ?? null,
  };
}

function targetFromLibrary(row: any): ReviewImportTarget {
  const appid = Number(row.appid);
  const yearMatch = String(row.release_date || '').match(/\b(19|20)\d{2}\b/);
  let genres: string[] = [];
  try { const g = JSON.parse(row.genres || '[]'); if (Array.isArray(g)) genres = g.map(String); } catch { /* noop */ }
  return {
    key: optionKey('owned', 'steam', String(appid)),
    kind: 'owned', source: 'steam', sourceId: String(appid), name: String(row.name || `App ${appid}`),
    steamAppid: appid, igdbId: null,
    coverImage: row.cover_image || null, headerImage: row.header_image || null, iconUrl: row.icon_url || null,
    releaseYear: yearMatch ? Number(yearMatch[0]) : null,
    genres: genres.slice(0, 12), platforms: [], summary: '', sourceUrl: null,
  };
}

function targetFromRawCatalog(raw: RawCatalogGame): ReviewImportTarget {
  return {
    key: '', // assigned by caller with kind
    kind: 'external', source: raw.source, sourceId: String(raw.sourceId), name: raw.name,
    steamAppid: raw.steamAppid ?? (raw.source === 'steam' ? Number(raw.sourceId) : null),
    igdbId: raw.igdbId ?? (raw.source === 'igdb' ? Number(raw.sourceId) : null),
    coverImage: raw.coverImage || null, headerImage: raw.headerImage || null, iconUrl: raw.iconUrl || null,
    releaseYear: raw.releaseYear ?? null, genres: raw.genres || [], platforms: raw.platforms || [],
    summary: raw.summary || '', sourceUrl: raw.sourceUrl || null,
  };
}

function catalogTitleScore(queryTitle: string, candidateName: string): number {
  const qNorm = looseNormTitle(queryTitle);
  const qBase = editionBaseKey(queryTitle);
  const rNorm = looseNormTitle(candidateName);
  const rBase = editionBaseKey(candidateName);
  if (!qNorm || !rNorm) return 0;
  if (rNorm === qNorm) return 100;
  if (qBase && rBase === qBase) return 90;
  if ((qBase && rNorm === qBase) || (rBase && rBase === qNorm)) return 85;
  if (rNorm.includes(qNorm) || qNorm.includes(rNorm)) {
    const ratio = Math.min(rNorm.length, qNorm.length) / Math.max(rNorm.length, qNorm.length);
    if (ratio >= 0.72) return Math.round(60 * ratio);
  }
  return 0;
}

function libraryTitleMatches(title: string, rowName: string): 'exact' | 'edition' | null {
  const qNorm = looseNormTitle(title);
  const qBase = editionBaseKey(title);
  const rNorm = looseNormTitle(rowName);
  const rBase = editionBaseKey(rowName);
  if (qNorm && rNorm === qNorm) return 'exact';
  if (qBase && (rBase === qBase || rBase === qNorm || rNorm === qBase)) return 'edition';
  return null;
}

function mapRawCatalog(g: any): RawCatalogGame | null {
  if (!g || (g.source !== 'igdb' && g.source !== 'steam') || !g.sourceId) return null;
  const name = String(g.name || '').trim();
  if (!name) return null;
  return {
    source: g.source, sourceId: String(g.sourceId),
    steamAppid: g.steamAppid != null && Number(g.steamAppid) > 0 ? Number(g.steamAppid) : (g.source === 'steam' ? Number(g.sourceId) : null),
    igdbId: g.igdbId != null && Number(g.igdbId) > 0 ? Number(g.igdbId) : (g.source === 'igdb' ? Number(g.sourceId) : null),
    name,
    coverImage: g.coverImage || null, headerImage: g.headerImage || null, iconUrl: g.iconUrl || null,
    releaseYear: g.releaseYear != null && Number.isFinite(Number(g.releaseYear)) ? Number(g.releaseYear) : null,
    genres: Array.isArray(g.genres) ? g.genres.map(String).slice(0, 12) : [],
    platforms: Array.isArray(g.platforms) ? g.platforms.map(String).slice(0, 12) : [],
    summary: String(g.summary || '').slice(0, 1500), sourceUrl: g.sourceUrl || null,
  };
}

function revSearchKey(title: string, lang: string, country: string): string {
  return `revsearch:v1:${lang}:${country}:${looseNormTitle(title).slice(0, 120)}`;
}

function queryKeyForTitle(title: string): string {
  return looseNormTitle(title).slice(0, 120);
}

async function catalogSearchCachedRaw(user: any, query: string, lang: string, country: string): Promise<{ results: RawCatalogGame[]; incomplete: boolean; cached: boolean }> {
  const key = revSearchKey(query, lang, country);
  const cached = cacheGet(key, 6 * 3600);
  if (Array.isArray(cached)) return { results: cached as RawCatalogGame[], incomplete: false, cached: true };
  try {
    const search = await searchCatalog(user, query, lang, country);
    const results = (Array.isArray(search?.games) ? search.games : [])
      .map(mapRawCatalog).filter(Boolean) as RawCatalogGame[];
    // Do not cache incomplete catalog answers (for example IGDB rate-limited) so a retry can find them.
    const igdb = search?.sources?.igdb;
    const igdbIncomplete = !!(igdb && igdb.ok === false && igdb.configured !== false && igdb.error !== 'cloud_unlinked');
    if (!igdbIncomplete) cacheSet(key, results);
    return { results, incomplete: igdbIncomplete, cached: false };
  } catch {
    return { results: [], incomplete: true, cached: false };
  }
}

type ScoredCatalog = { raw: RawCatalogGame; score: number }[];

function strictCatalogMatches(scoreTitle: string, results: RawCatalogGame[]): ScoredCatalog {
  const scored: ScoredCatalog = [];
  for (const raw of results) {
    const score = catalogTitleScore(scoreTitle, raw.name);
    if (score >= 60) scored.push({ raw, score });
  }
  scored.sort((a, b) => b.score - a.score || a.raw.name.localeCompare(b.raw.name));
  return scored;
}

/**
 * Fallback for titles that only exist with a subtitle/character prefix and no exact IGDB/Steam name
 * (for example "Bad Parenting" → "Bad Parenting 1: Mr. Red Face", "Metal Gear Solid V" → "...: The Phantom Pain").
 * Only runs when strict matching found nothing; short single-word titles never match sequels by prefix.
 */
function prefixCatalogMatches(scoreTitle: string, results: RawCatalogGame[]): ScoredCatalog {
  const qNorm = looseNormTitle(scoreTitle);
  const words = qNorm.split(' ').filter(Boolean).length;
  if (!qNorm || words < 2) return [];
  const out: ScoredCatalog = [];
  for (const raw of results) {
    const rNorm = looseNormTitle(raw.name);
    if (!rNorm.startsWith(qNorm + ' ')) continue;
    const rest = rNorm.slice(qNorm.length + 1).trim();
    if (words < 3 && !/^\d/.test(rest)) continue;
    out.push({ raw, score: 55 });
  }
  out.sort((a, b) => a.raw.name.length - b.raw.name.length || a.raw.name.localeCompare(b.raw.name));
  return out;
}

function resolveCatalogMatches(title: string, primaryResults: RawCatalogGame[], fallbackResults: RawCatalogGame[]): ScoredCatalog {
  const direct = strictCatalogMatches(title, primaryResults);
  if (direct.length) return direct;
  const fallbackQuery = editionBaseKey(title);
  const normTitle = looseNormTitle(title);
  if (fallbackQuery && fallbackQuery !== normTitle) {
    const fbStrict = strictCatalogMatches(fallbackQuery, fallbackResults);
    if (fbStrict.length) return fbStrict;
    return prefixCatalogMatches(fallbackQuery, fallbackResults);
  }
  return prefixCatalogMatches(title, primaryResults);
}

/** Synchronous cache-only resolution used by the fast preview phase; returns ready=false when any needed search is not cached yet. */
function resolveCatalogFromCache(title: string, lang: string, country: string): { ready: boolean; scored: ScoredCatalog } {
  const primaryCached = cacheGet(revSearchKey(title, lang, country), 6 * 3600);
  if (!Array.isArray(primaryCached)) return { ready: false, scored: [] };
  const primary = primaryCached as RawCatalogGame[];
  const direct = strictCatalogMatches(title, primary);
  if (direct.length) return { ready: true, scored: direct };
  const fallbackQuery = editionBaseKey(title);
  const normTitle = looseNormTitle(title);
  if (fallbackQuery && fallbackQuery !== normTitle) {
    const fbCached = cacheGet(revSearchKey(fallbackQuery, lang, country), 6 * 3600);
    if (!Array.isArray(fbCached)) return { ready: false, scored: [] };
    return { ready: true, scored: resolveCatalogMatches(title, primary, fbCached as RawCatalogGame[]) };
  }
  return { ready: true, scored: prefixCatalogMatches(title, primary) };
}

type MatchContext = {
  librarySpecs: { row: any; norm: string; base: string }[];
  libraryById: Map<number, any>;
  externalEntries: CollectionEntry[];
  existingByKey: Map<string, CollectionEntry>;
};

function buildMatchContext(userId: number): MatchContext {
  const libraryRows = all(
    `SELECT ug.appid, g.name, g.cover_image, g.header_image, g.icon_url, g.genres, g.release_date
     FROM user_games ug JOIN games g ON g.appid = ug.appid WHERE ug.user_id = ? ORDER BY g.name COLLATE NOCASE`,
    userId
  );
  const librarySpecs = libraryRows.map((r: any) => ({ row: r, norm: looseNormTitle(r.name), base: editionBaseKey(r.name) }));
  const libraryById = new Map<number, any>();
  for (const row of libraryRows) libraryById.set(Number(row.appid), row);
  const externalEntries = listCollection(userId).filter((e) => e.external);
  const existingByKey = new Map<string, CollectionEntry>();
  for (const e of externalEntries) existingByKey.set(`${e.source}:${e.sourceId}:1`, e);
  return { librarySpecs, libraryById, externalEntries, existingByKey };
}

function makeOptions() {
  const options: ReviewImportTarget[] = [];
  const seen = new Set<string>();
  const add = (opt: ReviewImportTarget | null): boolean => {
    if (!opt) return false;
    const key = optionKey(opt.kind, opt.source, opt.sourceId);
    if (seen.has(key)) return false;
    seen.add(key);
    options.push({ ...opt, key });
    return true;
  };
  return { options, add };
}

function appendLocalOptions(ctx: MatchContext, title: string, add: (opt: ReviewImportTarget | null) => boolean) {
  const qNorm = looseNormTitle(title);
  const qBase = editionBaseKey(title);
  // 1) Steam library: exact normalized title first, then edition variants (Ultimate Edition, Intergrade, Director's Cut...).
  const exactLibrary = ctx.librarySpecs.filter((s) => s.norm === qNorm);
  const editionLibrary = exactLibrary.length
    ? []
    : ctx.librarySpecs.filter((s) => qBase && (s.base === qBase || s.base === qNorm || s.norm === qBase));
  for (const m of exactLibrary) add(targetFromLibrary(m.row));
  for (const m of editionLibrary) add(targetFromLibrary(m.row));
  // 2) Existing external entries in Mis juegos.
  for (const e of ctx.externalEntries) {
    const rn = looseNormTitle(e.name);
    const rb = editionBaseKey(e.name);
    if (rn === qNorm || (qBase && (rb === qBase || rb === qNorm || rn === qBase))) add(targetFromEntry(e));
  }
  return { exactLibrary };
}

/** External Steam copy target for an unowned Steam appid found through an IGDB candidate (so the user can choose IGDB copy or Steam copy). */
function targetFromSteamCopy(appid: number, fallbackRaw: RawCatalogGame): ReviewImportTarget {
  const cachedSteam = cacheGet(`cataloggame:v1:steam:${appid}`, 7 * 86400);
  const steamRaw = mapRawCatalog(cachedSteam);
  const sourceRaw: RawCatalogGame = steamRaw && steamRaw.source === 'steam' && steamRaw.sourceId === String(appid)
    ? steamRaw
    : {
        ...fallbackRaw, source: 'steam', sourceId: String(appid), steamAppid: appid, igdbId: null,
        sourceUrl: `https://store.steampowered.com/app/${appid}/`,
      };
  const opt = targetFromRawCatalog(sourceRaw);
  opt.kind = 'external';
  opt.key = optionKey('external', 'steam', String(appid));
  if (!opt.igdbId && fallbackRaw.igdbId) opt.igdbId = fallbackRaw.igdbId;
  if (opt.releaseYear == null && fallbackRaw.releaseYear != null) opt.releaseYear = fallbackRaw.releaseYear;
  return opt;
}

function importOptionRank(title: string, opt: ReviewImportTarget): number {
  if (opt.kind === 'owned' || opt.kind === 'existing') return 0;
  // Unowned Steam copies are the most likely choice when both Steam copy and IGDB copy exist, so they lead the
  // option list (and become the default) when their name matches the CSV title; IGDB candidates come next.
  if (opt.kind === 'external' && opt.source === 'steam' && catalogTitleScore(title, opt.name) >= 60) return 1;
  if (opt.kind === 'external' && opt.source === 'igdb') return 2;
  return 3;
}

/** Stable ordering: owned/existing matches, matching Steam copies, IGDB candidates, other Steam copies. */
function prioritizeOptions(title: string, options: ReviewImportTarget[]): ReviewImportTarget[] {
  return options
    .map((opt, idx) => ({ opt, idx }))
    .sort((a, b) => (importOptionRank(title, a.opt) - importOptionRank(title, b.opt)) || (a.idx - b.idx))
    .map((x) => x.opt);
}

/** Appends catalog candidates for a title (already scored IGDB/Steam store results), mapping hits back to the Steam library or existing external entries. */
function appendCatalogOptions(ctx: MatchContext, scored: ScoredCatalog, add: (opt: ReviewImportTarget | null) => boolean): number {
  let addedCatalog = 0;
  for (const { raw } of scored) {
    if (addedCatalog >= 4) break;
    const appid = raw.steamAppid || (raw.source === 'steam' ? Number(raw.sourceId) : 0);
    const owned = !!(appid && ctx.libraryById.has(appid));
    if (owned) {
      add(targetFromLibrary(ctx.libraryById.get(appid)));
    }
    const addSteamCopy = () => {
      if (!appid || owned || raw.source !== 'igdb') return;
      // Existing Steam copies are matched by appid even when the Steam store/localized name differs from the CSV title.
      const existingSteam = ctx.existingByKey.get(`steam:${appid}:1`);
      if (existingSteam) add(targetFromEntry(existingSteam));
      else add(targetFromSteamCopy(appid, raw));
    };
    const exKey = `${raw.source}:${raw.sourceId}:1`;
    const ex = ctx.existingByKey.get(exKey);
    if (ex) {
      add(targetFromEntry(ex));
      addSteamCopy();
      continue;
    }
    const opt = targetFromRawCatalog(raw);
    if (add(opt)) addedCatalog++;
    addSteamCopy();
  }
  return addedCatalog;
}

function matchSummaryFor(options: ReviewImportTarget[], pending = false) {
  const defaultKey = options.length ? options[0].key : null;
  const ownedCount = options.filter((o) => o.kind === 'owned').length;
  const externalCount = options.filter((o) => o.kind !== 'owned').length;
  let matchKind: 'owned' | 'ambiguous' | 'external' | 'existing' | 'none' = 'none';
  if (options.length > 1) matchKind = 'ambiguous';
  else if (options.length === 1) matchKind = options[0].kind === 'owned' ? 'owned' : (options[0].kind === 'existing' ? 'existing' : 'external');
  return { defaultKey, matchKind, ownedCount, externalCount, ambiguous: options.length > 1, pending };
}

export async function previewReviewImport(user: any, payload: any, lang: string, country: string) {
  const content = String(payload?.content || '');
  if (!content.trim()) throw new TransferError('The file is empty.');
  if (content.length > 1_500_000) throw new TransferError('The file is too large (maximum ~1.5 MB).');
  const parsed = parseReviewCsv(content);
  if (parsed.rows.length > 2000) throw new TransferError('The CSV has too many rows (maximum 2000).');
  const userId = Number(user.id);
  const ctx = buildMatchContext(userId);

  // First pass is synchronous/local: Steam library + existing external entries + already-cached catalog searches.
  // Uncached catalog searches are resolved by /api/review-import/search in batches so large CSVs never hit a hard search cap.
  const pendingMap = new Map<string, string>();
  let cachedSearches = 0;
  const rows = parsed.rows.map((row) => {
    const { options, add } = makeOptions();
    const { exactLibrary } = appendLocalOptions(ctx, row.title, add);
    const needsCatalog = exactLibrary.length === 0 && !row.invalidRating;
    let pending = false;
    let queryKey: string | null = null;
    if (needsCatalog) {
      const cached = resolveCatalogFromCache(row.title, lang, country);
      if (cached.ready) {
        appendCatalogOptions(ctx, cached.scored, add);
        cachedSearches++;
      } else {
        pending = true;
        queryKey = queryKeyForTitle(row.title);
        if (queryKey && !pendingMap.has(queryKey)) pendingMap.set(queryKey, row.title);
      }
    }
    const ordered = prioritizeOptions(row.title, options);
    const summary = matchSummaryFor(ordered, pending);
    return {
      index: row.index, title: row.title, stars: row.stars, rating: row.rating, review: row.review,
      reviewLength: row.review.length,
      invalidRating: !!row.invalidRating,
      options: ordered, ...summary, queryKey,
    };
  });

  const summary = {
    total: rows.length + parsed.skipped,
    rows: rows.length,
    withRating: rows.filter((r) => r.rating != null).length,
    withReview: rows.filter((r) => r.review.length > 0).length,
    withoutData: rows.filter((r) => r.rating == null && r.review.length === 0).length,
    owned: rows.filter((r) => r.matchKind === 'owned').length,
    ambiguous: rows.filter((r) => r.ambiguous).length,
    external: rows.filter((r) => r.matchKind === 'external' || r.matchKind === 'existing').length,
    unmatched: rows.filter((r) => !r.pending && r.options.length === 0).length,
    skipped: parsed.skipped,
    catalogSearches: cachedSearches,
    catalogPending: pendingMap.size,
  };
  const pendingTitles = Array.from(pendingMap.entries()).map(([key, title]) => ({ key, title }));
  return { ok: true, kind: 'review-csv', rows, summary, pendingTitles };
}

/** Resolves catalog candidates for a batch of uncached titles (used by the Exportar juegos preview after the local preview). */
export async function searchReviewImportCatalog(user: any, payload: any, lang: string, country: string) {
  const rawTitles: any[] = Array.isArray(payload?.titles) ? payload.titles : [];
  if (!rawTitles.length) throw new TransferError('No titles to search.');
  if (rawTitles.length > 24) throw new TransferError('Too many titles in one search batch (maximum 24).');
  const items: { key: string; title: string }[] = [];
  const seenKeys = new Set<string>();
  for (const raw of rawTitles) {
    const title = String(typeof raw === 'string' ? raw : (raw?.title || '')).trim().slice(0, 200);
    if (!title) continue;
    const key = queryKeyForTitle(title);
    if (!key || seenKeys.has(key)) continue;
    seenKeys.add(key);
    items.push({ key, title });
  }
  if (!items.length) return { ok: true, results: {}, searched: 0 };
  const ctx = buildMatchContext(Number(user.id));
  const searched = await mapLimit(items, 4, async (it) => {
    const primary = await catalogSearchCachedRaw(user, it.title, lang, country);
    let fallbackResults: RawCatalogGame[] = [];
    let incomplete = primary.incomplete;
    const fallbackQuery = editionBaseKey(it.title);
    const normTitle = looseNormTitle(it.title);
    if (!strictCatalogMatches(it.title, primary.results).length && fallbackQuery && fallbackQuery !== normTitle) {
      const fb = await catalogSearchCachedRaw(user, fallbackQuery, lang, country);
      incomplete = incomplete || fb.incomplete;
      fallbackResults = fb.results;
    }
    const scored = resolveCatalogMatches(it.title, primary.results, fallbackResults);
    const { options, add } = makeOptions();
    appendCatalogOptions(ctx, scored, add);
    return { key: it.key, targets: prioritizeOptions(it.title, options), incomplete };
  });
  const results: Record<string, { targets: ReviewImportTarget[]; incomplete: boolean }> = {};
  for (const r of searched) if (r) results[r.key] = { targets: r.targets, incomplete: !!r.incomplete };
  return { ok: true, results, searched: items.length };
}
function cleanTarget(raw: any): ReviewImportTarget | null {
  if (!raw || typeof raw !== 'object') return null;
  const kind = raw.kind === 'owned' ? 'owned' : (raw.kind === 'existing' ? 'existing' : (raw.kind === 'external' ? 'external' : null));
  const source = raw.source === 'igdb' ? 'igdb' : (raw.source === 'steam' ? 'steam' : null);
  const sourceId = String(raw.sourceId ?? '').trim();
  if (!kind || !source || !/^[1-9]\d{0,8}$/.test(sourceId)) return null;
  return {
    key: optionKey(kind, source, sourceId), kind, source, sourceId,
    name: String(raw.name || '').trim().slice(0, 200),
    steamAppid: raw.steamAppid != null && Number.isInteger(Number(raw.steamAppid)) ? Number(raw.steamAppid) : null,
    igdbId: raw.igdbId != null && Number.isInteger(Number(raw.igdbId)) ? Number(raw.igdbId) : null,
    coverImage: raw.coverImage || null, headerImage: raw.headerImage || null, iconUrl: raw.iconUrl || null,
    releaseYear: raw.releaseYear != null && Number.isFinite(Number(raw.releaseYear)) ? Number(raw.releaseYear) : null,
    genres: Array.isArray(raw.genres) ? raw.genres.map(String).slice(0, 12) : [],
    platforms: Array.isArray(raw.platforms) ? raw.platforms.map(String).slice(0, 12) : [],
    summary: String(raw.summary || '').slice(0, 2000),
    sourceUrl: raw.sourceUrl || null,
  };
}

export async function applyReviewImport(user: any, payload: any, lang: string, country: string) {
  if (user?.is_demo) throw new TransferError('Sign in with Steam to import reviews.');
  const userId = Number(user.id);
  const rows: any[] = Array.isArray(payload?.rows) ? payload.rows : [];
  if (!rows.length) throw new TransferError('No rows selected.');
  if (rows.length > 2000) throw new TransferError('Too many rows.');
  // Duplicate CSV rows can resolve to the same target (for example repeated Backloggd entries): process only the first
  // occurrence so counts and collection changes stay accurate.
  const seenTargets = new Set<string>();
  const uniqueRows: any[] = [];
  const duplicates: { index: number; title: string }[] = [];
  for (const row of rows) {
    const target = cleanTarget(row?.target);
    if (target) {
      if (seenTargets.has(target.key)) {
        duplicates.push({
          index: Number.isFinite(Number(row?.index)) ? Number(row.index) : 0,
          title: String(row?.title || '').trim().slice(0, 200) || '—',
        });
        continue;
      }
      seenTargets.add(target.key);
    }
    uniqueRows.push(row);
  }
  const hasAnyReview = uniqueRows.some((r) => Number.isFinite(Number(r?.rating)) && Number(r.rating) >= 1 && Number(r.rating) <= 10);
  if (hasAnyReview && !hasCloudSync(userId)) {
    throw new TransferError('Cloud account not linked. Sign in with Steam again to publish reviews.', 409);
  }

  const ownedAppids = new Set<number>(
    all('SELECT appid FROM user_games WHERE user_id = ?', userId).map((r: any) => Number(r.appid))
  );
  const authorName = user.persona_name || null;
  const avatarUrl = user.avatar_url || null;

  const results = await mapLimit(uniqueRows, 4, async (row: any) => {
    const title = String(row?.title || '').trim().slice(0, 200) || '—';
    const index = Number.isFinite(Number(row?.index)) ? Number(row.index) : 0;
    try {
      const target = cleanTarget(row?.target);
      if (!target) return { ok: false, index, title, error: 'invalid_target' };
      const rawRating = row?.rating;
      let rating: number | null = rawRating === null || rawRating === undefined || rawRating === '' ? null : Number(rawRating);
      if (rating != null && (!Number.isFinite(rating) || rating < 1 || rating > 10)) rating = null;
      if (rating != null) rating = Math.round(rating * 10) / 10;
      const text = String(row?.review || '').replace(/\u0000/g, '').trim().slice(0, REVIEW_IMPORT_MAX_CHARS);
      if (text && rating == null) return { ok: false, index, title, error: 'review_without_rating' };
      if (row?.invalidRating) return { ok: false, index, title, error: 'invalid_rating' };

      let appid: number | null = null;
      let gameKey: string | null = null;
      let entry: CollectionEntry | null = null;
      let externalAdded = false;

      if (target.kind === 'owned') {
        if (target.source !== 'steam') return { ok: false, index, title, error: 'invalid_target' };
        const id = Number(target.sourceId);
        if (!Number.isInteger(id) || !ownedAppids.has(id)) return { ok: false, index, title, error: 'not_owned' };
        appid = id;
      } else {
        // Existing external entry or a new external entry resolved from the catalog.
        entry = getCollectionEntry(userId, target.source, target.sourceId, true);
        if (!entry) {
          let meta: any = {
            name: target.name || title,
            coverImage: target.coverImage, headerImage: target.headerImage, iconUrl: target.iconUrl,
            releaseYear: target.releaseYear, genres: target.genres, platforms: target.platforms,
            summary: target.summary, sourceUrl: target.sourceUrl,
            steamAppid: target.steamAppid, igdbId: target.igdbId,
          };
          try {
            const resolved = await resolveExternalGame(user, target.source, target.sourceId, lang, country);
            if (resolved.entry) entry = resolved.entry;
            else if (resolved.game) {
              meta = {
                ...meta,
                name: resolved.game.name || meta.name,
                coverImage: resolved.game.coverImage ?? meta.coverImage,
                headerImage: resolved.game.headerImage ?? meta.headerImage,
                iconUrl: resolved.game.iconUrl ?? meta.iconUrl,
                releaseYear: resolved.game.releaseYear ?? meta.releaseYear,
                genres: resolved.game.genres?.length ? resolved.game.genres : meta.genres,
                platforms: resolved.game.platforms?.length ? resolved.game.platforms : meta.platforms,
                summary: resolved.game.summary || meta.summary,
                sourceUrl: resolved.game.sourceUrl ?? meta.sourceUrl,
                steamAppid: resolved.steamAppid ?? meta.steamAppid,
                igdbId: resolved.game.igdbId ?? meta.igdbId,
              };
            }
          } catch { /* fall back to preview metadata */ }
          if (!entry) {
            entry = upsertCollectionEntry(userId, {
              ...meta,
              source: target.source, sourceId: target.sourceId, external: true,
            });
            externalAdded = true;
          }
        }
        if (!entry) return { ok: false, index, title, error: 'external_entry_failed' };
        const entryAppid = entry.steamAppid || (entry.source === 'steam' ? Number(entry.sourceId) : null);
        if (entryAppid && Number.isInteger(Number(entryAppid)) && Number(entryAppid) > 0) appid = Number(entryAppid);
        else gameKey = entry.source === 'igdb' ? `igdb:${entry.sourceId}` : `steam:${entry.sourceId}`;
      }

      if (rating == null) {
        // No stars/review: only external games are added (and an existing Steam game is left untouched).
        return { ok: true, index, title, rating: null, reviewSaved: false, externalAdded, unchanged: !externalAdded ? 1 : 0, cacheKey: null };
      }

      let saved: { ok: boolean; error?: string; unlinked?: boolean; status?: number };
      if (appid) {
        // imported: true lets the Worker accept long CSV/Backlog reviews (up to 50,000 chars).
        saved = await saveCloudReview(userId, { appid, rating, text, authorName, avatarUrl, imported: true });
      } else {
        const entryName = entry?.name || target.name || title;
        saved = await saveCloudCatalogReview(userId, {
          gameKey, rating, text, gameName: entryName,
          gameCover: entry?.coverImage || target.coverImage || null,
          gameHeader: entry?.headerImage || target.headerImage || null,
          platform: String(entry?.platform || '').replace(/\s+/g, ' ').trim().slice(0, 60) || null,
          authorName, avatarUrl, imported: true,
        });
      }
      if (!saved.ok) {
        return { ok: false, index, title, error: saved.unlinked ? 'cloud_unlinked' : (saved.error || `cloud_error_${saved.status || 0}`), externalAdded };
      }
      const cacheKey = appid ? `revcache:v1:${userId}:appid:${appid}` : `revcache:v1:${userId}:game:${gameKey}`;
      return { ok: true, index, title, rating, reviewSaved: true, externalAdded, unchanged: 0, cacheKey };
    } catch (e: any) {
      return { ok: false, index, title, error: String(e?.message || e || 'error') };
    }
  });

  const valid = results.filter(Boolean) as any[];
  const failures = valid.filter((r) => !r.ok);
  const success = valid.filter((r) => r.ok);
  const reviews = success.filter((r) => r.reviewSaved).length;
  const externalAdded = success.filter((r) => r.externalAdded).length;
  const unchanged = success.reduce((n, r) => n + Number(r.unchanged || 0), 0);
  const cacheKeys = success.map((r) => r.cacheKey).filter(Boolean);
  for (const key of new Set(cacheKeys)) {
    try { run('DELETE FROM app_cache WHERE key = ?', key); } catch { /* noop */ }
  }
  return {
    ok: true,
    processed: valid.length,
    reviews,
    externalAdded,
    unchanged,
    duplicates: duplicates.length,
    duplicateRows: duplicates.slice(0, 20),
    errors: failures.map((r) => ({ index: r.index, title: r.title, error: r.error })),
    entries: listCollection(userId),
  };
}
