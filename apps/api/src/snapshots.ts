import crypto from 'node:crypto';
import { CLOUD_URL } from './env.ts';
import { all, get, run, cacheGet, cacheSet } from './db.ts';
import { getCloudSync } from './cloud.ts';
import { desktopCloudHeaders } from './clientInfo.ts';
import { pricingOfUser } from './prices.ts';
import { isSuspiciousLastPlayed } from './localsteam.ts';

/**
 * Desktop → Güire Cloud snapshots for 1:1 parity with Güire Web.
 *
 * The desktop app is the canonical sync engine: it owns the Steam library with its catalog details
 * (genres, categories, official art, prices, review summaries) and all synced achievements
 * (133 games / 1,694 unlocks on the main account, including platinums and next-achievement hints).
 * The web app cannot rebuild that from Steam cheaply (one call per game), so the desktop uploads:
 *   - one compact library snapshot (only re-sent when its hash changes), and
 *   - per-game achievement state rows (only apps whose hash changed since the last successful push).
 * The cloud charges only rows that really change, so this costs almost nothing per sync.
 */

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function parseJsonArray(value: any): string[] {
  if (Array.isArray(value)) return value.map((x) => String(x)).filter(Boolean);
  if (typeof value !== 'string' || !value.trim()) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map((x) => String(x)).filter(Boolean) : [];
  } catch {
    return value.split(/[,;|]/).map((x) => x.trim()).filter(Boolean);
  }
}

function uiLanguage(userId: number): string {
  try {
    const cached = cacheGet('ui_lang:v1', 20 * 365 * 86400);
    const lang = String(cached?.language || '');
    if (['es', 'en', 'pt', 'fr', 'de'].includes(lang)) return lang;
  } catch { /* default */ }
  void userId;
  return 'es';
}

export type LibrarySnapshotGame = {
  appid: number; name: string; iconUrl: string | null;
  coverImage: string | null; cardImage: string | null; headerImage: string | null; heroImage: string | null;
  genres: string[]; categories: string[];
  shortDescription: string; releaseDate: string | null;
  isFree: boolean; isFamily: boolean; hasStats: boolean;
  priceCents: number | null; priceCurrency: string; priceInitialCents: number | null; discountPercent: number;
  playtimeMinutes: number; playtime2WeeksMinutes: number; lastPlayed: number | null;
  review: { score: number; label: string; pct: number; total: number } | null;
};

/** Static library metadata for every game the user owns (same rows the desktop library page uses). */
export function buildLibrarySnapshot(userId: number): { games: LibrarySnapshotGame[]; currency: string } {
  // Prices must come from the user's pricing context (same JOIN as desktop getKpis()/game detail):
  // game_prices for the user's store country, in that store's currency. games.price_cents is only the
  // raw store fetch (another country/currency) and made the web Home value diverge from desktop.
  const userRow = get('SELECT * FROM users WHERE id = ?', userId) as any;
  const pricing = pricingOfUser(userRow || {});
  const currency = pricing.currency;
  const reviews = new Map<number, { score: number; label: string; pct: number; total: number }>();
  try {
    const rows = all("SELECT key, payload FROM app_cache WHERE key LIKE 'steamreviews:%'");
    for (const r of rows as any[]) {
      const id = Number(String(r.key).split(':')[1]);
      if (!Number.isInteger(id) || id <= 0) continue;
      try {
        const v = JSON.parse(String(r.payload));
        if (v && Number(v.total) > 0) {
          reviews.set(id, { score: Number(v.score || 0), label: String(v.label || ''), pct: Number(v.pct || 0), total: Number(v.total || 0) });
        }
      } catch { /* ignore malformed cache rows */ }
    }
  } catch { /* cache best effort */ }

  const rows = all(
    `SELECT ug.appid, ug.playtime_forever, ug.playtime_2weeks, ug.rtime_last_played, ug.has_stats, ug.is_free, ug.is_family,
            g.name, g.icon_url, g.cover_image, g.card_image, g.header_image, g.hero_image, g.genres, g.categories,
            g.short_description, g.release_date,
            gp.price_cents AS pricing_price_cents, gp.currency AS pricing_currency,
            gp.price_initial_cents AS pricing_price_initial_cents, gp.discount_percent AS pricing_discount_percent
     FROM user_games ug JOIN games g ON g.appid = ug.appid
     LEFT JOIN game_prices gp ON gp.appid = ug.appid AND gp.country = ?
     WHERE ug.user_id = ?
     ORDER BY ug.playtime_forever DESC, g.name COLLATE NOCASE ASC`,
    pricing.country, userId
  ) as any[];
  const games: LibrarySnapshotGame[] = rows.map((r) => ({
    appid: Number(r.appid),
    name: String(r.name || `App ${r.appid}`),
    iconUrl: r.icon_url || null,
    coverImage: r.cover_image || null,
    cardImage: r.card_image || null,
    headerImage: r.header_image || null,
    heroImage: r.hero_image || null,
    genres: parseJsonArray(r.genres),
    categories: parseJsonArray(r.categories),
    shortDescription: String(r.short_description || '').slice(0, 2000),
    releaseDate: r.release_date || null,
    isFree: !!Number(r.is_free),
    isFamily: !!Number(r.is_family),
    hasStats: !!Number(r.has_stats),
    // Same value desktop receives for gp.price_cents: null = no price row for this country, 0 = free.
    priceCents: r.pricing_price_cents != null ? Number(r.pricing_price_cents) : null,
    priceCurrency: String(r.pricing_currency || currency),
    priceInitialCents: r.pricing_price_initial_cents != null ? Number(r.pricing_price_initial_cents) : null,
    discountPercent: Number(r.pricing_discount_percent || 0),
    playtimeMinutes: Number(r.playtime_forever || 0),
    playtime2WeeksMinutes: Number(r.playtime_2weeks || 0),
    // Downloads/updates bump Steam's LastPlayed without opening the game; never expose those as "last played".
    lastPlayed: Number(r.rtime_last_played || 0) > 0 && !isSuspiciousLastPlayed(Number(r.appid), Number(r.rtime_last_played || 0), Number(r.playtime_forever || 0))
      ? Number(r.rtime_last_played)
      : null,
    review: reviews.get(Number(r.appid)) || null,
  }));
  return { games, currency };
}

