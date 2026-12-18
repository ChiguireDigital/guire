import { get, run, nowSec } from './db.ts';
import { getAppDetails, mapLimit } from './steam.ts';

const inflight = new Set<number>();
const ART_TTL = 3 * 86400;

/** true si background_raw es un fondo real de alta resolución (no el placeholder genérico de la tienda). */
export function isRealHero(url?: string | null): url is string {
  if (!url) return false;
  if (/\/images\/storepagebackground\//.test(url)) return false;
  return true;
}

/**
 * Asegura que los juegos tengan arte oficial (cabecera y fondo hero) obtenido de la tienda de Steam.
 * Necesario para juegos nuevos con assets hasheados (p. ej. Death Stranding 2, EA FC 27, You Know The Drill):
 * sus URLs clásicas (library_600x900.jpg / header.jpg / library_hero.jpg) no existen, pero appdetails entrega la URL real.
 */
export async function ensureGameArt(appids: number[]): Promise<void> {
  const now = nowSec();
  const todo = [...new Set(appids)]
    .filter((id) => Number.isFinite(id) && id > 0 && id < 900000000)
    .filter((id) => {
      if (inflight.has(id)) return false;
      const g: any = get('SELECT header_image, hero_image, art_fetched_at FROM games WHERE appid = ?', id);
      if (!g) return false;
      if (g.header_image && g.hero_image) return false;
      if (g.art_fetched_at && now - Number(g.art_fetched_at) < ART_TTL) return false;
      return true;
    });
  if (!todo.length) return;
  await mapLimit(todo, 3, async (appid) => {
    inflight.add(appid);
    try {
      const d = await getAppDetails(appid);
      if (d) {
        const hero = d.background_raw && d.background_raw !== d.background && isRealHero(d.background_raw) ? d.background_raw : null;
        run(
          'UPDATE games SET header_image = COALESCE(?, header_image), hero_image = COALESCE(?, hero_image), art_fetched_at = ? WHERE appid = ?',
          d.header_image || null, hero, nowSec(), appid
        );
      } else {
        // Si la tienda falló (p. ej. límite temporal), reintentar en ~6 h en vez de esperar 3 días
        run('UPDATE games SET art_fetched_at = ? WHERE appid = ?', nowSec() - ART_TTL + 6 * 3600, appid);
      }
    } catch (e) {
      console.warn('[art]', appid, e);
    } finally {
      inflight.delete(appid);
    }
  });
}
