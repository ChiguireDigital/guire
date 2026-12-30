import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, CSSProperties, FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle, ArrowLeft, BookOpen, CalendarHeart, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Clock, Copy, Crown, Disc3, Download, ExternalLink, Gamepad2,
  GripVertical, Image as ImageIcon, ImagePlus, KeyRound, LayoutGrid, ListOrdered, Loader2, Maximize2, Music2, Palette, Pencil, Play,
  Plus, RotateCcw, Share2, Shuffle, Star, Swords, Trash2, Trophy, X,
} from 'lucide-react';
import { api, peekCache } from '../../api';
import { errorText, friendlyError } from '../../errors';
import { openExternal } from '../../external';
import RetryBanner from '../../components/RetryBanner';
import { useApp } from '../../store';
import { useI18n } from '../../i18n';
import { fmtInt, timeAgo } from '../../format';
import { Cover, Empty, Loader } from '../../components/Bits';
import ConfirmDialog from '../../components/ConfirmDialog';
import Modal from '../../components/Modal';
import PlaygroundPicker, { toPlaygroundGame } from '../../components/PlaygroundPicker';
import type { PlaygroundGame } from '../../components/PlaygroundPicker';
import { downloadTierListImage } from '../../tierlistImage';

/* ------------------------------------------------------------------ */
/* Types and helpers                                                   */
/* ------------------------------------------------------------------ */

export type RetoKey = 'goty' | 'gotys' | 'favoritos' | 'versus' | 'tierlists' | 'ost';
export type GotyCategory = 'goty' | 'gameplay' | 'narrative' | 'art' | 'soundtrack';
export type VersusFilter = 'random' | 'hours' | 'rating' | 'manual' | 'saga';
export type VersusAutoFilter = 'random' | 'hours' | 'rating';
export type VersusSize = 8 | 16 | 32;

export type GotyBallot = { year: number; categories: Partial<Record<GotyCategory, PlaygroundGame | null>>; updatedAt: number };
export type YearFavorite = { year: number; game: PlaygroundGame; updatedAt: number };
export type VersusTournament = {
  id: string; size: VersusSize; games: PlaygroundGame[]; picks: Record<string, string>;
  champion: string | null; completed: boolean; filter?: VersusFilter; saga?: string | null; createdAt: number; updatedAt: number;
};
export type TierListTier = { id: string; name: string; color: string };
export type TierList = {
  id: string; name: string; tiers: TierListTier[]; games: PlaygroundGame[];
  placements: Record<string, string>; order?: Record<string, string[]>; createdAt: number; updatedAt: number;
};
export type TierDraft = TierList & { isNew?: boolean; presetSaga?: string | null; custom?: boolean };
export type TierPhase = 'pick' | 'tiers' | 'board';
export type OstFilter = 'manual' | 'random' | 'hours' | 'rating' | 'top' | 'saga';
export type OstSaga = { id: string; name: string };
export type OstSong = { v: string; title: string; channel: string; duration: number; gameKey: string };
export type OstTournament = {
  id: string; size: 16 | 32; games: PlaygroundGame[]; songs: OstSong[]; picks: Record<string, string>;
  champion: string | null; completed: boolean; filter?: OstFilter; saga?: string | null; createdAt: number; updatedAt: number;
};
export type OstBracketMatch = {
  id: string; round: number; index: number;
  left: OstSong | null; right: OstSong | null; winner: OstSong | null;
};
export type OstBracket = { rounds: OstBracketMatch[][]; champion: OstSong | null; totalMatches: number; pickedCount: number; currentRound: number };
export type BracketMatch = {
  id: string; round: number; index: number;
  left: PlaygroundGame | null; right: PlaygroundGame | null; winner: PlaygroundGame | null;
};
export type Bracket = { rounds: BracketMatch[][]; champion: PlaygroundGame | null; totalMatches: number; pickedCount: number; currentRound: number };
export type PlaygroundShot = { thumb: string; full: string };

