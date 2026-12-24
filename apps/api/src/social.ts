import zlib from 'node:zlib';
import { all, get, run, cacheGet, cacheSet, nowSec } from './db.ts';
import { getStoreItems, storeAssetUrl, getSchemaForGame, getGlobalAchievementPercentages, mapLimit } from './steam.ts';

/**
 * Local helpers for the social layer: decorating cloud data (reviews, challenges, friends'
 * sessions) with the user's local friends/game art, plus a small persistent demo dataset so the
 * demo account (and the UI tests) can exercise every social flow without a cloud link.
 */

const LONG_CACHE = 10 * 365 * 86400;
const STEAM_LANG: Record<string, string> = { es: 'spanish', en: 'english', pt: 'portuguese', fr: 'french', de: 'german' };

function friendRows(userId: number): any[] {
  return all('SELECT friend_steamid, persona_name, avatar_url, friend_since FROM friends WHERE user_id = ? ORDER BY (friend_since IS NULL), friend_since ASC', userId);
}

function selfRow(user: any): any {
  const row = get('SELECT * FROM users WHERE id = ?', user.id) || user;
  return {
    friend_steamid: String(row.steamid64 || ''),
    persona_name: row.persona_name || 'You',
    avatar_url: row.avatar_url || null,
  };
}

function gameArt(appid: number): any | null {
  const g = get('SELECT appid, name, icon_url, cover_image, card_image, header_image, hero_image FROM games WHERE appid = ?', appid);
  return g || null;
}

function buildGameArt(id: number, local: any | null, item: any | null): any | null {
  if (!item) return local || null;
  return {
    appid: id,
    name: item.name || local?.name || `App ${id}`,
    icon_url: local?.icon_url || null,
    cover_image: local?.cover_image || storeAssetUrl(item, 'library_capsule') || storeAssetUrl(item, 'library_capsule_2x') || null,
    card_image: local?.card_image || storeAssetUrl(item, 'header_2x') || storeAssetUrl(item, 'header') || storeAssetUrl(item, 'library_hero') || null,
    header_image: local?.header_image || storeAssetUrl(item, 'header') || storeAssetUrl(item, 'header_2x') || null,
    hero_image: local?.hero_image || storeAssetUrl(item, 'library_hero') || storeAssetUrl(item, 'library_hero_2x') || null,
  };
}

/**
 * Resolves official game art for many games at once (challenges received from friends, friends'
 * sessions): local games table, then the per-appid cache, then StoreBrowse in batches of 50 ids
 * with at most 4 requests in flight. Avoids the previous N+1 fan-out (one StoreBrowse call per appid).
 */
export async function resolveGameArtBatch(appids: number[], lang = 'es'): Promise<Map<number, any>> {
  const ids = [...new Set(appids.map(Number).filter((id) => Number.isInteger(id) && id > 0 && id < 900000000))];
  const out = new Map<number, any>();
  if (!ids.length) return out;
  const locals = new Map<number, any>();
  try {
    for (let i = 0; i < ids.length; i += 400) {
      const chunk = ids.slice(i, i + 400);
      const rows = all(
        `SELECT appid, name, icon_url, cover_image, card_image, header_image, hero_image FROM games WHERE appid IN (${chunk.map(() => '?').join(',')})`,
        ...chunk
      );
      for (const row of rows) locals.set(Number(row.appid), row);
    }
  } catch { /* fall back to cache + StoreBrowse */ }
  const missing: number[] = [];
  for (const id of ids) {
    const local = locals.get(id) || null;
    if (local && (local.cover_image || local.header_image || local.hero_image || local.card_image)) {
      out.set(id, local);
      continue;
    }
    const cached = cacheGet(`gameart:${id}`, 7 * 86400);
    if (cached) {
      out.set(id, { ...(local || {}), ...cached });
      continue;
    }
    missing.push(id);
  }
  if (missing.length) {
    const chunks: number[][] = [];
    for (let i = 0; i < missing.length; i += 50) chunks.push(missing.slice(i, i + 50));
    await mapLimit(chunks, 4, async (chunk) => {
      let map: Map<number, any> | null = null;
      try {
        map = await getStoreItems(chunk, { assets: true, basic: true, country: 'pe', language: STEAM_LANG[lang] || 'spanish' });
      } catch { map = null; }
      for (const id of chunk) {
        const local = locals.get(id) || null;
        const item = map?.get(id) || null;
        const art = buildGameArt(id, local, item);
        if (!art) continue;
        if (item && (art.cover_image || art.header_image || art.hero_image || art.card_image)) cacheSet(`gameart:${id}`, art);
        out.set(id, art);
      }
    });
  }
  for (const id of ids) {
    if (out.has(id)) continue;
    const local = locals.get(id) || null;
    if (local) out.set(id, local);
  }
  return out;
}

/**
 * Resolves official game art even for games outside the viewer's library: first the local games
 * table, then StoreBrowse hashed assets (needed by new titles whose classic Steam CDN URLs return
 * 404), cached for 7 days.
 */
export async function resolveGameArt(appid: number, lang = 'es'): Promise<any | null> {
  const id = Number(appid);
  if (!Number.isFinite(id) || id <= 0 || id >= 900000000) return null;
  const map = await resolveGameArtBatch([id], lang);
  return map.get(id) || null;
}

function enrichSession(userId: number, row: any, art: any | null) {
  const inLib = !!get('SELECT 1 AS x FROM user_games WHERE user_id = ? AND appid = ?', userId, Number(row.appid));
  return {
    ...row,
    appid: Number(row.appid),
    name: row.gameName || art?.name || `App ${row.appid}`,
    iconUrl: art?.icon_url || null,
    coverImage: art?.cover_image || null,
    cardImage: art?.card_image || null,
    headerImage: art?.header_image || null,
    heroImage: art?.hero_image || null,
    inLibrary: inLib,
  };
}

