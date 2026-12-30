// Tiny helpers used by the Playground landing cards. Kept apart from `common.tsx` + mode views so
// the landing chunk stays under the 40 KB budget (the modes are lazy-loaded on demand).
import type { OstBracket, OstBracketMatch, OstSong, OstTournament } from './common';
import type { PlaygroundGame } from '../../components/PlaygroundPicker';

export function seededShuffle<T>(list: T[], seed: number): T[] {
  let a = seed >>> 0;
  const rand = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function maxAllowedYear(): number {
  return Math.max(1970, new Date().getFullYear());
}

export function tierInk(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return '#FFF7F0';
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const L = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return L > 0.42 ? '#1B0B0F' : '#FFF7F0';
}

export function tierCompactFont(name: string, base: number): number {
  const len = name.trim().length;
  if (len <= 3) return base;
  if (len <= 6) return Math.max(10, base - 3.5);
  if (len <= 10) return Math.max(9, base - 5.5);
  return Math.max(8, base - 6.5);
}

/** Minimal OST bracket computation for the landing card preview (champion + final match). */
export function computeOstBracket(t: OstTournament): OstBracket {
  const roundsCount = t.size === 32 ? 5 : (t.size === 16 ? 4 : 3);
  const byId = new Map<string, OstSong>(t.songs.map((s) => [s.v, s]));
  const rounds: OstBracketMatch[][] = [];
  let prevWinners: (OstSong | null)[] = [];
  for (let r = 1; r <= roundsCount; r++) {
    const count = Math.max(1, Math.floor(t.size / Math.pow(2, r)));
    const matches: OstBracketMatch[] = [];
    const winners: (OstSong | null)[] = [];
    for (let i = 0; i < count; i++) {
      const left = r === 1 ? (t.songs[2 * i] || null) : (prevWinners[2 * i] || null);
      const right = r === 1 ? (t.songs[2 * i + 1] || null) : (prevWinners[2 * i + 1] || null);
      const id = `r${r}m${i}`;
      const picked = t.picks?.[id] ? byId.get(t.picks[id]) || null : null;
      const winner = picked && ((left && picked.v === left.v) || (right && picked.v === right.v)) ? picked : null;
      matches.push({ id, round: r, index: i, left, right, winner });
      winners.push(winner);
    }
    rounds.push(matches);
    prevWinners = winners;
  }
  const all = rounds.flat();
  const champion = rounds[roundsCount - 1]?.[0]?.winner || null;
  const pickedCount = all.filter((m) => !!m.winner).length;
  let currentRound = roundsCount;
  for (let r = 1; r <= roundsCount; r++) {
    if (rounds[r - 1].some((m) => !m.winner && !!m.left && !!m.right)) { currentRound = r; break; }
  }
  return { rounds, champion, totalMatches: t.size - 1, pickedCount, currentRound };
}

export function toPlaygroundGame(raw: any): PlaygroundGame | null {
  if (!raw || typeof raw !== 'object') return null;
  const source = raw.source === 'igdb' ? 'igdb' : (raw.source === 'steam' ? 'steam' : null);
  if (!source) return null;
  const sourceId = String(raw.sourceId ?? raw.source_id ?? '').trim();
  if (!/^[1-9]\d{0,8}$/.test(sourceId) || Number(sourceId) >= 900000000) return null;
  const name = String(raw.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!name) return null;
  const rawSteam = raw.steamAppid ?? raw.steam_appid;
  let steamAppid: number | null = rawSteam != null && rawSteam !== '' ? Number(rawSteam) : (source === 'steam' ? Number(sourceId) : null);
  if (steamAppid != null && (!Number.isInteger(steamAppid) || steamAppid <= 0 || steamAppid >= 900000000)) steamAppid = null;
  const ownedFlag = raw.owned === true || raw.owned === 1 || raw.external === false || raw.external === 0;
  const str = (v: any) => (typeof v === 'string' && v ? v : null);
  if (ownedFlag && steamAppid) {
    return {
      key: `owned:steam:${steamAppid}`, owned: true, source: 'steam', sourceId: String(steamAppid), name,
      coverImage: str(raw.coverImage), headerImage: str(raw.headerImage), iconUrl: str(raw.iconUrl),
      steamAppid, igdbId: null,
    };
  }
  const rawIgdb = raw.igdbId ?? raw.igdb_id;
  const igdbNum = source === 'igdb' ? Number(sourceId) : (rawIgdb != null && rawIgdb !== '' ? Number(rawIgdb) : null);
  const igdbId = igdbNum != null && Number.isInteger(igdbNum) && igdbNum > 0 && igdbNum < 900000000 ? igdbNum : null;
  return {
    key: `ext:${source}:${sourceId}`, owned: false, source, sourceId, name,
    coverImage: str(raw.coverImage), headerImage: str(raw.headerImage), iconUrl: str(raw.iconUrl),
    steamAppid, igdbId,
  };
}
