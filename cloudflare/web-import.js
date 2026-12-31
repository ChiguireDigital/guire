/**
 * Güire Web — review CSV importer ("Mis juegos → Importar reseñas").
 *
 * Port of apps/api/src/reviewImport.ts to the web Worker: parses a generic CSV (juego/title,
 * estrellas/stars, reseña/review), matches each title against the Steam library (snapshot),
 * existing external entries and the catalog (Steam store + IGDB through Güire Cloud), and publishes
 * the selected reviews through the same cloud endpoints the desktop uses (imported: true allows
 * long CSV reviews). Nothing is fetched from Backloggd or third parties: only the uploaded CSV.
 */
import {
  nowSec, cleanInt, sanitizeAssetUrl, cacheRead, cacheWrite, cloudJson, getLibrary, getAppDetails, resolveArt, readJsonLimited,
} from './web-core.js';
import {
  DataError, listCollectionEntries, getCollectionEntry, upsertCollectionEntry, mapCollectionRow,
} from './web-data.js';

const REVIEW_IMPORT_MAX_CHARS = 50000;

class ImportError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function parseCsvRows(text) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  if (!clean.trim()) return [];
  const firstLine = clean.split(/\r?\n/).find((l) => l.trim().length > 0) || '';
  let inQ = false;
  const counts = { ',': 0, ';': 0, '\t': 0 };
  for (const ch of firstLine) {
    if (ch === '"') inQ = !inQ;
    else if (!inQ && ch in counts) counts[ch]++;
  }
  const delimiter = (Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0]) || ',';
  const rows = [];
  let row = []; let cell = ''; let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"') { if (clean[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === delimiter) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); if (row.some((c) => c.trim() !== '')) rows.push(row); }
  return rows;
}