/** Adds friend names/avatars and official game art (local + StoreBrowse) to a friends-sessions payload. */
export async function enrichFriendSessions(userId: number, data: any, lang = 'es'): Promise<{ active: any[]; recent: any[] }> {
  const activeRows = Array.isArray(data?.active) ? data.active : [];
  // Friends' recent sessions also use the 5-minute minimum (the Worker filters them too; this keeps
  // older cached payloads from showing 1-minute card-farming sessions).
  const recentRows = (Array.isArray(data?.recent) ? data.recent : []).filter((r: any) => Number(r?.minutes || 0) >= 5);
  const appids = [...new Set([...activeRows, ...recentRows].map((r) => Number(r.appid)).filter((id) => Number.isFinite(id) && id > 0))];
  const artMap = await resolveGameArtBatch(appids, lang).catch(() => new Map<number, any>());
  const fmap = new Map<string, any>();
  for (const f of friendRows(userId)) fmap.set(String(f.friend_steamid), f);
  const dec = (r: any) => {
    const f = fmap.get(String(r.steamid));
    return enrichSession(userId, {
      ...r,
      personaName: f?.persona_name || r.personaName || 'Steam friend',
      avatarUrl: f?.avatar_url || r.avatarUrl || null,
    }, artMap.get(Number(r.appid)) || null);
  };
  return { active: activeRows.map(dec), recent: recentRows.map(dec) };
}

function demoGameRow(appid: number, fallbackName: string) {
  const g = gameArt(appid);
  return {
    appid,
    name: g?.name || fallbackName,
    iconUrl: g?.icon_url || null,
    coverImage: g?.cover_image || null,
    headerImage: g?.header_image || null,
    inLibrary: true,
  };
}

/** Synthetic active + recent sessions from demo friends for the Home screen. */
export function getDemoFriendSessions(userId: number): { active: any[]; recent: any[] } {
  const friends = friendRows(userId);
  if (!friends.length) return { active: [], recent: [] };
  const now = nowSec();
  const pick = (i: number) => friends[i % friends.length];
  const base = (f: any) => ({
    steamid: String(f.friend_steamid || `demo-friend-${f.persona_name}`),
    personaName: f.persona_name || 'Demo friend',
    avatarUrl: f.avatar_url || null,
  });
  const activeDefs = [
    { f: pick(0), appid: 1145360, name: 'Hades', ago: 14 * 60 },
    { f: pick(3), appid: 1245620, name: 'ELDEN RING', ago: 48 * 60 },
  ];
  const recentDefs = [
    { f: pick(1), appid: 730, name: 'Counter-Strike 2', endedAgo: 2 * 3600, minutes: 67 },
    { f: pick(2), appid: 413150, name: 'Stardew Valley', endedAgo: 5 * 3600, minutes: 42 },
    { f: pick(0), appid: 367520, name: 'Hollow Knight', endedAgo: 26 * 3600, minutes: 95 },
    { f: pick(4), appid: 292030, name: 'The Witcher 3: Wild Hunt', endedAgo: 49 * 3600, minutes: 81 },
  ];
  const active = activeDefs.map((d) => ({
    ...base(d.f),
    ...demoGameRow(d.appid, d.name),
    gameName: demoGameRow(d.appid, d.name).name,
    startedAt: now - d.ago,
    minutes: Math.max(1, Math.round(d.ago / 60)),
    active: true,
  }));
  const recent = recentDefs.map((d) => ({
    ...base(d.f),
    ...demoGameRow(d.appid, d.name),
    gameName: demoGameRow(d.appid, d.name).name,
    startedAt: now - d.endedAgo - d.minutes * 60,
    endedAt: now - d.endedAgo,
    minutes: d.minutes,
    active: false,
  }));
  return { active, recent };
}

// ---------- Reviews (demo + decoration) ----------
const DEMO_REVIEW_TEXTS: { rating: number; text: string }[] = [
  { rating: 9.2, text: 'Una maravilla. Lo terminé dos veces y sigo encontrando detalles nuevos.' },
  { rating: 8.5, text: 'Muy bueno, aunque el inicio es algo lento. Cuando arranca, no puedes soltarlo.' },
  { rating: 7.4, text: 'Cumple y entretiene, pero tiene un par de jefes injustos y bastante relleno.' },
  { rating: 9.7, text: 'De lo mejor que he jugado este año. La banda sonora es brutal.' },
  { rating: 6.8, text: 'Correcto sin más. Lo recomiendo en oferta, no a precio completo.' },
  { rating: 8.9, text: 'Gran diseño de niveles y una historia que engancha. Muy recomendado.' },
];

function hashAppid(appid: number): number {
  let h = Number(appid || 0) >>> 0;
  h = (h ^ 61) ^ (h >>> 16);
  h = (h + (h << 3)) >>> 0;
  h = (h ^ (h >>> 4)) >>> 0;
  h = Math.imul(h, 0x27d4eb2d) >>> 0;
  return (h ^ (h >>> 15)) >>> 0;
}

function demoOwnReview(appid: number): { rating: number; text: string; updatedAt: number } | null {
  const store = cacheGet('demoreviews:v1', LONG_CACHE) || {};
  return store[String(appid)] || null;
}

function demoLikeKey(kind: string, targetId: string, reviewSteamid: string): string {
  return `${kind}|${targetId}|${reviewSteamid}`;
}

/** Deterministic demo likes: 0-2 demo friends plus the signed-in demo user's own toggle. */
function demoLikesInfo(user: any, kind: string, targetId: string, reviewSteamid: string) {
  const userId = Number(user.id);
  const me = selfRow(user);
  const key = demoLikeKey(kind, targetId, reviewSteamid);
  const state = cacheGet('demolikes:v1', LONG_CACHE) || {};
  const h = hashString(key);
  const friends = friendRows(userId);
  const seedCount = friends.length ? (h % 3) : 0;
  const likers: any[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < seedCount && friends.length; i++) {
    const fr = friends[(h + i * 5 + 1) % friends.length];
    const id = String(fr.friend_steamid);
    if (seen.has(id)) continue;
    seen.add(id);
    likers.push({ steamid: id, name: fr.persona_name || 'Steam friend', avatarUrl: fr.avatar_url || null, isMe: false, isFriend: true });
  }
  const likedByMe = state[key] === true;
  if (likedByMe && !seen.has(me.friend_steamid)) {
    likers.unshift({ steamid: me.friend_steamid, name: me.persona_name, avatarUrl: me.avatar_url || null, isMe: true, isFriend: false });
  }
  return { count: likers.length, likedByMe, likers };
}

