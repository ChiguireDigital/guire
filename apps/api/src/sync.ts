import { db, get, all, run, tx, nowSec, todayLima, cacheGet, cacheSet } from './db.ts';
import { syncCloudPlaytime, hasCloudSync } from './cloud.ts';
import { getLocalSteamContext } from './localsteam.ts';
import type { LocalAppPlaytime, LocalFamilyGroup } from './localsteam.ts';
import { ensureGameArt, queueGameArt } from './art.ts';
import { ensurePrices, getUserPricing } from './prices.ts';
import {
  getPlayerSummaries, getOwnedGames, getRecentlyPlayed, getBadges, getFriendList,
  getPlayerAchievements, getSchemaForGame, getGlobalAchievementPercentages, getAppDetails,
  mapLimit, sleep,
} from './steam.ts';

const running = new Set<number>();

function setSync(userId: number, status: string, progress: number, message: string, error: string | null = null) {
  run('UPDATE users SET sync_status = ?, sync_progress = ?, sync_message = ?, sync_error = ? WHERE id = ?', status, progress, message, error, userId);
}

export function isSyncRunning(userId: number) {
  return running.has(userId);
}

export function startSync(userId: number) {
  const user = get('SELECT * FROM users WHERE id = ?', userId);
  if (!user || user.is_demo) return false;
  if (running.has(userId)) return false;
  running.add(userId);
  run('UPDATE users SET sync_status = ?, sync_progress = 0, sync_message = ?, sync_error = NULL WHERE id = ?', 'running', 'Iniciando sincronización…', userId);
  runSync(userId)
    .then(() => {
      run('UPDATE users SET sync_status = ?, sync_progress = 100, sync_message = ?, sync_error = NULL, last_sync_at = ? WHERE id = ?', 'done', 'Listo', nowSec(), userId);
    })
    .catch((e: any) => {
      const msg = String(e?.message || e);
      if (msg === 'PRIVATE_PROFILE') {
        run('UPDATE users SET is_private = 1, sync_status = ?, sync_progress = 0, sync_message = ?, sync_error = ? WHERE id = ?', 'error', 'Perfil privado', 'Tu perfil o los detalles de juego están en privado. Cámbialos a público en Steam y vuelve a intentarlo.', userId);
      } else {
        console.error('[sync] error', msg);
        run('UPDATE users SET sync_status = ?, sync_progress = 0, sync_message = ?, sync_error = ? WHERE id = ?', 'error', 'Error de sincronización', 'No se pudo completar la sincronización: ' + msg, userId);
      }
    })
    .finally(() => running.delete(userId));
  return true;
}

function upsertGameRow(appid: number, name: string, icon?: string | null) {
  run(
    `INSERT INTO games (appid, name, icon_url) VALUES (?, ?, ?)
     ON CONFLICT(appid) DO UPDATE SET name = excluded.name, icon_url = COALESCE(games.icon_url, excluded.icon_url)`,
    appid, name, icon || null
  );
}

function ownedIconUrl(g: any): string | null {
  if (!g?.img_icon_url) return null;
  return `https://media.steampowered.com/steamcommunity/public/images/apps/${Number(g.appid)}/${g.img_icon_url}.jpg`;
}

type LocalPlaytimeMerge = {
  games: any[];
  local: Map<number, LocalAppPlaytime> | null;
  hiddenNow: boolean;
  skipDeltas: boolean;
  skipLocalEvents: boolean;
  pendingBaseline: boolean;
  zeroBaselineNow: boolean;
};

/**
 * Steam devuelve playtime_forever = 0 en todos los juegos cuando la cuenta tiene activado
 * «Mantener siempre privado mi tiempo total de juego». El cliente de Steam sí guarda las horas
 * reales de este PC en localconfig.vdf: las usamos como respaldo sin pisar las de la API.
 * Además, si la biblioteca venía guardada con 0 h en todo y ahora aparecen horas (por ejemplo al
 * hacer público el tiempo total), esa primera aparición es una línea base, no horas jugadas hoy.
 */
