import { CLOUD_URL } from './env.ts';
import { get, all, run, tx, nowSec, todayLima } from './db.ts';

/** Sincronización en la nube (Güire Cloud): vinculación de cuenta, eventos canónicos y borrado. */

export function cloudEnabled(): boolean {
  return !!CLOUD_URL;
}

export function getCloudSync(userId: number): { token: string; steamid: string } | null {
  if (!CLOUD_URL) return null;
  const row = get('SELECT token, steamid FROM cloud_sync WHERE user_id = ?', userId) as any;
  if (!row?.token || !row?.steamid) return null;
  return { token: String(row.token), steamid: String(row.steamid) };
}

export function hasCloudSync(userId: number): boolean {
  return !!getCloudSync(userId);
}

export function getCloudSteamId(userId: number): string | null {
  return getCloudSync(userId)?.steamid || null;
}

function openIdFields(query: Record<string, any>): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const [k, v] of Object.entries(query || {})) {
    if (k.startsWith('openid.') && v != null) fields[k] = String(v);
  }
  return fields;
}

export type CloudOpenIdResult =
  | { status: 'ok'; steamid: string; token: string }
  | { status: 'invalid' }
  | { status: 'unavailable' };

/**
 * Pide a Güire Cloud que valide la aserción OpenID contra Steam y emita el token de sincronización.
 * El Worker hace la única verificación contra Steam (evita reutilizar la aserción dos veces).
 */
export async function linkCloudFromOpenId(query: Record<string, any>): Promise<CloudOpenIdResult> {
  if (!CLOUD_URL) return { status: 'unavailable' };
  try {
    const res = await fetch(CLOUD_URL + '/auth/link', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ fields: openIdFields(query) }),
      signal: AbortSignal.timeout(15000),
    });
    if (res.status === 400 || res.status === 401 || res.status === 403) return { status: 'invalid' };
    if (!res.ok) {
      console.warn('[cloud] link falló:', res.status);
      return { status: 'unavailable' };
    }
    const j: any = await res.json();
    const steamid = String(j?.steamid || '');
    const token = String(j?.token || '');
    if (!j?.ok || !/^\d{17}$/.test(steamid) || !token.startsWith('gsc_')) {
      console.warn('[cloud] link inesperado');
      return { status: 'unavailable' };
    }
    return { status: 'ok', steamid, token };
  } catch (e: any) {
    console.warn('[cloud] link error:', e?.message || e);
    return { status: 'unavailable' };
  }
}

/** Guarda el token de sincronización emitido por Güire Cloud para el usuario local. */
export function saveCloudLink(userId: number, steamid: string, token: string): void {
  run(
    `INSERT INTO cloud_sync (user_id, steamid, token, linked_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET steamid = excluded.steamid, token = excluded.token, linked_at = excluded.linked_at`,
    userId, steamid, token, nowSec()
  );
}

/**
 * Sube los totales actuales de la biblioteca y los eventos locales; el Worker calcula los deltas
 * canónicos (sin duplicar entre dispositivos) y devuelve todos los eventos del usuario.
 * Después reemplaza play_events local por los eventos de la nube.
 */
export async function syncCloudPlaytime(userId: number, expectedSteamId?: string, opts: { skipDeltas?: boolean } = {}): Promise<boolean> {
  const sync = getCloudSync(userId);
  if (!CLOUD_URL || !sync) return false;
  if (expectedSteamId && String(expectedSteamId) !== sync.steamid) return false;
  try {
    const games = all('SELECT appid, playtime_forever FROM user_games WHERE user_id = ?', userId).map((g: any) => ({
      appid: Number(g.appid),
      minutes: Math.max(0, Math.trunc(Number(g.playtime_forever || 0))),
    })).filter((g: any) => Number.isFinite(g.appid) && g.appid > 0);
    const localEvents = all('SELECT appid, date, minutes_delta FROM play_events WHERE user_id = ?', userId).map((e: any) => ({
      appid: Number(e.appid), date: String(e.date), minutes: Math.max(0, Math.trunc(Number(e.minutes_delta || 0))),
    }));
    const res = await fetch(CLOUD_URL + '/sync/playtime', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${sync.token}` },
      // skipDeltas: la primera subida tras recuperar horas ocultas fija la línea base sin contar el histórico como horas de hoy.
      body: JSON.stringify({ date: todayLima(), games, events: localEvents, skipDeltas: opts.skipDeltas === true ? true : undefined }),
      signal: AbortSignal.timeout(8000),
    });
    if (res.status === 401) {
      // Token revocado (por ejemplo, la cuenta se eliminó desde otro dispositivo): hay que volver a vincular.
      run('DELETE FROM cloud_sync WHERE user_id = ?', userId);
      console.warn('[cloud] token revocado; se requiere volver a iniciar sesión');
      return false;
    }
    if (!res.ok) {
      console.warn('[cloud] sync falló:', res.status);
      return false;
    }
    const j: any = await res.json();
    const events: any[] = Array.isArray(j?.events) ? j.events : [];
    tx(() => {
      run('DELETE FROM play_events WHERE user_id = ?', userId);
      for (const ev of events) {
        const appid = Number(ev?.appid);
        const minutes = Math.trunc(Number(ev?.minutes || 0));
        const date = String(ev?.date || '');
        if (!appid || minutes <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
        run('INSERT OR REPLACE INTO play_events (user_id, appid, date, minutes_delta) VALUES (?, ?, ?, ?)', userId, appid, date, minutes);
      }
    });
    return true;
  } catch (e: any) {
    console.warn('[cloud] sync error:', e?.message || e);
    return false;
  }
}

/** Borra los datos de sincronización del usuario en la nube (al eliminar la cuenta). */
export async function deleteCloudAccount(userId: number): Promise<void> {
  const sync = getCloudSync(userId);
  if (CLOUD_URL && sync) {
    try {
      await fetch(CLOUD_URL + '/sync/delete', {
        method: 'POST',
        headers: { authorization: `Bearer ${sync.token}` },
        signal: AbortSignal.timeout(12000),
      });
    } catch (e: any) {
      console.warn('[cloud] delete error:', e?.message || e);
    }
  }
  try { run('DELETE FROM cloud_sync WHERE user_id = ?', userId); } catch { /* noop */ }
}
