import { STEAM_API_KEY, CLOUD_URL } from './env.ts';

const API_BASE = 'https://api.steampowered.com';
const STORE_BASE = 'https://store.steampowered.com';

async function fetchJson(url: string, opts: any = {}, tries = 3, timeoutMs = 20000): Promise<any> {
  let lastErr: any = null;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(timeoutMs) });
      if (res.status === 429 || res.status === 503) {
        await sleep(1200 * (i + 1));
        lastErr = new Error(`HTTP ${res.status}`);
        continue;
      }
      if (!res.ok) {
        lastErr = new Error(`HTTP ${res.status}`);
        if (res.status >= 500) { await sleep(600 * (i + 1)); continue; }
        return null;
      }
      return await res.json();
    } catch (e: any) {
      lastErr = e;
      await sleep(500 * (i + 1));
    }
  }
  if (lastErr) console.warn('[steam] request failed:', lastErr.message);
  return null;
}

/** Like fetchJson, but keeps the JSON body of 4xx responses (Steam reports privacy/no-stats there). */
async function fetchSteamResult(url: string, tries = 2, timeoutMs = 15000): Promise<{ status: number; data: any }> {
  let last: { status: number; data: any } = { status: 0, data: null };
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
      let data: any = null;
      try { data = await res.json(); } catch { data = null; }
      if (res.status === 429 || res.status === 503) {
        last = { status: res.status, data };
        await sleep(1200 * (i + 1));
        continue;
      }
      if (res.ok) return { status: res.status, data };
      if (res.status >= 500) {
        last = { status: res.status, data };
        await sleep(600 * (i + 1));
        continue;
      }
      return { status: res.status, data };
    } catch {
      last = { status: 0, data: null };
      await sleep(500 * (i + 1));
    }
  }
  return last;
}

export function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function apiUrl(path: string, params: Record<string, string | number | undefined>): string {
  // With Güire Cloud configured, calls go through the Worker (the API key lives there).
  const u = CLOUD_URL ? new URL(`${CLOUD_URL}/steam${path}`) : new URL(API_BASE + path);
  if (!CLOUD_URL) u.searchParams.set('key', STEAM_API_KEY);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined) u.searchParams.set(k, String(v));
  }
  return u.toString();
}

export async function getPlayerSummaries(steamids: string[]): Promise<any[]> {
  if (!steamids.length) return [];
  const out: any[] = [];
  for (let i = 0; i < steamids.length; i += 100) {
    const chunk = steamids.slice(i, i + 100);
    const j = await fetchJson(apiUrl('/ISteamUser/GetPlayerSummaries/v0002/', { steamids: chunk.join(',') }));
    out.push(...(j?.response?.players || []));
  }
  return out;
}

export async function getOwnedGames(steamid: string, includePlayedFree = true): Promise<any[] | null> {
  const j = await fetchJson(apiUrl('/IPlayerService/GetOwnedGames/v0001/', {
    steamid, include_appinfo: 1, include_played_free_games: includePlayedFree ? 1 : 0, format: 'json',
  }));
  if (!j || !j.response) return null;
  if (Array.isArray(j.response.games)) return j.response.games;
  // A public library with no games (or no paid games when include_played_free_games=0) returns
  // `game_count: 0` with no `games` array. A private profile / failed lookup returns `{}` (no game_count).
  if (j.response.game_count !== undefined) return [];
  return null;
}

export async function getRecentlyPlayed(steamid: string): Promise<any[]> {
  const j = await fetchJson(apiUrl('/IPlayerService/GetRecentlyPlayedGames/v0001/', {
    steamid, format: 'json',
  }));
  return j?.response?.games || [];
}

export async function getBadges(steamid: string): Promise<any | null> {
  const j = await fetchJson(apiUrl('/IPlayerService/GetBadges/v0001/', { steamid, format: 'json' }));
  return j?.response || null;
}

export async function getFriendList(steamid: string): Promise<any[] | null> {
  const j = await fetchJson(apiUrl('/ISteamUser/GetFriendList/v0001/', {
    steamid, relationship: 'friend', format: 'json',
  }));
  return j?.friendslist?.friends || null;
}

export async function getPlayerBans(steamid: string): Promise<any | null> {
  const j = await fetchJson(apiUrl('/ISteamUser/GetPlayerBans/v1/', { steamids: steamid }));
  return j?.players?.[0] || null;
}

export type PlayerAchievementsResult = {
  ok: boolean;
  reason: 'ok' | 'private' | 'no_stats' | 'unavailable';
  achievements: any[] | null;
};