function mergeLocalPlaytime(
  user: any,
  owned: any[],
  prevInfo: { hadRows: boolean; prevTotal: number },
  local: Map<number, LocalAppPlaytime> | null
): LocalPlaytimeMerge {
  const apiTotal = owned.reduce((s, g) => s + Math.max(0, Math.trunc(Number(g.playtime_forever || 0))), 0);
  let localTotal = 0;
  let localUsed = 0;
  const games = owned.map((g) => {
    const loc = local?.get(Number(g.appid));
    if (!loc) return g;
    localTotal += loc.minutes;
    const apiMinutes = Math.max(0, Math.trunc(Number(g.playtime_forever || 0)));
    const apiLast = Math.max(0, Math.trunc(Number(g.rtime_last_played || 0)));
    if (loc.minutes > apiMinutes) localUsed++;
    return {
      ...g,
      playtime_forever: Math.max(apiMinutes, loc.minutes),
      playtime_2weeks: Math.max(Math.max(0, Math.trunc(Number(g.playtime_2weeks || 0))), loc.twoWeeks),
      rtime_last_played: Math.max(apiLast, loc.lastPlayed),
    };
  });
  const effectiveTotal = games.reduce((s, g) => s + Math.max(0, Math.trunc(Number(g.playtime_forever || 0))), 0);
  const wasHidden = !!user.playtime_hidden;
  const alreadyPending = !!user.playtime_baseline_pending;
  const hiddenNow = apiTotal === 0 && owned.length > 0 && (localTotal > 0 || wasHidden);
  const recoveredNow = hiddenNow && !wasHidden;
  const wasZeroBaseline = !!user.playtime_zero_baseline || (prevInfo.hadRows && prevInfo.prevTotal === 0);
  const zeroBaselineJump = effectiveTotal > 0 && owned.length > 0 && wasZeroBaseline;
  // La primera subida tras recuperar horas ocultas (o desde una biblioteca en cero) solo fija la línea base.
  // Los reintentos pendientes ya parten de los totales recuperados, así que solo se omiten los eventos locales en la transición.
  const pendingBaseline = alreadyPending || (hiddenNow && recoveredNow) || zeroBaselineJump;
  const skipLocalEvents = recoveredNow || zeroBaselineJump;
  const zeroBaselineNow = effectiveTotal === 0 && owned.length > 0;
  if (recoveredNow || zeroBaselineJump) {
    console.log(`[sync] línea base de horas recuperada (${localUsed} juegos locales, ${localTotal} min locales, ${apiTotal} min API); sin eventos de hoy`);
  }
  return {
    games, local, hiddenNow, skipDeltas: pendingBaseline, skipLocalEvents, pendingBaseline, zeroBaselineNow,
  };
}

// ---------- biblioteca familiar (Steam Families) ----------
// GetOwnedGames solo devuelve los juegos comprados por la cuenta. Los juegos que comparten los
// demás miembros del grupo familiar se descubren leyendo el grupo en localconfig.vdf y consultando
// la biblioteca pública de cada miembro. Las horas del usuario actual en esos juegos salen de su
// propio localconfig.vdf (nunca se usan las horas del dueño).
const familyLibCache = new Map<string, { at: number; games: any[] }>();
const FAMILY_LIB_TTL = 600; // 10 min: la biblioteca de un familiar cambia poco

type FamilyLibraryResult = { games: any[]; complete: boolean };

async function getFamilyLibrary(selfSteamId: string, family: LocalFamilyGroup | null, fresh = false): Promise<FamilyLibraryResult> {
  const members = (family?.members || []).filter((m) => m.steamid64 !== selfSteamId);
  if (!members.length) return { games: [], complete: true };
  const now = Math.floor(Date.now() / 1000);
  const byApp = new Map<number, any>();
  let complete = true;
  for (const m of members) {
    const cached = familyLibCache.get(m.steamid64);
    let list: any[] | null = null;
    if (!fresh && cached && now - cached.at < FAMILY_LIB_TTL) {
      list = cached.games;
    } else {
      const fetched = await getOwnedGames(m.steamid64, false);
      if (fetched) {
        list = fetched
          .map((g: any) => ({
            appid: Number(g.appid),
            name: String(g.name || ''),
            img_icon_url: g.img_icon_url || null,
            has_community_visible_stats: !!g.has_community_visible_stats,
          }))
          .filter((g: any) => Number.isInteger(g.appid) && g.appid > 0 && g.appid < 900000000);
        familyLibCache.set(m.steamid64, { at: now, games: list });
      } else if (cached) {
        // Fallo temporal de la API: conservamos la última lista buena para no vaciar la biblioteca.
        list = cached.games;
      } else {
        complete = false;
        console.warn('[sync] biblioteca familiar no disponible para', m.steamid64.slice(-4));
      }
    }
    if (!list) continue;
    for (const g of list) {
      const appid = Number(g.appid);
      if (appid && !byApp.has(appid)) byApp.set(appid, g);
    }
  }
  return { games: [...byApp.values()], complete };
}