export function getDemoReviewLikes(user: any, target: { kind: string; targetId: string; steamid: string }, opts: { filter?: string; offset?: number; limit?: number } = {}) {
  const info = demoLikesInfo(user, target.kind, target.targetId, target.steamid);
  const all: any[] = Array.isArray(info.likers) ? info.likers : [];
  const friendIds = new Set(friendRows(Number(user.id)).map((f: any) => String(f.friend_steamid)));
  const friendLikers = all.filter((l) => !l.isMe && friendIds.has(String(l.steamid)));
  const filter = opts.filter === 'friends' ? 'friends' : 'all';
  const list = filter === 'friends' ? friendLikers : all;
  const offset = Math.min(100000, Math.max(0, Math.trunc(Number(opts.offset) || 0)));
  const limit = Math.min(50, Math.max(1, Math.trunc(Number(opts.limit) || 50)));
  const page = list.slice(offset, offset + limit);
  return {
    count: all.length, friendsCount: friendLikers.length, total: list.length,
    likedByMe: info.likedByMe, filter, offset, limit,
    hasMore: offset + page.length < list.length, likers: page,
  };
}

export function setDemoReviewLike(user: any, target: { kind: string; targetId: string; steamid: string }, liked: boolean) {
  const key = demoLikeKey(target.kind, target.targetId, target.steamid);
  const state = cacheGet('demolikes:v1', LONG_CACHE) || {};
  if (liked) state[key] = true; else delete state[key];
  cacheSet('demolikes:v1', state);
  const info = demoLikesInfo(user, target.kind, target.targetId, target.steamid);
  return { liked: info.likedByMe, count: info.count };
}

function withDemoReviewLikes(user: any, items: any[], kind: 'steam' | 'gameKey', targetId: string): any[] {
  return items.map((it) => {
    const info = demoLikesInfo(user, kind, targetId, String(it.steamid));
    return {
      ...it, kind,
      key: kind === 'steam' ? `s:${targetId}:${it.steamid}` : `g:${targetId}:${it.steamid}`,
      likeCount: info.count, likedByMe: info.likedByMe,
    };
  });
}

function buildDemoReviews(user: any, appid: number) {
  const userId = Number(user.id);
  const me = selfRow(user);
  const f = friendRows(userId);
  const items: any[] = [];
  const mine = demoOwnReview(appid);
  const now = nowSec();
  if (mine) {
    items.push({
      steamid: String(me.friend_steamid), appid, rating: Number(mine.rating), text: String(mine.text || ''),
      name: me.persona_name, avatarUrl: me.avatar_url, updatedAt: Number(mine.updatedAt || now), isMe: true,
    });
  }
  if (f.length) {
    const h = hashAppid(appid);
    const count = Math.min(f.length, 2 + (h % 2));
    for (let i = 0; i < count; i++) {
      const fr = f[(h + i * 3) % f.length];
      const sample = DEMO_REVIEW_TEXTS[(h + i * 2) % DEMO_REVIEW_TEXTS.length];
      const rating = Math.max(1, Math.min(10, Math.round((sample.rating + ((h >> (i + 1)) % 5) * 0.1 - 0.2) * 10) / 10));
      items.push({
        steamid: String(fr.friend_steamid), appid, rating, text: sample.text,
        name: fr.persona_name || 'Steam friend', avatarUrl: fr.avatar_url || null,
        updatedAt: now - (i + 1) * 86400 * 2 - (h % 7) * 3600, isMe: false,
      });
    }
  }
  return summarizeReviews(withDemoReviewLikes(user, items, 'steam', String(appid)), me.friend_steamid);
}

function summarizeReviews(items: any[], mySteamId: string) {
  const sorted = [...items].sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
  const sum = sorted.reduce((a, r) => a + Number(r.rating || 0), 0);
  return {
    items: sorted,
    summary: { count: sorted.length, average: sorted.length ? Math.round((sum / sorted.length) * 10) / 10 : 0 },
    myReview: sorted.find((r) => r.steamid === mySteamId) || null,
  };
}

/** Decorates Worker review rows with local friend/self names and avatars. Supports Steam appids and catalog game keys. */
export function decorateCloudReviews(user: any, data: any) {
  const me = selfRow(user);
  const fmap = new Map<string, any>();
  for (const f of friendRows(Number(user.id))) fmap.set(String(f.friend_steamid), f);
  fmap.set(String(me.friend_steamid), me);
  const rows = Array.isArray(data?.reviews) ? data.reviews : [];
  const items = rows.map((r: any) => {
    const p = fmap.get(String(r.steamid));
    const gameKey = r.gameKey || r.game_key || null;
    const kind: 'steam' | 'gameKey' = (r.kind === 'gameKey' || gameKey) ? 'gameKey' : 'steam';
    const appid = r.appid != null ? Number(r.appid) : null;
    return {
      steamid: String(r.steamid),
      kind,
      key: kind === 'gameKey' ? `g:${gameKey}:${r.steamid}` : `s:${appid}:${r.steamid}`,
      appid,
      gameKey,
      rating: Math.round(Number(r.rating || 0) * 10) / 10,
      text: String(r.text || ''),
      name: p?.persona_name || r.authorName || 'Steam user',
      avatarUrl: p?.avatar_url || r.avatarUrl || null,
      updatedAt: Number(r.updatedAt || r.updated_at || 0),
      isMe: String(r.steamid) === String(me.friend_steamid),
      likeCount: Math.max(0, Math.trunc(Number(r.likeCount || 0))),
      likedByMe: r.likedByMe === true,
    };
  });
  const out: any = summarizeReviews(items, me.friend_steamid);
  if (data && data.scope === 'general') {
    out.scope = 'general';
    if (data.summary) {
      out.summary = {
        count: Math.max(0, Math.trunc(Number(data.summary.count || 0))),
        average: Number(data.summary.average || 0),
      };
    }
    out.hasMore = !!data.hasMore;
    out.nextBefore = data.nextBefore ?? null;
  }
  return out;
}

export function getDemoReviews(user: any, appid: number) {
  return buildDemoReviews(user, appid);
}

export function saveDemoReview(user: any, appid: number, rating: number, text: string) {
  const store = cacheGet('demoreviews:v1', LONG_CACHE) || {};
  store[String(appid)] = { rating, text, updatedAt: nowSec() };
  cacheSet('demoreviews:v1', store);
  return buildDemoReviews(user, appid);
}

export function deleteDemoReview(user: any, appid: number) {
  const store = cacheGet('demoreviews:v1', LONG_CACHE) || {};
  if (store[String(appid)]) {
    delete store[String(appid)];
    cacheSet('demoreviews:v1', store);
  }
  return buildDemoReviews(user, appid);
}