export type AchievementSnapshotRow = {
  appid: number; hash: string; total: number; earned: number; lastUnlock: number | null;
  nextAchievement: { apiname: string; name: string; description: string; globalPercent: number | null; hidden: boolean } | null;
  unlocks: Array<{
    apiname: string; unlockTime: number; name: string; description: string;
    iconUrl: string | null; iconGrayUrl: string | null; globalPercent: number | null; hidden: boolean;
  }>;
};

function nextLockedAchievement(userId: number, appid: number, lang: string) {
  try {
    const rows = all(
      `SELECT ac.apiname, COALESCE(ai.display_name, ac.display_name) AS display_name,
              COALESCE(ai.description, ac.description) AS description, ac.global_percent, ac.hidden
       FROM achievements_catalog ac
       LEFT JOIN user_achievements ua ON ua.user_id = ? AND ua.appid = ac.appid AND ua.apiname = ac.apiname
       LEFT JOIN achievements_i18n ai ON ai.appid = ac.appid AND ai.apiname = ac.apiname AND ai.lang = ?
       WHERE ac.appid = ? AND ua.apiname IS NULL
       ORDER BY (ac.global_percent IS NULL), ac.global_percent DESC LIMIT 1`,
      userId, lang, appid
    ) as any[];
    const a = rows[0];
    if (!a) return null;
    return {
      apiname: String(a.apiname),
      name: String(a.display_name || a.apiname),
      description: a.hidden ? '' : String(a.description || ''),
      globalPercent: a.global_percent != null ? Number(a.global_percent) : null,
      hidden: !!a.hidden,
    };
  } catch { return null; }
}

/** Per-game achievement state (same numbers as the desktop Logros page: totals, unlocks, next hint). */
export function buildAchievementRows(userId: number): AchievementSnapshotRow[] {
  const lang = uiLanguage(userId);
  let apps: any[] = [];
  try {
    apps = all("SELECT appid, total, earned FROM game_sync_state WHERE user_id = ? AND total > 0 AND (skipped_reason IS NULL OR skipped_reason NOT IN ('private', 'sin_estadisticas_publicas')) ORDER BY appid ASC", userId) as any[];
  } catch { return []; }
  if (!apps.length) return [];
  let unlockRows: any[] = [];
  try {
    unlockRows = all(
      `SELECT ua.appid, ua.apiname, ua.unlocktime,
              COALESCE(ai.display_name, ac.display_name, ua.apiname) AS display_name,
              COALESCE(ai.description, ac.description, '') AS description,
              ac.icon_url, ac.icongray_url, ac.global_percent, ac.hidden
       FROM user_achievements ua
       LEFT JOIN achievements_catalog ac ON ac.appid = ua.appid AND ac.apiname = ua.apiname
       LEFT JOIN achievements_i18n ai ON ai.appid = ua.appid AND ai.apiname = ua.apiname AND ai.lang = ?
       WHERE ua.user_id = ?`,
      lang, userId
    ) as any[];
  } catch { unlockRows = []; }
  const byApp = new Map<number, any[]>();
  for (const u of unlockRows) {
    const appid = Number(u.appid);
    const list = byApp.get(appid) || [];
    list.push({
      apiname: String(u.apiname),
      unlockTime: Number(u.unlocktime || 0),
      name: String(u.display_name || u.apiname),
      description: u.hidden ? '' : String(u.description || ''),
      iconUrl: u.icon_url || null,
      iconGrayUrl: u.icongray_url || null,
      globalPercent: u.global_percent != null ? Number(u.global_percent) : null,
      hidden: !!u.hidden,
    });
    byApp.set(appid, list);
  }
  const out: AchievementSnapshotRow[] = [];
  for (const a of apps) {
    const appid = Number(a.appid);
    const total = Number(a.total || 0);
    const earned = Math.min(total, Number(a.earned || 0));
    const unlocks = (byApp.get(appid) || []).sort((x, y) => y.unlockTime - x.unlockTime || x.apiname.localeCompare(y.apiname));
    let lastUnlock = 0;
    for (const u of unlocks) if (u.unlockTime > lastUnlock) lastUnlock = u.unlockTime;
    const nextAchievement = earned > 0 && earned < total ? nextLockedAchievement(userId, appid, lang) : null;
    const hash = sha256(JSON.stringify([total, earned, lastUnlock || null, nextAchievement, unlocks])).slice(0, 64);
    out.push({ appid, hash, total, earned, lastUnlock: lastUnlock || null, nextAchievement, unlocks });
  }
  return out;
}