function buildFamilyGames(familyGames: any[], ownedIds: Set<number>, local: Map<number, LocalAppPlaytime> | null): any[] {
  const out: any[] = [];
  for (const g of familyGames) {
    const appid = Number(g.appid);
    if (!Number.isInteger(appid) || appid <= 0 || ownedIds.has(appid)) continue;
    const loc = local?.get(appid);
    out.push({
      appid,
      name: String(g.name || `App ${appid}`),
      img_icon_url: g.img_icon_url || null,
      playtime_forever: loc?.minutes || 0,
      playtime_2weeks: loc?.twoWeeks || 0,
      rtime_last_played: loc?.lastPlayed || 0,
      has_community_visible_stats: !!g.has_community_visible_stats,
      is_family: true,
    });
  }
  return out;
}

type BuiltLibrary = {
  merge: LocalPlaytimeMerge;
  games: any[];
  familyGames: any[];
  familyComplete: boolean;
};

/** Biblioteca combinada: juegos propios (API + horas locales) + juegos compartidos por la familia. */
async function buildLibrary(
  user: any,
  ownedRaw: any[],
  prevInfo: { hadRows: boolean; prevTotal: number },
  opts: { freshFamily?: boolean } = {}
): Promise<BuiltLibrary> {
  const ctx = getLocalSteamContext(String(user.steamid64));
  const merge = mergeLocalPlaytime(user, ownedRaw, prevInfo, ctx.playtime);
  const ownedIds = new Set<number>(merge.games.map((g: any) => Number(g.appid)));
  const family = await getFamilyLibrary(String(user.steamid64), ctx.family, !!opts.freshFamily);
  const familyGames = buildFamilyGames(family.games, ownedIds, ctx.playtime);
  return {
    merge,
    games: [...merge.games.map((g: any) => ({ ...g, is_family: false })), ...familyGames],
    familyGames,
    // Si localconfig.vdf no se pudo leer (bloqueado, ausente), no se poda nada: se conserva lo guardado.
    familyComplete: family.complete && ctx.configOk,
  };
}

async function syncPlaytimeToCloud(userId: number, steamid: string, opts: { skipDeltas: boolean; pendingBaseline: boolean }): Promise<void> {
  const linked = hasCloudSync(userId);
  const ok = await syncCloudPlaytime(userId, steamid, { skipDeltas: opts.skipDeltas }).catch(() => false);
  if (opts.pendingBaseline && (!linked || ok)) {
    run('UPDATE users SET playtime_baseline_pending = 0 WHERE id = ?', userId);
  }
}

