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

export function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function apiUrl(path: string, params: Record<string, string | number | undefined>): string {
  // Con Güire Cloud configurado, las llamadas pasan por el Worker (allí vive la API key).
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
  // Sin juegos o perfil privado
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

export async function getPlayerAchievements(steamid: string, appid: number): Promise<any[] | null> {
  const j = await fetchJson(apiUrl('/ISteamUserStats/GetPlayerAchievements/v0001/', {
    steamid, appid, l: 'spanish', format: 'json',
  }));
  if (!j || !j.playerstats || !j.playerstats.success) return null;
  return Array.isArray(j.playerstats.achievements) ? j.playerstats.achievements : null;
}

export async function getSchemaForGame(appid: number): Promise<any[]> {
  const j = await fetchJson(apiUrl('/ISteamUserStats/GetSchemaForGame/v2/', { appid, l: 'spanish' }));
  const ach = j?.game?.availableGameStats?.achievements;
  return Array.isArray(ach) ? ach : [];
}

export async function getGlobalAchievementPercentages(appid: number): Promise<Record<string, number>> {
  // Método oficial: GetGlobalAchievementPercentagesForApp (recibe gameid, no appid)
  const j = await fetchJson(apiUrl('/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v0002/', { gameid: appid }));
  const list = j?.achievementpercentages?.achievements || [];
  const out: Record<string, number> = {};
  for (const a of list) out[a.name] = Number(a.percent);
  return out;
}

// ---------- Store (endpoints públicos de la tienda; sin key) ----------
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

// Appids de referencia (de pago y disponibles en casi todo el mundo) para descubrir la moneda de un país.
const CURRENCY_REF_APPIDS = [1145350, 1245620, 413150, 292030, 1086940];

/** Moneda ISO-4217 que devuelve la tienda de Steam para un país (p. ej. PE→PEN, US→USD, ES→EUR). */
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

// ---------- StoreBrowse (arte oficial, incluye juegos con assets hasheados) ----------
export type StoreItem = {
  appid: number;
  name?: string;
  assets?: Record<string, any>;
  [key: string]: any;
};

/** URL completa de un asset de StoreBrowse (p. ej. library_capsule, library_hero). */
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
};

/**
 * Consulta por lotes la información, precios y/o assets oficiales de la tienda (sin clave de API).
 * `country` elige la tienda/región (p. ej. VE devuelve precios en USD; PE en PEN).
 */
export async function getStoreItems(appids: number[], opts: StoreItemsOpts = {}): Promise<Map<number, StoreItem> | null> {
  const out = new Map<number, StoreItem>();
  const ids = [...new Set(appids.map(Number).filter((id) => Number.isInteger(id) && id > 0 && id < 900000000))];
  if (!ids.length) return out;
  const country = /^[A-Za-z]{2}$/.test(String(opts.country || '')) ? String(opts.country).toUpperCase() : 'PE';
  const language = opts.language || 'spanish';
  const dataRequest = { include_assets: opts.assets !== false, include_basic_info: opts.basic !== false };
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