export async function getPlayerAchievementsResult(steamid: string, appid: number): Promise<PlayerAchievementsResult> {
  const r = await fetchSteamResult(apiUrl('/ISteamUserStats/GetPlayerAchievements/v0001/', {
    steamid, appid, l: 'english', format: 'json',
  }));
  const ps = r.data?.playerstats;
  if (ps && ps.success && Array.isArray(ps.achievements)) return { ok: true, reason: 'ok', achievements: ps.achievements };
  const error = String(ps?.error || '').toLowerCase();
  if (r.status === 403 || /not public|private|profile/.test(error)) return { ok: false, reason: 'private', achievements: null };
  if (/no stats|does not have stats|no achievements|no stats for/.test(error)) return { ok: false, reason: 'no_stats', achievements: null };
  return { ok: false, reason: 'unavailable', achievements: null };
}

export async function getPlayerAchievements(steamid: string, appid: number): Promise<any[] | null> {
  const r = await getPlayerAchievementsResult(steamid, appid);
  return r.ok ? r.achievements : null;
}

export async function getSchemaForGame(appid: number, lang = 'english'): Promise<any[]> {
  const j = await fetchJson(apiUrl('/ISteamUserStats/GetSchemaForGame/v2/', { appid, l: lang }));
  const ach = j?.game?.availableGameStats?.achievements;
  return Array.isArray(ach) ? ach : [];
}

export async function getGlobalAchievementPercentages(appid: number): Promise<Record<string, number>> {
  // Official method: GetGlobalAchievementPercentagesForApp (takes gameid, not appid)
  const j = await fetchJson(apiUrl('/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v0002/', { gameid: appid }));
  const list = j?.achievementpercentages?.achievements || [];
  const out: Record<string, number> = {};
  for (const a of list) out[a.name] = Number(a.percent);
  return out;
}

export type SteamAchievementGroup = {
  groupId: number;
  name: string;
  dlcAppid: number;
  archived: boolean;
  order: number;
};

export type SteamGameAchievement = {
  apiname: string;
  displayName: string;
  description: string;
  hidden: boolean;
  icon: string;
  iconGray: string;
  globalPercent: number | null;
  groupId: number;
  archived: boolean;
};

export type SteamGameAchievements = {
  achievements: SteamGameAchievement[];
  groups: SteamAchievementGroup[];
};

/**
 * Official Web API for achievements + Steam Achievement Sets (introduced by Steam in 2026):
 * each achievement carries a groupid, and groups describe base-game/DLC sets (localized name,
 * dlcappid, archived, order). Also returns icons and global unlock percentages in one call.
 */
export async function getGameAchievements(appid: number, language = 'english'): Promise<SteamGameAchievements | null> {
  try {
    const j = await fetchJson(apiUrl('/IPlayerService/GetGameAchievements/v0001/', { appid, language, format: 'json' }), {}, 2);
    const r = j?.response;
    if (!r || !Array.isArray(r.achievements)) return null;
    const achievements: SteamGameAchievement[] = [];
    for (const a of r.achievements) {
      const apiname = String(a?.internal_name || '');
      if (!apiname) continue;
      const pctRaw = a?.player_percent_unlocked;
      const pct = pctRaw === '' || pctRaw == null ? null : Number(pctRaw);
      achievements.push({
        apiname,
        displayName: String(a?.localized_name || apiname),
        description: String(a?.localized_desc || ''),
        hidden: !!a?.hidden,
        icon: String(a?.icon || ''),
        iconGray: String(a?.icon_gray || ''),
        globalPercent: pct != null && Number.isFinite(pct) ? pct : null,
        groupId: Number(a?.groupid || 0) || 0,
        archived: !!a?.archived,
      });
    }
    const groups: SteamAchievementGroup[] = (Array.isArray(r.groups) ? r.groups : []).map((g: any) => ({
      groupId: Number(g?.groupid || 0) || 0,
      name: String(g?.localized_name || ''),
      dlcAppid: Number(g?.dlcappid || 0) || 0,
      archived: !!g?.archived,
      order: Number(g?.order || 0) || 0,
    }));
    return { achievements, groups };
  } catch {
    return null;
  }
}

// ---------- Store (public store endpoints; no key) ----------
let storeNextAt = 0;
async function storeThrottle(ms = 130) {
  const t = Date.now();
  if (t < storeNextAt) await sleep(storeNextAt - t);
  storeNextAt = Date.now() + ms;
}

export async function getAppDetails(appid: number, cc = 'US', lang = 'spanish'): Promise<any | null> {
  await storeThrottle();
  const country = /^[A-Za-z]{2}$/.test(cc) ? cc.toLowerCase() : 'us';
  const url = `${STORE_BASE}/api/appdetails?appids=${appid}&cc=${country}&l=${lang}`;
  const j = await fetchJson(url, {}, 2);
  const entry = j?.[String(appid)];
  if (!entry || !entry.success || !entry.data) return null;
  return entry.data;
}