export const GOTY_CATEGORIES: GotyCategory[] = ['goty', 'gameplay', 'narrative', 'art', 'soundtrack'];
export const GOTY_CAT_ICONS = { goty: Crown, gameplay: Gamepad2, narrative: BookOpen, art: Palette, soundtrack: Music2 } as const;
export const VERSUS_FILTERS: VersusFilter[] = ['random', 'hours', 'rating', 'manual', 'saga'];
export const VERSUS_FILTER_ICONS = { random: Shuffle, hours: Clock, rating: Star, manual: ListOrdered, saga: Disc3 } as const;
export const VERSUS_SIZES: VersusSize[] = [8, 16, 32];
export function isAutoVersusFilter(f: VersusFilter | undefined): f is VersusAutoFilter {
  return !f || f === 'random' || f === 'hours' || f === 'rating';
}
export const OST_FILTERS: OstFilter[] = ['manual', 'random', 'hours', 'rating', 'top'];
export const OST_FILTER_ICONS = { manual: ListOrdered, random: Shuffle, hours: Clock, rating: Star, top: Trophy, saga: Disc3 } as const;
export const OST_SAGAS: OstSaga[] = [
  { id: 'mgs', name: 'Metal Gear Solid' },
  { id: 'mario', name: 'Mario' },
  { id: 'yakuza', name: 'Yakuza' },
  { id: 'zelda', name: 'The Legend of Zelda' },
  { id: 'finalfantasy', name: 'Final Fantasy' },
  { id: 'residentevil', name: 'Resident Evil' },
  { id: 'gta', name: 'Grand Theft Auto' },
  { id: 'fromsoftware', name: 'FromSoftware' },
  { id: 'godofwar', name: 'God of War' },
  { id: 'halo', name: 'Halo' },
  { id: 'pokemon', name: 'Pokémon' },
  { id: 'halflife', name: 'Half-Life' },
  { id: 'castlevania', name: 'Castlevania' },
  { id: 'hollowknight', name: 'Hollow Knight & Silksong' },
  { id: 'sonic', name: 'Sonic the Hedgehog' },
  { id: 'megaman', name: 'Mega Man' },
  { id: 'metroid', name: 'Metroid' },
  { id: 'kirby', name: 'Kirby' },
  { id: 'kingdomhearts', name: 'Kingdom Hearts' },
  { id: 'dragonquest', name: 'Dragon Quest' },
  { id: 'persona', name: 'Persona & Shin Megami Tensei' },
  { id: 'monsterhunter', name: 'Monster Hunter' },
  { id: 'devilmaycry', name: 'Devil May Cry' },
  { id: 'nier', name: 'NieR' },
  { id: 'elderscrolls', name: 'The Elder Scrolls' },
  { id: 'fallout', name: 'Fallout' },
  { id: 'witcher', name: 'The Witcher' },
  { id: 'reddead', name: 'Red Dead Redemption' },
  { id: 'tlou', name: 'The Last of Us' },
  { id: 'uncharted', name: 'Uncharted' },
  { id: 'assassinscreed', name: "Assassin's Creed" },
  { id: 'tombraider', name: 'Tomb Raider' },
  { id: 'batman', name: 'Batman: Arkham' },
  { id: 'sims', name: 'The Sims' },
  { id: 'deathstranding', name: 'Death Stranding' },
];
export function ostSagaById(id: string | null | undefined): OstSaga | null {
  return id ? OST_SAGAS.find((s) => s.id === id) || null : null;
}
export function ostModeLabel(filter: OstFilter | undefined, saga: string | null | undefined, t: (key: string, vars?: Record<string, string>) => string): string {
  const f = filter || 'manual';
  if (f === 'saga') return ostSagaById(saga)?.name || t('playground.ost.filter.saga');
  return t(`playground.ost.filter.${f}`);
}