async function ensureAchCatalog(appid: number) {
  const marker = `achcat:${appid}`;
  const cached = cacheGet(marker, 30 * 86400);
  if (cached) {
    if (!cached.count) return; // el juego no tiene logros (ya comprobado)
    const existing: any = get('SELECT COUNT(*) AS c FROM achievements_catalog WHERE appid = ?', appid);
    if (Number(existing?.c || 0) > 0) return;
    // La caché decía que había logros pero faltan en la tabla: se vuelve a descargar
  }
  const [schema, globals] = await Promise.all([getSchemaForGame(appid), getGlobalAchievementPercentages(appid)]);
  if (schema.length) {
    tx(() => {
      for (const a of schema) {
        // GetSchemaForGame puede devolver URLs absolutas o solo el hash; normalizamos ambos casos
        const iconAbs = (v: any): string | null => {
          if (!v) return null;
          const s = String(v).trim();
          if (!s) return null;
          if (/^https?:\/\//i.test(s)) return s;
          if (s.startsWith('//')) return `https:${s}`;
          return `https://media.steampowered.com/steamcommunity/public/images/apps/${appid}/${s}`;
        };
        const icon = iconAbs(a.icon);
        const icongray = iconAbs(a.icongray);
        run(
          `INSERT INTO achievements_catalog (appid, apiname, display_name, description, hidden, icon_url, icongray_url, global_percent)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(appid, apiname) DO UPDATE SET display_name = excluded.display_name, description = excluded.description, hidden = excluded.hidden, icon_url = excluded.icon_url, icongray_url = excluded.icongray_url, global_percent = COALESCE(excluded.global_percent, achievements_catalog.global_percent)`,
          appid, a.name, a.displayName || a.name, a.description || '', a.hidden ? 1 : 0, icon, icongray, globals[a.name] ?? null
        );
      }
    });
  }
  cacheSet(marker, { fetchedAt: nowSec(), count: schema.length });
}

async function runSync(userId: number) {
  const user = get('SELECT * FROM users WHERE id = ?', userId)!;
  const steamid = String(user.steamid64);

  // 1. Perfil
  setSync(userId, 'running', 3, 'Conectando con Steam…');
  const profiles = await getPlayerSummaries([steamid]);
  const p = profiles[0];
  if (!p) throw new Error('No se encontró el perfil de Steam.');
  run(
    `UPDATE users SET persona_name = ?, avatar_url = ?, profile_url = ?, country = ?, account_created = ?, visibility_state = ? WHERE id = ?`,
    p.personaname || user.persona_name, p.avatarfull || null, p.profileurl || null, p.loccountrycode || null, p.timecreated || null, p.communityvisibilitystate ?? null, userId
  );

  // 2. Biblioteca (con y sin juegos gratis jugados, para separar los "gratis jugados" del conteo de la cuenta)
  setSync(userId, 'running', 10, 'Leyendo tu biblioteca…');
  const [ownedRaw, ownedPaid] = await Promise.all([getOwnedGames(steamid, true), getOwnedGames(steamid, false)]);
  if (!ownedRaw) throw new Error('PRIVATE_PROFILE');
  const ownPaidIds = new Set<number>((ownedPaid || ownedRaw).map((g: any) => Number(g.appid)));
  const prevRows = all('SELECT appid, playtime_forever FROM user_games WHERE user_id = ?', userId);
  const prev = new Map<number, number>();
  let prevTotal = 0;
  for (const r of prevRows) { const m = Number(r.playtime_forever || 0); prev.set(Number(r.appid), m); prevTotal += m; }
  const built = await buildLibrary(user, ownedRaw, { hadRows: prevRows.length > 0, prevTotal }, { freshFamily: true });
  const merge = built.merge;
  const owned = built.games;
  const local = merge.local;
  const paidIds = new Set<number>(ownPaidIds);
  for (const g of built.familyGames) paidIds.add(Number(g.appid));
  run(
    'UPDATE users SET is_private = 0, playtime_hidden = ?, playtime_baseline_pending = ?, playtime_zero_baseline = ? WHERE id = ?',
    merge.hiddenNow ? 1 : 0, merge.pendingBaseline ? 1 : 0, merge.zeroBaselineNow ? 1 : 0, userId
  );

  const today = todayLima();
  const now = nowSec();

  tx(() => {
    for (const g of owned) {
      const appid = Number(g.appid);
      upsertGameRow(appid, String(g.name || `App ${appid}`), ownedIconUrl(g));
      run(
        `INSERT INTO user_games (user_id, appid, playtime_forever, playtime_2weeks, playtime_windows, playtime_mac, playtime_linux, playtime_deck, rtime_last_played, has_stats, is_free, is_family, first_seen_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id, appid) DO UPDATE SET
           playtime_forever = MAX(COALESCE(user_games.playtime_forever, 0), COALESCE(excluded.playtime_forever, 0)),
           playtime_windows = excluded.playtime_windows,
           playtime_mac = excluded.playtime_mac,
           playtime_linux = excluded.playtime_linux,
           playtime_deck = excluded.playtime_deck,
           rtime_last_played = MAX(COALESCE(user_games.rtime_last_played, 0), COALESCE(excluded.rtime_last_played, 0)),
           has_stats = excluded.has_stats,
           is_free = excluded.is_free,
           is_family = excluded.is_family`,
        userId, appid,
        Number(g.playtime_forever || 0),
        Number(g.playtime_2weeks || 0),
        Number(g.playtime_windows_forever || 0),
        Number(g.playtime_mac_forever || 0),
        Number(g.playtime_linux_forever || 0),
        Number(g.playtime_deck_forever || 0),
        Number(g.rtime_last_played || 0),
        g.has_community_visible_stats ? 1 : 0,
        paidIds.has(appid) ? 0 : 1,
        g.is_family ? 1 : 0,
        now
      );
      const before = prev.get(appid);
      const after = Number(g.playtime_forever || 0);
      // before === undefined (juego nuevo, p. ej. compartido en familia): las horas locales son línea base, no evento de hoy.
      if (before !== undefined && after > before && !merge.skipLocalEvents) {
        run('INSERT INTO play_events (user_id, appid, date, minutes_delta) VALUES (?, ?, ?, ?)', userId, appid, today, after - before);
      }
    }
    if (built.familyComplete) {
      const keep = new Set<number>(built.familyGames.map((g: any) => Number(g.appid)));
      const current = all('SELECT appid FROM user_games WHERE user_id = ? AND is_family = 1', userId);
      for (const r of current) {
        const appid = Number(r.appid);
        if (!keep.has(appid)) run('DELETE FROM user_games WHERE user_id = ? AND appid = ?', userId, appid);
      }
    }
  });

  // 3. Recientes (ventana de 2 semanas): API y, si Steam oculta las horas, respaldo de localconfig.vdf
  try {
    const recent = await getRecentlyPlayed(steamid);
    const recentMap = new Map<number, number>();
    for (const g of recent) recentMap.set(Number(g.appid), Math.max(0, Math.trunc(Number(g.playtime_2weeks || 0))));
    const ids = new Map<number, number>();
    for (const [appid, value] of recentMap) if (value > 0) ids.set(appid, value);
    if (local) {
      for (const [appid, loc] of local) {
        const value = Math.max(recentMap.get(appid) || 0, loc.twoWeeks);
        if (value > 0) ids.set(appid, value);
      }
    }
    tx(() => {
      run('UPDATE user_games SET playtime_2weeks = 0 WHERE user_id = ?', userId);
      for (const [appid, value] of ids) {
        run('UPDATE user_games SET playtime_2weeks = ? WHERE user_id = ? AND appid = ?', value, userId, appid);
      }
    });
  } catch (e) { console.warn('[sync] recientes', e); }

  // 4. Insignias / nivel
  setSync(userId, 'running', 20, 'Revisando insignias y amigos…');
  try {
    const b = await getBadges(steamid);
    if (b) {
      tx(() => {
        run('DELETE FROM badges WHERE user_id = ?', userId);
        for (const badge of b.badges || []) {
          run('INSERT OR REPLACE INTO badges (user_id, badgeid, level, xp, completion_time, scarcity) VALUES (?, ?, ?, ?, ?, ?)',
            userId, Number(badge.badgeid), Number(badge.level || 0), Number(badge.xp || 0), badge.completion_time ? Number(badge.completion_time) : null, badge.scarcity ? Number(badge.scarcity) : null);
        }
      });
      if (b.player_level) run('UPDATE users SET steam_level = ?, steam_xp = ? WHERE id = ?', Number(b.player_level), Number(b.player_xp || 0), userId);
    }
  } catch (e) { console.warn('[sync] insignias', e); }

  // 5. Amigos
  try {
    const fl = await getFriendList(steamid);
    if (fl) {
      const ids = fl.slice(0, 150).map((f: any) => String(f.steamid));
      const sinceBy = new Map<string, number>();
      for (const f of fl) sinceBy.set(String(f.steamid), Number(f.friend_since || 0));
      const summaries = ids.length ? await getPlayerSummaries(ids) : [];
      const byId = new Map<string, any>();
      for (const s of summaries) byId.set(String(s.steamid), s);
      tx(() => {
        run('DELETE FROM friends WHERE user_id = ?', userId);
        for (const id of ids) {
          const s = byId.get(id);
          run('INSERT OR REPLACE INTO friends (user_id, friend_steamid, persona_name, avatar_url, friend_since) VALUES (?, ?, ?, ?, ?)',
            userId, id, s?.personaname || `Steam ${id.slice(-4)}`, s?.avatarfull || null, sinceBy.get(id) || null);
        }
      });
    }
  } catch (e) { console.warn('[sync] amigos (privado?)', e); }

  // 6. Logros
  const statGames = owned
    .filter((g: any) => g.has_community_visible_stats)
    .sort((a: any, b: any) => Number(b.playtime_forever || 0) - Number(a.playtime_forever || 0))
    .slice(0, 100);
  setSync(userId, 'running', 28, `Sincronizando logros (0/${statGames.length})…`);

  let doneCount = 0;
  await mapLimit(statGames, 4, async (g: any) => {
    const appid = Number(g.appid);
    try {
      await ensureAchCatalog(appid);
      const totalRow = get('SELECT COUNT(*) AS c FROM achievements_catalog WHERE appid = ?', appid) as any;
      const total = Number(totalRow?.c || 0);
      if (total > 0) {
        const player = await getPlayerAchievements(steamid, appid);
        if (player) {
          const earned = player.filter((a: any) => Number(a.achieved) === 1);
          tx(() => {
            run('DELETE FROM user_achievements WHERE user_id = ? AND appid = ?', userId, appid);
            for (const a of earned) {
              run('INSERT OR IGNORE INTO user_achievements (user_id, appid, apiname, unlocktime) VALUES (?, ?, ?, ?)',
                userId, appid, a.apiname, Number(a.unlocktime || 0));
            }
            run(
              `INSERT INTO game_sync_state (user_id, appid, synced_at, total, earned) VALUES (?, ?, ?, ?, ?)
               ON CONFLICT(user_id, appid) DO UPDATE SET synced_at = excluded.synced_at, total = excluded.total, earned = excluded.earned`,
              userId, appid, nowSec(), total, earned.length
            );
          });
        } else {
          run(
            `INSERT INTO game_sync_state (user_id, appid, synced_at, total, earned, skipped_reason) VALUES (?, ?, ?, ?, 0, 'sin_estadisticas_publicas')
             ON CONFLICT(user_id, appid) DO UPDATE SET synced_at = excluded.synced_at, total = excluded.total, skipped_reason = excluded.skipped_reason`,
            userId, appid, nowSec(), total
          );
        }
      }
    } catch (e) {
      console.warn('[sync] logros', appid, e);
    }
    doneCount++;
    if (doneCount % 3 === 0 || doneCount === statGames.length) {
      const pct = 28 + Math.round((doneCount / Math.max(1, statGames.length)) * 40);
      setSync(userId, 'running', pct, `Sincronizando logros (${doneCount}/${statGames.length})…`);
    }
  });

  // 7. Catálogo: géneros, descripción y portadas (solo top 60 por horas; metadatos con tienda neutral US)
  const freshCutoff = now - 7 * 86400;
  const topForCatalog = [...owned]
    .sort((a: any, b: any) => Number(b.playtime_forever || 0) - Number(a.playtime_forever || 0))
    .slice(0, 60);
  const toEnrich = topForCatalog.filter((g: any) => {
    const row = get('SELECT details_fetched_at FROM games WHERE appid = ?', Number(g.appid)) as any;
    return !row || !row.details_fetched_at || Number(row.details_fetched_at) < freshCutoff;
  });
  setSync(userId, 'running', 70, `Actualizando géneros y detalles (${toEnrich.length} juegos)…`);
  await mapLimit(toEnrich, 3, async (g: any) => {
    const appid = Number(g.appid);
    try {
      // Los metadatos (géneros, descripción, imágenes) no dependen del país de la tienda; los precios van aparte.
      const d = await getAppDetails(appid, 'US', 'spanish');
      if (!d) {
        run('UPDATE games SET details_fetched_at = ? WHERE appid = ?', now, appid);
        return;
      }
      const hero = d.background_raw && d.background_raw !== d.background && !/\/images\/storepagebackground\//.test(d.background_raw) ? d.background_raw : null;
      run(
        `UPDATE games SET header_image = COALESCE(?, header_image), hero_image = COALESCE(hero_image, ?), art_fetched_at = ?, genres = ?, categories = ?, release_date = ?, short_description = ?, achievements_total = COALESCE(?, achievements_total), details_fetched_at = ? WHERE appid = ?`,
        d.header_image || null, hero, now,
        JSON.stringify((d.genres || []).map((x: any) => x.description)),
        JSON.stringify((d.categories || []).map((x: any) => x.description).slice(0, 10)),
        d.release_date?.date || null,
        d.short_description || null,
        d.achievements?.total ?? null,
        now, appid
      );
    } catch (e) { console.warn('[sync] appdetails', appid, e); }
  });

  // 7b. Arte oficial de toda la biblioteca (StoreBrowse por lotes: portada vertical y hero ligeros)
  try {
    await ensureGameArt(owned.map((g: any) => Number(g.appid)));
  } catch (e) { console.warn('[sync] arte', e); }

  // 7c. Precios de tienda en la moneda/región del usuario (StoreBrowse por lotes; respaldo global USD)
  setSync(userId, 'running', 88, 'Actualizando precios de tienda…');
  try {
    const pricingUser = get('SELECT * FROM users WHERE id = ?', userId);
    await ensurePrices(pricingUser, owned.map((g: any) => Number(g.appid)));
  } catch (e) { console.warn('[sync] precios', e); }

  // 8. Snapshot del día
  setSync(userId, 'running', 94, 'Guardando tu snapshot diario…');
  const pricing = getUserPricing(userId);
  const totals = get('SELECT COALESCE(SUM(playtime_forever), 0) AS minutes, COUNT(*) AS games FROM user_games WHERE user_id = ?', userId) as any;
  const achCount = get('SELECT COUNT(*) AS c FROM user_achievements WHERE user_id = ?', userId) as any;
  const valueRow = get(
    `SELECT COALESCE(SUM(gp.price_cents), 0) AS v FROM user_games ug
     JOIN game_prices gp ON gp.appid = ug.appid AND gp.country = ?
     WHERE ug.user_id = ? AND ug.is_family = 0 AND gp.price_cents IS NOT NULL AND gp.price_cents > 0`,
    pricing.country, userId
  ) as any;
  run(
    `INSERT INTO snapshots (user_id, date, total_minutes, game_count, achievements_unlocked, library_value_cents)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, date) DO UPDATE SET total_minutes = excluded.total_minutes, game_count = excluded.game_count, achievements_unlocked = excluded.achievements_unlocked, library_value_cents = excluded.library_value_cents`,
    userId, today, Number(totals.minutes || 0), Number(totals.games || 0), Number(achCount?.c || 0), Number(valueRow?.v || 0)
  );

  // 9. Nube: totales canónicos y eventos de juego compartidos entre dispositivos
  setSync(userId, 'running', 97, 'Sincronizando con la nube…');
  await syncPlaytimeToCloud(userId, steamid, merge);
  await sleep(50);
}

/** Sincronización ligera y frecuente: horas jugadas, eventos del día y snapshot. No toca logros ni catálogo. */
export async function lightSync(userId: number): Promise<boolean> {
  const user = get('SELECT * FROM users WHERE id = ?', userId);
  if (!user || user.is_demo) return false;
  if (running.has(userId)) return false; // hay un sync completo en curso
  const steamid = String(user.steamid64);
  try {
    const [ownedRaw, ownedPaid] = await Promise.all([getOwnedGames(steamid, true), getOwnedGames(steamid, false)]);
    if (!ownedRaw) return false;
    const ownPaidIds = new Set<number>((ownedPaid || ownedRaw).map((g: any) => Number(g.appid)));
    const prevRows = all('SELECT appid, playtime_forever FROM user_games WHERE user_id = ?', userId);
    const prev = new Map<number, number>();
    let prevTotal = 0;
    for (const r of prevRows) { const m = Number(r.playtime_forever || 0); prev.set(Number(r.appid), m); prevTotal += m; }
    const built = await buildLibrary(user, ownedRaw, { hadRows: prevRows.length > 0, prevTotal }, { freshFamily: false });
    const merge = built.merge;
    const owned = built.games;
    const paidIds = new Set<number>(ownPaidIds);
    for (const g of built.familyGames) paidIds.add(Number(g.appid));
    const today = todayLima();
    const now = nowSec();
    tx(() => {
      for (const g of owned) {
        const appid = Number(g.appid);
        upsertGameRow(appid, String(g.name || `App ${appid}`), ownedIconUrl(g));
        run(
          `INSERT INTO user_games (user_id, appid, playtime_forever, playtime_2weeks, playtime_windows, playtime_mac, playtime_linux, playtime_deck, rtime_last_played, has_stats, is_free, is_family, first_seen_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(user_id, appid) DO UPDATE SET
             playtime_forever = MAX(COALESCE(user_games.playtime_forever, 0), COALESCE(excluded.playtime_forever, 0)),
             playtime_windows = excluded.playtime_windows,
             playtime_mac = excluded.playtime_mac,
             playtime_linux = excluded.playtime_linux,
             playtime_deck = excluded.playtime_deck,
             rtime_last_played = MAX(COALESCE(user_games.rtime_last_played, 0), COALESCE(excluded.rtime_last_played, 0)),
             has_stats = excluded.has_stats,
             is_free = excluded.is_free,
             is_family = excluded.is_family`,
          userId, appid,
          Number(g.playtime_forever || 0),
          Number(g.playtime_2weeks || 0),
          Number(g.playtime_windows_forever || 0),
          Number(g.playtime_mac_forever || 0),
          Number(g.playtime_linux_forever || 0),
          Number(g.playtime_deck_forever || 0),
          Number(g.rtime_last_played || 0),
          g.has_community_visible_stats ? 1 : 0,
          paidIds.has(appid) ? 0 : 1,
          g.is_family ? 1 : 0,
          now
        );
        const before = prev.get(appid);
        const after = Number(g.playtime_forever || 0);
        if (before !== undefined && after > before && !merge.skipLocalEvents) {
          run('INSERT INTO play_events (user_id, appid, date, minutes_delta) VALUES (?, ?, ?, ?)', userId, appid, today, after - before);
        }
      }
      if (built.familyComplete) {
        const keep = new Set<number>(built.familyGames.map((g: any) => Number(g.appid)));
        const current = all('SELECT appid FROM user_games WHERE user_id = ? AND is_family = 1', userId);
        for (const r of current) {
          const appid = Number(r.appid);
          if (!keep.has(appid)) run('DELETE FROM user_games WHERE user_id = ? AND appid = ?', userId, appid);
        }
      }
    });
    run(
      'UPDATE users SET playtime_hidden = ?, playtime_baseline_pending = ?, playtime_zero_baseline = ? WHERE id = ?',
      merge.hiddenNow ? 1 : 0, merge.pendingBaseline ? 1 : 0, merge.zeroBaselineNow ? 1 : 0, userId
    );
    // Arte oficial en segundo plano: no retrasa la sincronización de horas ni bloquea la UI.
    queueGameArt(owned.map((g: any) => Number(g.appid)));
    // Precios de tienda: solo consulta los que faltan o tienen más de 7 días para la región/moneda del usuario.
    try {
      const pricingUser = get('SELECT * FROM users WHERE id = ?', userId);
      await ensurePrices(pricingUser, owned.map((g: any) => Number(g.appid)));
    } catch (e) { console.warn('[lightsync] precios', e); }
    const pricing = getUserPricing(userId);
    const totals = get('SELECT COALESCE(SUM(playtime_forever), 0) AS minutes, COUNT(*) AS games FROM user_games WHERE user_id = ?', userId) as any;
    const achCount = get('SELECT COUNT(*) AS c FROM user_achievements WHERE user_id = ?', userId) as any;
    const valueRow = get(
      `SELECT COALESCE(SUM(gp.price_cents), 0) AS v FROM user_games ug
       JOIN game_prices gp ON gp.appid = ug.appid AND gp.country = ?
       WHERE ug.user_id = ? AND ug.is_family = 0 AND gp.price_cents IS NOT NULL AND gp.price_cents > 0`,
      pricing.country, userId
    ) as any;
    run(
      `INSERT INTO snapshots (user_id, date, total_minutes, game_count, achievements_unlocked, library_value_cents)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, date) DO UPDATE SET total_minutes = excluded.total_minutes, game_count = excluded.game_count, achievements_unlocked = excluded.achievements_unlocked, library_value_cents = excluded.library_value_cents`,
      userId, today, Number(totals.minutes || 0), Number(totals.games || 0), Number(achCount?.c || 0), Number(valueRow?.v || 0)
    );
    // Nube: fusiona los deltas de horas con los demás dispositivos antes de devolver el dashboard.
    await syncPlaytimeToCloud(userId, steamid, merge);
    run('UPDATE users SET is_private = 0 WHERE id = ?', userId);
    return true;
  } catch (e) {
    console.warn('[lightsync]', e);
    return false;
  }
}

/** Sincronización ligera para pruebas (solo perfil + biblioteca + snapshot) */
export async function quickSync(userId: number) {
  const user = get('SELECT * FROM users WHERE id = ?', userId)!;
  const steamid = String(user.steamid64);
  const ownedRaw = await getOwnedGames(steamid);
  if (!ownedRaw) throw new Error('PRIVATE_PROFILE');
  const prevRows = all('SELECT appid, playtime_forever FROM user_games WHERE user_id = ?', userId);
  let prevTotal = 0;
  for (const r of prevRows) prevTotal += Number(r.playtime_forever || 0);
  const ctx = getLocalSteamContext(steamid);
  const merge = mergeLocalPlaytime(user, ownedRaw, { hadRows: prevRows.length > 0, prevTotal }, ctx.playtime);
  tx(() => {
    for (const g of merge.games) {
      upsertGameRow(Number(g.appid), String(g.name || `App ${g.appid}`), ownedIconUrl(g));
      run(
        `INSERT INTO user_games (user_id, appid, playtime_forever, has_stats, first_seen_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(user_id, appid) DO UPDATE SET
           playtime_forever = MAX(COALESCE(user_games.playtime_forever, 0), COALESCE(excluded.playtime_forever, 0)),
           has_stats = excluded.has_stats`,
        userId, Number(g.appid), Number(g.playtime_forever || 0), g.has_community_visible_stats ? 1 : 0, nowSec()
      );
    }
  });
  run(
    'UPDATE users SET playtime_hidden = ?, playtime_baseline_pending = ?, playtime_zero_baseline = ? WHERE id = ?',
    merge.hiddenNow ? 1 : 0, merge.pendingBaseline ? 1 : 0, merge.zeroBaselineNow ? 1 : 0, userId
  );
}
