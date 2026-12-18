import { all, run, nowSec } from './db.ts';
import { getStoreItems, storeAssetUrl } from './steam.ts';

const inflight = new Set<number>();
const ART_TTL = 14 * 86400;
const ART_SCHEMA = 3; // v3: portada vertical + tarjeta ligera (header_2x) + hero 1920
let queue: Promise<void> = Promise.resolve();

/** true si background_raw es un fondo real de alta resolución (no el placeholder genérico de la tienda). */
export function isRealHero(url?: string | null): url is string {
  if (!url) return false;
  if (/\/images\/storepagebackground\//.test(url)) return false;
  return true;
}

function needsArt(g: any, now: number, force: boolean): boolean {
  if (!g || inflight.has(Number(g.appid))) return false;
  if (force) return true;
  // Versión antigua del arte (sin portada vertical/tarjeta ligera): actualizar una vez con StoreBrowse.
  if (Number(g.art_version || 0) < ART_SCHEMA) return true;
  // Si ya tenemos portada vertical, tarjeta y fondo, no hace falta volver a consultar la tienda.
  if (g.cover_image && g.card_image && g.hero_image) return false;
  if (g.art_fetched_at && now - Number(g.art_fetched_at) < ART_TTL) return false;
  return true;
}

/**
 * Rellena portada vertical, cabecera y fondo hero oficiales usando StoreBrowse por lotes.
 * Imprescindible para juegos nuevos con assets hasheados (Death Stranding 2, Control Resonant,
 * EA FC 27…), cuyas URLs clásicas library_600x900.jpg devuelven 404.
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
    if (!items) return; // Error de red: se reintenta más tarde sin marcar art_fetched_at.
    const fetchedAt = nowSec();
    for (const appid of todo) {
      const item = items.get(appid);
      if (!item) {
        // La tienda no devolvió el juego: no repetir la consulta en cada carga.
        run('UPDATE games SET art_fetched_at = COALESCE(art_fetched_at, ?), art_version = ? WHERE appid = ?', fetchedAt, ART_SCHEMA, appid);
        continue;
      }
      const cover = storeAssetUrl(item, 'library_capsule') || storeAssetUrl(item, 'library_capsule_2x');
      // Tarjeta/hero de casa: header_2x (920×430) es nítido y pesa 3-5 veces menos que library_hero.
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

/** Encola el arte en segundo plano para que ninguna respuesta HTTP espere a la tienda de Steam. */
export function queueGameArt(appids: number[]): void {
  const ids = [...new Set(appids.map(Number).filter((id) => Number.isFinite(id) && id > 0 && id < 900000000))];
  if (!ids.length) return;
  queue = queue.then(() => ensureGameArt(ids)).catch((e) => { console.warn('[art] queue', e); });
}