/** Random cover per saga: one of up to 6 IGDB covers from the cached saga pool, picked once per mount. */
export function useSagaCoverPicks(): Record<string, string> {
  const [picks, setPicks] = useState<Record<string, string>>({});
  useEffect(() => {
    let alive = true;
    api<any>('/api/playground/ost/sagas').then((res) => {
      if (!alive) return;
      const map: Record<string, string[]> = {};
      for (const raw of (Array.isArray(res?.sagas) ? res.sagas : [])) {
        const id = String(raw?.id || '');
        if (!id || !Array.isArray(raw?.covers)) continue;
        const urls = raw.covers.filter((u: any) => typeof u === 'string' && /^https:\/\/images\.igdb\.com\//i.test(u)).slice(0, 6);
        if (urls.length) map[id] = urls;
      }
      setPicks((prev) => {
        const next = { ...prev };
        for (const s of OST_SAGAS) {
          const list = map[s.id];
          if (!list || !list.length) continue;
          if (!next[s.id] || !list.includes(next[s.id])) next[s.id] = list[Math.floor(Math.random() * list.length)];
        }
        return next;
      });
    }).catch(() => { /* fallback: initials plate */ });
    return () => { alive = false; };
  }, []);
  return picks;
}

/** Shared "Collector's Vault" catalogue of the 35 pre-established sagas (OST battles and preset Tier Lists). */
export function SagaVault({ kicker, countLabel, title, goLabel, coverPick, onPick, loadingId }: {
  kicker: string; countLabel: string; title: string; goLabel: string;
  coverPick: Record<string, string>; onPick: (saga: OstSaga) => void; loadingId?: string | null;
}) {
  return (
    <section className="pg-ost-sagas" aria-label={title}>
      <div className="pg-ost-sagas-top">
        <span><Swords size={12} aria-hidden="true" /> {kicker}</span>
        <span>{countLabel}</span>
      </div>
      <div className="pg-ost-sagas-head">
        <h3 className="pg-ost-sagas-title">{title}</h3>
      </div>
      <div className={`pg-ost-sagas-grid ${loadingId ? 'is-busy' : ''}`}>
        {OST_SAGAS.map((s, i) => (
          <button
            key={s.id} type="button"
            className={`pg-ost-saga ${loadingId === s.id ? 'is-loading' : ''}`}
            style={{ '--i': i } as CSSProperties}
            onClick={() => onPick(s)} title={s.name}
            disabled={!!loadingId}
            aria-busy={loadingId === s.id || undefined}
          >
            <Cover appid={0} name={s.name} coverUrl={coverPick[s.id] || null} className="pg-ost-saga-cover" />
            <span className="pg-ost-saga-name">{s.name}</span>
            <span className="pg-ost-saga-go" aria-hidden="true">
              {loadingId === s.id ? <Loader2 size={10} className="spin" /> : null}
              {goLabel} <ChevronRight size={10} />
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
export const MIN_YEAR = 1970;
export const OST_MAX_SAVED = 12;

export const TIER_MAX = 10;
export const TIER_MIN = 2;
export const TIER_MAX_GAMES = 500;
export const TIER_MAX_CUSTOM = 30;
export const TIERLIST_MAX_SAVED = 40;
export const TIER_PALETTE = ['#C42B4C', '#D9822B', '#D9B36C', '#3F927E', '#5F6FA8', '#8D5FA8', '#B25B7C', '#6C7A89'];

/** Ordered game keys per tier (also heals lists saved before custom in-tier ordering existed). */
export function normalizeTierOrder(tiers: TierListTier[], games: PlaygroundGame[], placements: Record<string, string>, rawOrder?: Record<string, string[]> | null): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const raw = rawOrder && typeof rawOrder === 'object' ? rawOrder : {};
  for (const t of tiers) {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const key of (Array.isArray(raw[t.id]) ? raw[t.id] : [])) {
      if (seen.has(key) || placements[key] !== t.id) continue;
      seen.add(key);
      list.push(key);
    }
    for (const g of games) {
      if (placements[g.key] === t.id && !seen.has(g.key)) { seen.add(g.key); list.push(g.key); }
    }
    out[t.id] = list;
  }
  return out;
}

export function tierGamesInOrder(list: TierList, tierId: string): PlaygroundGame[] {
  const placed = list.games.filter((g) => list.placements[g.key] === tierId);
  const byKey = new Map(placed.map((g) => [g.key, g]));
  const out: PlaygroundGame[] = [];
  for (const key of (list.order?.[tierId] || [])) {
    const g = byKey.get(key);
    if (g) { out.push(g); byKey.delete(key); }
  }
  for (const g of placed) if (byKey.has(g.key)) out.push(g);
  return out;
}
export function isCustomTierItem(g: PlaygroundGame | null | undefined): boolean {
  return !!g && g.source === 'custom';
}
export function newCustomTierId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return 'c_' + [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}
/** Center-crops a user photo to 3:4 and compresses it to a small JPEG data URL (<= 18 KB) for cheap cloud sync. */
export function compressTierPhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//i.test(file.type || '')) { reject(new Error('not_image')); return; }
    if (file.size > 25 * 1024 * 1024) { reject(new Error('too_big')); return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      try {
        const sw = img.naturalWidth || img.width, sh = img.naturalHeight || img.height;
        if (!sw || !sh) { reject(new Error('decode')); return; }
        const ratio = 3 / 4;
        let sx = 0, sy = 0, cw = sw, ch = sh;
        if (sw / sh > ratio) { cw = Math.round(sh * ratio); sx = Math.round((sw - cw) / 2); }
        else { ch = Math.round(sw / ratio); sy = Math.round((sh - ch) / 2); }
        const sizes: [number, number][] = [[144, 192], [128, 171], [112, 149], [96, 128]];
        const qualities = [0.74, 0.66, 0.58, 0.5, 0.42];
        for (const [w, h] of sizes) {
          const canvas = document.createElement('canvas');
          canvas.width = w; canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) continue;
          ctx.fillStyle = '#150B0E';
          ctx.fillRect(0, 0, w, h);
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, sx, sy, cw, ch, 0, 0, w, h);
          for (const q of qualities) {
            const out = canvas.toDataURL('image/jpeg', q);
            if (out.length <= 18000) { resolve(out); return; }
          }
        }
        reject(new Error('too_big'));
      } catch { reject(new Error('decode')); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('decode')); };
    img.src = url;
  });
}

