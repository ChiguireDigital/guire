import { STEAM_API_KEY, CLOUD_URL } from './env.ts';

const API_BASE = 'https://api.steampowered.com';
const STORE_BASE = 'https://store.steampowered.com';

async function fetchJson(url: string, opts: any = {}, tries = 3): Promise<any> {
  let lastErr: any = null;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(20000) });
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

export async function getAppDetails(appid: number): Promise<any | null> {
  await storeThrottle();
  const url = `${STORE_BASE}/api/appdetails?appids=${appid}&cc=pe&l=spanish`;
  const j = await fetchJson(url, {}, 2);
  const entry = j?.[String(appid)];
  if (!entry || !entry.success || !entry.data) return null;
  return entry.data;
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
