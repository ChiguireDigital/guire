import { db, get, run, all, tx, nowSec, todayLima, cacheGet, cacheSet } from './db.ts';

const DEMO_STEAMID = '76561198990000001';

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Curated = {
  appid: number; name: string; hours: number; genres: string[]; price: number;
  lastPlayedDaysAgo: number; totalAch: number; earnedAch: number;
};

const CURATED: Curated[] = [
  { appid: 730, name: 'Counter-Strike 2', hours: 612, genres: ['Shooter', 'Multijugador'], price: 0, lastPlayedDaysAgo: 0, totalAch: 33, earnedAch: 21 },
  { appid: 1245620, name: 'Elden Ring', hours: 287, genres: ['RPG', 'Acción'], price: 21990, lastPlayedDaysAgo: 3, totalAch: 42, earnedAch: 34 },
  { appid: 1145360, name: 'Hades', hours: 96, genres: ['Roguelike', 'Acción'], price: 6990, lastPlayedDaysAgo: 1, totalAch: 49, earnedAch: 48 },
  { appid: 413150, name: 'Stardew Valley', hours: 74, genres: ['Simulación', 'Indie'], price: 2490, lastPlayedDaysAgo: 12, totalAch: 49, earnedAch: 47 },
  { appid: 367520, name: 'Hollow Knight', hours: 52, genres: ['Metroidvania', 'Indie'], price: 2990, lastPlayedDaysAgo: 30, totalAch: 63, earnedAch: 60 },
  { appid: 1086940, name: "Baldur's Gate 3", hours: 48, genres: ['RPG', 'Estrategia'], price: 21990, lastPlayedDaysAgo: 9, totalAch: 54, earnedAch: 12 },
  { appid: 292030, name: 'The Witcher 3: Wild Hunt', hours: 41, genres: ['RPG', 'Mundo abierto'], price: 7990, lastPlayedDaysAgo: 60, totalAch: 78, earnedAch: 75 },
  { appid: 105600, name: 'Terraria', hours: 36, genres: ['Aventura', 'Indie'], price: 1990, lastPlayedDaysAgo: 22, totalAch: 115, earnedAch: 52 },
  { appid: 1091500, name: 'Cyberpunk 2077', hours: 29, genres: ['RPG', 'Acción'], price: 17990, lastPlayedDaysAgo: 40, totalAch: 57, earnedAch: 15 },
  { appid: 620, name: 'Portal 2', hours: 18, genres: ['Puzzle', 'Aventura'], price: 3990, lastPlayedDaysAgo: 90, totalAch: 51, earnedAch: 51 },
  { appid: 1174180, name: 'Red Dead Redemption 2', hours: 15, genres: ['Acción', 'Mundo abierto'], price: 19990, lastPlayedDaysAgo: 150, totalAch: 51, earnedAch: 8 },
  { appid: 1145350, name: 'Hades II', hours: 9, genres: ['Roguelike', 'Acción'], price: 11990, lastPlayedDaysAgo: 5, totalAch: 40, earnedAch: 3 },
];