export function defaultTiers(): TierListTier[] {
  return [
    { id: 't1', name: 'S', color: '#C42B4C' },
    { id: 't2', name: 'A', color: '#D9822B' },
    { id: 't3', name: 'B', color: '#D9B36C' },
    { id: 't4', name: 'C', color: '#3F927E' },
    { id: 't5', name: 'D', color: '#5F6FA8' },
  ];
}

export function randomTierListId(): string {
  const bytes = new Uint8Array(16);
  try { crypto.getRandomValues(bytes); } catch { for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256); }
  return `pgt_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/** Readable label ink (#1B0B0F or #FFF7F0) for any tier color. */
export function tierInk(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return '#FFF7F0';
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const L = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return L > 0.42 ? '#1B0B0F' : '#FFF7F0';
}

/** Font size for the small colored category badges so multi-word tier names wrap by words, not mid-word. */
export function tierCompactFont(name: string, base: number): number {
  const len = name.trim().length;
  if (len <= 3) return base;
  if (len <= 6) return Math.max(10, base - 3.5);
  if (len <= 10) return Math.max(9, base - 5.5);
  return Math.max(8, base - 6.5);
}

export function nextTierId(tiers: TierListTier[]): string {
  let max = 0;
  for (const t of tiers) {
    const m = /^t(\d+)$/.exec(t.id);
    if (m) max = Math.max(max, Number(m[1]));
  }
  let n = max + 1;
  while (tiers.some((t) => t.id === `t${n}`)) n++;
  return `t${n}`;
}

/** First match still waiting for a winner (earliest round), or null when the bracket is complete. */
export function firstPlayableMatch(bracket: Bracket): BracketMatch | null {
  for (let r = 1; r <= bracket.rounds.length; r++) {
    const found = bracket.rounds[r - 1].find((m) => !m.winner && !!m.left && !!m.right);
    if (found) return found;
  }
  return null;
}

export function maxAllowedYear(): number {
  return Math.max(MIN_YEAR, new Date().getFullYear());
}

export function clampYear(n: number): number {
  if (!Number.isFinite(n)) return maxAllowedYear();
  return Math.min(maxAllowedYear(), Math.max(MIN_YEAR, Math.trunc(n)));
}

export function gameHref(g: PlaygroundGame | null | undefined): string {
  if (!g) return '/juegos';
  if (g.owned && g.steamAppid) return `/juegos/${encodeURIComponent(String(g.steamAppid))}`;
  return `/juegos/ext/${encodeURIComponent(g.source)}/${encodeURIComponent(g.sourceId)}`;
}

export function gameSourceLabel(g: PlaygroundGame, t: (key: string) => string): string {
  return g.owned ? t('lists.libraryTag') : t('lists.externalTag');
}

export function versusFilterLabel(v: Pick<VersusTournament, 'filter' | 'saga'>, t: (key: string) => string): string {
  const f = v.filter || 'random';
  if (f === 'saga') return ostSagaById(v.saga)?.name || t('playground.versus.filter.saga');
  return t(`playground.versus.filter.${f}`);
}

export type VersusSaga = { id: string; name: string; cover: string | null; count: number };

/** Sagas from the OST catalogue that have at least 8 games on IGDB (eligible for a saga Versus). */
export function useVersusSagas(): { sagas: VersusSaga[]; loading: boolean } {
  const [sagas, setSagas] = useState<VersusSaga[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let alive = true;
    api<any>('/api/playground/ost/sagas').then((res) => {
      if (!alive) return;
      const byId = new Map<string, any>();
      for (const raw of (Array.isArray(res?.sagas) ? res.sagas : [])) byId.set(String(raw?.id || ''), raw);
      const out: VersusSaga[] = [];
      for (const s of OST_SAGAS) {
        const m = byId.get(s.id);
        const count = Number(m?.gameCount || 0);
        if (count < 8) continue;
        const covers = Array.isArray(m?.covers)
          ? m.covers.filter((u: any) => typeof u === 'string' && /^https:\/\/images\.igdb\.com\//i.test(u))
          : [];
        out.push({ id: s.id, name: s.name, cover: covers[0] || null, count });
      }
      setSagas(out);
    }).catch(() => { /* empty state */ }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);
  return { sagas, loading };
}

export function randomTournamentId(): string {
  const bytes = new Uint8Array(16);
  try { crypto.getRandomValues(bytes); } catch { for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256); }
  return `pgv_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/** Small deterministic PRNG so each reto card gets a stable cover collage from the user's repertoire. */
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

