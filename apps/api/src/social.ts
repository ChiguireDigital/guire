import { all, get, run, cacheGet, cacheSet, nowSec } from './db.ts';

/**
 * Local helpers for the social layer: decorating cloud data (reviews, challenges, friends'
 * sessions) with the user's local friends/game art, plus a small persistent demo dataset so the
 * demo account (and the UI tests) can exercise every social flow without a cloud link.
 */

const LONG_CACHE = 10 * 365 * 86400;

function friendRows(userId: number): any[] {
  return all('SELECT friend_steamid, persona_name, avatar_url, friend_since FROM friends WHERE user_id = ? ORDER BY (friend_since IS NULL), friend_since ASC', userId);
}

function selfRow(user: any): any {
  const row = get('SELECT * FROM users WHERE id = ?', user.id) || user;
  return {
    friend_steamid: String(row.steamid64 || ''),
    persona_name: row.persona_name || 'You',
    avatar_url: row.avatar_url || null,
  };
}

function gameArt(appid: number): any | null {
  const g = get('SELECT appid, name, icon_url, cover_image, card_image, header_image FROM games WHERE appid = ?', appid);
  return g || null;
}

function enrichSession(userId: number, row: any) {
  const art = gameArt(Number(row.appid));
  const inLib = !!get('SELECT 1 AS x FROM user_games WHERE user_id = ? AND appid = ?', userId, Number(row.appid));
  return {
    ...row,
    appid: Number(row.appid),
    name: row.gameName || art?.name || `App ${row.appid}`,
    iconUrl: art?.icon_url || null,
    coverImage: art?.cover_image || null,
    headerImage: art?.header_image || null,
    inLibrary: inLib,
  };
}

/** Adds local friend names/avatars and game art to the Worker's friends-sessions payload. */
export function decorateFriendSessions(userId: number, data: any): { active: any[]; recent: any[] } {
  const fmap = new Map<string, any>();
  for (const f of friendRows(userId)) fmap.set(String(f.friend_steamid), f);
  const dec = (r: any) => {
    const f = fmap.get(String(r.steamid));
    return enrichSession(userId, {
      ...r,
      personaName: f?.persona_name || r.personaName || 'Steam friend',
      avatarUrl: f?.avatar_url || r.avatarUrl || null,
    });
  };
  return {
    active: (Array.isArray(data?.active) ? data.active : []).map(dec),
    recent: (Array.isArray(data?.recent) ? data.recent : []).map(dec),
  };
}

function demoGameRow(appid: number, fallbackName: string) {
  const g = gameArt(appid);
  return {
    appid,
    name: g?.name || fallbackName,
    iconUrl: g?.icon_url || null,
    coverImage: g?.cover_image || null,
    headerImage: g?.header_image || null,
    inLibrary: true,
  };
}

/** Synthetic active + recent sessions from demo friends for the Home screen. */
export function getDemoFriendSessions(userId: number): { active: any[]; recent: any[] } {
  const friends = friendRows(userId);
  if (!friends.length) return { active: [], recent: [] };
  const now = nowSec();
  const pick = (i: number) => friends[i % friends.length];
  const base = (f: any) => ({
    steamid: String(f.friend_steamid || `demo-friend-${f.persona_name}`),
    personaName: f.persona_name || 'Demo friend',
    avatarUrl: f.avatar_url || null,
  });
  const activeDefs = [
    { f: pick(0), appid: 1145360, name: 'Hades', ago: 14 * 60 },
    { f: pick(3), appid: 1245620, name: 'ELDEN RING', ago: 48 * 60 },
  ];
  const recentDefs = [
    { f: pick(1), appid: 730, name: 'Counter-Strike 2', endedAgo: 2 * 3600, minutes: 67 },
    { f: pick(2), appid: 413150, name: 'Stardew Valley', endedAgo: 5 * 3600, minutes: 42 },
    { f: pick(0), appid: 367520, name: 'Hollow Knight', endedAgo: 26 * 3600, minutes: 95 },
    { f: pick(4), appid: 292030, name: 'The Witcher 3: Wild Hunt', endedAgo: 49 * 3600, minutes: 81 },
  ];
  const active = activeDefs.map((d) => ({
    ...base(d.f),
    ...demoGameRow(d.appid, d.name),
    gameName: demoGameRow(d.appid, d.name).name,
    startedAt: now - d.ago,
    minutes: Math.max(1, Math.round(d.ago / 60)),
    active: true,
  }));
  const recent = recentDefs.map((d) => ({
    ...base(d.f),
    ...demoGameRow(d.appid, d.name),
    gameName: demoGameRow(d.appid, d.name).name,
    startedAt: now - d.endedAgo - d.minutes * 60,
    endedAt: now - d.endedAgo,
    minutes: d.minutes,
    active: false,
  }));
  return { active, recent };
}