// Reference appids (paid and available almost worldwide) to discover a country's currency.
const CURRENCY_REF_APPIDS = [1145350, 1245620, 413150, 292030, 1086940];

/** ISO-4217 currency returned by the Steam store for a country (e.g. PE→PEN, US→USD, ES→EUR). */
export async function getStoreCurrency(country: string): Promise<string | null> {
  const cc = String(country || '').toLowerCase();
  if (!/^[a-z]{2}$/.test(cc)) return null;
  for (const appid of CURRENCY_REF_APPIDS) {
    await storeThrottle();
    const url = `${STORE_BASE}/api/appdetails?appids=${appid}&cc=${cc}&l=spanish`;
    const j = await fetchJson(url, {}, 1, 8000);
    const entry = j?.[String(appid)];
    const cur = entry?.data?.price_overview?.currency;
    if (typeof cur === 'string' && /^[A-Z]{3}$/.test(cur)) return cur;
  }
  return null;
}

// ---------- StoreBrowse (official art, includes games with hashed assets) ----------
export type StoreItem = {
  appid: number;
  name?: string;
  assets?: Record<string, any>;
  [key: string]: any;
};

/** Full URL of a StoreBrowse asset (e.g. library_capsule, library_hero). */
export function storeAssetUrl(item: any, key: string): string | null {
  const assets = item?.assets;
  const fmt = assets?.asset_url_format;
  const rel = assets?.[key];
  if (!fmt || typeof fmt !== 'string' || !rel || typeof rel !== 'string') return null;
  if (/^https?:\/\//i.test(rel)) return rel;
  if (fmt.includes('..') || rel.includes('..')) return null;
  return `https://shared.akamai.steamstatic.com/store_item_assets/${fmt.replace('${FILENAME}', rel)}`;
}

export type StoreItemsOpts = {
  country?: string;
  language?: string;
  assets?: boolean;
  basic?: boolean;
  strict?: boolean;
  reviews?: boolean;
};

/**
 * Batch-queries official store information, prices, and/or assets (no API key).
 * `country` selects the store/region (e.g. VE returns USD prices; PE returns PEN).
 */
export async function getStoreItems(appids: number[], opts: StoreItemsOpts = {}): Promise<Map<number, StoreItem> | null> {
  const out = new Map<number, StoreItem>();
  const ids = [...new Set(appids.map(Number).filter((id) => Number.isInteger(id) && id > 0 && id < 900000000))];
  if (!ids.length) return out;
  const country = /^[A-Za-z]{2}$/.test(String(opts.country || '')) ? String(opts.country).toUpperCase() : 'PE';
  const language = opts.language || 'spanish';
  const dataRequest: Record<string, any> = { include_assets: opts.assets !== false, include_basic_info: opts.basic !== false };
  if (opts.reviews) dataRequest.include_reviews = true;
  let anyOk = false;
  let allOk = true;
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    const input = JSON.stringify({
      ids: chunk.map((appid) => ({ appid })),
      context: { country_code: country, language, steam_realm: 1 },
      data_request: dataRequest,
    });
    const j = await fetchJson(apiUrl('/IStoreBrowseService/GetItems/v1/', { input_json: input }), {}, 2);
    if (!j || !j.response) { allOk = false; continue; }
    anyOk = true;
    for (const item of j.response.store_items || []) {
      const appid = Number(item?.appid);
      if (appid > 0 && item?.success !== 0) out.set(appid, item as StoreItem);
    }
  }
  if (!anyOk) return null;
  if (opts.strict && !allOk) return null;
  return out;
}

export type ReviewSummary = { score: number; label: string; pct: number; total: number };

function reviewSummaryFromItem(item: any): ReviewSummary | null {
  const r = item?.reviews?.summary_filtered || item?.reviews?.summary_language_specific;
  if (!r) return null;
  const total = Number(r.review_count || 0);
  const score = Number(r.review_score || 0);
  if (!total || !(score >= 1 && score <= 9)) return null;
  return {
    score,
    label: String(r.review_score_label || ''),
    pct: Number(r.percent_positive || 0),
    total,
  };
}

/**
 * Batch Steam store review summaries (official StoreBrowse data) for many appids at once.
 * Requests are grouped in chunks of 50 with up to 4 in flight. Returns null when Steam could
 * not be reached at all; an empty map means Steam answered but no appid has a summary.
 */