export function versusRoundsCount(size: number): number {
  return size === 32 ? 5 : (size === 16 ? 4 : 3);
}

export function matchId(round: number, index: number): string {
  return `r${round}m${index}`;
}

export function matchesInRound(size: number, round: number): number {
  return Math.max(1, Math.floor(size / Math.pow(2, round)));
}

export function roundLabel(t: (key: string) => string, gamesInRound: number): string {
  if (gamesInRound >= 32) return t('playground.versus.roundOf32');
  if (gamesInRound >= 16) return t('playground.versus.roundOf16');
  if (gamesInRound >= 8) return t('playground.versus.quarter');
  if (gamesInRound >= 4) return t('playground.versus.semi');
  return t('playground.versus.final');
}

/** Derives every round's participants and winners from the stored picks, ignoring stale picks. */
export function computeBracket(v: VersusTournament): Bracket {
  const roundsCount = versusRoundsCount(v.size);
  const byKey = new Map(v.games.map((g) => [g.key, g]));
  const rounds: BracketMatch[][] = [];
  let prevWinners: (PlaygroundGame | null)[] = [];
  for (let r = 1; r <= roundsCount; r++) {
    const count = matchesInRound(v.size, r);
    const matches: BracketMatch[] = [];
    const winners: (PlaygroundGame | null)[] = [];
    for (let i = 0; i < count; i++) {
      const left = r === 1 ? (v.games[2 * i] || null) : (prevWinners[2 * i] || null);
      const right = r === 1 ? (v.games[2 * i + 1] || null) : (prevWinners[2 * i + 1] || null);
      const id = matchId(r, i);
      const picked = v.picks?.[id] ? byKey.get(v.picks[id]) || null : null;
      const winner = picked && ((left && picked.key === left.key) || (right && picked.key === right.key)) ? picked : null;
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
  return { rounds, champion, totalMatches: v.size - 1, pickedCount, currentRound };
}

/** Applies a winner to one match and drops downstream picks that are no longer valid. */
export function applyPick(v: VersusTournament, round: number, index: number, gameKey: string): { picks: Record<string, string>; champion: string | null } {
  const raw: Record<string, string> = { ...(v.picks || {}), [matchId(round, index)]: gameKey };
  const roundsCount = versusRoundsCount(v.size);
  const clean: Record<string, string> = {};
  let prevWinners: (string | null)[] = [];
  for (let r = 1; r <= roundsCount; r++) {
    const count = matchesInRound(v.size, r);
    const winners: (string | null)[] = [];
    for (let i = 0; i < count; i++) {
      const id = matchId(r, i);
      const left = r === 1 ? (v.games[2 * i]?.key || null) : (prevWinners[2 * i] || null);
      const right = r === 1 ? (v.games[2 * i + 1]?.key || null) : (prevWinners[2 * i + 1] || null);
      const p = raw[id];
      const valid = !!p && (p === left || p === right);
      if (valid) clean[id] = p;
      winners.push(valid ? p : null);
    }
    prevWinners = winners;
  }
  return { picks: clean, champion: prevWinners[0] || null };
}

/** Same knockout bracket logic as Versus, over OST songs (keyed by YouTube video id). */
export function randomOstId(): string {
  const bytes = new Uint8Array(16);
  try { crypto.getRandomValues(bytes); } catch { for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256); }
  return `pgo_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export function formatOstDuration(seconds: number): string {
  const s = Math.max(0, Math.trunc(Number(seconds) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

/**
 * YouTube player URL for a song. The desktop app is served from http://127.0.0.1:<port>, and YouTube
 * rejects many music/OST videos (error 150) when the embed Referer is an IP address. On loopback we
 * frame the sidecar's localhost wrapper page so YouTube receives a localhost Referer; the web/PWA
 * build keeps embedding youtube-nocookie.com directly.
 */
export function ostEmbedUrl(v: string): string {
  const id = /^[A-Za-z0-9_-]{11}$/.test(v) ? v : '';
  if (id && typeof location !== 'undefined' && location.protocol === 'http:' && (location.hostname === '127.0.0.1' || location.hostname === 'localhost')) {
    const host = location.hostname === 'localhost' ? location.host : 'localhost';
    return `${location.protocol}//${host}:${location.port}/api/embed/yt/${id}`;
  }
  return `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&playsinline=1&modestbranding=1`;
}