// ---------- Reviews (demo + decoration) ----------
const DEMO_REVIEW_TEXTS: { rating: number; text: string }[] = [
  { rating: 9.2, text: 'Una maravilla. Lo terminé dos veces y sigo encontrando detalles nuevos.' },
  { rating: 8.5, text: 'Muy bueno, aunque el inicio es algo lento. Cuando arranca, no puedes soltarlo.' },
  { rating: 7.4, text: 'Cumple y entretiene, pero tiene un par de jefes injustos y bastante relleno.' },
  { rating: 9.7, text: 'De lo mejor que he jugado este año. La banda sonora es brutal.' },
  { rating: 6.8, text: 'Correcto sin más. Lo recomiendo en oferta, no a precio completo.' },
  { rating: 8.9, text: 'Gran diseño de niveles y una historia que engancha. Muy recomendado.' },
];

function hashAppid(appid: number): number {
  let h = Number(appid || 0) >>> 0;
  h = (h ^ 61) ^ (h >>> 16);
  h = (h + (h << 3)) >>> 0;
  h = (h ^ (h >>> 4)) >>> 0;
  h = Math.imul(h, 0x27d4eb2d) >>> 0;
  return (h ^ (h >>> 15)) >>> 0;
}

function demoOwnReview(appid: number): { rating: number; text: string; updatedAt: number } | null {
  const store = cacheGet('demoreviews:v1', LONG_CACHE) || {};
  return store[String(appid)] || null;
}

function buildDemoReviews(user: any, appid: number) {
  const userId = Number(user.id);
  const me = selfRow(user);
  const f = friendRows(userId);
  const items: any[] = [];
  const mine = demoOwnReview(appid);
  const now = nowSec();
  if (mine) {
    items.push({
      steamid: String(me.friend_steamid), appid, rating: Number(mine.rating), text: String(mine.text || ''),
      name: me.persona_name, avatarUrl: me.avatar_url, updatedAt: Number(mine.updatedAt || now), isMe: true,
    });
  }
  if (f.length) {
    const h = hashAppid(appid);
    const count = Math.min(f.length, 2 + (h % 2));
    for (let i = 0; i < count; i++) {
      const fr = f[(h + i * 3) % f.length];
      const sample = DEMO_REVIEW_TEXTS[(h + i * 2) % DEMO_REVIEW_TEXTS.length];
      const rating = Math.max(1, Math.min(10, Math.round((sample.rating + ((h >> (i + 1)) % 5) * 0.1 - 0.2) * 10) / 10));
      items.push({
        steamid: String(fr.friend_steamid), appid, rating, text: sample.text,
        name: fr.persona_name || 'Steam friend', avatarUrl: fr.avatar_url || null,
        updatedAt: now - (i + 1) * 86400 * 2 - (h % 7) * 3600, isMe: false,
      });
    }
  }
  return summarizeReviews(items, me.friend_steamid);
}

function summarizeReviews(items: any[], mySteamId: string) {
  const sorted = [...items].sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
  const sum = sorted.reduce((a, r) => a + Number(r.rating || 0), 0);
  return {
    items: sorted,
    summary: { count: sorted.length, average: sorted.length ? Math.round((sum / sorted.length) * 10) / 10 : 0 },
    myReview: sorted.find((r) => r.steamid === mySteamId) || null,
  };
}

/** Decorates Worker review rows with local friend/self names and avatars. */
export function decorateCloudReviews(user: any, data: any) {
  const me = selfRow(user);
  const fmap = new Map<string, any>();
  for (const f of friendRows(Number(user.id))) fmap.set(String(f.friend_steamid), f);
  fmap.set(String(me.friend_steamid), me);
  const rows = Array.isArray(data?.reviews) ? data.reviews : [];
  const items = rows.map((r: any) => {
    const p = fmap.get(String(r.steamid));
    return {
      steamid: String(r.steamid),
      appid: Number(r.appid),
      rating: Math.round(Number(r.rating || 0) * 10) / 10,
      text: String(r.text || ''),
      name: p?.persona_name || r.authorName || 'Steam user',
      avatarUrl: p?.avatar_url || r.avatarUrl || null,
      updatedAt: Number(r.updatedAt || r.updated_at || 0),
      isMe: String(r.steamid) === String(me.friend_steamid),
    };
  });
  return summarizeReviews(items, me.friend_steamid);
}