function normHeader(value) {
  return String(value || '').replace(/^\uFEFF/, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function normalizeTitle(value) {
  return String(value || '').replace(/[™®]/g, ' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}

function looseNormTitle(value) {
  return normalizeTitle(String(value || '').replace(/[Δδ]/g, ' delta '));
}

const EDITION_SUFFIXES = [
  'game of the year edition', 'goty edition', 'digital deluxe edition', 'the definitive experience', 'the fire fades edition',
  'ultimate edition', 'deluxe edition', 'definitive edition', 'complete edition', 'gold edition', 'premium edition',
  'standard edition', 'royal edition', 'special edition', 'collector s edition', 'collectors edition', 'legendary edition',
  'enhanced edition', 'director s cut', 'directors cut', 'master collection version', 'hd edition', 'hd remaster', 'intergrade',
  'remastered',
  'edicion definitiva', 'edicion ultima', 'edicion completa', 'edicion dorada', 'edicion coleccionista', 'edicion especial',
  'edicion legendaria', 'edicion mejorada', 'edicion digital deluxe', 'edicion deluxe', 'edicion estandar',
  'edicion juego del ano', 'version definitiva',
  'edition definitive', 'edition ultime', 'edition complete', 'edition or', 'edition collector', 'edition deluxe',
  'edition digitale deluxe', 'edition speciale', 'edition legendaire', 'edition amelioree',
  'edicao definitiva', 'edicao completa', 'edicao dourada', 'edicao de colecionador', 'edicao deluxe', 'edicao especial',
  'edicao lendaria', 'edicao aprimorada',
  'digitale deluxe edition', 'erweiterte edition', 'sammleredition', 'sonderausgabe',
].sort((a, b) => b.length - a.length);

function editionBaseKey(value) {
  let n = looseNormTitle(value);
  let changed = true;
  while (changed) {
    changed = false;
    for (const suffix of EDITION_SUFFIXES) {
      if (n.length > suffix.length && n.endsWith(' ' + suffix)) { n = n.slice(0, -(suffix.length + 1)).trim(); changed = true; break; }
    }
  }
  return n;
}

function parseStars(raw) {
  const s = String(raw ?? '').trim().replace(',', '.');
  if (!s) return { stars: null, rating: null, invalid: false };
  if (!/^\d+(?:\.\d+)?$/.test(s)) return { stars: null, rating: null, invalid: true };
  const n = Number(s);
  if (!Number.isFinite(n)) return { stars: null, rating: null, invalid: true };
  if (n === 0) return { stars: null, rating: null, invalid: false };
  if (n < 0.5 || n > 5) return { stars: null, rating: null, invalid: true };
  const stars = Math.round(n * 10) / 10;
  return { stars, rating: Math.round(stars * 20) / 10, invalid: false };
}

const TITLE_HEADERS = ['juego', 'titulo', 'nombre', 'title', 'name', 'game', 'gametitle'];
const STARS_HEADERS = ['estrellas', 'stars', 'puntuacion', 'nota', 'rating', 'score', 'calificacion'];
const REVIEW_HEADERS = ['resena', 'review', 'reviews', 'opinion', 'texto', 'text'];

function parseReviewCsv(content) {
  const table = parseCsvRows(content);
  if (table.length < 2) throw new ImportError('The CSV has no data rows.');
  const headerIdx = table.findIndex((r) => r.some((c) => TITLE_HEADERS.includes(normHeader(c))));
  if (headerIdx < 0) throw new ImportError('No title column found. Expected a header like juego, title or name.');
  const header = table[headerIdx].map(normHeader);
  const titleCol = header.findIndex((h) => TITLE_HEADERS.includes(h));
  const starsCol = header.findIndex((h) => STARS_HEADERS.includes(h));
  const reviewCol = header.findIndex((h) => REVIEW_HEADERS.includes(h));
  if (titleCol < 0) throw new ImportError('No title column found. Expected a header like juego, title or name.');
  if (starsCol < 0 && reviewCol < 0) throw new ImportError('No stars or review column found. Expected headers like estrellas and reseña.');
  const rows = [];
  let skipped = 0;
  let index = 0;
  for (let r = headerIdx + 1; r < table.length; r++) {
    const raw = table[r];
    const title = String(raw[titleCol] ?? '').replace(/\u0000/g, '').trim().slice(0, 200);
    if (!title) { skipped++; continue; }
    const parsedStars = parseStars(starsCol >= 0 ? raw[starsCol] : '');
    const review = reviewCol >= 0 ? String(raw[reviewCol] ?? '').replace(/\u0000/g, '').trim().slice(0, REVIEW_IMPORT_MAX_CHARS) : '';
    rows.push({ index: index++, title, stars: parsedStars.stars, rating: parsedStars.rating, review, ...(parsedStars.invalid ? { invalidRating: true } : {}) });
  }
  return { rows, skipped, hasStarsColumn: starsCol >= 0, hasReviewColumn: reviewCol >= 0 };
}

function optionKey(kind, source, sourceId) { return `${kind}:${source}:${sourceId}`; }

function targetFromEntry(e) {
  const kind = e.external ? 'existing' : 'owned';
  return {
    key: optionKey(kind, e.source, e.sourceId), kind, source: e.source, sourceId: String(e.sourceId), name: e.name,
    steamAppid: e.steamAppid ?? null, igdbId: e.igdbId ?? null,
    coverImage: e.coverImage ?? null, headerImage: e.headerImage ?? null, iconUrl: e.iconUrl ?? null,
    releaseYear: e.releaseYear ?? null, genres: e.genres || [], platforms: e.platforms || [],
    summary: e.summary || '', sourceUrl: e.sourceUrl ?? null,
  };
}

function targetFromLibraryRow(row) {
  const appid = Number(row.appid || row.id);
  const yearMatch = String(row.releaseDate || row.release_date || '').match(/\b(19|20)\d{2}\b/);
  return {
    key: optionKey('owned', 'steam', String(appid)), kind: 'owned', source: 'steam', sourceId: String(appid),
    name: String(row.name || `App ${appid}`), steamAppid: appid, igdbId: null,
    coverImage: row.coverImage || row.cover_image || null, headerImage: row.headerImage || row.header_image || null,
    iconUrl: row.iconUrl || row.icon_url || null, releaseYear: yearMatch ? Number(yearMatch[0]) : null,
    genres: (row.genres || []).slice(0, 12), platforms: [], summary: '', sourceUrl: null,
  };
}

function targetFromRawCatalog(raw) {
  return {
    key: '', kind: 'external', source: raw.source, sourceId: String(raw.sourceId), name: raw.name,
    steamAppid: raw.steamAppid ?? (raw.source === 'steam' ? Number(raw.sourceId) : null),
    igdbId: raw.igdbId ?? (raw.source === 'igdb' ? Number(raw.sourceId) : null),
    coverImage: raw.coverImage || null, headerImage: raw.headerImage || null, iconUrl: raw.iconUrl || null,
    releaseYear: raw.releaseYear ?? null, genres: raw.genres || [], platforms: raw.platforms || [],
    summary: raw.summary || '', sourceUrl: raw.sourceUrl || null,
  };
}

function catalogTitleScore(queryTitle, candidateName) {
  const qNorm = looseNormTitle(queryTitle); const qBase = editionBaseKey(queryTitle);
  const rNorm = looseNormTitle(candidateName); const rBase = editionBaseKey(candidateName);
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

function mapRawCatalog(g) {
  if (!g || (g.source !== 'igdb' && g.source !== 'steam') || !g.sourceId) return null;
  const name = String(g.name || '').trim();
  if (!name) return null;
  return {
    source: g.source, sourceId: String(g.sourceId),
    steamAppid: g.steamAppid != null && Number(g.steamAppid) > 0 ? Number(g.steamAppid) : (g.source === 'steam' ? Number(g.sourceId) : null),
    igdbId: g.igdbId != null && Number(g.igdbId) > 0 ? Number(g.igdbId) : (g.source === 'igdb' ? Number(g.sourceId) : null),
    name,
    coverImage: sanitizeAssetUrl(g.coverImage) || null, headerImage: sanitizeAssetUrl(g.headerImage) || null, iconUrl: sanitizeAssetUrl(g.iconUrl) || null,
    releaseYear: g.releaseYear != null && Number.isFinite(Number(g.releaseYear)) ? Number(g.releaseYear) : null,
    genres: Array.isArray(g.genres) ? g.genres.map(String).slice(0, 12) : [],
    platforms: Array.isArray(g.platforms) ? g.platforms.map(String).slice(0, 12) : [],
    summary: String(g.summary || '').slice(0, 1500), sourceUrl: g.sourceUrl || null,
  };
}

const COUNTRY = 'PE';
const revSearchKey = (title, lang) => `revsearch:v1:${lang}:${COUNTRY}:${looseNormTitle(title).slice(0, 120)}`;
const queryKeyForTitle = (title) => looseNormTitle(title).slice(0, 120);

/** Catalog search (Steam store + IGDB) cached in web_cache without poisoning from incomplete IGDB answers. */
async function catalogSearchCachedRaw(env, request, query, lang) {
  const key = revSearchKey(query, lang);
  const cached = await cacheRead(env, key);
  if (Array.isArray(cached)) return { results: cached, incomplete: false, cached: true };
  let search = null;
  try { search = await catalogSearchWeb(env, request, query, lang); } catch { search = null; }
  if (!search) return { results: [], incomplete: true, cached: false };
  const results = (Array.isArray(search.games) ? search.games : []).map(mapRawCatalog).filter(Boolean);
  const igdb = search.sources?.igdb;
  const igdbIncomplete = !!(igdb && igdb.ok === false && igdb.configured !== false);
  if (!igdbIncomplete) await cacheWrite(env, key, results, 6 * 3600);
  return { results, incomplete: igdbIncomplete, cached: false };
}

// catalogSearch lives in web-data; imported lazily to keep this module's imports simple.
let _catalogSearch = null;
async function catalogSearchWeb(env, request, query, lang) {
  if (!_catalogSearch) {
    const mod = await import('./web-data.js');
    _catalogSearch = mod.catalogSearch;
  }
  return _catalogSearch(env, request, query, lang);
}

function strictCatalogMatches(scoreTitle, results) {
  const scored = [];
  for (const raw of results || []) { const score = catalogTitleScore(scoreTitle, raw.name); if (score >= 60) scored.push({ raw, score }); }
  scored.sort((a, b) => b.score - a.score || a.raw.name.localeCompare(b.raw.name));
  return scored;
}

function prefixCatalogMatches(scoreTitle, results) {
  const qNorm = looseNormTitle(scoreTitle);
  const words = qNorm.split(' ').filter(Boolean).length;
  if (!qNorm || words < 2) return [];
  const out = [];
  for (const raw of results || []) {
    const rNorm = looseNormTitle(raw.name);
    if (!rNorm.startsWith(qNorm + ' ')) continue;
    const rest = rNorm.slice(qNorm.length + 1).trim();
    if (words < 3 && !/^\d/.test(rest)) continue;
    out.push({ raw, score: 55 });
  }
  out.sort((a, b) => a.raw.name.length - b.raw.name.length || a.raw.name.localeCompare(b.raw.name));
  return out;
}

function resolveCatalogMatches(title, primaryResults, fallbackResults) {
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

async function resolveCatalogFromCache(env, title, lang) {
  const primaryCached = await cacheRead(env, revSearchKey(title, lang));
  if (!Array.isArray(primaryCached)) return { ready: false, scored: [] };
  const direct = strictCatalogMatches(title, primaryCached);
  if (direct.length) return { ready: true, scored: direct };
  const fallbackQuery = editionBaseKey(title);
  const normTitle = looseNormTitle(title);
  if (fallbackQuery && fallbackQuery !== normTitle) {
    const fbCached = await cacheRead(env, revSearchKey(fallbackQuery, lang));
    if (!Array.isArray(fbCached)) return { ready: false, scored: [] };
    return { ready: true, scored: resolveCatalogMatches(title, primaryCached, fbCached) };
  }
  return { ready: true, scored: prefixCatalogMatches(title, primaryCached) };
}

async function buildMatchContext(env, steamid, lib) {
  const libraryRows = (lib?.games || []).map((g) => ({
    appid: g.appid, name: g.name, coverImage: g.coverImage, headerImage: g.headerImage, iconUrl: g.iconUrl,
    genres: g.genres || [], releaseDate: g.releaseDate || null,
  }));
  const librarySpecs = libraryRows.map((row) => ({ row, norm: looseNormTitle(row.name), base: editionBaseKey(row.name) }));
  const libraryById = new Map();
  for (const row of libraryRows) libraryById.set(Number(row.appid), row);
  const externalEntries = (await listCollectionEntries(env, steamid).catch(() => [])).filter((e) => e.external);
  const existingByKey = new Map();
  for (const e of externalEntries) existingByKey.set(`${e.source}:${e.sourceId}:1`, e);
  return { librarySpecs, libraryById, externalEntries, existingByKey };
}

function makeOptions() {
  const options = []; const seen = new Set();
  const add = (opt) => {
    if (!opt) return false;
    const key = optionKey(opt.kind, opt.source, opt.sourceId);
    if (seen.has(key)) return false;
    seen.add(key);
    options.push({ ...opt, key });
    return true;
  };
  return { options, add };
}

function appendLocalOptions(ctx, title, add) {
  const qNorm = looseNormTitle(title);
  const qBase = editionBaseKey(title);
  const exactLibrary = ctx.librarySpecs.filter((s) => s.norm === qNorm);
  const editionLibrary = exactLibrary.length ? [] : ctx.librarySpecs.filter((s) => qBase && (s.base === qBase || s.base === qNorm || s.norm === qBase));
  for (const m of exactLibrary) add(targetFromLibraryRow(m.row));
  for (const m of editionLibrary) add(targetFromLibraryRow(m.row));
  for (const e of ctx.externalEntries) {
    const rn = looseNormTitle(e.name); const rb = editionBaseKey(e.name);
    if (rn === qNorm || (qBase && (rb === qBase || rb === qNorm || rn === qBase))) add(targetFromEntry(e));
  }
  return { exactLibrary };
}

function targetFromSteamCopy(appid, fallbackRaw) {
  const sourceRaw = {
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

function importOptionRank(title, opt) {
  if (opt.kind === 'owned' || opt.kind === 'existing') return 0;
  if (opt.kind === 'external' && opt.source === 'steam' && catalogTitleScore(title, opt.name) >= 60) return 1;
  if (opt.kind === 'external' && opt.source === 'igdb') return 2;
  return 3;
}
function prioritizeOptions(title, options) {
  return options.map((opt, idx) => ({ opt, idx }))
    .sort((a, b) => (importOptionRank(title, a.opt) - importOptionRank(title, b.opt)) || (a.idx - b.idx))
    .map((x) => x.opt);
}

function appendCatalogOptions(ctx, scored, add) {
  let addedCatalog = 0;
  for (const { raw } of scored) {
    if (addedCatalog >= 4) break;
    const appid = raw.steamAppid || (raw.source === 'steam' ? Number(raw.sourceId) : 0);
    const owned = !!(appid && ctx.libraryById.has(appid));
    if (owned) add(targetFromLibraryRow(ctx.libraryById.get(appid)));
    const addSteamCopy = () => {
      if (!appid || owned || raw.source !== 'igdb') return;
      const existingSteam = ctx.existingByKey.get(`steam:${appid}:1`);
      if (existingSteam) add(targetFromEntry(existingSteam)); else add(targetFromSteamCopy(appid, raw));
    };
    const exKey = `${raw.source}:${raw.sourceId}:1`;
    const ex = ctx.existingByKey.get(exKey);
    if (ex) { add(targetFromEntry(ex)); addSteamCopy(); continue; }
    const opt = targetFromRawCatalog(raw);
    if (add(opt)) addedCatalog++;
    addSteamCopy();
  }
  return addedCatalog;
}

function matchSummaryFor(options, pending = false) {
  const defaultKey = options.length ? options[0].key : null;
  const ownedCount = options.filter((o) => o.kind === 'owned').length;
  const externalCount = options.filter((o) => o.kind !== 'owned').length;
  let matchKind = 'none';
  if (options.length > 1) matchKind = 'ambiguous';
  else if (options.length === 1) matchKind = options[0].kind === 'owned' ? 'owned' : (options[0].kind === 'existing' ? 'existing' : 'external');
  return { defaultKey, matchKind, ownedCount, externalCount, ambiguous: options.length > 1, pending };
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const i = cursor++;
      out[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return out;
}

async function previewReviewImport(env, request, steamid, payload, lang) {
  const content = String(payload?.content || '');
  if (!content.trim()) throw new ImportError('The file is empty.');
  if (content.length > 1_500_000) throw new ImportError('The file is too large (maximum ~1.5 MB).');
  const parsed = parseReviewCsv(content);
  if (parsed.rows.length > 2000) throw new ImportError('The CSV has too many rows (maximum 2000).');
  const lib = await getLibrary(env, steamid).catch(() => null);
  const ctx = await buildMatchContext(env, steamid, lib);
  const pendingMap = new Map();
  let cachedSearches = 0;
  const rows = [];
  for (const row of parsed.rows) {
    const { options, add } = makeOptions();
    const { exactLibrary } = appendLocalOptions(ctx, row.title, add);
    const needsCatalog = exactLibrary.length === 0 && !row.invalidRating;
    let pending = false; let queryKey = null;
    if (needsCatalog) {
      const cached = await resolveCatalogFromCache(env, row.title, lang);
      if (cached.ready) { appendCatalogOptions(ctx, cached.scored, add); cachedSearches++; }
      else { pending = true; queryKey = queryKeyForTitle(row.title); if (queryKey && !pendingMap.has(queryKey)) pendingMap.set(queryKey, row.title); }
    }
    const ordered = prioritizeOptions(row.title, options);
    const summary = matchSummaryFor(ordered, pending);
    rows.push({
      index: row.index, title: row.title, stars: row.stars, rating: row.rating, review: row.review,
      reviewLength: row.review.length, invalidRating: !!row.invalidRating,
      options: ordered, ...summary, queryKey,
    });
  }
  const summary = {
    total: rows.length + parsed.skipped, rows: rows.length,
    withRating: rows.filter((r) => r.rating != null).length,
    withReview: rows.filter((r) => r.review.length > 0).length,
    withoutData: rows.filter((r) => r.rating == null && r.review.length === 0).length,
    owned: rows.filter((r) => r.matchKind === 'owned').length,
    ambiguous: rows.filter((r) => r.ambiguous).length,
    external: rows.filter((r) => r.matchKind === 'external' || r.matchKind === 'existing').length,
    unmatched: rows.filter((r) => !r.pending && r.options.length === 0).length,
    skipped: parsed.skipped, catalogSearches: cachedSearches, catalogPending: pendingMap.size,
  };
  const pendingTitles = Array.from(pendingMap.entries()).map(([key, title]) => ({ key, title }));
  return { ok: true, kind: 'review-csv', rows, summary, pendingTitles };
}

async function searchReviewImportCatalog(env, request, steamid, payload, lang) {
  const rawTitles = Array.isArray(payload?.titles) ? payload.titles : [];
  if (!rawTitles.length) throw new ImportError('No titles to search.');
  if (rawTitles.length > 24) throw new ImportError('Too many titles in one search batch (maximum 24).');
  const items = []; const seenKeys = new Set();
  for (const raw of rawTitles) {
    const title = String(typeof raw === 'string' ? raw : (raw?.title || '')).trim().slice(0, 200);
    if (!title) continue;
    const key = queryKeyForTitle(title);
    if (!key || seenKeys.has(key)) continue;
    seenKeys.add(key);
    items.push({ key, title });
  }
  if (!items.length) return { ok: true, results: {}, searched: 0 };
  const lib = await getLibrary(env, steamid).catch(() => null);
  const ctx = await buildMatchContext(env, steamid, lib);
  const searched = await mapLimit(items, 4, async (it) => {
    const primary = await catalogSearchCachedRaw(env, request, it.title, lang);
    let fallbackResults = [];
    let incomplete = primary.incomplete;
    const fallbackQuery = editionBaseKey(it.title);
    const normTitle = looseNormTitle(it.title);
    if (!strictCatalogMatches(it.title, primary.results).length && fallbackQuery && fallbackQuery !== normTitle) {
      const fb = await catalogSearchCachedRaw(env, request, fallbackQuery, lang);
      incomplete = incomplete || fb.incomplete;
      fallbackResults = fb.results;
    }
    const scored = resolveCatalogMatches(it.title, primary.results, fallbackResults);
    const { options, add } = makeOptions();
    appendCatalogOptions(ctx, scored, add);
    return { key: it.key, targets: prioritizeOptions(it.title, options), incomplete };
  });
  const results = {};
  for (const r of searched) if (r) results[r.key] = { targets: r.targets, incomplete: !!r.incomplete };
  return { ok: true, results, searched: items.length };
}

function cleanTarget(raw) {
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
    coverImage: sanitizeAssetUrl(raw.coverImage) || null, headerImage: sanitizeAssetUrl(raw.headerImage) || null, iconUrl: sanitizeAssetUrl(raw.iconUrl) || null,
    releaseYear: raw.releaseYear != null && Number.isFinite(Number(raw.releaseYear)) ? Number(raw.releaseYear) : null,
    genres: Array.isArray(raw.genres) ? raw.genres.map(String).slice(0, 12) : [],
    platforms: Array.isArray(raw.platforms) ? raw.platforms.map(String).slice(0, 12) : [],
    summary: String(raw.summary || '').slice(0, 2000), sourceUrl: raw.sourceUrl || null,
  };
}

/** Best-effort metadata enrichment for a new external entry (Steam store / IGDB via cloud). */
async function enrichExternalMeta(env, request, target, fallback) {
  let meta = { ...fallback };
  try {
    if (target.source === 'steam') {
      const appid = cleanInt(target.sourceId, 1, 899999999);
      if (appid) {
        const [details, artMap] = await Promise.all([getAppDetails(env, appid).catch(() => null), resolveArt(env, [appid]).catch(() => new Map())]);
        const art = artMap.get(appid);
        meta = {
          ...meta,
          name: details?.name || (art?.name && !art.fallback ? art.name : meta.name),
          coverImage: art?.cover || meta.coverImage, headerImage: art?.header || meta.headerImage,
          genres: (details?.genres && details.genres.length) ? details.genres : meta.genres,
          platforms: ['PC'], summary: details?.shortDescription || art?.summary || meta.summary,
          steamAppid: appid, sourceUrl: `https://store.steampowered.com/app/${appid}/`,
        };
      }
    } else {
      const r = await cloudJson(env, request, '/igdb/search', { method: 'POST', body: { id: Number(target.sourceId) } }).catch(() => null);
      const ig = r?.ok && Array.isArray(r.data?.games) ? r.data.games[0] : null;
      if (ig) {
        meta = {
          ...meta, name: ig.name || meta.name, coverImage: sanitizeAssetUrl(ig.coverImage) || meta.coverImage,
          headerImage: sanitizeAssetUrl(ig.headerImage) || meta.headerImage,
          releaseYear: ig.releaseYear ?? meta.releaseYear,
          genres: ig.genres?.length ? ig.genres : meta.genres, platforms: ig.platforms?.length ? ig.platforms : meta.platforms,
          summary: ig.summary || meta.summary, sourceUrl: ig.sourceUrl ?? meta.sourceUrl,
          steamAppid: ig.steamAppid ?? meta.steamAppid, igdbId: ig.igdbId ?? meta.igdbId,
        };
      }
    }
  } catch { /* keep preview metadata */ }
  return meta;
}

async function applyReviewImport(env, request, steamid, payload, lang) {
  const rowsIn = Array.isArray(payload?.rows) ? payload.rows : [];
  if (!rowsIn.length) throw new ImportError('No rows selected.');
  if (rowsIn.length > 2000) throw new ImportError('Too many rows.');
  const seenTargets = new Set();
  const uniqueRows = [];
  const duplicates = [];
  for (const row of rowsIn) {
    const target = cleanTarget(row?.target);
    if (target) {
      if (seenTargets.has(target.key)) {
        duplicates.push({ index: Number.isFinite(Number(row?.index)) ? Number(row.index) : 0, title: String(row?.title || '').trim().slice(0, 200) || '—' });
        continue;
      }
      seenTargets.add(target.key);
    }
    uniqueRows.push(row);
  }
  const hasAnyReview = uniqueRows.some((r) => Number.isFinite(Number(r?.rating)) && Number(r.rating) >= 1 && Number(r.rating) <= 10);
  if (hasAnyReview && !(request.headers.get('cookie') || '').includes('guire_web_session=')) {
    throw new ImportError('Inicia sesión con Steam para publicar reseñas.', 409);
  }
  const lib = await getLibrary(env, steamid).catch(() => null);
  const ownedAppids = new Set((lib?.games || []).map((g) => Number(g.appid)));

  const results = await mapLimit(uniqueRows, 4, async (row) => {
    const title = String(row?.title || '').trim().slice(0, 200) || '—';
    const index = Number.isFinite(Number(row?.index)) ? Number(row.index) : 0;
    try {
      const target = cleanTarget(row?.target);
      if (!target) return { ok: false, index, title, error: 'invalid_target' };
      const rawRating = row?.rating;
      let rating = rawRating === null || rawRating === undefined || rawRating === '' ? null : Number(rawRating);
      if (rating != null && (!Number.isFinite(rating) || rating < 1 || rating > 10)) rating = null;
      if (rating != null) rating = Math.round(rating * 10) / 10;
      const text = String(row?.review || '').replace(/\u0000/g, '').trim().slice(0, REVIEW_IMPORT_MAX_CHARS);
      if (text && rating == null) return { ok: false, index, title, error: 'review_without_rating' };
      if (row?.invalidRating) return { ok: false, index, title, error: 'invalid_rating' };

      let appid = null; let gameKey = null; let entry = null; let externalAdded = false;
      if (target.kind === 'owned') {
        if (target.source !== 'steam') return { ok: false, index, title, error: 'invalid_target' };
        const id = Number(target.sourceId);
        if (!Number.isInteger(id) || !ownedAppids.has(id)) return { ok: false, index, title, error: 'not_owned' };
        appid = id;
      } else {
        entry = await getCollectionEntry(env, steamid, target.source, target.sourceId, true);
        if (!entry) {
          const baseMeta = {
            name: target.name || title, coverImage: target.coverImage, headerImage: target.headerImage, iconUrl: target.iconUrl,
            releaseYear: target.releaseYear, genres: target.genres, platforms: target.platforms, summary: target.summary,
            sourceUrl: target.sourceUrl, steamAppid: target.steamAppid, igdbId: target.igdbId,
          };
          const meta = await enrichExternalMeta(env, request, target, baseMeta);
          try {
            const out = await upsertCollectionEntry(env, steamid, lib, { ...meta, source: target.source, sourceId: target.sourceId, external: true });
            entry = out.entry; externalAdded = true;
          } catch (e) {
            if (e instanceof DataError && e.status === 400) return { ok: false, index, title, error: 'external_entry_failed' };
            if (e?.status !== 404) throw e;
          }
        }
        if (!entry) return { ok: false, index, title, error: 'external_entry_failed' };
        const entryAppid = entry.steamAppid || (entry.source === 'steam' ? Number(entry.sourceId) : null);
        if (entryAppid && Number.isInteger(Number(entryAppid)) && Number(entryAppid) > 0) appid = Number(entryAppid);
        else gameKey = entry.source === 'igdb' ? `igdb:${entry.sourceId}` : `steam:${entry.sourceId}`;
      }

      if (rating == null) {
        return { ok: true, index, title, rating: null, reviewSaved: false, externalAdded, unchanged: !externalAdded ? 1 : 0 };
      }

      let body;
      if (appid) body = { appid, rating, text, imported: true };
      else {
        body = {
          gameKey, rating, text, imported: true,
          gameName: entry?.name || target.name || title,
          gameCover: entry?.coverImage || target.coverImage || null,
          gameHeader: entry?.headerImage || target.headerImage || null,
          platform: String(entry?.platform || '').replace(/\s+/g, ' ').trim().slice(0, 60) || null,
        };
      }
      const r = await cloudJson(env, request, '/social/reviews', { method: 'POST', body });
      if (!r.ok) {
        const code = r.status === 401 ? 'cloud_unlinked' : (r.data?.error || `cloud_error_${r.status || 0}`);
        return { ok: false, index, title, error: code, externalAdded };
      }
      return { ok: true, index, title, rating, reviewSaved: true, externalAdded, unchanged: 0 };
    } catch (e) {
      return { ok: false, index, title, error: String(e?.message || e || 'error') };
    }
  });

  const valid = results.filter(Boolean);
  const failures = valid.filter((r) => !r.ok);
  const success = valid.filter((r) => r.ok);
  const reviews = success.filter((r) => r.reviewSaved).length;
  const externalAdded = success.filter((r) => r.externalAdded).length;
  const unchanged = success.reduce((n, r) => n + Number(r.unchanged || 0), 0);
  const entries = await listCollectionEntries(env, steamid).catch(() => []);
  return {
    ok: true, processed: valid.length, reviews, externalAdded, unchanged,
    duplicates: duplicates.length, duplicateRows: duplicates.slice(0, 20),
    errors: failures.map((r) => ({ index: r.index, title: r.title, error: r.error })),
    entries,
  };
}

export async function handleReviewImport(env, request, steamid, url, path, lang) {
  if (request.method !== 'POST') return null;
  try {
    const parsed = await readJsonLimited(request, 2100000);
    if (parsed.error) return { __error: 'Invalid or too large request body', __status: parsed.error.status || 400 };
    const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : {};
    const useLang = ['es', 'en', 'pt', 'fr', 'de'].includes(String(body?.lang || '')) ? String(body.lang) : (lang || 'es');
    if (path === '/api/review-import/preview') return await previewReviewImport(env, request, steamid, body, useLang);
    if (path === '/api/review-import/search') return await searchReviewImportCatalog(env, request, steamid, body, useLang);
    if (path === '/api/review-import/apply') return await applyReviewImport(env, request, steamid, body, useLang);
    return null;
  } catch (e) {
    if (e instanceof ImportError) return { __error: e.message, __status: e.status || 400 };
    throw e;
  }
}

export { mapCollectionRow };