export function computeOstBracket(t: OstTournament): OstBracket {
  const roundsCount = versusRoundsCount(t.size);
  const byId = new Map(t.songs.map((s) => [s.v, s]));
  const rounds: OstBracketMatch[][] = [];
  let prevWinners: (OstSong | null)[] = [];
  for (let r = 1; r <= roundsCount; r++) {
    const count = matchesInRound(t.size, r);
    const matches: OstBracketMatch[] = [];
    const winners: (OstSong | null)[] = [];
    for (let i = 0; i < count; i++) {
      const left = r === 1 ? (t.songs[2 * i] || null) : (prevWinners[2 * i] || null);
      const right = r === 1 ? (t.songs[2 * i + 1] || null) : (prevWinners[2 * i + 1] || null);
      const id = matchId(r, i);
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

export function firstOstPlayableMatch(bracket: OstBracket): OstBracketMatch | null {
  for (let r = 1; r <= bracket.rounds.length; r++) {
    const found = bracket.rounds[r - 1].find((m) => !m.winner && !!m.left && !!m.right);
    if (found) return found;
  }
  return null;
}

export function applyOstPick(t: OstTournament, round: number, index: number, videoId: string): { picks: Record<string, string>; champion: string | null } {
  const raw: Record<string, string> = { ...(t.picks || {}), [matchId(round, index)]: videoId };
  const roundsCount = versusRoundsCount(t.size);
  const clean: Record<string, string> = {};
  let prevWinners: (string | null)[] = [];
  for (let r = 1; r <= roundsCount; r++) {
    const count = matchesInRound(t.size, r);
    const winners: (string | null)[] = [];
    for (let i = 0; i < count; i++) {
      const id = matchId(r, i);
      const left = r === 1 ? (t.songs[2 * i]?.v || null) : (prevWinners[2 * i] || null);
      const right = r === 1 ? (t.songs[2 * i + 1]?.v || null) : (prevWinners[2 * i + 1] || null);
      const p = raw[id];
      const valid = !!p && (p === left || p === right);
      if (valid) clean[id] = p;
      winners.push(valid ? p : null);
    }
    prevWinners = winners;
  }
  return { picks: clean, champion: prevWinners[0] || null };
}

/* ------------------------------------------------------------------ */
/* Year stepper                                                        */
/* ------------------------------------------------------------------ */

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* fallback below */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.top = '-1000px'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch { return false; }
}

export function YearStepper({ year, min, max, onChange, label, disabled }: {
  year: number; min: number; max: number; onChange: (year: number) => void; label: string; disabled?: boolean;
}) {
  const { t } = useI18n();
  const years = useMemo(() => {
    const out: number[] = [];
    for (let y = max; y >= min; y--) out.push(y);
    return out;
  }, [min, max]);
  return (
    <div className="pg-year-stepper">
      <button
        type="button" className="icon-btn pg-year-btn" onClick={() => onChange(Math.max(min, year - 1))}
        disabled={disabled || year <= min} aria-label={t('playground.goty.prevYear')}
      ><ChevronLeft size={16} /></button>
      <select
        className="pg-year-select" value={year} disabled={disabled}
        onChange={(e) => onChange(Math.min(max, Math.max(min, Number(e.target.value) || year)))}
        aria-label={label}
      >
        {years.map((y) => <option key={y} value={y}>{y}</option>)}
      </select>
      <button
        type="button" className="icon-btn pg-year-btn" onClick={() => onChange(Math.min(max, year + 1))}
        disabled={disabled || year >= max} aria-label={t('playground.goty.nextYear')}
      ><ChevronRight size={16} /></button>
    </div>
  );
}