// ---------- Demo social reviews for external catalog games (gameKey, e.g. igdb:1020) ----------
function hashString(value: string): number {
  let h = 2166136261;
  const s = String(value || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function demoCatalogOwnReview(gameKey: string): { rating: number; text: string; updatedAt: number } | null {
  const store = cacheGet('democatalogreviews:v1', LONG_CACHE) || {};
  return store[String(gameKey)] || null;
}

function buildDemoCatalogReviews(user: any, gameKey: string) {
  const userId = Number(user.id);
  const me = selfRow(user);
  const f = friendRows(userId);
  const items: any[] = [];
  const mine = demoCatalogOwnReview(gameKey);
  const now = nowSec();
  const h = hashString(gameKey);
  if (mine) {
    items.push({
      steamid: String(me.friend_steamid), appid: null, gameKey, rating: Number(mine.rating), text: String(mine.text || ''),
      name: me.persona_name, avatarUrl: me.avatar_url, updatedAt: Number(mine.updatedAt || now), isMe: true,
    });
  }
  if (f.length) {
    const count = Math.min(f.length, 2 + (h % 2));
    for (let i = 0; i < count; i++) {
      const fr = f[(h + i * 3) % f.length];
      const sample = DEMO_REVIEW_TEXTS[(h + i * 2) % DEMO_REVIEW_TEXTS.length];
      const rating = Math.max(1, Math.min(10, Math.round((sample.rating + ((h >> (i + 1)) % 5) * 0.1 - 0.2) * 10) / 10));
      items.push({
        steamid: String(fr.friend_steamid), appid: null, gameKey, rating, text: sample.text,
        name: fr.persona_name || 'Steam friend', avatarUrl: fr.avatar_url || null,
        updatedAt: now - (i + 1) * 86400 * 2 - (h % 7) * 3600, isMe: false,
      });
    }
  }
  return summarizeReviews(withDemoReviewLikes(user, items, 'gameKey', String(gameKey)), me.friend_steamid);
}

export function getDemoCatalogReviews(user: any, gameKey: string) {
  return buildDemoCatalogReviews(user, gameKey);
}

export function saveDemoCatalogReview(user: any, gameKey: string, rating: number, text: string) {
  const store = cacheGet('democatalogreviews:v1', LONG_CACHE) || {};
  store[String(gameKey)] = { rating, text, updatedAt: nowSec() };
  cacheSet('democatalogreviews:v1', store);
  return buildDemoCatalogReviews(user, gameKey);
}

export function deleteDemoCatalogReview(user: any, gameKey: string) {
  const store = cacheGet('democatalogreviews:v1', LONG_CACHE) || {};
  if (store[String(gameKey)]) {
    delete store[String(gameKey)];
    cacheSet('democatalogreviews:v1', store);
  }
  return buildDemoCatalogReviews(user, gameKey);
}

// ---------- Challenge enrichment (art, trophy description, rarity) ----------
function localChallengeTargetInfo(appid: number, apiname: string, lang: string): any | null {
  try {
    const row: any = get(
      `SELECT ac.display_name, ac.description, ac.global_percent, ac.icon_url, ac.hidden,
              COALESCE(ai.display_name, ac.display_name) AS loc_name,
              COALESCE(ai.description, ac.description) AS loc_desc
       FROM achievements_catalog ac
       LEFT JOIN achievements_i18n ai ON ai.appid = ac.appid AND ai.apiname = ac.apiname AND ai.lang = ?
       WHERE ac.appid = ? AND ac.apiname = ?`, lang, appid, apiname
    );
    if (row) {
      return {
        name: row.loc_name || row.display_name || null,
        description: row.loc_desc || '',
        globalPercent: row.global_percent != null ? Number(row.global_percent) : null,
        icon: row.icon_url || null,
        hidden: !!row.hidden,
      };
    }
  } catch { /* noop */ }
  return null;
}

function mergeTargetInfo(primary: any, fallback: any): any {
  return {
    name: primary?.name || fallback?.name || null,
    description: primary?.description || fallback?.description || '',
    globalPercent: primary?.globalPercent != null ? primary.globalPercent : (fallback?.globalPercent ?? null),
    icon: primary?.icon || fallback?.icon || null,
    hidden: primary?.hidden ?? fallback?.hidden ?? false,
  };
}

/**
 * Resolves trophy descriptions, icons and global rarity for many challenges with at most one
 * schema and one global-percentage request per game (bounded concurrency), instead of one schema
 * request per achievement target.
 */
async function challengeTargetInfoBatch(entries: { appid: number; apiname: string }[], lang: string): Promise<Map<string, any | null>> {
  const out = new Map<string, any | null>();
  const localMap = new Map<string, any | null>();
  const byApp = new Map<number, Set<string>>();
  for (const { appid, apiname } of entries) {
    const key = `${appid}|${apiname}`;
    if (localMap.has(key)) continue;
    const localInfo = localChallengeTargetInfo(appid, apiname, lang);
    localMap.set(key, localInfo);
    if (localInfo && localInfo.description && localInfo.globalPercent != null) {
      out.set(key, localInfo);
      continue;
    }
    const cached = cacheGet(`chaltarget:${appid}:${apiname}:${lang}`, 7 * 86400);
    if (cached) {
      out.set(key, mergeTargetInfo({
        name: cached.name || null,
        description: cached.description || '',
        globalPercent: cached.globalPercent ?? null,
        icon: cached.icon || null,
        hidden: cached.hidden ?? false,
      }, localInfo));
      continue;
    }
    let set = byApp.get(appid);
    if (!set) { set = new Set(); byApp.set(appid, set); }
    set.add(apiname);
  }
  const appids = [...byApp.keys()];
  await mapLimit(appids, 4, async (appid) => {
    try {
      let pctMap: any = cacheGet(`challengepct:${appid}`, 7 * 86400);
      if (!pctMap) {
        pctMap = await getGlobalAchievementPercentages(appid).catch(() => ({}));
        if (pctMap && Object.keys(pctMap).length) cacheSet(`challengepct:${appid}`, pctMap);
      }
      const schemaKey = `chalschema:v1:${appid}:${lang}`;
      let schema: any = cacheGet(schemaKey, 7 * 86400);
      if (!Array.isArray(schema)) {
        schema = await getSchemaForGame(appid, STEAM_LANG[lang] || 'english').catch(() => []);
        if (Array.isArray(schema) && schema.length) cacheSet(schemaKey, schema);
      }
      const list = Array.isArray(schema) ? schema : [];
      for (const apiname of byApp.get(appid) || []) {
        const key = `${appid}|${apiname}`;
        const localInfo = localMap.get(key) || null;
        const a: any = list.find((x: any) => String(x.name) === apiname) || null;
        const info = {
          name: a?.displayName || null,
          description: String(a?.description || '').slice(0, 600),
          globalPercent: pctMap && pctMap[apiname] != null ? Number(pctMap[apiname]) : null,
          icon: a?.icon || null,
          hidden: !!(a && Number(a.hidden) === 1),
        };
        if (info.description || info.globalPercent != null || info.name) cacheSet(`chaltarget:${appid}:${apiname}:${lang}`, info);
        out.set(key, mergeTargetInfo(info, localInfo));
      }
    } catch {
      for (const apiname of byApp.get(appid) || []) {
        const key = `${appid}|${apiname}`;
        if (!out.has(key)) out.set(key, localMap.get(key) ?? null);
      }
    }
  });
  for (const { appid, apiname } of entries) {
    const key = `${appid}|${apiname}`;
    if (!out.has(key)) out.set(key, localMap.get(key) ?? null);
  }
  return out;
}

/** Adds official game art + trophy description/rarity to received/sent challenges. */
export async function enrichChallenges(user: any, data: any, lang = 'es') {
  const uid = Number(user.id);
  const incoming = Array.isArray(data?.incoming) ? data.incoming : [];
  const outgoing = Array.isArray(data?.outgoing) ? data.outgoing : [];
  const all = [...incoming, ...outgoing];
  const appids = [...new Set(all.map((c: any) => Number(c.appid)).filter((id: number) => Number.isFinite(id) && id > 0))];
  const artMap = await resolveGameArtBatch(appids, lang).catch(() => new Map<number, any>());
  const keys = [...new Set(all.filter((c: any) => c.targetType === 'achievement' && c.targetApiname).map((c: any) => `${Number(c.appid)}|${String(c.targetApiname)}`))] as string[];
  const entries = keys.map((key) => { const [a, ap] = key.split('|'); return { appid: Number(a), apiname: ap }; });
  const infoMap = await challengeTargetInfoBatch(entries, lang).catch(() => new Map<string, any | null>());
  const dec = (c: any) => {
    const appid = Number(c.appid);
    const art = artMap.get(appid) || null;
    let targetDescription = String(c.targetDescription || '');
    let targetGlobalPercent = c.targetGlobalPercent != null ? Number(c.targetGlobalPercent) : null;
    let targetIcon = c.targetIcon || null;
    let viewerUnlocked = false;
    if (c.targetType === 'achievement' && c.targetApiname) {
      const info = infoMap.get(`${appid}|${String(c.targetApiname)}`) || null;
      if (info) {
        if (!targetDescription && info.description) targetDescription = String(info.description);
        if (targetGlobalPercent == null && info.globalPercent != null) targetGlobalPercent = Number(info.globalPercent);
        if (!targetIcon && info.icon) targetIcon = String(info.icon);
      }
      viewerUnlocked = !!get('SELECT 1 AS x FROM user_achievements WHERE user_id = ? AND appid = ? AND apiname = ?', uid, appid, String(c.targetApiname));
    } else if (c.targetType === 'platinum') {
      const st: any = get('SELECT total, earned FROM game_sync_state WHERE user_id = ? AND appid = ?', uid, appid);
      viewerUnlocked = !!(st && Number(st.total) > 0 && Number(st.earned) >= Number(st.total));
    }
    return {
      ...c,
      appid,
      gameName: c.gameName || art?.name || `App ${appid}`,
      coverImage: c.gameCover || art?.cover_image || null,
      headerImage: c.gameHeader || art?.header_image || null,
      cardImage: c.gameCard || art?.card_image || null,
      heroImage: c.gameHero || art?.hero_image || null,
      iconUrl: c.gameIcon || art?.icon_url || null,
      targetIcon,
      targetDescription,
      targetGlobalPercent,
      viewerUnlocked,
    };
  };
  return { ...data, incoming: incoming.map(dec), outgoing: outgoing.map(dec) };
}

// ---------- Challenges (demo dataset with the same shape as the Worker payload) ----------
let demoScreenshotPngCache: string | null = null;

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

/** Demo screenshot as a real PNG: demo mode accepts the same JPEG/PNG/WebP family the Worker validates (no SVG). */
function demoTinyScreenshot(): string {
  if (demoScreenshotPngCache) return demoScreenshotPngCache;
  const w = 320;
  const h = 180;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = y * (w * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < w; x++) {
      const border = x < 4 || y < 4 || x >= w - 4 || y >= h - 4;
      const inner = x > w * 0.28 && x < w * 0.72 && y > h * 0.2 && y < h * 0.8;
      const gold = border || inner;
      const p = row + 1 + x * 3;
      if (gold) {
        raw[p] = 0xd9; raw[p + 1] = 0xb3; raw[p + 2] = 0x6c;
      } else {
        const ty = y / h;
        raw[p] = Math.round(42 * (1 - ty) + 18 * ty);
        raw[p + 1] = Math.round(14 * (1 - ty) + 7 * ty);
        raw[p + 2] = Math.round(23 * (1 - ty) + 10 * ty);
      }
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  demoScreenshotPngCache = 'data:image/png;base64,' + png.toString('base64');
  return demoScreenshotPngCache;
}

function demoChallengesState(user: any): { nextId: number; items: any[] } {
  const cached = cacheGet('demochallenges:v1', LONG_CACHE);
  if (cached && Array.isArray(cached.items)) return cached;
  const me = selfRow(user);
  const f = friendRows(Number(user.id));
  if (!f.length) return { nextId: 1, items: [] };
  const now = nowSec();
  const fr = (i: number) => f[i % f.length];
  const mk = (i: number) => ({
    friend_steamid: String(fr(i).friend_steamid),
    persona_name: fr(i).persona_name || `Demo friend ${i + 1}`,
    avatar_url: fr(i).avatar_url || null,
  });
  const a = mk(0);
  const b = mk(1);
  const c = mk(2);
  const hades = demoGameRow(1145360, 'Hades');
  const elden = demoGameRow(1245620, 'ELDEN RING');
  const hollow = demoGameRow(367520, 'Hollow Knight');
  const state = {
    nextId: 4,
    items: [
      {
        id: 1, direction: 'incoming', fromSteamid: a.friend_steamid, toSteamid: me.friend_steamid,
        appid: hades.appid, gameName: hades.name, targetType: 'platinum', targetApiname: null, targetName: 'Platino', targetIcon: null,
        message: '¿Te atreves a sacar el platino antes que yo? 😤',
        fromName: a.persona_name, fromAvatar: a.avatar_url, toName: me.persona_name, toAvatar: me.avatar_url,
        status: 'open', createdAt: now - 5 * 3600, completedAt: null, seen: false, replies: [],
      },
      {
        id: 2, direction: 'outgoing', fromSteamid: me.friend_steamid, toSteamid: b.friend_steamid,
        appid: elden.appid, gameName: elden.name, targetType: 'achievement', targetApiname: 'ach_radahn', targetName: 'Derrota a Radahn', targetIcon: null,
        targetDescription: 'Derrota a Radahn, el Azote de las Estrellas, en Caelid.', targetGlobalPercent: 43.2,
        message: 'A ver si puedes con él sin invocar.',
        fromName: me.persona_name, fromAvatar: me.avatar_url, toName: b.persona_name, toAvatar: b.avatar_url,
        status: 'completed', createdAt: now - 2 * 86400, completedAt: now - 20 * 3600, seen: false,
        replies: [{
          id: 1, fromSteamid: b.friend_steamid, fromName: b.persona_name, fromAvatar: b.avatar_url,
          message: 'Hecho. Ahí va la captura, sin summons y con el nivel bajo.', createdAt: now - 20 * 3600,
          screenshotDataUrl: demoTinyScreenshot(),
        }],
      },
      {
        id: 3, direction: 'outgoing', fromSteamid: me.friend_steamid, toSteamid: c.friend_steamid,
        appid: hollow.appid, gameName: hollow.name, targetType: 'achievement', targetApiname: 'ach_pantheon', targetName: 'Final verdadero', targetIcon: null,
        targetDescription: 'Completa el Panteón de Hallownest y derrota a Absolute Radiance.', targetGlobalPercent: 11.8,
        message: 'Sin charm de invasión, va.',
        fromName: me.persona_name, fromAvatar: me.avatar_url, toName: c.persona_name, toAvatar: c.avatar_url,
        status: 'open', createdAt: now - 9 * 3600, completedAt: null, seen: true, replies: [],
      },
    ],
  };
  cacheSet('demochallenges:v1', state);
  return state;
}

function saveDemoChallenges(state: any) {
  cacheSet('demochallenges:v1', state);
}

function serializeDemoChallenge(c: any) {
  const replies = (c.replies || []).map((r: any) => ({
    id: Number(r.id), fromSteamid: r.fromSteamid, fromName: r.fromName, fromAvatar: r.fromAvatar || null,
    message: r.message || '', hasScreenshot: !!r.screenshotDataUrl, createdAt: Number(r.createdAt || 0),
  }));
  return { ...c, replies };
}

function demoUnread(state: any) {
  const incoming = state.items.filter((c: any) => c.direction === 'incoming' && !c.seen).length;
  const replies = state.items.filter((c: any) => c.direction === 'outgoing' && !c.seen).length;
  return { incoming, replies, total: incoming + replies };
}

export function getDemoChallenges(user: any) {
  const state = demoChallengesState(user);
  const incoming = state.items.filter((c: any) => c.direction === 'incoming').map(serializeDemoChallenge).sort((a: any, b: any) => b.createdAt - a.createdAt);
  const outgoing = state.items.filter((c: any) => c.direction === 'outgoing').map(serializeDemoChallenge).sort((a: any, b: any) => b.createdAt - a.createdAt);
  return { incoming, outgoing, unread: demoUnread(state) };
}

export function getDemoChallengeSummary(user: any) {
  return { unread: demoUnread(demoChallengesState(user)) };
}

export function createDemoChallenge(user: any, payload: any): { ok: boolean; id?: number; error?: string } {
  const state = demoChallengesState(user);
  const me = selfRow(user);
  const target = get('SELECT * FROM friends WHERE user_id = ? AND friend_steamid = ?', user.id, String(payload.toSteamid || ''));
  if (!target) return { ok: false, error: 'Friend not found' };
  const appid = Number(payload.appid || 0);
  if (!appid) return { ok: false, error: 'Invalid appid' };
  const targetType = payload.targetType === 'platinum' ? 'platinum' : (payload.targetType === 'achievement' ? 'achievement' : '');
  if (!targetType) return { ok: false, error: 'Invalid target' };
  const targetName = String(payload.targetName || (targetType === 'platinum' ? 'Platino' : '')).slice(0, 220);
  if (!targetName) return { ok: false, error: 'Target name required' };
  const targetApiname = targetType === 'achievement' ? String(payload.targetApiname || '') || null : null;
  const dup = state.items.find((c: any) => c.direction === 'outgoing' && c.toSteamid === target.friend_steamid && c.appid === appid && c.targetType === targetType && (c.targetApiname || '') === (targetApiname || '') && c.status === 'open');
  if (dup) return { ok: false, error: 'You already have an open challenge for this' };
  const art = gameArt(appid);
  const gp = Number(payload.targetGlobalPercent);
  const targetGlobalPercent = Number.isFinite(gp) && gp >= 0 && gp <= 100 ? Math.round(gp * 10) / 10 : null;
  const id = state.nextId++;
  state.items.push({
    id, direction: 'outgoing', fromSteamid: me.friend_steamid, toSteamid: String(target.friend_steamid),
    appid, gameName: art?.name || String(payload.gameName || `App ${appid}`).slice(0, 200),
    gameCover: art?.cover_image || null, gameHeader: art?.header_image || null, gameIcon: art?.icon_url || null,
    targetType, targetApiname, targetName, targetIcon: payload.targetIcon || null,
    targetDescription: String(payload.targetDescription || '').slice(0, 600), targetGlobalPercent,
    message: String(payload.message || '').slice(0, 500),
    fromName: me.persona_name, fromAvatar: me.avatar_url, toName: target.persona_name || 'Steam friend', toAvatar: target.avatar_url || null,
    status: 'open', createdAt: nowSec(), completedAt: null, seen: true, replies: [],
  });
  saveDemoChallenges(state);
  return { ok: true, id };
}

export function replyDemoChallenge(user: any, challengeId: number, payload: any): { ok: boolean; id?: number; error?: string; code?: string; status?: string } {
  const state = demoChallengesState(user);
  const me = selfRow(user);
  const c = state.items.find((x: any) => Number(x.id) === Number(challengeId));
  if (!c) return { ok: false, error: 'Challenge not found', code: 'challenge_not_found' };
  const action = payload.action == null ? 'reply' : String(payload.action);
  if (action !== 'reply' && action !== 'decline') return { ok: false, error: 'Invalid action', code: 'invalid_input' };
  if (action === 'decline') {
    if (c.direction !== 'incoming') return { ok: false, error: 'Only the challenged friend can cancel this challenge', code: 'forbidden' };
    if (c.status !== 'open') return { ok: false, error: 'Challenge is no longer open', code: 'challenge_closed' };
  }
  const message = String(payload.message || '').trim().slice(0, 1000);
  const screenshot = typeof payload.screenshot === 'string' && payload.screenshot ? payload.screenshot : null;
  if (screenshot && !/^data:image\/(?:jpeg|jpg|png|webp);base64,/i.test(screenshot)) return { ok: false, error: 'Invalid screenshot', code: 'invalid_input' };
  if (screenshot && screenshot.length > 1400000) return { ok: false, error: 'Screenshot too large', code: 'screenshot_too_large' };
  if (!message && !screenshot && action !== 'decline') return { ok: false, error: 'Write a message or attach a screenshot', code: 'invalid_input' };
  const id = (c.replies || []).reduce((m: number, r: any) => Math.max(m, Number(r.id || 0)), 0) + 1;
  (c.replies ||= []).push({
    id, fromSteamid: me.friend_steamid, fromName: me.persona_name, fromAvatar: me.avatar_url,
    message, screenshotDataUrl: screenshot, createdAt: nowSec(),
  });
  if (action === 'decline') {
    c.status = 'declined'; c.completedAt = null; c.seen = true;
  } else if (c.direction === 'incoming') {
    c.seen = true; // replying never completes a challenge by itself
  } else {
    c.seen = false;
  }
  saveDemoChallenges(state);
  return { ok: true, id, status: action === 'decline' ? 'declined' : c.status };
}

export function verifyDemoChallenge(user: any, challengeId: number): { ok: boolean; error?: string; code?: string; status?: string; completedAt?: number | null } {
  const state = demoChallengesState(user);
  const c = state.items.find((x: any) => Number(x.id) === Number(challengeId) && x.direction === 'incoming');
  if (!c) return { ok: false, error: 'Challenge not found', code: 'challenge_not_found' };
  if (c.status === 'completed') return { ok: true, status: 'completed', completedAt: c.completedAt || null };
  if (c.status !== 'open') return { ok: false, error: 'Challenge is no longer open', code: 'challenge_closed' };
  const uid = Number(user.id);
  let earned = false;
  if (c.targetType === 'platinum') {
    const st: any = get('SELECT total, earned FROM game_sync_state WHERE user_id = ? AND appid = ?', uid, Number(c.appid));
    earned = !!(st && Number(st.total) > 0 && Number(st.earned) >= Number(st.total));
  } else {
    earned = !!get('SELECT 1 AS x FROM user_achievements WHERE user_id = ? AND appid = ? AND apiname = ?', uid, Number(c.appid), String(c.targetApiname || ''));
  }
  if (!earned) return { ok: false, error: 'That trophy is not unlocked on your Steam account yet', code: 'trophy_not_earned' };
  const now = nowSec();
  c.status = 'completed'; c.completedAt = now; c.seen = true;
  saveDemoChallenges(state);
  return { ok: true, status: 'completed', completedAt: now };
}

export function seenDemoChallenges(user: any, payload: any = {}) {
  const state = demoChallengesState(user);
  if (payload.incoming !== false) for (const c of state.items) if (c.direction === 'incoming') c.seen = true;
  if (payload.outgoing !== false) for (const c of state.items) if (c.direction === 'outgoing') c.seen = true;
  saveDemoChallenges(state);
}

export function deleteDemoChallenge(user: any, challengeId: number): { ok: boolean; error?: string } {
  const state = demoChallengesState(user);
  const idx = state.items.findIndex((x: any) => Number(x.id) === Number(challengeId) && x.direction === 'outgoing');
  if (idx < 0) return { ok: false, error: 'Challenge not found' };
  state.items.splice(idx, 1);
  saveDemoChallenges(state);
  return { ok: true };
}

// ---------- Demo notifications (challenges + likes on reviews) ----------
function demoNotifReadMap(): Record<string, number> {
  const raw = cacheGet('demonotifs:v1', LONG_CACHE);
  return raw && typeof raw === 'object' ? raw : {};
}

function buildDemoNotifications(user: any): any[] {
  const state = demoChallengesState(user);
  const me = selfRow(user);
  const readMap = demoNotifReadMap();
  const items: any[] = [];
  for (const c of state.items) {
    const challengeId = Number(c.id);
    if (c.direction === 'incoming') {
      const id = 100000 + challengeId * 10 + 1;
      items.push({
        id, type: 'challenge_new', actorSteamid: c.fromSteamid, actorName: c.fromName || 'Steam friend', actorAvatar: c.fromAvatar || null,
        createdAt: Number(c.createdAt || 0), read: !!c.seen || !!readMap[id],
        challengeId, gameName: c.gameName || '', targetName: c.targetName || '', challengeTargetType: c.targetType || '',
        message: c.message || '', hasScreenshot: false, href: '/retos',
      });
      continue;
    }
    const latestReply = (c.replies || []).slice().sort((a: any, b: any) => Number(b.createdAt || 0) - Number(a.createdAt || 0))[0];
    if (c.status === 'completed') {
      const id = 100000 + challengeId * 10 + 2;
      items.push({
        id, type: 'challenge_completed', actorSteamid: c.toSteamid, actorName: c.toName || 'Steam friend', actorAvatar: c.toAvatar || null,
        createdAt: Number(c.completedAt || c.createdAt || 0), read: !!c.seen || !!readMap[id],
        challengeId, gameName: c.gameName || '', targetName: c.targetName || '', challengeTargetType: c.targetType || '',
        message: latestReply?.message || '', hasScreenshot: !!latestReply?.screenshotDataUrl, href: '/retos',
      });
    } else if (c.status === 'declined') {
      const id = 100000 + challengeId * 10 + 2;
      items.push({
        id, type: 'challenge_declined', actorSteamid: c.toSteamid, actorName: c.toName || 'Steam friend', actorAvatar: c.toAvatar || null,
        createdAt: Number(latestReply?.createdAt || c.createdAt || 0), read: !!c.seen || !!readMap[id],
        challengeId, gameName: c.gameName || '', targetName: c.targetName || '', challengeTargetType: c.targetType || '',
        message: latestReply?.message || '', hasScreenshot: !!latestReply?.screenshotDataUrl, href: '/retos',
      });
    } else if (latestReply) {
      const id = 100000 + challengeId * 10 + 2;
      items.push({
        id, type: 'challenge_reply', actorSteamid: latestReply.fromSteamid, actorName: latestReply.fromName || 'Steam friend',
        actorAvatar: latestReply.fromAvatar || null, createdAt: Number(latestReply.createdAt || 0), read: !!c.seen || !!readMap[id],
        challengeId, gameName: c.gameName || '', targetName: c.targetName || '', challengeTargetType: c.targetType || '',
        message: latestReply.message || '', hasScreenshot: !!latestReply.screenshotDataUrl, href: '/retos',
      });
    }
  }
  const friend = friendRows(Number(user.id))[0];
  if (friend) {
    const id = 900001;
    items.push({
      id, type: 'review_like', actorSteamid: String(friend.friend_steamid), actorName: friend.persona_name || 'Steam friend',
      actorAvatar: friend.avatar_url || null, createdAt: nowSec() - 3 * 3600, read: !!readMap[id],
      challengeId: null, gameName: 'Hades', href: '/juegos/1145360',
      reviewTargetType: 'steam', reviewTargetId: '1145360', reviewSteamid: me.friend_steamid,
    });
  }
  return items.sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0) || Number(b.id) - Number(a.id));
}

export function getDemoNotifications(user: any, opts: { limit?: number; before?: string | null } = {}) {
  const all = buildDemoNotifications(user);
  const limit = Math.min(50, Math.max(1, Math.trunc(Number(opts.limit) || 30)));
  let list = all;
  const m = /^(\d+)\|(\d+)$/.exec(String(opts.before || ''));
  if (m) {
    const bc = Number(m[1]); const bi = Number(m[2]);
    list = all.filter((n) => n.createdAt < bc || (n.createdAt === bc && n.id < bi));
  }
  const page = list.slice(0, limit);
  const hasMore = list.length > limit;
  const last = page[page.length - 1];
  return {
    unread: all.filter((n) => !n.read).length,
    items: page, hasMore, nextBefore: hasMore && last ? `${last.createdAt}|${last.id}` : null,
  };
}

export function getDemoNotificationSummary(user: any) {
  const all = buildDemoNotifications(user);
  return { unread: all.filter((n) => !n.read).length };
}

export function seenDemoNotifications(user: any, payload: { all?: boolean; ids?: number[] } = {}) {
  const all = buildDemoNotifications(user);
  const readMap = demoNotifReadMap();
  const state = demoChallengesState(user);
  let targets: any[] = [];
  if (payload.all === true) targets = all;
  else if (Array.isArray(payload.ids)) {
    const ids = new Set(payload.ids.map(Number).filter((n) => Number.isFinite(n)));
    targets = all.filter((n) => ids.has(Number(n.id)));
  }
  for (const n of targets) {
    readMap[String(n.id)] = 1;
    if (n.challengeId) {
      const c = state.items.find((x: any) => Number(x.id) === Number(n.challengeId));
      if (c) {
        if (payload.all === true) c.seen = true;
        else if (n.type === 'challenge_new' && c.direction === 'incoming') c.seen = true;
        else if (n.type !== 'challenge_new' && c.direction === 'outgoing') c.seen = true;
      }
    }
  }
  cacheSet('demonotifs:v1', readMap);
  if (payload.all === true) {
    for (const c of state.items) c.seen = true;
  }
  saveDemoChallenges(state);
  return { unread: buildDemoNotifications(user).filter((n) => !n.read).length };
}

export function getDemoChallengeScreenshot(user: any, challengeId: number, replyId: number): { contentType: string; bytes: Buffer } | null {
  const state = demoChallengesState(user);
  const c = state.items.find((x: any) => Number(x.id) === Number(challengeId));
  if (!c) return null;
  const r = (c.replies || []).find((x: any) => Number(x.id) === Number(replyId));
  const dataUrl = r?.screenshotDataUrl;
  if (typeof dataUrl !== 'string') return null;
  const m = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/i.exec(dataUrl);
  if (!m) return null;
  return { contentType: m[1], bytes: Buffer.from(m[2], 'base64') };
}

// ---------- Tradable cards demo set ----------
export const DEMO_CARD_APPS: Record<number, string[]> = {
  1145360: ['Achilles', 'Artemis', 'Ms. Dusa', 'Lord Hades', 'Megaera', 'Nyx', 'Poseidon', 'Thanatos'],
  1245620: ['Malenia', 'Radahn', 'Ranni', 'Rykard', 'Mohg', 'Godfrey', 'Maliketh', 'Morgott'],
  730: ['Anarchist', 'Balkan', 'FBI', 'IDF', 'Phoenix', 'Sabre'],
  413150: ['Abigail', 'Haley', 'Leah', 'Penny', 'Robin', 'Sandy', 'Shane', 'Wizard'],
  367520: ['The Knight', 'Hornet', 'Grimm', 'Quirrel', 'Tiso', 'Zote'],
  292030: ['Geralt', 'Ciri', 'Yennefer', 'Triss', 'Dandelion', 'Eredin'],
};

export function getDemoTradingCards(appid: number): { owned: number; total: number; cards: { name: string; image: string | null; owned: boolean; position: string }[] } | null {
  const names = DEMO_CARD_APPS[appid];
  if (!names) return null;
  const cards = names.map((name, i) => ({
    name, image: null as string | null, owned: i < Math.max(1, Math.ceil(names.length * 0.375)),
    position: `${i + 1} of ${names.length}, Series 1`,
  }));
  return { owned: cards.filter((c) => c.owned).length, total: cards.length, cards };
}

// Cleanup helper used by tests / account deletion if ever needed.
export function clearDemoSocial(): void {
  run("DELETE FROM app_cache WHERE key IN ('demoreviews:v1','demochallenges:v1','demolikes:v1','demonotifs:v1')");
}
