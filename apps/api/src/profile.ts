import { all, get, run, cacheGet, cacheSet, nowSec } from './db.ts';
import {
  getCloudProfile, getCloudReviewsFeed, getCloudReviewKeys, saveCloudProfileCover, saveCloudProfileAbout,
  hasCloudSync,
} from './cloud.ts';
import { getStoreItems, storeAssetUrl, getOwnedGames, sleep } from './steam.ts';
import { applyCloudFavorites, loadLocalFavorites } from './favorites.ts';

export class ProfileError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

// ---------- Social read cache: serve instantly, revalidate in the background ----------
// Feeds, own profile pages and own review keys come from the Worker (~350-500 ms per call).
// They are cached in SQLite (app_cache) so revisits and app restarts paint instantly; when a
// cached page is older than SOCIAL_CACHE_TTL_MS one coalesced refresh updates it silently.
const SOCIAL_CACHE_TTL_MS = 15000;
const SOCIAL_CACHE_MAX_AGE_SEC = 7 * 86400;
const socialEpoch = new Map<number, number>();
const profileInflight = new Map<string, Promise<void>>();
const reviewKeysInflight = new Map<string, Promise<void>>();

type CachedEnvelope<T> = { at: number; data: T };

function readCached<T>(key: string): CachedEnvelope<T> | null {
  try {
    const hit = cacheGet(key, SOCIAL_CACHE_MAX_AGE_SEC) as CachedEnvelope<T> | null;
    return hit && hit.data !== undefined ? hit : null;
  } catch { return null; }
}

function writeCached<T>(key: string, data: T): void {
  try { cacheSet(key, { at: Date.now(), data }); } catch { /* cache is best-effort */ }
}

/** Drops cached feeds, own-profile pages and review-key summaries after mutations on this device. */
export function invalidateSocialCaches(userId: number, what: { feed?: boolean; profile?: boolean; keys?: boolean } = {}): void {
  const feed = what.feed !== false;
  const profile = what.profile !== false;
  const keys = what.keys !== false;
  socialEpoch.set(userId, (socialEpoch.get(userId) || 0) + 1);
  // Prefixes end with ':' so user 1 never matches user 10's keys; revkeys is a single exact key.
  const patterns: { prefix: string; exact?: boolean }[] = [];
  if (feed) patterns.push({ prefix: `feedcache:v2:${userId}:` });
  if (profile) patterns.push({ prefix: `profilecache:v3:${userId}:` });
  if (keys) patterns.push({ prefix: `revkeys:v1:${userId}`, exact: true });
  for (const { prefix, exact } of patterns) {
    try {
      if (exact) run('DELETE FROM app_cache WHERE key = ?', prefix);
      else run('DELETE FROM app_cache WHERE key LIKE ?', `${prefix}%`);
    } catch { /* noop */ }
    for (const map of [profileInflight, reviewKeysInflight]) {
      for (const k of [...map.keys()]) {
        if (exact ? k === prefix : k.startsWith(prefix)) map.delete(k);
      }
    }
  }
}

/** Drops every in-memory social cache entry tied to a user or friend after an account is deleted. */
export function forgetSocialUser(userId: number, steamid?: string): void {
  invalidateSocialCaches(userId);
  if (steamid) profileBgInflight.delete(String(steamid));
}

function refreshInBackground<T>(key: string, inflight: Map<string, Promise<void>>, userId: number, fetchFn: () => Promise<T>): void {
  if (inflight.has(key)) return;
  const epoch = socialEpoch.get(userId) || 0;
  const task = (async () => {
    try {
      const data = await fetchFn();
      if ((socialEpoch.get(userId) || 0) === epoch) writeCached(key, data);
    } catch { /* keep serving the cached copy */ }
    finally { inflight.delete(key); }
  })();
  inflight.set(key, task);
}

const steamHeaderUrl = (appid: number) => `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/header.jpg`;
const steamCoverUrl = (appid: number) => `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_600x900.jpg`;

function validSteamId(value: any): boolean {
  return /^\d{17}$/.test(String(value || ''));
}