const PREFIX = ['Neon', 'Shadow', 'Crimson', 'Astral', 'Hollow', 'Iron', 'Frozen', 'Solar', 'Abyssal', 'Wild', 'Pixel', 'Silent', 'Eternal', 'Rogue', 'Tiny', 'Mega', 'Hyper', 'Dust', 'Crystal', 'Shattered', 'Lost', 'Prime', 'Omega', 'Velvet', 'Emerald', 'Midnight', 'Golden', 'Savage', 'Cozy', 'Quantum'];
const SUFFIX = ['Depths', 'Tactics', 'Odyssey', 'Legacy', 'Drift', 'Kingdom', 'Dungeon', 'Protocol', 'Frontier', 'Chronicles', 'Vale', 'Rush', 'Survivors', 'Haven', 'Circuit', 'Bastion', 'Harbor', 'Reverie', 'Expedition', 'Arena', 'Fable', 'Descent', 'Outpost', 'Requiem', 'Bloom', 'Breaker', 'Nomad', 'Spire', 'Grove', 'Syndicate'];
const GENRES = ['Indie', 'Acción', 'Aventura', 'RPG', 'Estrategia', 'Simulación', 'Terror', 'Puzzle', 'Plataformas', 'Carreras', 'Deportes', 'Roguelike', 'Metroidvania'];
const ACH_NAMES = ['Primer paso', 'Sin miedo', 'Imparable', 'Leyenda', 'Coleccionista', 'Velocista', 'Perfeccionista', 'Superviviente', 'Maestro de armas', 'Explorador', 'Victorioso', 'Intocable', 'Implacable', 'Cazador de secretos', 'Corazón de hierro', 'Estratega', 'Relámpago', 'Invencible', 'Viajero', 'Sabio', 'Titán', 'Elegido', 'Renacido', 'Impecable', 'Audaz', 'Legendario', 'Aniquilador', 'Observador', 'Cronista', 'Mítico'];
const ACH_DESC = ['Completa el primer objetivo de la campaña.', 'Termina una partida sin recibir daño.', 'Derrota a un jefe sin usar objetos curativos.', 'Consigue todos los objetos de una región.', 'Completa el juego en dificultad alta.', 'Encuentra todos los secretos de una zona.', 'Mejora un arma al nivel máximo.', 'Completa una mazmorra en menos de 10 minutos.', 'Desbloquea todos los finales.', 'Ayuda a un aliado en una misión secundaria.'];

function gameName(i: number): string {
  const n = PREFIX[i % PREFIX.length];
  const s = SUFFIX[(i * 7 + Math.floor(i / PREFIX.length) * 11) % SUFFIX.length];
  const tier = Math.floor(i / (PREFIX.length * 2));
  return `${n} ${s}${tier > 0 ? ' ' + ['II', 'III', 'IV', 'V'][tier - 1] || '' : ''}`;
}