export async function getAppReviewSummaries(appids: number[]): Promise<Map<number, ReviewSummary> | null> {
  const ids = [...new Set(appids.map(Number).filter((id) => Number.isInteger(id) && id > 0 && id < 900000000))];
  const out = new Map<number, ReviewSummary>();
  if (!ids.length) return out;
  const chunks: number[][] = [];
  for (let i = 0; i < ids.length; i += 50) chunks.push(ids.slice(i, i + 50));
  let anyOk = false;
  await mapLimit(chunks, 4, async (chunk) => {
    const map = await getStoreItems(chunk, { assets: false, basic: false, reviews: true, country: 'US', language: 'english' });
    if (!map) return;
    anyOk = true;
    for (const [appid, item] of map) {
      const summary = reviewSummaryFromItem(item);
      if (summary) out.set(appid, summary);
    }
  });
  return anyOk ? out : null;
}

/** Steam store review summary for a single app (official StoreBrowse data): score 1–9, label, positive %, total reviews. */
export async function getAppReviewSummary(appid: number): Promise<ReviewSummary | null> {
  try {
    const map = await getAppReviewSummaries([appid]);
    return map?.get(Number(appid)) || null;
  } catch {
    return null;
  }
}

// ---------- Trading cards (public Steam Community badge page for the signed-in user) ----------
export type TradingCard = { name: string; image: string | null; owned: boolean; position: string };
export type TradingCardSet = { owned: number; total: number; cards: TradingCard[] };

function decodeHtmlEntities(value: string): string {
  return String(value || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => { try { return String.fromCodePoint(parseInt(h, 16)); } catch { return ''; } })
    .replace(/&#(\d+);/g, (_, d) => { try { return String.fromCodePoint(Number(d)); } catch { return ''; } })
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
}
function stripHtmlTags(value: string): string {
  return String(value || '').replace(/<[^>]*>/g, ' ');
}

/**
 * Reads the card set (owned + missing cards with names and images) from the user's public
 * Steam badge page. The page marks each card with class `owned` or `unowned`.
 */
export async function getTradingCards(steamid: string, appid: number, lang = 'english'): Promise<TradingCardSet | null> {
  if (!/^\d{17}$/.test(String(steamid || ''))) return null;
  const url = `https://steamcommunity.com/profiles/${steamid}/gamecards/${appid}/?l=${encodeURIComponent(lang)}`;
  try {
    const res = await fetch(url, {
      headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Guire/0.13', accept: 'text/html' },
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return null;
    const html = await res.text();
    const start = html.indexOf('badge_card_set_cards');
    if (start < 0) return null;
    const parts = html.slice(start).split('class="badge_card_set_card').slice(1);
    const cards: TradingCard[] = [];
    for (const raw of parts) {
      const cls = raw.match(/^\s*(owned|unowned)\b/);
      if (!cls) continue;
      const img = raw.match(/<img[^>]*class="gamecard"[^>]*src="([^"]+)"/) || raw.match(/<img[^>]*src="([^"]+)"[^>]*class="gamecard"/);
      // Owned cards include a quantity badge: <div class="badge_card_set_text_qty">(1)</div> Name
      const title = raw.match(/badge_card_set_title[^>]*>([\s\S]*?)<div\s+style="clear/i) || raw.match(/badge_card_set_title[^>]*>\s*([^<]+)/);
      if (!title) continue;
      const titleHtml = String(title[1]).replace(/<div[^>]*class="badge_card_set_text_qty"[^>]*>[\s\S]*?<\/div>/i, ' ');
      const name = decodeHtmlEntities(stripHtmlTags(titleHtml)).replace(/\s+/g, ' ').trim();
      const pos = raw.match(/<div class="badge_card_set_text ellipsis">\s*([\s\S]*?)<\/div>/);
      const position = pos ? decodeHtmlEntities(stripHtmlTags(pos[1])).replace(/\s+/g, ' ').trim() : '';
      const image = img ? decodeHtmlEntities(img[1]).trim() : null;
      cards.push({
        name: name || position || 'Card',
        image: image && /^https:\/\//i.test(image) ? image : null,
        owned: cls[1] === 'owned',
        position,
      });
      if (cards.length >= 40) break;
    }
    if (!cards.length) return null;
    return { owned: cards.filter((c) => c.owned).length, total: cards.length, cards };
  } catch (e: any) {
    console.warn('[steam] trading cards failed:', e?.message || e);
    return null;
  }
}

export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let idx = 0;
  async function worker() {
    while (true) {
      const i = idx++;
      if (i >= items.length) return;
      try { out[i] = await fn(items[i], i); } catch (e) { console.warn('[mapLimit]', e); }
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, () => worker());
  await Promise.all(workers);
  return out;
}