function clampNum(v: any, min: number, max: number, fallback: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function yearsSince(ts: any): number | null {
  const n = Number(ts || 0);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.floor((Date.now() / 1000 - n) / (365.25 * 86400) * 10) / 10;
}

export function sanitizeSteamAssetUrl(value: any): string | null {
  const s = String(value || '').trim();
  if (!s || s.length > 500 || !/^https:\/\/[^\s"'<>]+$/i.test(s)) return null;
  try {
    const host = new URL(s).hostname.toLowerCase();
    const ok = host.endsWith('.steamstatic.com') || host.endsWith('.steampowered.com') || host.endsWith('.akamaihd.net');
    return ok ? s : null;
  } catch {
    return null;
  }
}

export type ProfileAboutLink = { label: string; url: string };
export type ProfileAbout = { bio: string; links: ProfileAboutLink[] };

function cleanProfileBio(v: any): string {
  return String(v ?? '').replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, 300);
}
function normalizeProfileLinkUrl(raw: any): string | null {
  let s = String(raw ?? '').trim();
  if (!s || s.length > 300) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = `https://${s}`;
  if (!/^https?:\/\//i.test(s)) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (u.username || u.password) return null;
    if (!u.hostname || (!u.hostname.includes('.') && u.hostname !== 'localhost')) return null;
    const href = u.toString();
    return href.length <= 300 ? href : null;
  } catch { return null; }
}
function normalizeProfileAboutInput(raw: any): { about?: ProfileAbout; error?: string } {
  const bio = cleanProfileBio(raw?.bio);
  const list = raw?.links === undefined ? [] : raw.links;
  if (!Array.isArray(list)) return { error: 'Enlaces no válidos.' };
  if (list.length > 6) return { error: 'Puedes añadir hasta 6 redes.' };
  const links: ProfileAboutLink[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (!item || typeof item !== 'object') return { error: 'Enlace no válido.' };
    const rawLabel = String(item.label ?? '').trim();
    const rawUrl = String(item.url ?? '').trim();
    if (!rawLabel && !rawUrl) continue;
    const label = String(item.label ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 24);
    const url = normalizeProfileLinkUrl(item.url);
    if (!label || !url) return { error: 'Cada red necesita un nombre y una URL válida (http/https).' };
    const key = `${label.toLowerCase()}|${url}`;
    if (seen.has(key)) continue;
    seen.add(key);
    links.push({ label, url });
  }
  return { about: { bio, links } };
}
function normalizeProfileAbout(raw: any): ProfileAbout {
  const norm = normalizeProfileAboutInput(raw && typeof raw === 'object' ? raw : {});
  return norm.about || { bio: '', links: [] };
}

export type SteamProfileBackground = { url: string | null; video: string | null };

function extractStaticSteamBackground(source: string, clean: (raw: any) => string | null): string | null {
  const inlineUrls: string[] = [];
  for (const m of source.matchAll(/background-image\s*:\s*url\(\s*(['"]?)([^)'"]+)\1\s*\)/gi)) inlineUrls.push(m[2]);
  for (const raw of inlineUrls) {
    const u = clean(raw);
    if (u && /community_assets|\/images\/items\/|steamuserimages/i.test(u)) return u;
  }
  for (const raw of inlineUrls) {
    const u = clean(raw);
    if (u) return u;
  }
  const bgStyle = source.match(/<div[^>]*class="[^"]*\bhas_profile_background\b[^"]*"[^>]*style="([^"]+)"/i);
  if (bgStyle) {
    const m = bgStyle[1].match(/background-image\s*:\s*url\(\s*(['"]?)([^)'"]+)\1\s*\)/i);
    if (m) {
      const u = clean(m[2]);
      if (u) return u;
    }
  }
  return null;
}

/**
 * Extracts the public Steam profile background: static image URL + optional animated background
 * video (WebM/MP4 from the profile_animated_background <video>). The poster image stays as the
 * immediate/fallback image.
 */
export function extractSteamProfileBackgroundInfo(html: string): SteamProfileBackground {
  const source = String(html || '');
  const clean = (raw: any): string | null => {
    const s = String(raw || '').replace(/&amp;/g, '&').replace(/\\\//g, '/').trim().replace(/^['"]|['"]$/g, '');
    return sanitizeSteamAssetUrl(s);
  };
  const pickVideo = (urls: string[]): string | null => {
    const valid = urls.map((u) => clean(u)).filter((u): u is string => !!u);
    return valid.find((u) => /\.webm(\?|#|$)/i.test(u)) || valid.find((u) => /\.mp4(\?|#|$)/i.test(u)) || valid[0] || null;
  };
  const animIdx = source.search(/<div[^>]*class="[^"]*\bprofile_animated_background\b[^"]*"[^>]*>/i);
  if (animIdx >= 0) {
    const block = source.slice(animIdx, animIdx + 6000);
    const videoMatch = block.match(/<video\b[^>]*>[\s\S]*?<\/video>/i);
    if (videoMatch) {
      const tag = videoMatch[0];
      const posterMatch = tag.match(/\bposter="([^"]+)"/i);
      const poster = posterMatch ? clean(posterMatch[1]) : null;
      const sources: string[] = [];
      for (const m of tag.matchAll(/<source\b[^>]*\bsrc="([^"]+)"/gi)) sources.push(m[1]);
      const direct = tag.match(/<video\b[^>]*\bsrc="([^"]+)"/i);
      if (direct) sources.push(direct[1]);
      const video = pickVideo(sources);
      if (poster || video) {
        return { url: poster || extractStaticSteamBackground(source, clean), video };
      }
    }
  }
  return { url: extractStaticSteamBackground(source, clean), video: null };
}

/** Backwards-compatible helper: returns only the image URL (poster for animated backgrounds). */
export function extractSteamProfileBackground(html: string): string | null {
  return extractSteamProfileBackgroundInfo(html).url;
}

/**
 * Public Steam profile background (image + optional animated video) with local cache. v3 stores the
 * video URL too; a short cache (15 min by default) is used and profile page loads pass force=true so
 * background changes appear as soon as the profile is opened again.
 */
const profileBgInflight = new Map<string, Promise<SteamProfileBackground>>();
const EMPTY_PROFILE_BG: SteamProfileBackground = { url: null, video: null };

function profileBgFromCache(cached: any): SteamProfileBackground {
  return {
    url: cached?.url ? String(cached.url) : null,
    video: cached?.video ? String(cached.video) : null,
  };
}

type SteamBgFetch = { info: SteamProfileBackground; ok: boolean; blocked: boolean };

/** Fetches and parses one public Steam profile page; surfaces blocked/transient failures for bulk jobs. */
async function fetchSteamProfileBackgroundPage(steamid: string): Promise<SteamBgFetch> {
  try {
    const res = await fetch(`https://steamcommunity.com/profiles/${steamid}/?l=english`, {
      headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Guire/1.2', 'accept-language': 'en-US,en;q=0.8' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return { info: EMPTY_PROFILE_BG, ok: false, blocked: res.status === 403 || res.status === 429 };
    return { info: extractSteamProfileBackgroundInfo(await res.text()), ok: true, blocked: false };
  } catch {
    return { info: EMPTY_PROFILE_BG, ok: false, blocked: false };
  }
}

export async function getSteamProfileBackgroundInfo(steamid: string, opts: { force?: boolean; maxAgeSec?: number } = {}): Promise<SteamProfileBackground> {
  if (!validSteamId(steamid)) return EMPTY_PROFILE_BG;
  const key = `profilebg:v3:${steamid}`;
  const maxAge = opts.maxAgeSec ?? 15 * 60;
  const cached = cacheGet(key, 30 * 86400);
  const age = cached ? nowSec() - Number(cached.fetchedAt || 0) : Infinity;
  const cachedBg = profileBgFromCache(cached);
  const fetchNow = (): Promise<SteamProfileBackground> => {
    const prev = profileBgInflight.get(steamid);
    if (prev) return prev;
    const task = (async () => {
      const r = await fetchSteamProfileBackgroundPage(steamid);
      if (r.ok) {
        cacheSet(key, { url: r.info.url || '', video: r.info.video || '', fetchedAt: nowSec() });
        return r.info;
      }
      return cachedBg;
    })().finally(() => profileBgInflight.delete(steamid));
    profileBgInflight.set(steamid, task);
    return task;
  };
  if (cached && !opts.force && age <= maxAge) {
    if (cachedBg.url || cachedBg.video) return cachedBg;
    if (age <= 600) return EMPTY_PROFILE_BG;
  }
  // force=true (the profile was just opened) must WAIT for the fresh Steam page, otherwise a
  // changed Steam background would keep showing the cached image until the next visit.
  if (opts.force) return await fetchNow();
  // Stale-while-revalidate: a cached background is returned instantly and refreshed in the background
  // (opening the profile never waits on steamcommunity.com). Only the very first fetch awaits.
  if (cachedBg.url || cachedBg.video) {
    void fetchNow().catch(() => null);
    return cachedBg;
  }
  if (cached && age <= 600) return EMPTY_PROFILE_BG;
  return await fetchNow();
}

export async function getSteamProfileBackground(steamid: string, opts: { force?: boolean; maxAgeSec?: number } = {}): Promise<string | null> {
  return (await getSteamProfileBackgroundInfo(steamid, opts)).url;
}

// ---------- Friends page: cached Steam backgrounds + polite bulk warm-up ----------
// Steam's public profile pages sit behind bot protection: a cold roster warms a few profiles per
// request with low concurrency and pauses on 403/429 instead of hammering. Resolved profiles (with
// or without a background) rest for 6 h; failures stay pending and retry after the cooldown.
export const FRIEND_BG_BATCH = 8;
const FRIEND_BG_CONCURRENCY = 2;
const FRIEND_BG_GAP_MS = 300;
const FRIEND_BG_TRY_TTL = 6 * 3600;
const FRIEND_BG_COOLDOWN_KEY = 'profilebgCooldown:v1';
const FRIEND_BG_COOLDOWN_SEC = 20 * 60;
const FRIEND_BG_MAX_FAILURES = 2;

/** Cached background for a Steam profile without touching the network. */
export function peekSteamProfileBackground(steamid: string): SteamProfileBackground {
  if (!validSteamId(steamid)) return EMPTY_PROFILE_BG;
  return profileBgFromCache(cacheGet(`profilebg:v3:${steamid}`, 30 * 86400));
}

/** True while a friend still lacks a background and nobody resolved it recently. */
export function isSteamProfileBackgroundPending(steamid: string): boolean {
  if (!validSteamId(steamid)) return false;
  const bg = peekSteamProfileBackground(steamid);
  if (bg.url || bg.video) return false;
  return !cacheGet(`profilebgTry:v1:${steamid}`, FRIEND_BG_TRY_TTL);
}

/** Epoch seconds until which background warm-up is paused after a block/failure burst (0 = ready). */
export function steamProfileBackgroundCooldownUntil(): number {
  const c = cacheGet(FRIEND_BG_COOLDOWN_KEY, 7 * 86400);
  return c && Number(c.until) > nowSec() ? Number(c.until) : 0;
}

export type FriendBgWarmResult = { attempted: number; paused: boolean };

/**
 * Resolves up to `limit` missing friend backgrounds (display priority order: Jugando → En línea →
 * Sin conexión). Each profile is fetched at most once per run with low concurrency and spacing; an
 * HTTP 403/429 or repeated failure stops the batch and pauses warm-up for FRIEND_BG_COOLDOWN_SEC.
 * Profiles reached without a background rest 6 h; failed ones remain pending.
 */
export async function warmSteamProfileBackgrounds(steamids: string[], limit = FRIEND_BG_BATCH): Promise<FriendBgWarmResult> {
  if (steamProfileBackgroundCooldownUntil() > 0) return { attempted: 0, paused: true };
  const todo: string[] = [];
  for (const id of steamids) {
    if (todo.length >= limit) break;
    if (isSteamProfileBackgroundPending(id)) todo.push(id);
  }
  if (!todo.length) return { attempted: 0, paused: false };
  let idx = 0, attempted = 0, failures = 0, blocked = false, stop = false;
  const worker = async () => {
    while (!stop) {
      const i = idx++;
      if (i >= todo.length) return;
      if (i >= FRIEND_BG_CONCURRENCY) await sleep(FRIEND_BG_GAP_MS);
      if (stop) return;
      const id = todo[i];
      const r = await fetchSteamProfileBackgroundPage(id);
      attempted++;
      if (r.ok) {
        cacheSet(`profilebg:v3:${id}`, { url: r.info.url || '', video: r.info.video || '', fetchedAt: nowSec() });
        cacheSet(`profilebgTry:v1:${id}`, { at: nowSec(), ok: !!(r.info.url || r.info.video) });
      } else {
        failures++;
        if (r.blocked) { blocked = true; stop = true; }
        else if (failures >= FRIEND_BG_MAX_FAILURES) stop = true;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(FRIEND_BG_CONCURRENCY, todo.length) }, () => worker()));
  let paused = false;
  if (blocked || failures >= FRIEND_BG_MAX_FAILURES) {
    paused = true;
    cacheSet(FRIEND_BG_COOLDOWN_KEY, { until: nowSec() + FRIEND_BG_COOLDOWN_SEC, at: nowSec(), reason: blocked ? 'blocked' : 'error' });
  }
  return { attempted, paused };
}

type ReviewGameMeta = { name: string; headerImage: string; coverImage: string | null };

async function resolveReviewGameMeta(appids: number[]): Promise<Map<number, ReviewGameMeta>> {
  const out = new Map<number, ReviewGameMeta>();
  const missing: number[] = [];
  const ids = [...new Set(appids.map(Number).filter((id) => Number.isInteger(id) && id > 0 && id < 900000000))];
  for (const appid of ids) {
    const cached = cacheGet(`reviewgame:v1:${appid}`, 30 * 86400);
    if (cached?.name && cached?.headerImage) { out.set(appid, cached); continue; }
    const local = get('SELECT name, header_image, cover_image FROM games WHERE appid = ?', appid) as any;
    if (local?.name) {
      const meta: ReviewGameMeta = {
        name: String(local.name),
        headerImage: local.header_image || steamHeaderUrl(appid),
        coverImage: local.cover_image || steamCoverUrl(appid),
      };
      out.set(appid, meta);
      cacheSet(`reviewgame:v1:${appid}`, meta);
      continue;
    }
    missing.push(appid);
  }
  if (missing.length) {
    try {
      const map = await getStoreItems(missing, { assets: true, basic: false, country: 'US', language: 'english' });
      if (map) {
        for (const [id, item] of map) {
          const meta: ReviewGameMeta = {
            name: String(item?.name || `App ${id}`),
            headerImage: storeAssetUrl(item, 'header') || storeAssetUrl(item, 'library_hero') || steamHeaderUrl(id),
            coverImage: storeAssetUrl(item, 'library_600x900') || storeAssetUrl(item, 'library_capsule') || steamCoverUrl(id),
          };
          out.set(id, meta);
          cacheSet(`reviewgame:v1:${id}`, meta);
        }
      }
    } catch { /* fall through to placeholders */ }
    for (const id of missing) {
      if (out.has(id)) continue;
      const meta: ReviewGameMeta = { name: `App ${id}`, headerImage: steamHeaderUrl(id), coverImage: steamCoverUrl(id) };
      out.set(id, meta);
      cacheSet(`reviewgame:v1:${id}`, meta);
    }
  }
  return out;
}

async function enrichReviews(reviews: any[], userId: number, mySteamid: string): Promise<any[]> {
  const list = Array.isArray(reviews) ? reviews : [];
  if (!list.length) return [];
  const steamAppids = list.filter((r) => !(r.kind === 'gameKey' || r.gameKey)).map((r) => Number(r.appid));
  const owned = new Set(all('SELECT appid FROM user_games WHERE user_id = ?', userId).map((r: any) => Number(r.appid)));
  const meta = await resolveReviewGameMeta(steamAppids);
  return list.map((r) => {
    const isGameKey = r.kind === 'gameKey' || !!r.gameKey;
    const author = {
      steamid: String(r.steamid),
      name: String(r.authorName || 'Steam user'),
      avatarUrl: r.avatarUrl || null,
      isMe: String(r.steamid) === String(mySteamid),
    };
    const common = {
      steamid: author.steamid,
      rating: Math.round(Number(r.rating || 0) * 10) / 10,
      text: String(r.text || ''),
      author, createdAt: Number(r.createdAt || 0), updatedAt: Number(r.updatedAt || 0),
      likeCount: Math.max(0, Math.trunc(Number(r.likeCount || 0))),
      likedByMe: r.likedByMe === true,
    };
    if (isGameKey) {
      const gameKey = String(r.gameKey || '');
      const [src, id] = gameKey.split(':');
      let platform = String(r.platform || '').replace(/\s+/g, ' ').trim().slice(0, 60);
      // Own profile/feed fallback: if the cloud row predates platform storage, use the platform
      // saved in my local collection entry for that external game.
      if (!platform && author.isMe && (src === 'igdb' || src === 'steam') && /^\d+$/.test(id || '')) {
        const localEntry = get('SELECT platform FROM collection_entries WHERE user_id = ? AND source = ? AND source_id = ? AND external = 1 LIMIT 1', userId, src, id) as any;
        platform = String(localEntry?.platform || '').replace(/\s+/g, ' ').trim().slice(0, 60);
      }
      return {
        ...common,
        key: `g:${gameKey}:${author.steamid}`,
        kind: 'gameKey', appid: null, gameKey,
        gameName: String(r.gameName || `Juego ${gameKey}`),
        gameHeader: r.gameHeader || null,
        gameCover: r.gameCover || null,
        platform: platform || '',
        gameHref: (src === 'igdb' || src === 'steam') && /^\d+$/.test(id || '') ? `/juegos/ext/${src}/${id}` : null,
      };
    }
    const appid = Number(r.appid);
    const m = meta.get(appid);
    const isOwned = owned.has(appid);
    return {
      ...common,
      key: `s:${appid}:${author.steamid}`,
      kind: 'steam', appid, gameKey: null,
      gameName: m?.name || `App ${appid}`,
      gameHeader: m?.headerImage || steamHeaderUrl(appid),
      gameCover: m?.coverImage || steamCoverUrl(appid),
      gameHref: isOwned ? `/juegos/${appid}` : `/juegos/ext/steam/${appid}`,
    };
  });
}

function effectiveCover(saved: any, steamBackground: string | null, steamVideo: string | null = null): any | null {
  // The saved Cloud row stores the user's framing (zoom/pan) and the last cover URL. Prefer the
  // fresh Steam background URL so a changed Steam background is shown immediately, while keeping
  // the saved framing on top of it. Fall back to the saved URL only if no current background is known.
  const url = steamBackground || (saved?.url ? String(saved.url) : null);
  if (!url) return null;
  // Animated background video from the current Steam profile (only when the live Steam background is known).
  const video = steamBackground ? (steamVideo || null) : null;
  if (saved?.url) {
    return {
      url, video,
      zoom: Math.round(clampNum(saved.zoom, 1, 2.5, 1) * 1000) / 1000,
      x: Math.round(clampNum(saved.x, -1, 1, 0) * 1000) / 1000,
      y: Math.round(clampNum(saved.y, -1, 1, 0) * 1000) / 1000,
      saved: true,
    };
  }
  return { url, video, zoom: 1, x: 0, y: 0, saved: false };
}

function cleanReadPaging(limitRaw: any, beforeRaw: any): { limit: number; before: number } {
  const limitN = Number(limitRaw);
  const limit = Number.isFinite(limitN) ? Math.min(50, Math.max(1, Math.trunc(limitN))) : 20;
  const beforeN = Number(beforeRaw);
  const before = Number.isFinite(beforeN) && beforeN > 0 ? Math.trunc(beforeN) : 9999999999;
  return { limit, before };
}

export async function getReviewsFeedData(user: any, opts: { scope?: string; limit?: any; before?: any; refresh?: boolean }): Promise<any> {
  const userId = Number(user.id);
  const scopeParam = String(opts.scope || 'all');
  const scope = ['all', 'mine', 'friends'].includes(scopeParam) ? scopeParam : 'all';
  const { limit, before } = cleanReadPaging(opts.limit ?? 24, opts.before);
  if (!cloudOrUnlinked(userId)) {
    return { ok: true, linked: false, scope, reviews: [], hasMore: false, nextBefore: null };
  }
  // The feed is always fetched fresh: the old persistent stale-while-revalidate cache could paint
  // hours-old pages on launch and made new reviews appear to "spawn" when returning to the tab.
  const res = await getCloudReviewsFeed(userId, { scope, limit, before });
  if (res.unlinked) return { ok: true, linked: false, scope, reviews: [], hasMore: false, nextBefore: null };
  if (!res.ok) throw new ProfileError(cloudErrorMessage(res), res.status >= 400 && res.status < 500 ? res.status : 502);
  const data = res.data || {};
  const reviews = await enrichReviews(data.reviews, userId, String(user.steamid64 || ''));
  return {
    ok: true, linked: true, scope: data.scope || scope,
    reviews, hasMore: !!data.hasMore, nextBefore: data.nextBefore ?? null,
  };
}

/** Own review targets (appid:* / gameKey:*) for Mis juegos / Notes Rush in one compact, cached call. */
export async function getOwnReviewKeys(userId: number, opts: { refresh?: boolean } = {}): Promise<{ linked: boolean; keys: string[] }> {
  if (!cloudOrUnlinked(userId)) return { linked: false, keys: [] };
  const key = `revkeys:v1:${userId}`;
  const fetchFresh = async (): Promise<{ linked: boolean; keys: string[] }> => {
    const res = await getCloudReviewKeys(userId);
    if (res.unlinked) return { linked: false, keys: [] };
    if (!res.ok) throw new ProfileError(cloudErrorMessage(res), res.status >= 400 && res.status < 500 ? res.status : 502);
    const d = res.data || {};
    const appids = Array.isArray(d.appids) ? d.appids : [];
    const gameKeys = Array.isArray(d.gameKeys) ? d.gameKeys : [];
    return {
      linked: true,
      keys: [
        ...appids.map((id: any) => `appid:${Number(id)}`),
        ...gameKeys.map((k: any) => `gameKey:${String(k)}`),
      ],
    };
  };
  const cached = readCached<{ linked: boolean; keys: string[] }>(key);
  if (!opts.refresh && cached) {
    if (Date.now() - cached.at > SOCIAL_CACHE_TTL_MS) {
      refreshInBackground(key, reviewKeysInflight, userId, async () => {
        const out = await fetchFresh();
        if (!out.linked) throw new Error('unlinked');
        return out;
      });
    }
    return cached.data;
  }
  const out = await fetchFresh();
  if (out.linked) writeCached(key, out);
  return out;
}

function cloudOrUnlinked(userId: number): boolean {
  return hasCloudSync(userId);
}

function cloudErrorMessage(res: { status: number; error?: string }): string {
  if (res.error === 'unauthorized') return 'Vuelve a iniciar sesión con Steam para vincular tu cuenta.';
  if (res.error === 'Not friends') return 'Esta persona no está en tu lista de amigos de Steam.';
  if (res.status === 403) return 'No tienes permiso para ver este perfil.';
  if (res.status === 404) return 'Perfil no encontrado.';
  if (!res.status) return 'No se pudo conectar con Güire Cloud. Inténtalo de nuevo.';
  return res.error || 'No se pudieron cargar las reseñas.';
}

type OwnCloudProfile = { cloud: any; cloudError: string | null };

async function loadOwnCloudProfile(userId: number, steamid: string, limit: number, before: number): Promise<OwnCloudProfile> {
  if (!hasCloudSync(userId)) {
    return { cloud: { linked: false, profile: null, cover: null, reviews: [], stats: { count: 0, average: 0 }, hasMore: false, nextBefore: null }, cloudError: null };
  }
  const key = `profilecache:v3:${userId}:${limit}:${before}`;
  const fetchFresh = async (): Promise<OwnCloudProfile> => {
    const res = await getCloudProfile(userId, steamid, { limit, before });
    if (res.ok && res.data) return { cloud: { linked: true, ...res.data }, cloudError: null };
    if (res.unlinked) {
      return { cloud: { linked: false, profile: null, cover: null, reviews: [], stats: { count: 0, average: 0 }, hasMore: false, nextBefore: null }, cloudError: null };
    }
    return {
      cloud: { linked: true, profile: null, cover: null, reviews: [], stats: { count: 0, average: 0 }, hasMore: false, nextBefore: null },
      cloudError: cloudErrorMessage(res),
    };
  };
  const cached = readCached<OwnCloudProfile>(key);
  if (cached) {
    if (Date.now() - cached.at > SOCIAL_CACHE_TTL_MS) {
      refreshInBackground(key, profileInflight, userId, async () => {
        const out = await fetchFresh();
        if (out.cloudError) throw new Error(out.cloudError);
        return out;
      });
    }
    return cached.data;
  }
  const out = await fetchFresh();
  if (!out.cloudError && out.cloud.linked) writeCached(key, out);
  return out;
}

export async function getOwnProfileData(user: any, opts: { limit?: any; before?: any } = {}): Promise<any> {
  const userId = Number(user.id);
  const steamid = String(user.steamid64 || '');
  const { limit, before } = cleanReadPaging(opts.limit ?? 20, opts.before);
  const { cloud, cloudError } = await loadOwnCloudProfile(userId, steamid, limit, before);
  const steamBgInfo = await getSteamProfileBackgroundInfo(steamid, { force: !opts.before });
  const steamBg = steamBgInfo.url;
  if (cloud.cover?.url && steamBg && String(cloud.cover.url) !== steamBg) {
    // Steam background changed: point the Cloud cover row at the new background so friends get it
    // too without waiting for a manual re-save. Same picture on another Steam CDN host keeps the
    // saved framing; a different background resets it (old zoom/pan can push the new image out of view).
    const pathOf = (u: any): string => { try { return new URL(String(u)).pathname; } catch { return String(u || ''); } };
    const changedBg = pathOf(cloud.cover.url) !== pathOf(steamBg);
    const zoom = changedBg ? 1 : Math.round(clampNum(cloud.cover.zoom, 1, 2.5, 1) * 1000) / 1000;
    const x = changedBg ? 0 : Math.round(clampNum(cloud.cover.x, -1, 1, 0) * 1000) / 1000;
    const y = changedBg ? 0 : Math.round(clampNum(cloud.cover.y, -1, 1, 0) * 1000) / 1000;
    try {
      const updated = await saveCloudProfileCover(userId, { coverUrl: steamBg, zoom, x, y });
      if (updated.ok && updated.data?.cover) {
        cloud.cover = { ...cloud.cover, ...updated.data.cover };
        // Keep the cached cloud profile in sync with the new cover so the next read does not re-save it.
        invalidateSocialCaches(userId, { feed: false, keys: false });
      }
    } catch { /* display still uses the fresh background below */ }
  }
  const cover = effectiveCover(cloud.cover, steamBg, steamBgInfo.video);
  const cloudFavorites = cloud.favorites && Array.isArray(cloud.favorites.items) ? cloud.favorites : null;
  const favorites = cloudFavorites ? (applyCloudFavorites(userId, cloudFavorites) || loadLocalFavorites(userId)) : loadLocalFavorites(userId);
  const [reviews, lib, topRows, goal, extraRow] = await Promise.all([
    enrichReviews(cloud.reviews, userId, steamid),
    Promise.resolve(get('SELECT COUNT(*) AS c, COALESCE(SUM(playtime_forever), 0) AS m FROM user_games WHERE user_id = ?', userId) as any),
    Promise.resolve(all(
      `SELECT ug.appid, ug.playtime_forever, g.name, g.cover_image, g.header_image
       FROM user_games ug JOIN games g ON g.appid = ug.appid
       WHERE ug.user_id = ? ORDER BY ug.playtime_forever DESC LIMIT 3`, userId
    ) as any[]),
    Promise.resolve(get('SELECT title, target_count, start_date, end_date FROM goals WHERE user_id = ? ORDER BY id DESC LIMIT 1', userId) as any),
    Promise.resolve(get(
      `SELECT COALESCE(SUM(CASE WHEN external = 1 THEN COALESCE(hours, 0) WHEN external = 0 THEN COALESCE(hours_offset, 0) ELSE 0 END), 0) AS extra,
              COALESCE(SUM(CASE WHEN external = 1 THEN 1 ELSE 0 END), 0) AS external_games
       FROM collection_entries WHERE user_id = ?`, userId
    ) as any),
  ]);
  const ach: any = get('SELECT COUNT(*) AS c FROM user_achievements WHERE user_id = ?', userId);
  const fr: any = get('SELECT COUNT(*) AS c FROM friends WHERE user_id = ?', userId);
  const minutes = Number(lib?.m || 0);
  const libraryGames = Number(lib?.c || 0);
  const externalGames = Math.max(0, Number(extraRow?.external_games || 0));
  // Repertoire = Steam hours + extra hours from the personal collection (external games + custom extra
  // hours), the same total the Home page shows as "Repertorio total". For games, repertoire = Steam
  // library games + external collection games (the same total shown as "Mis juegos").
  const extraHours = Math.max(0, Number(extraRow?.extra || 0));
  const repertoireMinutes = minutes + Math.round(extraHours * 60);
  const repertoireGames = libraryGames + externalGames;
  const cloudProfile = cloud.profile || {};
  return {
    ok: true,
    linked: !!cloud.linked,
    cloudError,
    profile: {
      steamid,
      personaName: String(cloudProfile.personaName || user.persona_name || 'Steam user'),
      avatarUrl: cloudProfile.avatarUrl || user.avatar_url || null,
      steamAgeYears: yearsSince(user.account_created),
      friendsCount: Number(fr?.c || 0),
      steamUrl: `https://steamcommunity.com/profiles/${steamid}`,
    },
    cover,
    about: normalizeProfileAbout(cloud.about),
    favorites,
    reviews,
    reviewStats: cloud.stats || { count: 0, average: 0 },
    hasMore: !!cloud.hasMore,
    nextBefore: cloud.nextBefore ?? null,
    library: {
      games: libraryGames,
      minutes,
      hours: Math.round((minutes / 60) * 10) / 10,
      repertoireMinutes,
      repertoireHours: Math.round((repertoireMinutes / 60) * 10) / 10,
      repertoireExtraHours: Math.round(extraHours * 10) / 10,
      repertoireGames,
      repertoireExternalGames: externalGames,
      achievements: Number(ach?.c || 0),
      activeGoal: goal?.title ? { title: String(goal.title), targetCount: Number(goal.target_count || 0) } : null,
      topGames: topRows.map((g: any) => ({
        appid: Number(g.appid),
        name: String(g.name || `App ${g.appid}`),
        coverImage: g.cover_image || steamCoverUrl(Number(g.appid)),
        headerImage: g.header_image || steamHeaderUrl(Number(g.appid)),
        hours: Math.round((Number(g.playtime_forever || 0) / 60) * 10) / 10,
      })),
    },
  };
}

type FriendCommon = {
  private: boolean;
  count: number | null;
  hours: number | null;
  /** Total Steam hours in the friend's own library (public profile); null when private. */
  friendHours?: number | null;
  games: Array<{ appid: number; name: string; coverImage: string; headerImage: string; yourHours: number; friendHours: number }>;
  fetchedAt: number;
};

async function loadFriendCommon(userId: number, friendSteamid: string): Promise<FriendCommon> {
  const key = `friendcommon:v2:${userId}:${friendSteamid}`;
  const cached = cacheGet(key, 6 * 3600) as FriendCommon | null;
  if (cached && (!cached.private || nowSec() - Number(cached.fetchedAt || 0) < 900)) return cached;
  const friendGames = await getOwnedGames(friendSteamid, true).catch(() => null);
  if (!friendGames) {
    const val: FriendCommon = { private: true, count: null, hours: null, friendHours: null, games: [], fetchedAt: nowSec() };
    cacheSet(key, val);
    return val;
  }
  const friendMinutes = friendGames.reduce((sum, g: any) => sum + Math.max(0, Number(g.playtime_forever || 0)), 0);
  const mine = all(
    `SELECT ug.appid, ug.playtime_forever, g.name, g.cover_image, g.header_image
     FROM user_games ug JOIN games g ON g.appid = ug.appid WHERE ug.user_id = ?`, userId
  ) as any[];
  const myMap = new Map<number, any>();
  for (const m of mine) myMap.set(Number(m.appid), m);
  const friendMap = new Map<number, any>();
  for (const f of friendGames) friendMap.set(Number(f.appid), f);
  const common: Array<{ appid: number; name: string; coverImage: string; headerImage: string; yourHours: number; friendHours: number; overlap: number; total: number }> = [];
  let minutesOverlap = 0;
  for (const [appid, m] of myMap) {
    const f = friendMap.get(appid);
    if (!f) continue;
    const yourMin = Number(m.playtime_forever || 0);
    const friendMin = Number(f.playtime_forever || 0);
    const overlap = Math.min(yourMin, friendMin);
    minutesOverlap += overlap;
    common.push({
      appid,
      name: String(m.name || f.name || `App ${appid}`),
      coverImage: m.cover_image || steamCoverUrl(appid),
      headerImage: m.header_image || steamHeaderUrl(appid),
      yourHours: Math.round((yourMin / 60) * 10) / 10,
      friendHours: Math.round((friendMin / 60) * 10) / 10,
      overlap, total: yourMin + friendMin,
    });
  }
  common.sort((a, b) => b.overlap - a.overlap || b.total - a.total || a.name.localeCompare(b.name));
  const val: FriendCommon = {
    private: false,
    count: common.length,
    hours: Math.round((minutesOverlap / 60) * 10) / 10,
    friendHours: Math.round((friendMinutes / 60) * 10) / 10,
    games: common.slice(0, 3).map(({ overlap, total, ...g }) => g),
    fetchedAt: nowSec(),
  };
  cacheSet(key, val);
  return val;
}

export async function getFriendProfileData(user: any, friendSteamid: string, opts: { limit?: any; before?: any } = {}): Promise<any> {
  const userId = Number(user.id);
  const mySteamid = String(user.steamid64 || '');
  if (!validSteamId(friendSteamid)) throw new ProfileError('Friend not found', 404);
  const friend = get('SELECT * FROM friends WHERE user_id = ? AND friend_steamid = ?', userId, friendSteamid) as any;
  if (!friend) throw new ProfileError('Friend not found', 404);
  const { limit, before } = cleanReadPaging(opts.limit ?? 20, opts.before);
  const linked = hasCloudSync(userId);
  let cloud: any = { linked: false, profile: null, cover: null, reviews: [], stats: { count: 0, average: 0 }, hasMore: false, nextBefore: null };
  let cloudError: string | null = null;
  const cloudPromise = linked
    ? getCloudProfile(userId, friendSteamid, { limit, before }).then((res) => {
      if (res.ok && res.data) return { linked: true, ...res.data };
      if (res.unlinked) return { linked: false, profile: null, cover: null, reviews: [], stats: { count: 0, average: 0 }, hasMore: false, nextBefore: null };
      return { linked: true, profile: null, cover: null, reviews: [], stats: { count: 0, average: 0 }, hasMore: false, nextBefore: null, error: cloudErrorMessage(res), status: res.status };
    })
    : Promise.resolve(cloud);
  const [cloudRes, common, steamBgInfo] = await Promise.all([
    cloudPromise,
    loadFriendCommon(userId, friendSteamid).catch(() => ({ private: true, count: null, hours: null, games: [], fetchedAt: nowSec() } as FriendCommon)),
    getSteamProfileBackgroundInfo(friendSteamid, { force: !opts.before }),
  ]);
  cloud = cloudRes;
  if (cloud.error) {
    cloudError = cloud.error;
    if (cloud.status === 403 || cloud.status === 401) throw new ProfileError(cloud.error, cloud.status);
  }
  const cover = effectiveCover(cloud.cover, steamBgInfo.url, steamBgInfo.video);
  const reviews = await enrichReviews(cloud.reviews, userId, mySteamid);
  const cp = cloud.profile || {};
  return {
    ok: true,
    linked,
    cloudError,
    profile: {
      steamid: friendSteamid,
      personaName: String(cp.personaName || friend.persona_name || 'Steam user'),
      avatarUrl: cp.avatarUrl || friend.avatar_url || null,
      friendSince: friend.friend_since ? Number(friend.friend_since) : null,
      years: yearsSince(friend.friend_since),
      steamUrl: `https://steamcommunity.com/profiles/${friendSteamid}`,
    },
    cover,
    about: normalizeProfileAbout(cloud.about),
    favorites: cloud.favorites && Array.isArray(cloud.favorites.items) ? cloud.favorites : { items: [], favoriteKey: null, updatedAt: 0 },
    reviews,
    reviewStats: cloud.stats || { count: 0, average: 0 },
    hasMore: !!cloud.hasMore,
    nextBefore: cloud.nextBefore ?? null,
    common: common.private
      ? { private: true, count: null, hours: null, friendHours: null, games: [] }
      : { private: false, count: common.count, hours: common.hours, friendHours: common.friendHours ?? null, games: common.games },
  };
}

export async function saveOwnProfileCover(user: any, body: any): Promise<any> {
  const userId = Number(user.id);
  if (!hasCloudSync(userId)) throw new ProfileError('Vincula tu cuenta con Güire Cloud para personalizar tu portada.', 409);
  const coverUrl = sanitizeSteamAssetUrl(body?.coverUrl);
  if (!coverUrl) throw new ProfileError('URL de portada no válida.', 400);
  const zoom = Number(body?.zoom);
  const x = Number(body?.x);
  const y = Number(body?.y);
  if (![zoom, x, y].every(Number.isFinite) || zoom < 1 || zoom > 2.5 || x < -1 || x > 1 || y < -1 || y > 1) {
    throw new ProfileError('Encuadre de portada no válido.', 400);
  }
  const res = await saveCloudProfileCover(userId, {
    coverUrl,
    zoom: Math.round(zoom * 1000) / 1000,
    x: Math.round(x * 1000) / 1000,
    y: Math.round(y * 1000) / 1000,
  });
  if (res.unlinked) throw new ProfileError('Vincula tu cuenta con Güire Cloud para personalizar tu portada.', 409);
  if (!res.ok) throw new ProfileError(cloudErrorMessage(res), res.status >= 400 && res.status < 500 ? res.status : 502);
  return { ok: true, cover: res.data?.cover || null };
}

export async function saveOwnProfileAbout(user: any, body: any): Promise<any> {
  const userId = Number(user.id);
  if (!hasCloudSync(userId)) throw new ProfileError('Vincula tu cuenta con Güire Cloud para editar tu perfil.', 409);
  const norm = normalizeProfileAboutInput(body);
  if (norm.error || !norm.about) throw new ProfileError(norm.error || 'Datos de perfil no válidos.', 400);
  const res = await saveCloudProfileAbout(userId, norm.about);
  if (res.unlinked) throw new ProfileError('Vincula tu cuenta con Güire Cloud para editar tu perfil.', 409);
  if (!res.ok) throw new ProfileError(cloudErrorMessage(res), res.status >= 400 && res.status < 500 ? res.status : 502);
  return { ok: true, about: normalizeProfileAbout(res.data?.about || norm.about) };
}