export function seedDemo(): any {
  const existing = get('SELECT * FROM users WHERE steamid64 = ?', DEMO_STEAMID);
  // La demo se regenera cada día para que «Hoy» y la semana actual siempre tengan actividad reciente
  const isFresh = cacheGet('demo_seed_version', 20 * 365 * 86400) === 7 && cacheGet('demo_seed_day', 20 * 365 * 86400) === todayLima();
  if (existing && isFresh) return existing;
  if (existing) {
    // Reseed de la demo sin tocar los datos de usuarios reales: conservamos el catálogo de juegos que ellos posean
    const keep = new Set(
      all('SELECT DISTINCT ug.appid FROM user_games ug JOIN users u ON u.id = ug.user_id WHERE u.is_demo = 0').map((r: any) => Number(r.appid))
    );
    run('DELETE FROM users WHERE id = ?', existing.id);
    for (const g of all('SELECT appid FROM games WHERE is_demo = 1')) {
      if (!keep.has(Number(g.appid))) {
        run('DELETE FROM games WHERE appid = ?', Number(g.appid));
        run('DELETE FROM game_prices WHERE appid = ?', Number(g.appid));
      }
    }
    // Solo se limpian los logros sintéticos de la demo (appids 990000000+); nunca los de juegos reales
    run('DELETE FROM achievements_catalog WHERE appid >= 990000000');
  }

  const now = nowSec();
  const rng = mulberry32(20261217);
  const year = new Date().getFullYear(); // 2026
  const createdTs = Math.floor(new Date(2019, 0, 1, 12, 0, 0).getTime() / 1000);

  // 1) Construir la biblioteca demo
  type DemoGame = Curated & { isGenerated: boolean };
  const library: DemoGame[] = CURATED.map((g) => ({ ...g, isGenerated: false }));

  const TARGET_TOTAL_HOURS = 3482;
  const curatedHours = CURATED.reduce((s, g) => s + g.hours, 0);
  const generatedPlayedCount = 45;
  const remainingHours = TARGET_TOTAL_HOURS - curatedHours;

  const weights: number[] = [];
  for (let i = 0; i < generatedPlayedCount; i++) weights.push(0.08 + Math.pow(rng(), 1.7) * 1.6);
  const wsum = weights.reduce((a, b) => a + b, 0);
  let assigned = 0;
  for (let i = 0; i < generatedPlayedCount; i++) {
    let hrs = Math.round((remainingHours * weights[i]) / wsum);
    if (i === generatedPlayedCount - 1) hrs = remainingHours - assigned;
    assigned += hrs;
    const totalAch = 18 + Math.floor(rng() * 40);
    const comp = 0.3 + rng() * 0.42; // los juegos generados no pasan del 72%: el top de "Casi 100%" son juegos reales con portada
    library.push({
      appid: 990000000 + i,
      name: gameName(i),
      hours: hrs,
      genres: [GENRES[Math.floor(rng() * GENRES.length)], GENRES[Math.floor(rng() * GENRES.length)]].filter((v, idx, a) => a.indexOf(v) === idx),
      price: (9 + Math.floor(rng() * 60)) * 100 + 90,
      lastPlayedDaysAgo: 2 + Math.floor(rng() * 300),
      totalAch,
      earnedAch: i < 3 ? totalAch : Math.max(1, Math.min(totalAch, Math.round(totalAch * comp))),
      isGenerated: true,
    });
  }
  const backlogCount = 214 - library.length; // 157
  for (let i = 0; i < backlogCount; i++) {
    const idx = generatedPlayedCount + i;
    library.push({
      appid: 990000000 + idx,
      name: gameName(idx),
      hours: 0,
      genres: [GENRES[Math.floor(rng() * GENRES.length)]],
      price: (8 + Math.floor(rng() * 70)) * 100 + 90,
      lastPlayedDaysAgo: 0,
      totalAch: 0,
      earnedAch: 0,
      isGenerated: true,
    });
  }

  const totalMinutes = library.reduce((s, g) => s + g.hours * 60, 0);
  const totalValue = library.reduce((s, g) => s + (g.price || 0), 0);
  const totalGames = library.length;

  tx(() => {
    // 2) Usuario
    const userRes = run(
      `INSERT INTO users (steamid64, persona_name, avatar_url, profile_url, country, pricing_country, pricing_currency, account_created, visibility_state, is_private, plus, is_demo, steam_level, steam_xp, created_at, last_sync_at, sync_status, sync_progress, sync_message)
       VALUES (?, ?, '/demo-avatar.svg', NULL, 'PE', 'PE', 'PEN', ?, 3, 0, 0, 1, 47, 47800, ?, ?, 'done', 100, 'Listo')`,
      DEMO_STEAMID, 'DiegoP', now - Math.floor(9.2 * 365.25 * 86400), createdTs, now
    );
    const userId = Number(userRes.lastInsertRowid);

    const insGame = db.prepare(
      `INSERT INTO games (appid, name, icon_url, header_image, genres, categories, price_cents, price_currency, release_date, short_description, achievements_total, details_fetched_at, is_demo)
       VALUES (?, ?, NULL, NULL, ?, NULL, ?, 'PEN', NULL, NULL, ?, ?, 1)
       ON CONFLICT(appid) DO NOTHING`
    );
    const insPriceGen = db.prepare(
      `INSERT OR REPLACE INTO game_prices (appid, country, currency, price_cents, price_initial_cents, discount_percent, fetched_at)
       VALUES (?, 'PE', 'PEN', ?, ?, 0, ?)`
    );
    const insPriceKeep = db.prepare(
      `INSERT OR IGNORE INTO game_prices (appid, country, currency, price_cents, price_initial_cents, discount_percent, fetched_at)
       VALUES (?, 'PE', 'PEN', ?, ?, 0, ?)`
    );
    const insUserGame = db.prepare(
      `INSERT INTO user_games (user_id, appid, playtime_forever, playtime_2weeks, rtime_last_played, has_stats, first_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    const insAchCat = db.prepare(
      `INSERT OR REPLACE INTO achievements_catalog (appid, apiname, display_name, description, hidden, icon_url, icongray_url, global_percent) VALUES (?, ?, ?, ?, ?, NULL, NULL, ?)`
    );
    const insUserAch = db.prepare(`INSERT INTO user_achievements (user_id, appid, apiname, unlocktime) VALUES (?, ?, ?, ?)`);
    const insSync = db.prepare(`INSERT INTO game_sync_state (user_id, appid, synced_at, total, earned) VALUES (?, ?, ?, ?, ?)`);

    // 3) Juegos + logros
    const played: DemoGame[] = [];
    for (const g of library) {
      const totalAch = g.hours > 0 ? g.totalAch : 0;
      insGame.run(g.appid, g.name, JSON.stringify(g.genres), g.price, totalAch, now);
      // Precios de juegos reales en la demo quedan como "antiguos" (fetched_at=1) para que una cuenta real de PE los refresque de Steam.
      (g.isGenerated ? insPriceGen : insPriceKeep).run(g.appid, g.price, g.price, g.isGenerated ? now : 1);
      if (g.hours > 0) {
        played.push(g);
        const last = now - g.lastPlayedDaysAgo * 86400;
        insUserGame.run(userId, g.appid, g.hours * 60, rng() < 0.35 ? Math.floor(rng() * 600) : 0, last, totalAch > 0 ? 1 : 0, now - Math.floor((0.2 + rng() * 8.5) * 365.25 * 86400));
      } else {
        insUserGame.run(userId, g.appid, 0, 0, 0, 0, now - Math.floor(rng() * 400 * 86400));
      }
      if (totalAch <= 0) continue;

      const isHades = g.appid === 1145360;
      // Años de platino para los juegos perfectos de la demo (así el medidor de platinos por año tiene datos variados)
      const platYears: Record<number, number> = { 620: 2024, 990000000: 2022, 990000001: 2025, 990000002: 2026 };
      const forcedYear = g.earnedAch === totalAch ? (platYears[g.appid] ?? null) : null;
      for (let k = 0; k < totalAch; k++) {
        const apiname = isHades && k === totalAch - 1 ? 'huida' : `ach_${g.appid}_${k}`;
        const display = isHades && k === totalAch - 1 ? 'La huida' : `${ACH_NAMES[(k + g.appid) % ACH_NAMES.length]}${k >= ACH_NAMES.length ? ' ' + (Math.floor(k / ACH_NAMES.length) + 1) : ''}`;
        const desc = isHades && k === totalAch - 1 ? 'Escapa del Inframundo en una huida perfecta.' : ACH_DESC[(k + g.appid) % ACH_DESC.length];
        let pct = 0.8 + Math.pow(rng(), 1.8) * 82;
        if (isHades && k === totalAch - 1) pct = 6.8;
        pct = Math.round(pct * 10) / 10;
        const hidden = rng() < 0.08 ? 1 : 0;
        insAchCat.run(g.appid, apiname, display, desc, hidden, pct);
        // los primeros earnedAch se consideran desbloqueados; para Hades, el último (La huida) queda bloqueado
        if (k < g.earnedAch) {
          // Distribuir por años 2019..year con pesos crecientes
          const years = [2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026];
          const w = [0.07, 0.1, 0.08, 0.14, 0.12, 0.17, 0.13, 0.19];
          let r = rng();
          let yi = 0;
          for (; yi < years.length - 1; yi++) { if (r < w[yi]) break; r -= w[yi]; }
          const yr = forcedYear != null ? forcedYear : Math.min(years[yi], year);
          const start = Math.floor(new Date(yr, 0, 1).getTime() / 1000);
          const end = yr === year ? now - 3600 : Math.floor(new Date(yr, 11, 31, 23, 59).getTime() / 1000);
          const ts = start + Math.floor(rng() * Math.max(1, end - start));
          insUserAch.run(userId, g.appid, apiname, ts);
        }
      }
      insSync.run(userId, g.appid, now, totalAch, g.earnedAch);
    }

    // 4) Insignias
    const insBadge = db.prepare(`INSERT INTO badges (user_id, badgeid, level, xp, completion_time, scarcity) VALUES (?, ?, ?, ?, ?, ?)`);
    for (let i = 1; i <= 14; i++) {
      const level = 1 + Math.floor(rng() * 5);
      const yr = 2019 + Math.floor(rng() * 8);
      const ts = Math.floor(new Date(Math.min(yr, year), Math.floor(rng() * 11), 5 + Math.floor(rng() * 20)).getTime() / 1000);
      insBadge.run(userId, i, level, level * 100, Math.min(ts, now), Math.floor(500 + rng() * 5000));
    }

    // 5) Amigos
    const friendNames = ['LuisZX', 'Andre_99', 'MicaPlays', 'RenzoGG', 'Sofi.vlr', 'DiegoA', 'Karly', 'BrunoB', 'Fabri', 'Ari', 'Gabo87', 'Vale', 'NinoC', 'PieroPE'];
    const insFriend = db.prepare(`INSERT INTO friends (user_id, friend_steamid, persona_name, avatar_url, friend_since) VALUES (?, ?, ?, NULL, ?)`);
    friendNames.forEach((n, i) => {
      const yr = 2014 + Math.floor(rng() * 10);
      const ts = Math.floor(new Date(yr, Math.floor(rng() * 12), 1 + Math.floor(rng() * 27)).getTime() / 1000);
      insFriend.run(userId, String(76561198000000000n + BigInt(i + 1)), n, ts);
    });

    // 6) Logros por año: total desbloqueado real
    const achTotalRow = get('SELECT COUNT(*) AS c FROM user_achievements WHERE user_id = ?', userId) as any;
    const achTotal = Number(achTotalRow?.c || 0);

    // 7) Historial plurianual: snapshots mensuales + eventos diarios por juego (2019 → hoy)
    const insSnap = db.prepare(
      `INSERT INTO snapshots (user_id, date, total_minutes, game_count, achievements_unlocked, library_value_cents) VALUES (?, ?, ?, ?, ?, ?)`
    );
    const insEvent = db.prepare('INSERT INTO play_events (user_id, appid, date, minutes_delta) VALUES (?, ?, ?, ?)');
    const todayStr = todayLima();
    const [tY, tM, tD] = todayStr.split('-').map(Number);
    void tY;
    const firstYear = 2019;
    const years: number[] = [];
    for (let y = firstYear; y <= year; y++) years.push(y);
    const yearWeights = years.map((_, i) => 0.07 + i * 0.03);
    const wSum = yearWeights.reduce((a, b) => a + b, 0);
    const playedGames = library.filter((g) => g.hours > 0);
    insSnap.run(userId, `${firstYear - 1}-12-31`, 0, 95, 0, Math.round(totalValue * 0.22));
    let yAssigned = 0;
    let snapCum = 0;
    for (let yi = 0; yi < years.length; yi++) {
      const y = years[yi];
      const isCurrentYear = y === year;
      const yMinutes = yi === years.length - 1 ? totalMinutes - yAssigned : Math.round((totalMinutes * yearWeights[yi]) / wSum);
      yAssigned += yMinutes;
      // Pesos por mes del año
      const mw: number[] = [];
      for (let m = 0; m < 12; m++) {
        let w = 0.55 + rng() * 0.9;
        if (isCurrentYear && m > tM - 1) w = 0;
        if (isCurrentYear && m === tM - 1) w *= tD / new Date(y, m + 1, 0).getDate();
        mw.push(w);
      }
      const mwSum = mw.reduce((a, b) => a + b, 0) || 1;
      const lastActiveMonth = isCurrentYear ? tM - 1 : 11;
      let mAssigned = 0;
      for (let m = 0; m < 12; m++) {
        if (mw[m] === 0) continue;
        const mMins = m === lastActiveMonth ? yMinutes - mAssigned : Math.round((yMinutes * mw[m]) / mwSum);
        mAssigned += mMins;
        const daysInMonth = new Date(y, m + 1, 0).getDate();
        const isCurrentMonth = isCurrentYear && m === tM - 1;
        const maxDay = isCurrentMonth ? tD : daysInMonth;
        // Distribuir el mes en días (más peso en fines de semana, algunos días sin juego)
        const dayW: number[] = [];
        for (let d = 1; d <= maxDay; d++) {
          const dow = new Date(y, m, d).getDay();
          let w = dow === 0 || dow === 6 ? 1.5 + rng() : 0.35 + rng() * 1.2;
          if (rng() < 0.12) w = 0;
          dayW.push(w);
        }
        const dwSum = dayW.reduce((a, b) => a + b, 0) || 1;
        let dAssigned = 0;
        for (let d = 1; d <= maxDay; d++) {
          const dMins = d === maxDay ? Math.max(0, mMins - dAssigned) : Math.round((mMins * dayW[d - 1]) / dwSum);
          dAssigned += dMins;
          if (dMins <= 0) continue;
          const dateStr = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
          // Repartir el día entre 1–3 juegos
          const parts = dMins > 150 ? (rng() < 0.45 ? 3 : 2) : dMins >= 45 ? 2 : 1;
          let left = dMins;
          for (let p = 0; p < parts; p++) {
            const isLast = p === parts - 1;
            const g = rng() < 0.5
              ? playedGames[Math.floor(rng() * Math.min(10, playedGames.length))]
              : playedGames[Math.floor(rng() * playedGames.length)];
            const mins = isLast ? left : Math.min(left, Math.max(1, Math.round(left * (0.35 + rng() * 0.4))));
            if (mins <= 0) break;
            left -= mins;
            insEvent.run(userId, g.appid, dateStr, mins);
          }
        }
        snapCum += mMins;
        const progress = totalMinutes > 0 ? snapCum / totalMinutes : 0;
        const snapDate = isCurrentMonth ? todayStr : `${y}-${String(m + 1).padStart(2, '0')}-${String(daysInMonth).padStart(2, '0')}`;
        insSnap.run(
          userId, snapDate, snapCum,
          Math.round(95 + (totalGames - 95) * progress),
          Math.round(achTotal * progress),
          Math.round(totalValue * (0.22 + 0.78 * progress))
        );
      }
    }

    // 8) "Top 5 de hoy": repartimos las horas de hoy entre 5 juegos conocidos para que la demo muestre siempre un top completo
    const todayMinsRow: any = get('SELECT COALESCE(SUM(minutes_delta), 0) AS m FROM play_events WHERE user_id = ? AND date = ?', userId, todayStr);
    const todayMins = Number(todayMinsRow?.m || 0);
    run('DELETE FROM play_events WHERE user_id = ? AND date = ?', userId, todayStr);
    if (todayMins > 0) {
      const todayGames = [730, 1245620, 1145360, 413150, 367520].filter((id) => playedGames.some((g) => g.appid === id));
      const shares = [0.34, 0.26, 0.18, 0.13, 0.09];
      let left = todayMins;
      todayGames.forEach((id, i) => {
        const isLast = i === todayGames.length - 1;
        const m = isLast ? left : Math.max(1, Math.round(todayMins * shares[i]));
        left -= m;
        if (m > 0) insEvent.run(userId, id, todayStr, m);
      });
    }
  });

  cacheSet('pricecur:v2:PE', { currency: 'PEN' });
  cacheSet('demo_seed_version', 7);
  cacheSet('demo_seed_day', todayLima());
  return get('SELECT * FROM users WHERE steamid64 = ?', DEMO_STEAMID)!;
}

export function getDemoUser() {
  return get('SELECT * FROM users WHERE steamid64 = ?', DEMO_STEAMID);
}

export { DEMO_STEAMID };
