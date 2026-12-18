import { all, run, nowSec } from './db.ts';
import { getStoreItems, storeAssetUrl } from './steam.ts';

const inflight = new Set<number>();
const ART_TTL = 14 * 86400;
const ART_SCHEMA = 3; // v3: vertical cover + lightweight card (header_2x) + 1920 hero
let queue: Promise<void> = Promise.resolve();

/** true if background_raw is a real high-resolution background (not the generic store placeholder). */
export function isRealHero(url?: string | null): url is string {
  if (!url) return false;
  if (/\/images\/storepagebackground\//.test(url)) return false;
  return true;
}

function needsArt(g: any, now: number, force: boolean): boolean {
  if (!g || inflight.has(Number(g.appid))) return false;
  if (force) return true;
  // Old art version (no vertical cover/lightweight card): refresh once via StoreBrowse.
  if (Number(g.art_version || 0) < ART_SCHEMA) return true;
  // If we already have a vertical cover, card, and hero background, there is no need to query the store again.
  if (g.cover_image && g.card_image && g.hero_image) return false;
  if (g.art_fetched_at && now - Number(g.art_fetched_at) < ART_TTL) return false;
  return true;
}

/**
 * Fills in official vertical cover, header, and hero background using StoreBrowse in batches.
 * Essential for new games with hashed assets (Death Stranding 2, Control Resonant,
 * EA FC 27…), whose classic library_600x900.jpg URLs return 404.
 */
export async function ensureGameArt(appids: number[], opts: { force?: boolean } = {}): Promise<void> {
  const now = nowSec();
  const ids = [...new Set(appids.map(Number).filter((id) => Number.isFinite(id) && id > 0 && id < 900000000))];
  if (!ids.length) return;

  const todo: number[] = [];
  for (let i = 0; i < ids.length; i += 400) {
    const chunk = ids.slice(i, i + 400);
    const placeholders = chunk.map(() => '?').join(',');
    const rows = all(`SELECT appid, cover_image, card_image, hero_image, art_fetched_at, art_version FROM games WHERE appid IN (${placeholders})`, ...chunk);
    const byId = new Map<number, any>();
    for (const r of rows) byId.set(Number(r.appid), r);
    for (const id of chunk) {
      const g = byId.get(id);
      if (g && needsArt(g, now, !!opts.force)) todo.push(id);
    }
  }
  if (!todo.length) return;

  for (const id of todo) inflight.add(id);
  try {
    const items = await getStoreItems(todo);
    if (!items) return; // Network error: retry later without setting art_fetched_at.
    const fetchedAt = nowSec();
    for (const appid of todo) {
      const item = items.get(appid);
      if (!item) {
        // The store did not return the game: do not repeat the query on every load.
        run('UPDATE games SET art_fetched_at = COALESCE(art_fetched_at, ?), art_version = ? WHERE appid = ?', fetchedAt, ART_SCHEMA, appid);
        continue;
      }
      const cover = storeAssetUrl(item, 'library_capsule') || storeAssetUrl(item, 'library_capsule_2x');
      // Home card/hero: header_2x (920×430) is sharp and weighs 3-5 times less than library_hero.
      const card = storeAssetUrl(item, 'header_2x') || storeAssetUrl(item, 'header') || storeAssetUrl(item, 'library_hero');
      const hero = storeAssetUrl(item, 'library_hero') || storeAssetUrl(item, 'library_hero_2x') || storeAssetUrl(item, 'raw_page_background');
      const header = storeAssetUrl(item, 'header') || storeAssetUrl(item, 'header_2x');
      run(
        `UPDATE games SET
           cover_image = COALESCE(?, cover_image),
           card_image = COALESCE(?, card_image),
           hero_image = COALESCE(?, hero_image),
           header_image = COALESCE(?, header_image),
           art_fetched_at = ?,
           art_version = ?
         WHERE appid = ?`,
        cover, card, hero, header, fetchedAt, ART_SCHEMA, appid
      );
    }
  } finally {
    for (const id of todo) inflight.delete(id);
  }
}

/** Queues art in the background so no HTTP response waits on the Steam store. */
export function queueGameArt(appids: number[]): void {
  const ids = [...new Set(appids.map(Number).filter((id) => Number.isFinite(id) && id > 0 && id < 900000000))];
  if (!ids.length) return;
  queue = queue.then(() => ensureGameArt(ids)).catch((e) => { console.warn('[art] queue', e); });
}