export function getDemoReviews(user: any, appid: number) {
  return buildDemoReviews(user, appid);
}

export function saveDemoReview(user: any, appid: number, rating: number, text: string) {
  const store = cacheGet('demoreviews:v1', LONG_CACHE) || {};
  store[String(appid)] = { rating, text, updatedAt: nowSec() };
  cacheSet('demoreviews:v1', store);
  return buildDemoReviews(user, appid);
}

export function deleteDemoReview(user: any, appid: number) {
  const store = cacheGet('demoreviews:v1', LONG_CACHE) || {};
  if (store[String(appid)]) {
    delete store[String(appid)];
    cacheSet('demoreviews:v1', store);
  }
  return buildDemoReviews(user, appid);
}

// ---------- Challenges (demo dataset with the same shape as the Worker payload) ----------
function demoTinyScreenshot(label: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2A0E17"/><stop offset="0.55" stop-color="#12070A"/><stop offset="1" stop-color="#6E1428"/></linearGradient>
    <radialGradient id="r" cx="0.5" cy="0.42" r="0.55"><stop offset="0" stop-color="#F0D49A" stop-opacity="0.35"/><stop offset="1" stop-color="#F0D49A" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="960" height="540" fill="url(#g)"/><rect width="960" height="540" fill="url(#r)"/>
  <rect x="26" y="26" width="908" height="488" rx="18" fill="none" stroke="#D9B36C" stroke-opacity="0.45" stroke-width="2"/>
  <circle cx="480" cy="218" r="72" fill="#1B0C11" stroke="#F0D49A" stroke-width="4"/>
  <text x="480" y="242" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="82" fill="#F0D49A">★</text>
  <text x="480" y="342" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="38" font-weight="700" fill="#F3EAE2">${label}</text>
  <text x="480" y="386" text-anchor="middle" font-family="Consolas, monospace" font-size="16" letter-spacing="3" fill="#D9B36C">GÜIRE · CAPTURA DE EJEMPLO</text>
</svg>`;
  return 'data:image/svg+xml;base64,' + Buffer.from(svg, 'utf8').toString('base64');
}

function demoChallengesState(user: any): { nextId: number; items: any[] } {
  const cached = cacheGet('demochallenges:v1', LONG_CACHE);
  if (cached && Array.isArray(cached.items)) return cached;
  const me = selfRow(user);
  const f = friendRows(Number(user.id));
  if (!f.length) return { nextId: 1, items: [] };
  const now = nowSec();
  const fr = (i: number) => f[i % f.length];
  const mk = (i: number) => ({
    friend_steamid: String(fr(i).friend_steamid),
    persona_name: fr(i).persona_name || `Demo friend ${i + 1}`,
    avatar_url: fr(i).avatar_url || null,
  });
  const a = mk(0);
  const b = mk(1);
  const c = mk(2);
  const hades = demoGameRow(1145360, 'Hades');
  const elden = demoGameRow(1245620, 'ELDEN RING');
  const hollow = demoGameRow(367520, 'Hollow Knight');
  const state = {
    nextId: 4,
    items: [
      {
        id: 1, direction: 'incoming', fromSteamid: a.friend_steamid, toSteamid: me.friend_steamid,
        appid: hades.appid, gameName: hades.name, targetType: 'platinum', targetApiname: null, targetName: 'Platino', targetIcon: null,
        message: '¿Te atreves a sacar el platino antes que yo? 😤',
        fromName: a.persona_name, fromAvatar: a.avatar_url, toName: me.persona_name, toAvatar: me.avatar_url,
        status: 'open', createdAt: now - 5 * 3600, completedAt: null, seen: false, replies: [],
      },
      {
        id: 2, direction: 'outgoing', fromSteamid: me.friend_steamid, toSteamid: b.friend_steamid,
        appid: elden.appid, gameName: elden.name, targetType: 'achievement', targetApiname: 'ach_radahn', targetName: 'Derrota a Radahn', targetIcon: null,
        message: 'A ver si puedes con él sin invocar.',
        fromName: me.persona_name, fromAvatar: me.avatar_url, toName: b.persona_name, toAvatar: b.avatar_url,
        status: 'completed', createdAt: now - 2 * 86400, completedAt: now - 20 * 3600, seen: false,
        replies: [{
          id: 1, fromSteamid: b.friend_steamid, fromName: b.persona_name, fromAvatar: b.avatar_url,
          message: 'Hecho. Ahí va la captura, sin summons y con el nivel bajo.', createdAt: now - 20 * 3600,
          screenshotDataUrl: demoTinyScreenshot('Derrota a Radahn'),
        }],
      },
      {
        id: 3, direction: 'outgoing', fromSteamid: me.friend_steamid, toSteamid: c.friend_steamid,
        appid: hollow.appid, gameName: hollow.name, targetType: 'achievement', targetApiname: 'ach_pantheon', targetName: 'Final verdadero', targetIcon: null,
        message: 'Sin charm de invasión, va.',
        fromName: me.persona_name, fromAvatar: me.avatar_url, toName: c.persona_name, toAvatar: c.avatar_url,
        status: 'open', createdAt: now - 9 * 3600, completedAt: null, seen: true, replies: [],
      },
    ],
  };
  cacheSet('demochallenges:v1', state);
  return state;
}

function saveDemoChallenges(state: any) {
  cacheSet('demochallenges:v1', state);
}

function serializeDemoChallenge(c: any) {
  const replies = (c.replies || []).map((r: any) => ({
    id: Number(r.id), fromSteamid: r.fromSteamid, fromName: r.fromName, fromAvatar: r.fromAvatar || null,
    message: r.message || '', hasScreenshot: !!r.screenshotDataUrl, createdAt: Number(r.createdAt || 0),
  }));
  return { ...c, replies };
}

function demoUnread(state: any) {
  const incoming = state.items.filter((c: any) => c.direction === 'incoming' && !c.seen).length;
  const replies = state.items.filter((c: any) => c.direction === 'outgoing' && !c.seen).length;
  return { incoming, replies, total: incoming + replies };
}

export function getDemoChallenges(user: any) {
  const state = demoChallengesState(user);
  const incoming = state.items.filter((c: any) => c.direction === 'incoming').map(serializeDemoChallenge).sort((a: any, b: any) => b.createdAt - a.createdAt);
  const outgoing = state.items.filter((c: any) => c.direction === 'outgoing').map(serializeDemoChallenge).sort((a: any, b: any) => b.createdAt - a.createdAt);
  return { incoming, outgoing, unread: demoUnread(state) };
}

export function getDemoChallengeSummary(user: any) {
  return { unread: demoUnread(demoChallengesState(user)) };
}

export function createDemoChallenge(user: any, payload: any): { ok: boolean; id?: number; error?: string } {
  const state = demoChallengesState(user);
  const me = selfRow(user);
  const target = get('SELECT * FROM friends WHERE user_id = ? AND friend_steamid = ?', user.id, String(payload.toSteamid || ''));
  if (!target) return { ok: false, error: 'Friend not found' };
  const appid = Number(payload.appid || 0);
  if (!appid) return { ok: false, error: 'Invalid appid' };
  const targetType = payload.targetType === 'platinum' ? 'platinum' : (payload.targetType === 'achievement' ? 'achievement' : '');
  if (!targetType) return { ok: false, error: 'Invalid target' };
  const targetName = String(payload.targetName || (targetType === 'platinum' ? 'Platino' : '')).slice(0, 220);
  if (!targetName) return { ok: false, error: 'Target name required' };
  const targetApiname = targetType === 'achievement' ? String(payload.targetApiname || '') || null : null;
  const dup = state.items.find((c: any) => c.direction === 'outgoing' && c.toSteamid === target.friend_steamid && c.appid === appid && c.targetType === targetType && (c.targetApiname || '') === (targetApiname || '') && c.status === 'open');
  if (dup) return { ok: false, error: 'You already have an open challenge for this' };
  const art = gameArt(appid);
  const id = state.nextId++;
  state.items.push({
    id, direction: 'outgoing', fromSteamid: me.friend_steamid, toSteamid: String(target.friend_steamid),
    appid, gameName: art?.name || String(payload.gameName || `App ${appid}`).slice(0, 200),
    targetType, targetApiname, targetName, targetIcon: null, message: String(payload.message || '').slice(0, 500),
    fromName: me.persona_name, fromAvatar: me.avatar_url, toName: target.persona_name || 'Steam friend', toAvatar: target.avatar_url || null,
    status: 'open', createdAt: nowSec(), completedAt: null, seen: true, replies: [],
  });
  saveDemoChallenges(state);
  return { ok: true, id };
}

export function replyDemoChallenge(user: any, challengeId: number, payload: any): { ok: boolean; id?: number; error?: string } {
  const state = demoChallengesState(user);
  const me = selfRow(user);
  const c = state.items.find((x: any) => Number(x.id) === Number(challengeId));
  if (!c) return { ok: false, error: 'Challenge not found' };
  const message = String(payload.message || '').trim().slice(0, 1000);
  const screenshot = typeof payload.screenshot === 'string' && payload.screenshot ? payload.screenshot : null;
  if (screenshot && !/^data:image\/(?:jpeg|jpg|png|webp|svg\+xml);base64,/i.test(screenshot)) return { ok: false, error: 'Invalid screenshot' };
  if (screenshot && screenshot.length > 1400000) return { ok: false, error: 'Screenshot too large' };
  if (!message && !screenshot) return { ok: false, error: 'Write a message or attach a screenshot' };
  const id = (c.replies || []).reduce((m: number, r: any) => Math.max(m, Number(r.id || 0)), 0) + 1;
  (c.replies ||= []).push({
    id, fromSteamid: me.friend_steamid, fromName: me.persona_name, fromAvatar: me.avatar_url,
    message, screenshotDataUrl: screenshot, createdAt: nowSec(),
  });
  if (c.direction === 'incoming') {
    c.status = 'completed'; c.completedAt ||= nowSec(); c.seen = true;
  } else {
    c.seen = false;
  }
  saveDemoChallenges(state);
  return { ok: true, id };
}

export function seenDemoChallenges(user: any, payload: any = {}) {
  const state = demoChallengesState(user);
  if (payload.incoming !== false) for (const c of state.items) if (c.direction === 'incoming') c.seen = true;
  if (payload.outgoing !== false) for (const c of state.items) if (c.direction === 'outgoing') c.seen = true;
  saveDemoChallenges(state);
}

export function deleteDemoChallenge(user: any, challengeId: number): { ok: boolean; error?: string } {
  const state = demoChallengesState(user);
  const idx = state.items.findIndex((x: any) => Number(x.id) === Number(challengeId) && x.direction === 'outgoing');
  if (idx < 0) return { ok: false, error: 'Challenge not found' };
  state.items.splice(idx, 1);
  saveDemoChallenges(state);
  return { ok: true };
}

export function getDemoChallengeScreenshot(user: any, challengeId: number, replyId: number): { contentType: string; bytes: Buffer } | null {
  const state = demoChallengesState(user);
  const c = state.items.find((x: any) => Number(x.id) === Number(challengeId));
  if (!c) return null;
  const r = (c.replies || []).find((x: any) => Number(x.id) === Number(replyId));
  const dataUrl = r?.screenshotDataUrl;
  if (typeof dataUrl !== 'string') return null;
  const m = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(dataUrl);
  if (!m) return null;
  return { contentType: m[1], bytes: Buffer.from(m[2], 'base64') };
}

// ---------- Tradable cards demo set ----------
export const DEMO_CARD_APPS: Record<number, string[]> = {
  1145360: ['Achilles', 'Artemis', 'Ms. Dusa', 'Lord Hades', 'Megaera', 'Nyx', 'Poseidon', 'Thanatos'],
  1245620: ['Malenia', 'Radahn', 'Ranni', 'Rykard', 'Mohg', 'Godfrey', 'Maliketh', 'Morgott'],
  730: ['Anarchist', 'Balkan', 'FBI', 'IDF', 'Phoenix', 'Sabre'],
  413150: ['Abigail', 'Haley', 'Leah', 'Penny', 'Robin', 'Sandy', 'Shane', 'Wizard'],
  367520: ['The Knight', 'Hornet', 'Grimm', 'Quirrel', 'Tiso', 'Zote'],
  292030: ['Geralt', 'Ciri', 'Yennefer', 'Triss', 'Dandelion', 'Eredin'],
};

export function getDemoTradingCards(appid: number): { owned: number; total: number; cards: { name: string; image: string | null; owned: boolean; position: string }[] } | null {
  const names = DEMO_CARD_APPS[appid];
  if (!names) return null;
  const cards = names.map((name, i) => ({
    name, image: null as string | null, owned: i < Math.max(1, Math.ceil(names.length * 0.375)),
    position: `${i + 1} of ${names.length}, Series 1`,
  }));
  return { owned: cards.filter((c) => c.owned).length, total: cards.length, cards };
}

// Cleanup helper used by tests / account deletion if ever needed.
export function clearDemoSocial(): void {
  run("DELETE FROM app_cache WHERE key IN ('demoreviews:v1','demochallenges:v1')");
}