const SNAPSHOT_RETRY_MS = 60 * 1000;
const lastSnapshotFail = new Map<number, number>();
const snapshotInflight = new Map<number, Promise<boolean>>();

/**
 * Pushes the library + achievement snapshots to Güire Cloud, only when something changed locally
 * (library hash / per-app achievement hash). Never throws; failures retry on the next light sync.
 */
export async function syncCloudSnapshots(userId: number): Promise<boolean> {
  const existing = snapshotInflight.get(userId);
  if (existing) return existing;
  const task = (async (): Promise<boolean> => {
    const sync = getCloudSync(userId);
    if (!CLOUD_URL || !sync) return false;
    const lastFail = lastSnapshotFail.get(userId) || 0;
    if (lastFail && Date.now() - lastFail < SNAPSHOT_RETRY_MS) return false;
    try {
      const body: any = {};

      const lib = buildLibrarySnapshot(userId);
      const libJson = JSON.stringify(lib);
      const libHash = sha256(libJson).slice(0, 64);
      const prevLibHash = cacheGet(`snapLibHash:v1:${userId}`, 400 * 86400);
      if (prevLibHash !== libHash) body.library = { hash: libHash, data: libJson };

      const rows = buildAchievementRows(userId);
      const prevMapRaw = cacheGet(`achPush:v1:${userId}`, 400 * 86400);
      const prevMap: Record<string, string> = prevMapRaw && typeof prevMapRaw === 'object' ? prevMapRaw : {};
      const nextMap: Record<string, string> = {};
      const appsOut: AchievementSnapshotRow[] = [];
      for (const r of rows) {
        nextMap[String(r.appid)] = r.hash;
        if (prevMap[String(r.appid)] !== r.hash) appsOut.push(r);
      }
      const removed = Object.keys(prevMap).filter((id) => !nextMap[id]).map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0);
      if (appsOut.length || removed.length) body.achievements = { apps: appsOut, removed };

      if (!body.library && !body.achievements) return true; // nothing changed since last successful push

      const res = await fetch(CLOUD_URL + '/sync/snapshot', {
        method: 'POST',
        headers: desktopCloudHeaders({ 'content-type': 'application/json', authorization: `Bearer ${sync.token}` }),
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(25000),
      });
      if (res.status === 401) {
        // Token revoked: the desktop must link again (same behaviour as other syncs).
        run('DELETE FROM cloud_sync WHERE user_id = ?', userId);
        return false;
      }
      if (!res.ok) {
        console.warn('[cloud] snapshot sync failed:', res.status);
        lastSnapshotFail.set(userId, Date.now());
        return false;
      }
      const j: any = await res.json().catch(() => null);
      if (!j?.ok) {
        lastSnapshotFail.set(userId, Date.now());
        return false;
      }
      if (body.library) cacheSet(`snapLibHash:v1:${userId}`, libHash);
      if (body.achievements) cacheSet(`achPush:v1:${userId}`, nextMap);
      lastSnapshotFail.delete(userId);
      return true;
    } catch (e: any) {
      console.warn('[cloud] snapshot sync error:', e?.message || e);
      lastSnapshotFail.set(userId, Date.now());
      return false;
    }
  })().finally(() => snapshotInflight.delete(userId));
  snapshotInflight.set(userId, task);
  return task;
}
