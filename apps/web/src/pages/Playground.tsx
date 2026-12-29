import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, CSSProperties, FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle, ArrowLeft, BookOpen, CalendarHeart, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Clock, Copy, Crown, Disc3, Download, ExternalLink, Gamepad2,
  GripVertical, Image as ImageIcon, ImagePlus, KeyRound, LayoutGrid, Lightbulb, ListOrdered, Loader2, Maximize2, MessageCirclePlus, Music2, Palette, Pencil, Play,
  Plus, RotateCcw, Send, Share2, Shuffle, Star, Swords, Trash2, Trophy, X,
} from 'lucide-react';
import { api, peekCache } from '../api';
import { errorText, friendlyError } from '../errors';
import { openExternal } from '../external';
import RetryBanner from '../components/RetryBanner';
import { useApp } from '../store';
import { useI18n } from '../i18n';
import { fmtInt, timeAgo } from '../format';
import { Avatar, Cover, Empty, Loader } from '../components/Bits';
import ConfirmDialog from '../components/ConfirmDialog';
import Modal from '../components/Modal';
import PlaygroundPicker, { toPlaygroundGame } from '../components/PlaygroundPicker';
import type { PlaygroundGame } from '../components/PlaygroundPicker';
import { downloadTierListImage } from '../tierlistImage';

/* ------------------------------------------------------------------ */
/* Types and helpers                                                   */
/* ------------------------------------------------------------------ */

type RetoKey = 'goty' | 'gotys' | 'favoritos' | 'versus' | 'tierlists' | 'ost';
type GotyCategory = 'goty' | 'gameplay' | 'narrative' | 'art' | 'soundtrack';
type VersusFilter = 'random' | 'hours' | 'rating' | 'manual' | 'saga';
type VersusAutoFilter = 'random' | 'hours' | 'rating';
type VersusSize = 8 | 16 | 32;

type GotyBallot = { year: number; categories: Partial<Record<GotyCategory, PlaygroundGame | null>>; updatedAt: number };
type YearFavorite = { year: number; game: PlaygroundGame; updatedAt: number };
type VersusTournament = {
  id: string; size: VersusSize; games: PlaygroundGame[]; picks: Record<string, string>;
  champion: string | null; completed: boolean; filter?: VersusFilter; saga?: string | null; createdAt: number; updatedAt: number;
};
type TierListTier = { id: string; name: string; color: string };
type TierList = {
  id: string; name: string; tiers: TierListTier[]; games: PlaygroundGame[];
  placements: Record<string, string>; order?: Record<string, string[]>; createdAt: number; updatedAt: number;
};
type TierDraft = TierList & { isNew?: boolean; presetSaga?: string | null; custom?: boolean };
type TierPhase = 'pick' | 'tiers' | 'board';
type OstFilter = 'manual' | 'random' | 'hours' | 'rating' | 'top' | 'saga';
type OstSaga = { id: string; name: string };
type OstSong = { v: string; title: string; channel: string; duration: number; gameKey: string };
type OstTournament = {
  id: string; size: 16 | 32; games: PlaygroundGame[]; songs: OstSong[]; picks: Record<string, string>;
  champion: string | null; completed: boolean; filter?: OstFilter; saga?: string | null; createdAt: number; updatedAt: number;
};
type OstBracketMatch = {
  id: string; round: number; index: number;
  left: OstSong | null; right: OstSong | null; winner: OstSong | null;
};
type OstBracket = { rounds: OstBracketMatch[][]; champion: OstSong | null; totalMatches: number; pickedCount: number; currentRound: number };
type PlaygroundSuggestion = {
  id: number; message: string; authorName: string; authorAvatar: string | null; createdAt: number; mine: boolean;
};

type BracketMatch = {
  id: string; round: number; index: number;
  left: PlaygroundGame | null; right: PlaygroundGame | null; winner: PlaygroundGame | null;
};
type Bracket = { rounds: BracketMatch[][]; champion: PlaygroundGame | null; totalMatches: number; pickedCount: number; currentRound: number };
type PlaygroundShot = { thumb: string; full: string };

const GOTY_CATEGORIES: GotyCategory[] = ['goty', 'gameplay', 'narrative', 'art', 'soundtrack'];
const GOTY_CAT_ICONS = { goty: Crown, gameplay: Gamepad2, narrative: BookOpen, art: Palette, soundtrack: Music2 } as const;
const VERSUS_FILTERS: VersusFilter[] = ['random', 'hours', 'rating', 'manual', 'saga'];
const VERSUS_FILTER_ICONS = { random: Shuffle, hours: Clock, rating: Star, manual: ListOrdered, saga: Disc3 } as const;
const VERSUS_SIZES: VersusSize[] = [8, 16, 32];
function isAutoVersusFilter(f: VersusFilter | undefined): f is VersusAutoFilter {
  return !f || f === 'random' || f === 'hours' || f === 'rating';
}
const OST_FILTERS: OstFilter[] = ['manual', 'random', 'hours', 'rating', 'top'];
const OST_FILTER_ICONS = { manual: ListOrdered, random: Shuffle, hours: Clock, rating: Star, top: Trophy, saga: Disc3 } as const;
const OST_SAGAS: OstSaga[] = [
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
];
function ostSagaById(id: string | null | undefined): OstSaga | null {
  return id ? OST_SAGAS.find((s) => s.id === id) || null : null;
}
function ostModeLabel(filter: OstFilter | undefined, saga: string | null | undefined, t: (key: string, vars?: Record<string, string>) => string): string {
  const f = filter || 'manual';
  if (f === 'saga') return ostSagaById(saga)?.name || t('playground.ost.filter.saga');
  return t(`playground.ost.filter.${f}`);
}

/** Random cover per saga: one of up to 6 IGDB covers from the cached saga pool, picked once per mount. */
function useSagaCoverPicks(): Record<string, string> {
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

/** Shared "Collector's Vault" catalogue of the 30 pre-established sagas (OST battles and preset Tier Lists). */
function SagaVault({ kicker, countLabel, title, goLabel, coverPick, onPick, loadingId }: {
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
const MIN_YEAR = 1970;
const OST_MAX_SAVED = 12;

const TIER_MAX = 10;
const TIER_MIN = 2;
const TIER_MAX_GAMES = 500;
const TIER_MAX_CUSTOM = 30;
const TIERLIST_MAX_SAVED = 40;
const TIER_PALETTE = ['#C42B4C', '#D9822B', '#D9B36C', '#3F927E', '#5F6FA8', '#8D5FA8', '#B25B7C', '#6C7A89'];

/** Ordered game keys per tier (also heals lists saved before custom in-tier ordering existed). */
function normalizeTierOrder(tiers: TierListTier[], games: PlaygroundGame[], placements: Record<string, string>, rawOrder?: Record<string, string[]> | null): Record<string, string[]> {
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

function tierGamesInOrder(list: TierList, tierId: string): PlaygroundGame[] {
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
function isCustomTierItem(g: PlaygroundGame | null | undefined): boolean {
  return !!g && g.source === 'custom';
}
function newCustomTierId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return 'c_' + [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}
/** Center-crops a user photo to 3:4 and compresses it to a small JPEG data URL (<= 18 KB) for cheap cloud sync. */
function compressTierPhoto(file: File): Promise<string> {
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

function defaultTiers(): TierListTier[] {
  return [
    { id: 't1', name: 'S', color: '#C42B4C' },
    { id: 't2', name: 'A', color: '#D9822B' },
    { id: 't3', name: 'B', color: '#D9B36C' },
    { id: 't4', name: 'C', color: '#3F927E' },
    { id: 't5', name: 'D', color: '#5F6FA8' },
  ];
}

function randomTierListId(): string {
  const bytes = new Uint8Array(16);
  try { crypto.getRandomValues(bytes); } catch { for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256); }
  return `pgt_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/** Readable label ink (#1B0B0F or #FFF7F0) for any tier color. */
function tierInk(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return '#FFF7F0';
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const L = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return L > 0.42 ? '#1B0B0F' : '#FFF7F0';
}

/** Font size for the small colored category badges so multi-word tier names wrap by words, not mid-word. */
function tierCompactFont(name: string, base: number): number {
  const len = name.trim().length;
  if (len <= 3) return base;
  if (len <= 6) return Math.max(10, base - 3.5);
  if (len <= 10) return Math.max(9, base - 5.5);
  return Math.max(8, base - 6.5);
}

function nextTierId(tiers: TierListTier[]): string {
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
function firstPlayableMatch(bracket: Bracket): BracketMatch | null {
  for (let r = 1; r <= bracket.rounds.length; r++) {
    const found = bracket.rounds[r - 1].find((m) => !m.winner && !!m.left && !!m.right);
    if (found) return found;
  }
  return null;
}

function maxAllowedYear(): number {
  return Math.max(MIN_YEAR, new Date().getFullYear());
}

function clampYear(n: number): number {
  if (!Number.isFinite(n)) return maxAllowedYear();
  return Math.min(maxAllowedYear(), Math.max(MIN_YEAR, Math.trunc(n)));
}

function gameHref(g: PlaygroundGame | null | undefined): string {
  if (!g) return '/juegos';
  if (g.owned && g.steamAppid) return `/juegos/${encodeURIComponent(String(g.steamAppid))}`;
  return `/juegos/ext/${encodeURIComponent(g.source)}/${encodeURIComponent(g.sourceId)}`;
}

function gameSourceLabel(g: PlaygroundGame, t: (key: string) => string): string {
  return g.owned ? t('lists.libraryTag') : t('lists.externalTag');
}

function versusFilterLabel(v: Pick<VersusTournament, 'filter' | 'saga'>, t: (key: string) => string): string {
  const f = v.filter || 'random';
  if (f === 'saga') return ostSagaById(v.saga)?.name || t('playground.versus.filter.saga');
  return t(`playground.versus.filter.${f}`);
}

type VersusSaga = { id: string; name: string; cover: string | null; count: number };

/** Sagas from the OST catalogue that have at least 8 games on IGDB (eligible for a saga Versus). */
function useVersusSagas(): { sagas: VersusSaga[]; loading: boolean } {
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

function randomTournamentId(): string {
  const bytes = new Uint8Array(16);
  try { crypto.getRandomValues(bytes); } catch { for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256); }
  return `pgv_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/** Small deterministic PRNG so each reto card gets a stable cover collage from the user's repertoire. */
function seededShuffle<T>(list: T[], seed: number): T[] {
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

function versusRoundsCount(size: number): number {
  return size === 32 ? 5 : (size === 16 ? 4 : 3);
}

function matchId(round: number, index: number): string {
  return `r${round}m${index}`;
}

function matchesInRound(size: number, round: number): number {
  return Math.max(1, Math.floor(size / Math.pow(2, round)));
}

function roundLabel(t: (key: string) => string, gamesInRound: number): string {
  if (gamesInRound >= 32) return t('playground.versus.roundOf32');
  if (gamesInRound >= 16) return t('playground.versus.roundOf16');
  if (gamesInRound >= 8) return t('playground.versus.quarter');
  if (gamesInRound >= 4) return t('playground.versus.semi');
  return t('playground.versus.final');
}

/** Derives every round's participants and winners from the stored picks, ignoring stale picks. */
function computeBracket(v: VersusTournament): Bracket {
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
function applyPick(v: VersusTournament, round: number, index: number, gameKey: string): { picks: Record<string, string>; champion: string | null } {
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
function randomOstId(): string {
  const bytes = new Uint8Array(16);
  try { crypto.getRandomValues(bytes); } catch { for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256); }
  return `pgo_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

function formatOstDuration(seconds: number): string {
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
function ostEmbedUrl(v: string): string {
  const id = /^[A-Za-z0-9_-]{11}$/.test(v) ? v : '';
  if (id && typeof location !== 'undefined' && location.protocol === 'http:' && (location.hostname === '127.0.0.1' || location.hostname === 'localhost')) {
    const host = location.hostname === 'localhost' ? location.host : 'localhost';
    return `${location.protocol}//${host}:${location.port}/api/embed/yt/${id}`;
  }
  return `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&playsinline=1&modestbranding=1`;
}

function computeOstBracket(t: OstTournament): OstBracket {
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

function firstOstPlayableMatch(bracket: OstBracket): OstBracketMatch | null {
  for (let r = 1; r <= bracket.rounds.length; r++) {
    const found = bracket.rounds[r - 1].find((m) => !m.winner && !!m.left && !!m.right);
    if (found) return found;
  }
  return null;
}

function applyOstPick(t: OstTournament, round: number, index: number, videoId: string): { picks: Record<string, string>; champion: string | null } {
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

function YearStepper({ year, min, max, onChange, label, disabled }: {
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

/* ------------------------------------------------------------------ */
/* Reto 1: Personal GOTYS                                                */
/* ------------------------------------------------------------------ */

function GotyView({ ballots, onBallotChange, onBack, lang, variant = 'personal' }: {
  ballots: GotyBallot[];
  onBallotChange: (year: number, ballot: GotyBallot | null) => void;
  onBack: () => void;
  lang: string;
  variant?: 'personal' | 'year';
}) {
  const { t, tp } = useI18n();
  const { toast } = useApp();
  const isYearMode = variant === 'year';
  const apiPath = isYearMode ? '/api/playground/gotys' : '/api/playground/goty';
  const maxYear = maxAllowedYear();
  const [year, setYear] = useState<number>(() => {
    const saved = ballots.map((b) => Number(b.year)).filter((y) => y >= MIN_YEAR && y <= maxYear);
    return saved.length ? Math.max(...saved) : maxYear;
  });
  const [picker, setPicker] = useState<{ year: number; cat: GotyCategory } | null>(null);
  const [saving, setSaving] = useState(false);
  const [clearYear, setClearYear] = useState<number | null>(null);

  const ballotByYear = useMemo(() => {
    const map = new Map<number, GotyBallot>();
    for (const b of ballots) map.set(Number(b.year), b);
    return map;
  }, [ballots]);
  const selectedYear = clampYear(year);
  const rows = useMemo(() => {
    const set = new Set<number>(ballots.map((b) => Number(b.year)).filter((y) => y >= MIN_YEAR && y <= maxYear));
    set.add(selectedYear);
    return [...set].sort((a, b) => b - a);
  }, [ballots, selectedYear, maxYear]);

  useEffect(() => {
    const el = document.getElementById(`pg-goty-row-${selectedYear}`);
    if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selectedYear]);

  const categoriesFor = (y: number) => ballotByYear.get(Number(y))?.categories || {};

  async function persist(targetYear: number, nextCategories: Partial<Record<GotyCategory, PlaygroundGame | null>>) {
    if (saving) return;
    const prev = ballotByYear.get(Number(targetYear)) || null;
    const now = Math.floor(Date.now() / 1000);
    const nextFilled = GOTY_CATEGORIES.filter((k) => !!nextCategories[k]).length;
    const optimistic: GotyBallot | null = nextFilled > 0
      ? { year: targetYear, categories: nextCategories, updatedAt: Math.max(now, (prev?.updatedAt || 0) + 1) }
      : null;
    onBallotChange(targetYear, optimistic);
    setSaving(true);
    try {
      const res = await api<any>(apiPath, { method: 'POST', body: { year: targetYear, categories: nextCategories } });
      const saved: GotyBallot | null = res?.ballot || null;
      if (nextFilled === 0) {
        onBallotChange(targetYear, null);
        toast(t('playground.goty.ballotClearedToast', { year: String(targetYear) }), 'ok', { id: 'pg-goty-clear' });
      } else {
        onBallotChange(targetYear, saved || optimistic);
        toast(t('playground.goty.ballotSavedToast', { year: String(targetYear) }), 'ok', { id: 'pg-goty-save' });
      }
    } catch (e: any) {
      onBallotChange(targetYear, prev);
      toast(errorText(e, t, 'playground.goty.errorSave'), 'err');
    } finally {
      setSaving(false);
    }
  }

  function pickGame(targetYear: number, cat: GotyCategory, game: PlaygroundGame) {
    setPicker(null);
    const next = { ...categoriesFor(targetYear), [cat]: game };
    void persist(targetYear, next);
  }

  function removeGame(targetYear: number, cat: GotyCategory) {
    const next = { ...categoriesFor(targetYear), [cat]: null };
    void persist(targetYear, next);
  }

  const pickerLabel = picker ? t(`playground.goty.cat.${picker.cat}`) : '';
  const pickerSelected = picker ? (categoriesFor(picker.year)[picker.cat] || null)?.key || null : null;

  return (
    <div className="pg-sub">
      <div className="pg-sub-head">
        <button type="button" className="btn btn-ghost btn-sm pg-back" onClick={onBack}>
          <ArrowLeft size={12} /> {t('playground.back')}
        </button>
        <div className="pg-sub-heading">
          <h2 className="pg-sub-title">{t(isYearMode ? 'playground.gotys.title' : 'playground.goty.title')}</h2>
          {isYearMode && <p className="pg-sub-lead">{t('playground.gotys.lead', { year: String(selectedYear) })}</p>}
        </div>
      </div>

      <div className="pg-goty-bar">
        <div className="pg-goty-bar-year">
          <span className="kicker">{t('playground.goty.yearLabel')}</span>
          <YearStepper year={selectedYear} min={MIN_YEAR} max={maxYear} onChange={(y) => setYear(clampYear(y))} label={t('playground.goty.yearLabel')} disabled={saving} />
        </div>
        <div className="pg-goty-bar-side">
          <span className={`pg-save-state ${saving ? 'is-saving' : ''}`} role="status" aria-live="polite">
            {saving ? <><Loader2 size={12} className="spin" /> {t('playground.goty.saving')}</> : null}
          </span>
          {ballots.length > 0 && <span className="tag gold">{tp('playground.goty.meta', ballots.length, { n: fmtInt(ballots.length) })}</span>}
        </div>
      </div>

      <div className="pg-goty-rows">
        {rows.map((y) => {
          const cats = categoriesFor(y);
          const filled = GOTY_CATEGORIES.filter((k) => !!cats[k]).length;
          return (
            <section className={`pg-goty-row ${y === selectedYear ? 'is-active' : ''}`} id={`pg-goty-row-${y}`} key={y}>
              <div className="pg-goty-row-head">
                <div className="pg-goty-row-title">
                  <h3 className="pg-goty-year">{y}</h3>
                  {filled > 0 && <span className="pg-goty-filled">{t('playground.goty.filled', { n: filled })}</span>}
                </div>
                {filled > 0 && (
                  <button type="button" className="btn btn-ghost btn-sm pg-goty-clear" onClick={() => setClearYear(y)} disabled={saving}>
                    <Trash2 size={12} /> {t('playground.goty.clear')}
                  </button>
                )}
              </div>
              <div className="pg-goty-cats">
                {GOTY_CATEGORIES.map((cat) => {
                  const game = cats[cat] || null;
                  const label = t(`playground.goty.cat.${cat}`);
                  const CatIcon = GOTY_CAT_ICONS[cat];
                  return (
                    <div className={`pg-goty-slot ${game ? 'has-game' : 'is-empty'} ${cat === 'goty' ? 'is-main' : ''}`} key={cat}>
                      <div className="pg-goty-card-wrap">
                        <button
                          type="button" className="pg-goty-card" onClick={() => setPicker({ year: y, cat })} disabled={saving}
                          aria-label={game
                            ? t('playground.goty.changeAria', { category: label })
                            : t('playground.goty.chooseAria', { category: label })}
                        >
                          {game ? (
                            <>
                              <Cover appid={game.steamAppid || 0} name={game.name} iconUrl={game.iconUrl} coverUrl={game.coverImage} headerImage={game.headerImage} className="pg-goty-cover" />
                              {cat === 'goty' && <span className="pg-goty-badge" aria-hidden="true"><Crown size={12} /></span>}
                            </>
                          ) : (
                            <span className="pg-goty-empty-art">
                              <span className="pg-goty-plus" aria-hidden="true"><Plus size={20} /></span>
                              <span className="pg-goty-empty-txt">{t('playground.goty.choose')}</span>
                            </span>
                          )}
                        </button>
                        {game && (
                          <button
                            type="button" className="pg-goty-remove" onClick={() => removeGame(y, cat)} disabled={saving}
                            aria-label={t('playground.goty.removeAria', { name: game.name, category: label })} title={t('playground.goty.remove')}
                          ><X size={13} /></button>
                        )}
                      </div>
                      <div className="pg-goty-label">
                        <span className="pg-goty-label-top"><CatIcon size={12} aria-hidden="true" />{label}</span>
                        {game
                          ? <span className="pg-goty-game" title={game.name}>{game.name}</span>
                          : <span className="pg-goty-hint">{t(`playground.goty.cat.${cat}Hint`, { year: String(y) })}</span>}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      {picker && (
        <PlaygroundPicker
          title={t('playground.picker.titleFor', { label: pickerLabel })}
          selectedKey={pickerSelected}
          lang={lang}
          releaseYear={isYearMode ? picker.year : null}
          onPick={(g) => pickGame(picker.year, picker.cat, g)}
          onClose={() => setPicker(null)}
        />
      )}
      {clearYear != null && (
        <ConfirmDialog
          title={t('playground.goty.clear')}
          message={t('playground.goty.confirmClear', { year: String(clearYear) })}
          confirmLabel={t('playground.goty.clear')}
          danger
          busy={saving}
          onConfirm={() => { const y = clearYear; setClearYear(null); void persist(y, {}); }}
          onCancel={() => setClearYear(null)}
        />
      )}
    </div>
  );
}

function FavoritesView({ favorites, onFavoriteChange, onBack, lang }: {
  favorites: YearFavorite[];
  onFavoriteChange: (year: number, favorite: YearFavorite | null) => void;
  onBack: () => void;
  lang: string;
}) {
  const { t, tp } = useI18n();
  const { toast } = useApp();
  const maxYear = maxAllowedYear();
  const sorted = useMemo(() => [...favorites].sort((a, b) => b.year - a.year), [favorites]);
  const [year, setYear] = useState<number>(() => maxYear);
  const [pickerYear, setPickerYear] = useState<number | null>(null);
  const [savingYear, setSavingYear] = useState<number | null>(null);
  const [removingYear, setRemovingYear] = useState<number | null>(null);
  const [removeTarget, setRemoveTarget] = useState<YearFavorite | null>(null);
  const busy = savingYear != null || removingYear != null;
  const selectedFavorite = favorites.find((f) => f.year === year) || null;

  async function pick(targetYear: number, game: PlaygroundGame) {
    setPickerYear(null);
    if (busy) return;
    const prev = favorites.find((f) => f.year === targetYear) || null;
    const temp: YearFavorite = { year: targetYear, game, updatedAt: Math.max(Math.floor(Date.now() / 1000), (prev?.updatedAt || 0) + 1) };
    onFavoriteChange(targetYear, temp);
    setSavingYear(targetYear);
    try {
      const res = await api<any>('/api/playground/favorites', { method: 'POST', body: { year: targetYear, game } });
      if (res?.favorite) onFavoriteChange(targetYear, res.favorite);
      toast(t('playground.fav.savedToast', { year: String(targetYear) }), 'ok', { id: 'pg-fav-save' });
    } catch (e: any) {
      onFavoriteChange(targetYear, prev);
      toast(errorText(e, t, 'playground.fav.errorSave'), 'err');
    } finally {
      setSavingYear(null);
    }
  }

  async function remove(target: YearFavorite) {
    setRemoveTarget(null);
    if (busy) return;
    const prev = favorites.find((f) => f.year === target.year) || null;
    setRemovingYear(target.year);
    onFavoriteChange(target.year, null);
    try {
      await api('/api/playground/favorites', { method: 'POST', body: { year: target.year, game: null } });
      toast(t('playground.fav.removedToast', { year: String(target.year) }), 'ok', { id: 'pg-fav-remove' });
    } catch (e: any) {
      if (prev) onFavoriteChange(prev.year, prev);
      toast(errorText(e, t, 'playground.fav.errorRemove'), 'err');
    } finally {
      setRemovingYear(null);
    }
  }

  const pickerFavorite = pickerYear != null ? favorites.find((f) => f.year === pickerYear) || null : null;

  return (
    <div className="pg-sub">
      <div className="pg-sub-head">
        <button type="button" className="btn btn-ghost btn-sm pg-back" onClick={onBack}>
          <ArrowLeft size={12} /> {t('playground.back')}
        </button>
        <div className="pg-sub-heading">
          <h2 className="pg-sub-title">{t('playground.fav.title')}</h2>
        </div>
      </div>

      <section className="panel pg-fav-add">
        <div className="pg-fav-add-main">
          <div>
            <h3 className="panel-title">{t('playground.fav.pickYear')}</h3>
          </div>
          <div className="pg-fav-controls">
            <YearStepper year={year} min={MIN_YEAR} max={maxYear} onChange={(y) => setYear(clampYear(y))} label={t('playground.goty.yearLabel')} disabled={busy} />
            <button type="button" className="btn btn-accent btn-sm pg-fav-choose" onClick={() => setPickerYear(year)} disabled={busy}>
              <Plus size={13} /> {selectedFavorite ? t('playground.goty.change') : t('playground.goty.choose')}
            </button>
          </div>
        </div>
        {selectedFavorite && (
          <p className="pg-replace-note">
            <AlertCircle size={13} aria-hidden="true" />
            <span>{t('playground.fav.replaceNote', { year: String(year), name: selectedFavorite.game.name })}</span>
          </p>
        )}
      </section>

      {sorted.length === 0 ? (
        <div className="panel pg-empty-panel">
          <Empty icon={<CalendarHeart size={20} />} title={t('playground.fav.emptyTitle')} text={t('playground.fav.emptyText')} />
        </div>
      ) : (
        <div className="pg-fav-grid">
          {sorted.map((f) => (
            <article className="pg-fav-card" key={f.year}>
              <Link to={gameHref(f.game)} className="pg-fav-art" title={f.game.name}>
                <Cover appid={f.game.steamAppid || 0} name={f.game.name} iconUrl={f.game.iconUrl} coverUrl={f.game.coverImage} headerImage={f.game.headerImage} className="pg-fav-cover" />
                <span className="pg-fav-year">{f.year}</span>
              </Link>
              <div className="pg-fav-body">
                <Link to={gameHref(f.game)} className="pg-fav-name" title={f.game.name}>{f.game.name}</Link>
                <span className="pg-fav-source">{gameSourceLabel(f.game, t)}</span>
                <div className="pg-fav-actions">
                  <button
                    type="button" className="btn btn-ghost btn-sm" onClick={() => setPickerYear(f.year)} disabled={busy}
                    aria-label={t('playground.fav.changeAria', { year: String(f.year) })}
                  >{t('playground.goty.change')}</button>
                  <button
                    type="button" className="icon-btn pg-fav-remove" onClick={() => setRemoveTarget(f)} disabled={busy}
                    aria-label={t('playground.fav.removeAria', { year: String(f.year) })} title={t('playground.goty.remove')}
                  >{removingYear === f.year ? <Loader2 size={13} className="spin" /> : <Trash2 size={13} />}</button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {sorted.length > 0 && (
        <p className="pg-fav-count"><span className="tag">{tp('playground.fav.meta', sorted.length, { n: fmtInt(sorted.length) })}</span></p>
      )}

      {pickerYear != null && (
        <PlaygroundPicker
          title={t('playground.picker.titleFor', { label: t('playground.fav.labelYear', { year: String(pickerYear) }) })}
          selectedKey={pickerFavorite?.game.key || null}
          lang={lang}
          onPick={(g) => { void pick(pickerYear, g); }}
          onClose={() => setPickerYear(null)}
        />
      )}
      {removeTarget && (
        <ConfirmDialog
          title={t('playground.fav.removeTitle')}
          message={t('playground.fav.confirmRemove', { name: removeTarget.game.name, year: String(removeTarget.year) })}
          confirmLabel={t('playground.goty.remove')}
          danger
          busy={busy}
          onConfirm={() => { void remove(removeTarget); }}
          onCancel={() => setRemoveTarget(null)}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Reto 3: Versus knockout                                            */
/* ------------------------------------------------------------------ */

function VersusView({ versus, onVersusSaved, onBack, toast }: {
  versus: VersusTournament[];
  onVersusSaved: (v: VersusTournament) => void;
  onBack: () => void;
  toast: (msg: string, kind?: 'ok' | 'err', opts?: { id?: string }) => void;
}) {
  const { t, lang } = useI18n();
  const [repTotal, setRepTotal] = useState<number | null>(null);
  const [size, setSize] = useState<VersusSize>(16);
  const [filter, setFilter] = useState<VersusFilter>('random');
  const [drawing, setDrawing] = useState<VersusSize | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [manualGames, setManualGames] = useState<PlaygroundGame[]>([]);
  const [manualPicker, setManualPicker] = useState(false);
  const [sagaId, setSagaId] = useState<string | null>(null);
  const { sagas: versusSagas, loading: versusSagasLoading } = useVersusSagas();
  const selectedSaga = sagaId ? versusSagas.find((s) => s.id === sagaId) || null : null;
  const [activeId, setActiveId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [pickingKey, setPickingKey] = useState<string | null>(null);
  const [savedState, setSavedState] = useState<'saved' | 'local' | null>(null);
  const [viewMode, setViewMode] = useState<'duel' | 'bracket'>('duel');
  const [selectedMatch, setSelectedMatch] = useState<{ round: number; index: number } | null>(null);
  const [mobileRound, setMobileRound] = useState<number | null>(null);
  const [shots, setShots] = useState<Record<string, PlaygroundShot[]>>({});
  const shotsRef = useRef<Record<string, PlaygroundShot[]>>({});
  const shotsPendingRef = useRef<Set<string>>(new Set());
  const [lightbox, setLightbox] = useState<{ gameName: string; shots: PlaygroundShot[]; index: number } | null>(null);

  useEffect(() => {
    let alive = true;
    const ctrl = new AbortController();
    api<any>('/api/lists/picker?q=', { signal: ctrl.signal }).then((res) => {
      if (!alive) return;
      const total = Number(res?.total);
      if (Number.isFinite(total)) setRepTotal(total);
    }).catch(() => { /* the draw itself reports errors */ });
    return () => { alive = false; try { ctrl.abort(); } catch { /* noop */ } };
  }, []);

  const active = activeId ? versus.find((v) => v.id === activeId) || null : null;
  const activeAutoFilter = active && isAutoVersusFilter(active.filter) ? (active.filter || 'random') : null;
  const bracket = useMemo(() => (active ? computeBracket(active) : null), [active]);
  const autoMatch = bracket ? firstPlayableMatch(bracket) : null;
  const allDone = !!bracket && !autoMatch;
  const champ = bracket?.champion || null;
  const shownMatch = (() => {
    if (!bracket || viewMode !== 'duel') return null;
    if (selectedMatch) {
      const m = bracket.rounds[selectedMatch.round - 1]?.[selectedMatch.index];
      if (m) return m;
    }
    return autoMatch;
  })();
  const showChampion = viewMode === 'duel' && allDone && !selectedMatch;
  const finalMatch = bracket ? (bracket.rounds[bracket.rounds.length - 1]?.[0] || null) : null;
  const runnerUp = finalMatch && champ
    ? (finalMatch.left?.key === champ.key ? finalMatch.right : finalMatch.left)
    : null;

  useEffect(() => {
    setMobileRound(null);
    setSelectedMatch(null);
    setViewMode('duel');
    setPickingKey(null);
    setLightbox(null);
    setSavedState(null);
  }, [activeId]);

  // Screenshots for the two games of the current duel (Steam store for Steam games, IGDB for external ones).
  const leftShotGame = shownMatch?.left || null;
  const rightShotGame = shownMatch?.right || null;
  useEffect(() => {
    if (viewMode !== 'duel' || !active || !leftShotGame) return;
    const need: PlaygroundGame[] = [];
    const ready: Record<string, PlaygroundShot[]> = {};
    for (const g of [leftShotGame, rightShotGame]) {
      if (!g) continue;
      if (g.key in shotsRef.current) { ready[g.key] = shotsRef.current[g.key]; continue; }
      if (shotsPendingRef.current.has(g.key) || need.some((x) => x.key === g.key)) continue;
      need.push(g);
    }
    if (Object.keys(ready).length) setShots((prev) => ({ ...prev, ...ready }));
    if (!need.length) return;
    for (const g of need) shotsPendingRef.current.add(g.key);
    api<any>('/api/playground/screenshots', {
      method: 'POST',
      body: { games: need.map((g) => ({ key: g.key, source: g.source, sourceId: g.sourceId, steamAppid: g.steamAppid, igdbId: g.igdbId })) },
    }).then((res) => {
      const items = res?.items && typeof res.items === 'object' ? res.items : {};
      const patch: Record<string, PlaygroundShot[]> = {};
      for (const g of need) {
        const list = Array.isArray(items[g.key]) ? items[g.key] as PlaygroundShot[] : [];
        patch[g.key] = list;
        shotsRef.current[g.key] = list;
        shotsPendingRef.current.delete(g.key);
      }
      setShots((prev) => ({ ...prev, ...patch }));
    }).catch(() => {
      const patch: Record<string, PlaygroundShot[]> = {};
      for (const g of need) {
        patch[g.key] = [];
        shotsRef.current[g.key] = [];
        shotsPendingRef.current.delete(g.key);
      }
      setShots((prev) => ({ ...prev, ...patch }));
    });
  }, [viewMode, active?.id, leftShotGame?.key, rightShotGame?.key]);

  useEffect(() => {
    if (!lightbox) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      setLightbox((lb) => {
        if (!lb || lb.shots.length < 2) return lb;
        const delta = e.key === 'ArrowLeft' ? -1 : 1;
        return { ...lb, index: (lb.index + delta + lb.shots.length) % lb.shots.length };
      });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightbox]);

  function openTournament(id: string) {
    setSavedState(null);
    setPickingKey(null);
    setSelectedMatch(null);
    setViewMode('duel');
    setMobileRound(null);
    setActiveId(id);
  }

  async function startVersus(pickSize: VersusSize, filterOverride?: VersusAutoFilter) {
    if (drawing != null) return;
    const activeFilter: VersusAutoFilter = filterOverride || (isAutoVersusFilter(filter) ? filter : 'random');
    setDrawing(pickSize);
    setNotice(null);
    try {
      const draw = await api<any>(`/api/playground/versus/random?size=${pickSize}&filter=${activeFilter}`, { fresh: true });
      const total = Number(draw?.total);
      if (Number.isFinite(total)) setRepTotal(total);
      const games = (Array.isArray(draw?.games) ? draw.games : []).map((g: any) => toPlaygroundGame(g)).filter(Boolean) as PlaygroundGame[];
      if (games.length !== pickSize) {
        const key = activeFilter === 'hours'
          ? 'playground.versus.notEnoughHours'
          : activeFilter === 'rating'
            ? 'playground.versus.notEnoughRating'
            : 'playground.versus.notEnough';
        setNotice(t(key, { n: String(pickSize) }));
        return;
      }
      const payload = { id: randomTournamentId(), size: pickSize, games, picks: {}, champion: null, filter: activeFilter };
      const res = await api<any>('/api/playground/versus', { method: 'POST', body: payload });
      const now = Math.floor(Date.now() / 1000);
      const saved: VersusTournament = res?.versus || { ...payload, completed: false, createdAt: now, updatedAt: now };
      onVersusSaved(saved);
      openTournament(saved.id);
    } catch (e: any) {
      toast(errorText(e, t, 'playground.versus.errorRandom'), 'err');
    } finally {
      setDrawing(null);
    }
  }

  async function startManualVersus() {
    if (drawing != null) return;
    if (manualGames.length !== size) {
      setNotice(t('playground.versus.manualNeed', { n: String(size) }));
      return;
    }
    setDrawing(size);
    setNotice(null);
    try {
      const payload = {
        id: randomTournamentId(), size, games: manualGames.slice(0, size), picks: {}, champion: null, filter: 'manual' as VersusFilter,
      };
      const res = await api<any>('/api/playground/versus', { method: 'POST', body: payload });
      const now = Math.floor(Date.now() / 1000);
      const saved: VersusTournament = res?.versus || { ...payload, completed: false, createdAt: now, updatedAt: now };
      onVersusSaved(saved);
      setManualGames([]);
      openTournament(saved.id);
    } catch (e: any) {
      toast(errorText(e, t, 'playground.versus.errorSave'), 'err');
    } finally {
      setDrawing(null);
    }
  }

  async function startSagaVersus() {
    if (drawing != null || !selectedSaga) return;
    if (size > selectedSaga.count) {
      setNotice(t('playground.versus.notEnoughSaga', { n: String(size), saga: selectedSaga.name }));
      return;
    }
    setDrawing(size);
    setNotice(null);
    try {
      const res = await api<any>(`/api/playground/sagas/${encodeURIComponent(selectedSaga.id)}/games`, { fresh: true });
      const all = (Array.isArray(res?.games) ? res.games : []).map((g: any) => toPlaygroundGame(g)).filter(Boolean) as PlaygroundGame[];
      const games = all.slice(0, size);
      if (games.length !== size) {
        setNotice(t('playground.versus.notEnoughSaga', { n: String(size), saga: selectedSaga.name }));
        return;
      }
      const payload = {
        id: randomTournamentId(), size, games, picks: {}, champion: null, filter: 'saga' as VersusFilter, saga: selectedSaga.id,
      };
      const savedRes = await api<any>('/api/playground/versus', { method: 'POST', body: payload });
      const now = Math.floor(Date.now() / 1000);
      const saved: VersusTournament = savedRes?.versus || { ...payload, completed: false, createdAt: now, updatedAt: now };
      onVersusSaved(saved);
      openTournament(saved.id);
    } catch (e: any) {
      toast(errorText(e, t, 'playground.versus.errorSave'), 'err');
    } finally {
      setDrawing(null);
    }
  }

  function startCurrentVersus() {
    if (filter === 'manual') { void startManualVersus(); return; }
    if (filter === 'saga') { void startSagaVersus(); return; }
    void startVersus(size);
  }

  function selectFilter(next: VersusFilter) {
    setFilter(next);
    setNotice(null);
  }

  function selectSize(next: VersusSize) {
    setSize(next);
    setNotice(null);
    setManualGames((prev) => (prev.length > next ? prev.slice(0, next) : prev));
  }

  function selectSaga(id: string) {
    setSagaId(id);
    setNotice(null);
    const s = versusSagas.find((x) => x.id === id);
    if (s && size > s.count) setSize(s.count >= 16 ? 16 : 8);
  }

  function toggleManualGame(g: PlaygroundGame) {
    setManualGames((prev) => {
      if (prev.some((x) => x.key === g.key)) return prev.filter((x) => x.key !== g.key);
      if (prev.length >= size) return prev;
      return [...prev, g];
    });
  }

  async function pickMatch(match: BracketMatch, gameKey: string) {
    if (!active || !bracket || saving) return;
    if (match.winner?.key === gameKey) return;
    if (!match.left || !match.right) return;
    const prev = active;
    const { picks, champion } = applyPick(active, match.round, match.index, gameKey);
    const optimistic: VersusTournament = {
      ...active, picks, champion, completed: !!champion,
      updatedAt: Math.max(Math.floor(Date.now() / 1000), Number(active.updatedAt || 0) + 1),
    };
    onVersusSaved(optimistic);
    setPickingKey(gameKey);
    setSaving(true);
    try {
      const res = await api<any>('/api/playground/versus', {
        method: 'POST', body: { id: active.id, size: active.size, games: active.games, picks, champion, filter: active.filter || 'random', ...(active.saga ? { saga: active.saga } : {}) },
      });
      const saved: VersusTournament = res?.versus || optimistic;
      if (res?.versus) onVersusSaved(res.versus);
      setSavedState(res?.synced === false ? 'local' : 'saved');
      if (champion && !prev.champion) {
        const name = active.games.find((g) => g.key === champion)?.name || '';
        toast(t('playground.versus.championToast', { name }), 'ok', { id: 'pg-versus-champion' });
      }
      const next = firstPlayableMatch(computeBracket(saved));
      if (next) setSelectedMatch({ round: next.round, index: next.index });
      else setSelectedMatch(null);
    } catch (e: any) {
      onVersusSaved(prev);
      toast(errorText(e, t, 'playground.versus.errorSave'), 'err');
    } finally {
      setSaving(false);
      setPickingKey(null);
    }
  }

  function toggleView() {
    if (!bracket) return;
    if (viewMode === 'bracket') { setViewMode('duel'); return; }
    setMobileRound(shownMatch?.round || bracket.currentRound);
    setViewMode('bracket');
  }

  function renderSide(g: PlaygroundGame | null, side: 'left' | 'right', match: BracketMatch) {
    if (!g) {
      return <div className={`pg-duel-side is-tbd ${side}`}><span className="pg-duel-tbd">{t('playground.versus.tbd')}</span></div>;
    }
    const isWinner = match.winner?.key === g.key;
    const isLoser = !!match.winner && !isWinner;
    const isPicking = pickingKey === g.key;
    const canClick = !saving && !isWinner && !!match.left && !!match.right;
    return (
      <button
        type="button"
        className={`pg-duel-side ${side} ${isWinner ? 'is-winner' : ''} ${isLoser ? 'is-loser' : ''}`}
        disabled={!canClick}
        aria-pressed={isWinner}
        aria-label={t('playground.versus.pickAria', { name: g.name })}
        onClick={() => { void pickMatch(match, g.key); }}
      >
        <span className="pg-duel-cover-wrap">
          <Cover appid={g.steamAppid || 0} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="pg-duel-cover" />
          {isWinner && <span className="pg-duel-winner-badge"><Check size={13} aria-hidden="true" /> {t('playground.versus.winner')}</span>}
        </span>
        <span className="pg-duel-info">
          <span className="pg-duel-name" title={g.name}>{g.name}</span>
          <span className="pg-duel-sub">
            <span className="tag">{gameSourceLabel(g, t)}</span>
            <span className="pg-duel-pick-chip">
              {isPicking ? <Loader2 size={12} className="spin" aria-hidden="true" /> : isWinner ? <Check size={12} aria-hidden="true" /> : <Swords size={12} aria-hidden="true" />}
              {isWinner ? t('playground.versus.winner') : t('playground.versus.pickWinner')}
            </span>
          </span>
        </span>
      </button>
    );
  }

  function renderShots(g: PlaygroundGame | null, side: 'left' | 'right') {
    if (!g) return <div className={`pg-shots-block ${side}`} aria-hidden="true" />;
    const list = shots[g.key];
    const loading = !(g.key in shots);
    return (
      <div className={`pg-shots-block ${side}`}>
        <div className="pg-shots-head">
          <span className="kicker">{t('playground.versus.screenshots')}</span>
          <span className="pg-shots-for" title={g.name}>{g.name}</span>
        </div>
        {loading ? (
          <div className="pg-shots-grid" aria-hidden="true">{[0, 1, 2, 3].map((i) => <span key={i} className="pg-shot-skel" />)}</div>
        ) : !list || list.length === 0 ? (
          <div className="pg-shots-empty"><ImageIcon size={15} aria-hidden="true" /> {t('playground.versus.noShots')}</div>
        ) : (
          <div className="pg-shots-grid">
            {list.slice(0, 4).map((s, i) => (
              <button
                type="button" key={s.thumb} className="pg-shot-thumb"
                onClick={() => setLightbox({ gameName: g.name, shots: list, index: i })}
                aria-label={t('playground.versus.shotViewer', { n: String(i + 1), total: String(list.length) })}
              >
                <img src={s.thumb} alt={t('playground.versus.shotAlt', { name: g.name, n: String(i + 1) })} loading="lazy" decoding="async" draggable={false} />
                <span className="pg-shot-zoom" aria-hidden="true"><Maximize2 size={12} /></span>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (active && bracket) {
    const shownRound = mobileRound ?? bracket.currentRound;
    const roundMatches = shownMatch ? (bracket.rounds[shownMatch.round - 1] || []) : [];
    const playableRound = roundMatches.filter((m) => !!m.left && !!m.right);
    const playablePos = shownMatch ? playableRound.findIndex((m) => m.index === shownMatch.index) : -1;
    const prevRoundMatch = playablePos > 0 ? playableRound[playablePos - 1] : null;
    const nextRoundMatch = playablePos >= 0 && playablePos < playableRound.length - 1 ? playableRound[playablePos + 1] : null;
    const statusNode = saving
      ? <span className="pg-save-state is-saving"><Loader2 size={12} className="spin" /> {t('playground.goty.saving')}</span>
      : savedState === 'local'
        ? <span className="pg-save-state">{t('playground.syncOffline')}</span>
        : savedState === 'saved'
          ? <span className="pg-save-state"><Check size={12} /> {t('playground.goty.saved')}</span>
          : null;

    return (
      <div className="pg-sub">
        <div className="pg-sub-head">
          <button type="button" className="btn btn-ghost btn-sm pg-back" onClick={() => { setActiveId(null); setSavedState(null); setViewMode('duel'); setSelectedMatch(null); }}>
            <ArrowLeft size={12} /> {t('playground.versus.backToVersus')}
          </button>
          <div className="pg-sub-heading">
            <h2 className="pg-sub-title">{t('playground.versus.titleFor', { size: String(active.size) })}</h2>
            <p className="mast-sub">{t('playground.versus.progress', { picked: String(bracket.pickedCount), total: String(bracket.totalMatches) })}</p>
          </div>
          <div className="pg-versus-head-actions">
            <div className="pg-save-slot" role="status" aria-live="polite">{statusNode}</div>
            <button type="button" className="btn btn-ghost btn-sm pg-view-toggle" onClick={toggleView}>
              {viewMode === 'bracket' ? <Swords size={13} aria-hidden="true" /> : <LayoutGrid size={13} aria-hidden="true" />}
              {viewMode === 'bracket' ? t('playground.versus.toDuel') : t('playground.versus.viewBracket')}
            </button>
          </div>
        </div>

        {viewMode === 'bracket' ? (
          <>
            <div className="pg-round-tabs" role="tablist" aria-label={t('playground.versus.roundsAria')}>
              {bracket.rounds.map((matches, ri) => {
                const r = ri + 1;
                const on = shownRound === r;
                const done = matches.every((m) => !!m.winner);
                return (
                  <button
                    key={r} type="button" role="tab" aria-selected={on}
                    className={`pg-round-tab ${on ? 'on' : ''} ${done ? 'is-done' : ''}`}
                    onClick={() => setMobileRound(r)}
                  >
                    {roundLabel(t, matches.length * 2)}
                    {done && <Check size={11} aria-hidden="true" />}
                  </button>
                );
              })}
            </div>

            <div className="pg-bracket-wrap">
              <div className="pg-bracket">
                {bracket.rounds.map((matches, ri) => {
                  const r = ri + 1;
                  const label = roundLabel(t, matches.length * 2);
                  return (
                    <section className={`pg-round ${shownRound === r ? 'is-mobile-active' : ''}`} key={r} aria-label={label}>
                      <div className="pg-round-head">
                        <span className="pg-round-name">{label}</span>
                        <span className="pg-round-count">{matches.filter((m) => m.winner).length}/{matches.length}</span>
                      </div>
                      <div className="pg-round-matches">
                        {matches.map((m) => {
                          const playable = !!m.left && !!m.right;
                          const isNext = autoMatch?.id === m.id;
                          const inner = (
                            <>
                              {[m.left, m.right].map((g, slot) => {
                                if (!g) return <span className="pg-slot is-tbd" key={`tbd-${slot}`}><span className="pg-slot-name">{t('playground.versus.tbd')}</span></span>;
                                const isWinner = m.winner?.key === g.key;
                                const isLoser = !!m.winner && !isWinner;
                                return (
                                  <span className={`pg-slot ${isWinner ? 'is-winner' : ''} ${isLoser ? 'is-loser' : ''}`} key={g.key}>
                                    <Cover appid={g.steamAppid || 0} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="pg-slot-cover" />
                                    <span className="pg-slot-name" title={g.name}>{g.name}</span>
                                    {isWinner && <Check size={13} className="pg-slot-check" aria-hidden="true" />}
                                  </span>
                                );
                              })}
                            </>
                          );
                          if (!playable) return <div className={`pg-match ${m.winner ? 'is-done' : ''}`} key={m.id}>{inner}</div>;
                          return (
                            <button
                              type="button" key={m.id}
                              className={`pg-match pg-match-btn ${m.winner ? 'is-done' : ''} ${isNext ? 'is-open' : ''}`}
                              onClick={() => { setSelectedMatch({ round: m.round, index: m.index }); setViewMode('duel'); }}
                              aria-label={t('playground.versus.openDuel')} title={t('playground.versus.openDuel')}
                            >{inner}</button>
                          );
                        })}
                      </div>
                    </section>
                  );
                })}
                <section className={`pg-round pg-round-champ ${shownRound === bracket.rounds.length ? 'is-mobile-active' : ''}`} aria-label={t('playground.versus.champion')}>
                  <div className="pg-round-head"><span className="pg-round-name">{t('playground.versus.champion')}</span></div>
                  <div className="pg-champ-slot">
                    {champ ? (
                      <>
                        <span className="pg-champ-cover-wrap">
                          <Cover appid={champ.steamAppid || 0} name={champ.name} iconUrl={champ.iconUrl} coverUrl={champ.coverImage} headerImage={champ.headerImage} className="pg-champ-cover" />
                          <Crown size={18} className="pg-champ-crown" aria-hidden="true" />
                        </span>
                        <b className="pg-champ-name">{champ.name}</b>
                        <span className="pg-champ-tag">{t('playground.versus.gamesCount', { n: String(active.size) })}</span>
                      </>
                    ) : (
                      <div className="pg-champ-empty">
                        <Trophy size={22} aria-hidden="true" />
                        <span>{t('playground.versus.championEmpty')}</span>
                      </div>
                    )}
                  </div>
                </section>
              </div>
            </div>
          </>
        ) : showChampion && champ ? (
          <section className="panel pg-champion">
            <div className="pg-champion-glow" aria-hidden="true" />
            <div className="pg-champion-art">
              <Cover appid={champ.steamAppid || 0} name={champ.name} iconUrl={champ.iconUrl} coverUrl={champ.coverImage} headerImage={champ.headerImage} className="pg-champion-cover" />
              <span className="pg-champion-crown"><Crown size={20} aria-hidden="true" /></span>
            </div>
            <div className="pg-champion-info">
              <span className="kicker gold">{t('playground.versus.completed')}</span>
              <h3 className="pg-champion-title">{t('playground.versus.championTitle', { name: champ.name })}</h3>
              <p className="pg-champion-sub">
                {runnerUp
                  ? t('playground.versus.championFinal', { name: runnerUp.name })
                  : t('playground.versus.championSub', { size: String(active.size) })}
              </p>
              <div className="pg-champion-actions">
                {activeAutoFilter ? (
                  <button
                    type="button" className="btn btn-accent btn-sm" onClick={() => { void startVersus(active.size, activeAutoFilter); }}
                    disabled={drawing != null || (activeAutoFilter === 'random' && repTotal != null && repTotal < active.size)}
                  >
                    <Shuffle size={13} aria-hidden="true" /> {t('playground.versus.new')}
                  </button>
                ) : (
                  <button
                    type="button" className="btn btn-accent btn-sm"
                    onClick={() => { setActiveId(null); setNotice(null); setSelectedMatch(null); setViewMode('duel'); }}
                    disabled={drawing != null}
                  >
                    <Swords size={13} aria-hidden="true" /> {t('playground.versus.new')}
                  </button>
                )}
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setMobileRound(bracket.rounds.length); setViewMode('bracket'); }}>
                  <LayoutGrid size={13} aria-hidden="true" /> {t('playground.versus.viewBracket')}
                </button>
              </div>
            </div>
          </section>
        ) : shownMatch ? (
          <section className="panel pg-duel">
            <div className="pg-duel-top">
              <div className="pg-duel-meta">
                <span className="kicker gold">{roundLabel(t, roundMatches.length * 2)}</span>
                <span className="pg-duel-count">{t('playground.versus.duelOf', { n: String(shownMatch.index + 1), total: String(roundMatches.length) })}</span>
              </div>
              <div className="pg-duel-nav">
                <button
                  type="button" className="icon-btn pg-duel-nav-btn"
                  onClick={() => prevRoundMatch && setSelectedMatch({ round: prevRoundMatch.round, index: prevRoundMatch.index })}
                  disabled={!prevRoundMatch || saving} aria-label={t('playground.versus.prevMatch')} title={t('playground.versus.prevMatch')}
                ><ChevronLeft size={16} /></button>
                <button
                  type="button" className="icon-btn pg-duel-nav-btn"
                  onClick={() => nextRoundMatch && setSelectedMatch({ round: nextRoundMatch.round, index: nextRoundMatch.index })}
                  disabled={!nextRoundMatch || saving} aria-label={t('playground.versus.nextMatch')} title={t('playground.versus.nextMatch')}
                ><ChevronRight size={16} /></button>
              </div>
            </div>

            <div className="pg-duel-arena">
              {renderSide(shownMatch.left, 'left', shownMatch)}
              <div className="pg-duel-vs" aria-hidden="true">
                <span className="pg-duel-vs-txt">vs</span>
              </div>
              {renderSide(shownMatch.right, 'right', shownMatch)}
            </div>

            <div className="pg-duel-shots">
              {renderShots(shownMatch.left, 'left')}
              <div className="pg-duel-shots-spacer" aria-hidden="true" />
              {renderShots(shownMatch.right, 'right')}
            </div>
          </section>
        ) : null}

        {lightbox && (
          <Modal className="pg-shot-modal" labelledBy="pg-shot-title" onClose={() => setLightbox(null)}>
            <button type="button" className="icon-btn modal-close" onClick={() => setLightbox(null)} aria-label={t('common.close')}><X size={17} /></button>
            <div className="pg-shot-modal-head">
              <div>
                <span className="kicker gold">{t('playground.versus.screenshots')}</span>
                <h3 id="pg-shot-title" className="pg-shot-modal-title">{lightbox.gameName}</h3>
              </div>
              <span className="pg-shot-modal-count">{t('playground.versus.shotViewer', { n: String(lightbox.index + 1), total: String(lightbox.shots.length) })}</span>
            </div>
            <div className="pg-shot-stage">
              <img
                key={lightbox.shots[lightbox.index]?.full || lightbox.index}
                src={lightbox.shots[lightbox.index]?.full || lightbox.shots[lightbox.index]?.thumb}
                alt={t('playground.versus.shotAlt', { name: lightbox.gameName, n: String(lightbox.index + 1) })}
                draggable={false}
              />
              {lightbox.shots.length > 1 && (
                <>
                  <button
                    type="button" className="pg-shot-arrow left"
                    onClick={() => setLightbox((lb) => lb ? { ...lb, index: (lb.index - 1 + lb.shots.length) % lb.shots.length } : lb)}
                    aria-label={t('playground.versus.prevShot')}
                  ><ChevronLeft size={20} /></button>
                  <button
                    type="button" className="pg-shot-arrow right"
                    onClick={() => setLightbox((lb) => lb ? { ...lb, index: (lb.index + 1) % lb.shots.length } : lb)}
                    aria-label={t('playground.versus.nextShot')}
                  ><ChevronRight size={20} /></button>
                </>
              )}
            </div>
            {lightbox.shots.length > 1 && (
              <div className="pg-shot-dots">
                {lightbox.shots.map((s, i) => (
                  <button
                    key={s.thumb} type="button" className={`pg-shot-dot ${i === lightbox.index ? 'on' : ''}`}
                    onClick={() => setLightbox((lb) => lb ? { ...lb, index: i } : lb)}
                    aria-label={t('playground.versus.shotViewer', { n: String(i + 1), total: String(lightbox.shots.length) })}
                  />
                ))}
              </div>
            )}
          </Modal>
        )}
      </div>
    );
  }

  return (
    <div className="pg-sub">
      <div className="pg-sub-head">
        <button type="button" className="btn btn-ghost btn-sm pg-back" onClick={onBack}>
          <ArrowLeft size={12} /> {t('playground.back')}
        </button>
        <div className="pg-sub-heading">
          <h2 className="pg-sub-title">{t('playground.versus.title')}</h2>
        </div>
      </div>

      <section className="panel pg-vs-setup">
        <div className="pg-vs-setup-top">
          <div>
            <h3 className="panel-title">{t('playground.versus.setupTitle')}</h3>
            {repTotal != null && <p className="panel-sub">{t('playground.versus.repertoireNote', { n: fmtInt(repTotal) })}</p>}
          </div>
          <Shuffle size={26} className="pg-vs-setup-ic" aria-hidden="true" />
        </div>
        <div className="pg-vs-field">
          <span className="pg-vs-field-label">{t('playground.versus.filterTitle')}</span>
          <div className="pg-vs-filters" role="radiogroup" aria-label={t('playground.versus.filterTitle')}>
            {VERSUS_FILTERS.map((f) => {
              const on = filter === f;
              const FilterIcon = VERSUS_FILTER_ICONS[f];
              return (
                <button
                  key={f} type="button" role="radio" aria-checked={on}
                  className={`pg-vs-filter ${on ? 'on' : ''}`}
                  onClick={() => selectFilter(f)}
                  disabled={drawing != null}
                >
                  <span className="pg-vs-filter-ic" aria-hidden="true"><FilterIcon size={15} /></span>
                  <span className="pg-vs-filter-info">
                    <b>{t(`playground.versus.filter.${f}`)}</b>
                    <small>{t(`playground.versus.filter.${f}Sub`)}</small>
                  </span>
                  <span className="pg-vs-filter-radio" aria-hidden="true">{on && <Check size={11} />}</span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="pg-vs-field">
          <span className="pg-vs-field-label">{t('playground.versus.sizeTitle')}</span>
          <div className="pg-vs-sizes" role="radiogroup" aria-label={t('playground.versus.sizeTitle')}>
            {VERSUS_SIZES.map((n) => {
              const isSpecial = filter === 'manual' || filter === 'saga';
              const autoBlocked = !isSpecial && repTotal != null && repTotal < n;
              const sagaBlocked = filter === 'saga' && !!selectedSaga && n > selectedSaga.count;
              const blocked = autoBlocked || sagaBlocked;
              const on = size === n;
              return (
                <button
                  key={n} type="button" role="radio" aria-checked={on}
                  className={`pg-vs-size ${on ? 'on' : ''}`} onClick={() => selectSize(n)} disabled={blocked || drawing != null}
                >
                  <span className="pg-vs-size-num">{n}</span>
                  <span className="pg-vs-size-info">
                    <b>{t(`playground.versus.option${n}`)}</b>
                    <small>{t(`playground.versus.option${n}Sub`)}</small>
                    {autoBlocked && <em>{t('playground.versus.notEnough', { n: String(n) })}</em>}
                    {sagaBlocked && <em>{t('playground.versus.notEnoughSaga', { n: String(n), saga: selectedSaga?.name || '' })}</em>}
                  </span>
                  <span className="pg-vs-size-radio" aria-hidden="true">{on && <Check size={12} />}</span>
                </button>
              );
            })}
          </div>
        </div>

        {filter === 'manual' && (
          <div className="pg-vs-manual">
            <div className="pg-vs-manual-head">
              <div>
                <b>{t('playground.versus.manualTitle')}</b>
                <small>{t('playground.versus.manualLead', { n: String(size) })}</small>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setManualPicker(true)} disabled={drawing != null}>
                <Plus size={13} aria-hidden="true" /> {t('playground.versus.manualPick')}
              </button>
            </div>
            {manualGames.length ? (
              <div className="pg-vs-manual-list">
                {manualGames.map((g) => (
                  <div className="pg-vs-manual-item" key={g.key}>
                    <Cover appid={g.steamAppid || 0} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="pg-vs-manual-cover" />
                    <span className="pg-vs-manual-name" title={g.name}>{g.name}</span>
                    <button
                      type="button" className="icon-btn pg-vs-manual-remove"
                      onClick={() => setManualGames((prev) => prev.filter((x) => x.key !== g.key))}
                      aria-label={t('playground.versus.manualRemove', { name: g.name })}
                    ><X size={12} /></button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="pg-vs-manual-empty">{t('playground.versus.manualEmpty', { n: String(size) })}</p>
            )}
            <div className={`pg-vs-manual-count ${manualGames.length === size ? 'is-ready' : ''}`} role="status" aria-live="polite">
              {manualGames.length === size
                ? <><Check size={13} aria-hidden="true" /> {t('playground.versus.manualReady', { n: String(size) })}</>
                : t('playground.versus.manualCount', { picked: String(manualGames.length), total: String(size) })}
            </div>
          </div>
        )}

        {filter === 'saga' && (
          <div className="pg-vs-sagas">
            <div className="pg-vs-saga-head">
              <b>{t('playground.versus.sagaTitle')}</b>
              <small>{versusSagasLoading ? t('common.loading') : t('playground.versus.sagaLead', { n: fmtInt(versusSagas.length) })}</small>
            </div>
            {!versusSagasLoading && versusSagas.length === 0 ? (
              <p className="pg-vs-manual-empty">{t('playground.versus.sagaEmpty')}</p>
            ) : !versusSagasLoading && (
              <div className="pg-ost-sagas-grid pg-vs-saga-grid">
                {versusSagas.map((s) => (
                  <button
                    key={s.id} type="button"
                    className={`pg-ost-saga pg-vs-saga ${sagaId === s.id ? 'is-selected' : ''}`}
                    onClick={() => selectSaga(s.id)} title={s.name}
                    aria-pressed={sagaId === s.id}
                    disabled={drawing != null}
                  >
                    <Cover appid={0} name={s.name} coverUrl={s.cover} className="pg-ost-saga-cover" />
                    <span className="pg-vs-saga-count">{t('playground.versus.sagaGames', { n: String(s.count) })}</span>
                    <span className="pg-ost-saga-name">{s.name}</span>
                    <span className="pg-ost-saga-go" aria-hidden="true">{sagaId === s.id ? <Check size={10} /> : null} {t('playground.versus.sagaPick')} <ChevronRight size={10} /></span>
                  </button>
                ))}
              </div>
            )}
            {selectedSaga && (
              <div className="pg-vs-saga-selected" role="status" aria-live="polite">
                <Check size={13} aria-hidden="true" />
                <span>{t('playground.versus.sagaSelected', { saga: selectedSaga.name, n: String(selectedSaga.count) })}</span>
              </div>
            )}
          </div>
        )}

        {(notice || (!(filter === 'manual' || filter === 'saga') && repTotal != null && repTotal < size)) && (
          <div className="alert err" role="alert"><AlertCircle size={14} /><span>{notice || t('playground.versus.notEnough', { n: String(size) })}</span></div>
        )}
        <div className="pg-vs-setup-actions">
          {filter === 'manual' && manualGames.length !== size && (
            <span className="pg-vs-setup-hint">{t('playground.versus.manualNeed', { n: String(size) })}</span>
          )}
          {filter === 'saga' && !selectedSaga && (
            <span className="pg-vs-setup-hint">{t('playground.versus.sagaNeed')}</span>
          )}
          <button
            type="button" className="btn btn-accent pg-vs-draw" onClick={startCurrentVersus}
            disabled={
              drawing != null
              || (filter === 'manual' ? manualGames.length !== size : false)
              || (filter === 'saga' ? (!selectedSaga || size > selectedSaga.count) : false)
              || (!(filter === 'manual' || filter === 'saga') && repTotal != null && repTotal < size)
            }
          >
            {drawing != null ? <Loader2 size={14} className="spin" /> : (filter === 'manual' || filter === 'saga' ? <Swords size={14} /> : <Shuffle size={14} />)}
            {drawing != null ? t('playground.versus.drawing') : (filter === 'manual' || filter === 'saga' ? t('playground.versus.create') : t('playground.versus.draw'))}
          </button>
        </div>
      </section>

      <section className="panel pg-vs-history">
        <div className="panel-head">
          <div>
            <div className="kicker gold">{t('playground.historyKicker')}</div>
            <h3 className="panel-title">{t('playground.versus.historyTitle')}</h3>
          </div>
          <span className="tag">{fmtInt(versus.length)}</span>
        </div>
        {versus.length === 0 ? (
          <p className="pg-side-empty">{t('playground.versus.historyEmpty')}</p>
        ) : (
          <div className="pg-vs-history-list">
            {versus.map((v) => {
              const b = computeBracket(v);
              return (
                <button
                  type="button" key={v.id} className="pg-vs-history-row"
                  onClick={() => openTournament(v.id)}
                >
                  <span className="pg-vs-history-art">
                    {b.champion
                      ? <Cover appid={b.champion.steamAppid || 0} name={b.champion.name} iconUrl={b.champion.iconUrl} coverUrl={b.champion.coverImage} headerImage={b.champion.headerImage} className="pg-vs-history-cover" />
                      : <span className="pg-vs-history-ic"><Swords size={18} aria-hidden="true" /></span>}
                  </span>
                  <span className="pg-vs-history-info">
                    <b>{b.champion ? b.champion.name : t('playground.versus.inProgress')}</b>
                    <span>
                      {t('playground.versus.gamesCount', { n: String(v.size) })} · {versusFilterLabel(v, t)} · {b.champion
                        ? t('playground.versus.completed')
                        : t('playground.versus.progress', { picked: String(b.pickedCount), total: String(b.totalMatches) })}
                    </span>
                    <small>{t('playground.versus.updated', { ago: timeAgo(v.updatedAt, t) })}</small>
                  </span>
                  <span className="pg-vs-history-side">
                    <span className={`tag ${b.champion ? 'gold' : ''}`}>{b.champion ? t('playground.versus.champion') : `${b.pickedCount}/${b.totalMatches}`}</span>
                    <ChevronRight size={16} aria-hidden="true" />
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {manualPicker && (
        <PlaygroundPicker
          title={t('playground.versus.manualPickerTitle', { n: String(size) })}
          lang={lang}
          onClose={() => setManualPicker(false)}
          multi={{
            selectedKeys: manualGames.map((g) => g.key),
            onToggle: toggleManualGame,
            onDone: () => setManualPicker(false),
            max: size,
          }}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Reto 4: Tier Lists                                                  */
/* ------------------------------------------------------------------ */

async function copyToClipboard(text: string): Promise<boolean> {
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

type TierSavedCard = {
  list: TierList;
  onOpen: (list: TierList) => void;
  onShare: (list: TierList) => void;
  onDelete: (list: TierList) => void;
  t: (key: string, vars?: Record<string, string>) => string;
  tp: (key: string, n: number, vars?: Record<string, string>) => string;
};

function TierSavedListCard({ list, onOpen, onShare, onDelete, t, tp }: TierSavedCard) {
  const placed = list.tiers.map((tier) => ({
    tier,
    games: tierGamesInOrder(list, tier.id),
  }));
  const preview = placed.slice(0, 3);
  return (
    <article className="pg-tier-card">
      <button
        type="button" className="pg-tier-card-open" onClick={() => onOpen(list)}
        aria-label={t('playground.tierlists.openAria', { name: list.name })}
      >
        <div className="pg-tier-card-preview" aria-hidden="true">
          {preview.map(({ tier, games }) => (
            <div className="pg-tier-mini-row" key={tier.id}>
              <span className="pg-tier-mini-label" style={{ background: tier.color, color: tierInk(tier.color), fontSize: `${tierCompactFont(tier.name, 13)}px` }}>{tier.name}</span>
              <span className="pg-tier-mini-games">
                {games.length > 0 ? games.slice(0, 4).map((g) => (
                  <Cover key={g.key} appid={g.steamAppid || 0} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="pg-tier-mini-cover" />
                )) : <span className="pg-tier-mini-empty" />}
                {games.length > 4 && <span className="pg-tier-mini-more">+{games.length - 4}</span>}
              </span>
            </div>
          ))}
        </div>
        <div className="pg-tier-card-body">
          <h3 className="pg-tier-card-title">{list.name}</h3>
          <span className="pg-tier-card-meta">
            {list.games.some(isCustomTierItem)
              ? tp('playground.tierlists.itemsCount', list.games.length, { n: fmtInt(list.games.length) })
              : tp('playground.tierlists.gamesCount', list.games.length, { n: fmtInt(list.games.length) })}
            {' · '}{tp('playground.tierlists.tiersCount', list.tiers.length, { n: fmtInt(list.tiers.length) })}
          </span>
          <small className="pg-tier-card-when">{t('playground.tierlists.updated', { ago: timeAgo(list.updatedAt, t) })}</small>
        </div>
      </button>
      <button
        type="button" className="icon-btn pg-tier-card-share" onClick={() => onShare(list)}
        aria-label={t('playground.tierlists.shareAria', { name: list.name })} title={t('playground.tierlists.share')}
      ><Share2 size={13} /></button>
      <button
        type="button" className="icon-btn pg-tier-card-del" onClick={() => onDelete(list)}
        aria-label={t('playground.tierlists.deleteAria', { name: list.name })} title={t('playground.tierlists.delete')}
      ><Trash2 size={13} /></button>
    </article>
  );
}

function TierListsView({ tierlists, onTierListSaved, onTierListDeleted, onBack, lang, toast }: {
  tierlists: TierList[];
  onTierListSaved: (tierlist: TierList) => void;
  onTierListDeleted: (id: string) => void;
  onBack: () => void;
  lang: string;
  toast: (msg: string, kind?: 'ok' | 'err', opts?: { id?: string }) => void;
}) {
  const { t, tp } = useI18n();
  const [draft, setDraft] = useState<TierDraft | null>(null);
  const [phase, setPhase] = useState<TierPhase>('pick');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [downloadingImage, setDownloadingImage] = useState(false);
  const [savedState, setSavedState] = useState<'saved' | 'local' | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ tierId: string; index: number } | null>(null);
  const [addPickerOpen, setAddPickerOpen] = useState(false);
  const dragKeyRef = useRef<string | null>(null);
  const dropTargetRef = useRef<{ tierId: string; index: number } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TierList | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [shareTarget, setShareTarget] = useState<TierList | null>(null);
  const [shareCode, setShareCode] = useState<string | null>(null);
  const [shareLoading, setShareLoading] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const [shareCopied, setShareCopied] = useState(false);
  const [shareBusyRevoke, setShareBusyRevoke] = useState(false);
  const shareSeqRef = useRef(0);
  const [redeemOpen, setRedeemOpen] = useState(false);
  const [redeemCode, setRedeemCode] = useState('');
  const [redeemError, setRedeemError] = useState<string | null>(null);
  const [redeemBusy, setRedeemBusy] = useState(false);
  const [sagaLoadingId, setSagaLoadingId] = useState<string | null>(null);
  const [sagaNotice, setSagaNotice] = useState<string | null>(null);
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItemKey, setEditingItemKey] = useState<string | null>(null);
  const [itemName, setItemName] = useState('');
  const [itemPhoto, setItemPhoto] = useState<string | null>(null);
  const [itemPhotoBusy, setItemPhotoBusy] = useState(false);
  const [itemErr, setItemErr] = useState<string | null>(null);
  const sagaCoverPick = useSagaCoverPicks();
  const draftRef = useRef<TierDraft | null>(null);
  const savedNameRef = useRef('');
  const pendingRef = useRef<TierDraft | null>(null);
  const savingRef = useRef(false);
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  function setDraftBoth(next: TierDraft | null) {
    draftRef.current = next;
    if (aliveRef.current) setDraft(next);
  }

  /* Serialized autosave queue: one request in flight, rapid changes collapse into the latest snapshot. */
  async function flushSaves() {
    if (savingRef.current) return;
    const item = pendingRef.current;
    if (!item) return;
    pendingRef.current = null;
    savingRef.current = true;
    if (aliveRef.current) setSaving(true);
    try {
      const res = await api<any>('/api/playground/tierlists', {
        method: 'POST',
        body: { id: item.id, name: item.name, tiers: item.tiers, games: item.games, placements: item.placements, order: item.order || {} },
      });
      const saved: TierList | null = res?.tierlist || null;
      if (saved) {
        onTierListSaved(saved);
        const cur = draftRef.current;
        if (aliveRef.current) setSavedState(res?.synced === false ? 'local' : 'saved');
        if (cur && cur.id === saved.id) {
          savedNameRef.current = saved.name;
          if (!pendingRef.current) {
            setDraftBoth({ ...cur, createdAt: saved.createdAt, updatedAt: saved.updatedAt });
          }
        }
      }
    } catch (e: any) {
      if (aliveRef.current) {
        setSavedState(null);
        toast(errorText(e, t, 'playground.tierlists.errorSave'), 'err');
      }
    } finally {
      savingRef.current = false;
      if (aliveRef.current) setSaving(false);
      if (pendingRef.current) void flushSaves();
    }
  }

  function queueSave(next: TierDraft) {
    setDraftBoth(next);
    pendingRef.current = next;
    void flushSaves();
  }

  function cleanTiers(tiers: TierListTier[]): TierListTier[] {
    return tiers.map((tier, i) => ({
      ...tier,
      name: tier.name.replace(/\s+/g, ' ').trim().slice(0, 24) || `Tier ${i + 1}`,
    }));
  }

  function startNew() {
    const fresh: TierDraft = {
      id: randomTierListId(), name: t('playground.tierlists.defaultName'), tiers: defaultTiers(), games: [],
      placements: {}, order: {}, createdAt: 0, updatedAt: 0, isNew: true, custom: false,
    };
    pendingRef.current = null;
    savedNameRef.current = '';
    setDraftBoth(fresh);
    setPhase('pick');
    setSelectedKey(null);
    setPickerOpen(false);
    setAddPickerOpen(false);
    setSavedState(null);
    setSagaNotice(null);
    setItemModalOpen(false);
  }

  function startCustomNew() {
    const fresh: TierDraft = {
      id: randomTierListId(), name: t('playground.tierlists.customDefaultName'), tiers: defaultTiers(), games: [],
      placements: {}, order: {}, createdAt: 0, updatedAt: 0, isNew: true, custom: true,
    };
    pendingRef.current = null;
    savedNameRef.current = '';
    setDraftBoth(fresh);
    setPhase('pick');
    setSelectedKey(null);
    setPickerOpen(false);
    setAddPickerOpen(false);
    setSavedState(null);
    setSagaNotice(null);
    setItemModalOpen(false);
  }

  /** Preset Tier List from a saga: loads the saga's cached IGDB games and jumps to the categories step. */
  async function openSagaPreset(saga: OstSaga) {
    if (sagaLoadingId) return;
    if (tierlists.length >= TIERLIST_MAX_SAVED) {
      setSagaNotice(t('playground.tierlists.sagasLimit', { max: String(TIERLIST_MAX_SAVED) }));
      return;
    }
    setSagaLoadingId(saga.id);
    setSagaNotice(null);
    try {
      const res = await api<any>(`/api/playground/sagas/${saga.id}/games`, { timeoutMs: 30000 });
      const seen = new Set<string>();
      const games: PlaygroundGame[] = [];
      for (const raw of (Array.isArray(res?.games) ? res.games : [])) {
        const g = toPlaygroundGame(raw);
        if (!g || seen.has(g.key)) continue;
        seen.add(g.key);
        games.push(g);
        if (games.length >= TIER_MAX_GAMES) break;
      }
      if (!aliveRef.current) return;
      if (games.length < 2) { setSagaNotice(t('playground.tierlists.sagasLoadError')); return; }
      const fresh: TierDraft = {
        id: randomTierListId(), name: saga.name.slice(0, 60), tiers: defaultTiers(), games,
        placements: {}, order: {}, createdAt: 0, updatedAt: 0, isNew: true, presetSaga: saga.id,
      };
      pendingRef.current = null;
      savedNameRef.current = '';
      setDraftBoth(fresh);
      setPhase('tiers');
      setSelectedKey(null);
      setPickerOpen(false);
      setAddPickerOpen(false);
      setSavedState(null);
    } catch (e: any) {
      if (aliveRef.current) setSagaNotice(errorText(e, t, 'playground.tierlists.sagasLoadError'));
    } finally {
      if (aliveRef.current) setSagaLoadingId(null);
    }
  }

  function openExisting(list: TierList) {
    const tiers = list.tiers.map((x) => ({ ...x }));
    const games = [...list.games];
    const placements = { ...list.placements };
    pendingRef.current = null;
    savedNameRef.current = list.name;
    setDraftBoth({ ...list, tiers, games, placements, order: normalizeTierOrder(tiers, games, placements, list.order), isNew: false, custom: games.some(isCustomTierItem) });
    setPhase('board');
    setSelectedKey(null);
    setPickerOpen(false);
    setAddPickerOpen(false);
    setSavedState(null);
    setSagaNotice(null);
    setItemModalOpen(false);
  }

  function closeDraft() {
    commitName();
    setDraftBoth(null);
    setSelectedKey(null);
    setPickerOpen(false);
    setAddPickerOpen(false);
    setItemModalOpen(false);
    setEditingItemKey(null);
    setItemName('');
    setItemPhoto(null);
    setItemErr(null);
    setDragKey(null); dragKeyRef.current = null;
    setDragOver(null);
    setDropTarget(null); dropTargetRef.current = null;
    setPhase('pick');
    setSagaNotice(null);
  }

  function applyDraftChange(next: TierDraft) {
    if (next.isNew) setDraftBoth(next);
    else queueSave(next);
  }

  function togglePickGame(g: PlaygroundGame) {
    const cur = draftRef.current;
    if (!cur) return;
    if (cur.games.some((x) => x.key === g.key)) {
      const placements = { ...cur.placements };
      delete placements[g.key];
      const games = cur.games.filter((x) => x.key !== g.key);
      applyDraftChange({ ...cur, games, placements, order: normalizeTierOrder(cur.tiers, games, placements, cur.order) });
      return;
    }
    if (cur.games.length >= TIER_MAX_GAMES) {
      toast(t('playground.tierlists.maxGames', { max: String(TIER_MAX_GAMES) }), 'err');
      return;
    }
    applyDraftChange({ ...cur, games: [...cur.games, g] });
  }

  function removePickGame(key: string) {
    const cur = draftRef.current;
    if (!cur) return;
    const placements = { ...cur.placements };
    delete placements[key];
    const games = cur.games.filter((x) => x.key !== key);
    applyDraftChange({ ...cur, games, placements, order: normalizeTierOrder(cur.tiers, games, placements, cur.order) });
  }

  /* ---------- Custom tier list items (own name + optional compressed photo) ---------- */

  function openAddItem() {
    setEditingItemKey(null);
    setItemName('');
    setItemPhoto(null);
    setItemErr(null);
    setItemModalOpen(true);
  }

  function openEditItem(g: PlaygroundGame) {
    if (!isCustomTierItem(g)) return;
    setEditingItemKey(g.key);
    setItemName(g.name);
    setItemPhoto(g.coverImage || null);
    setItemErr(null);
    setItemModalOpen(true);
  }

  function closeItemModal() {
    if (itemPhotoBusy) return;
    setItemModalOpen(false);
    setEditingItemKey(null);
    setItemName('');
    setItemPhoto(null);
    setItemErr(null);
  }

  async function onPickItemPhoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    try { e.target.value = ''; } catch { /* noop */ }
    if (!file) return;
    setItemPhotoBusy(true);
    setItemErr(null);
    try {
      const data = await compressTierPhoto(file);
      if (aliveRef.current) setItemPhoto(data);
    } catch (err: any) {
      if (aliveRef.current) {
        setItemErr(String(err?.message || '') === 'too_big'
          ? t('playground.tierlists.customPhotoTooBig')
          : t('playground.tierlists.customPhotoError'));
      }
    } finally {
      if (aliveRef.current) setItemPhotoBusy(false);
    }
  }

  function saveCustomItem(e?: FormEvent) {
    e?.preventDefault();
    const cur = draftRef.current;
    if (!cur) return;
    const name = itemName.replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!name) { setItemErr(t('playground.tierlists.customNameRequired')); return; }
    if (editingItemKey) {
      const games = cur.games.map((g) => (g.key === editingItemKey ? { ...g, name, coverImage: itemPhoto } : g));
      applyDraftChange({ ...cur, custom: true, games });
    } else {
      if (cur.games.filter(isCustomTierItem).length >= TIER_MAX_CUSTOM) {
        setItemErr(t('playground.tierlists.customMaxItems', { max: String(TIER_MAX_CUSTOM) }));
        return;
      }
      if (cur.games.length >= TIER_MAX_GAMES) {
        setItemErr(t('playground.tierlists.maxGames', { max: String(TIER_MAX_GAMES) }));
        return;
      }
      const sid = newCustomTierId();
      const item: PlaygroundGame = {
        key: `custom:${sid}`, owned: false, source: 'custom', sourceId: sid, name,
        coverImage: itemPhoto, headerImage: null, iconUrl: null, steamAppid: null, igdbId: null,
      };
      applyDraftChange({ ...cur, custom: true, games: [...cur.games, item] });
    }
    setItemModalOpen(false);
    setEditingItemKey(null);
    setItemName('');
    setItemPhoto(null);
    setItemErr(null);
  }

  function updateTier(id: string, patch: Partial<TierListTier>) {
    const cur = draftRef.current;
    if (!cur) return;
    setDraftBoth({ ...cur, tiers: cur.tiers.map((x) => (x.id === id ? { ...x, ...patch } : x)) });
  }

  function addTier() {
    const cur = draftRef.current;
    if (!cur || cur.tiers.length >= TIER_MAX) return;
    const next: TierListTier = {
      id: nextTierId(cur.tiers), name: t('playground.tierlists.newTierName', { n: String(cur.tiers.length + 1) }),
      color: TIER_PALETTE[cur.tiers.length % TIER_PALETTE.length],
    };
    setDraftBoth({ ...cur, tiers: [...cur.tiers, next], order: { ...(cur.order || {}), [next.id]: [] } });
  }

  function moveTier(index: number, delta: -1 | 1) {
    const cur = draftRef.current;
    if (!cur) return;
    const target = index + delta;
    if (target < 0 || target >= cur.tiers.length) return;
    const tiers = [...cur.tiers];
    [tiers[index], tiers[target]] = [tiers[target], tiers[index]];
    setDraftBoth({ ...cur, tiers });
  }

  function removeTier(id: string) {
    const cur = draftRef.current;
    if (!cur || cur.tiers.length <= TIER_MIN) return;
    const tiers = cur.tiers.filter((x) => x.id !== id);
    const placements: Record<string, string> = {};
    for (const [k, v] of Object.entries(cur.placements)) if (v !== id) placements[k] = v;
    setDraftBoth({ ...cur, tiers, placements, order: normalizeTierOrder(tiers, cur.games, placements, cur.order) });
  }

  async function createTierList() {
    const cur = draftRef.current;
    if (!cur || savingRef.current) return;
    const now = Math.floor(Date.now() / 1000);
    const cleanTiersList = cleanTiers(cur.tiers);
    const clean: TierDraft = {
      ...cur, name: cur.name.replace(/\s+/g, ' ').trim().slice(0, 60) || 'Tier List', tiers: cleanTiersList, isNew: false,
      order: normalizeTierOrder(cleanTiersList, cur.games, cur.placements, cur.order),
    };
    savingRef.current = true;
    setSaving(true);
    try {
      const res = await api<any>('/api/playground/tierlists', {
        method: 'POST',
        body: { id: clean.id, name: clean.name, tiers: clean.tiers, games: clean.games, placements: clean.placements, order: clean.order },
      });
      const saved: TierList | null = res?.tierlist || null;
      const next: TierDraft = saved
        ? { ...clean, ...saved, isNew: false }
        : { ...clean, createdAt: now, updatedAt: now };
      setDraftBoth(next);
      savedNameRef.current = next.name;
      onTierListSaved(saved || { id: next.id, name: next.name, tiers: next.tiers, games: next.games, placements: next.placements, order: next.order, createdAt: next.createdAt, updatedAt: next.updatedAt });
      setSavedState(res?.synced === false ? 'local' : 'saved');
      setPhase('board');
      setSelectedKey(null);
    } catch (e: any) {
      toast(errorText(e, t, 'playground.tierlists.errorSave'), 'err');
    } finally {
      savingRef.current = false;
      setSaving(false);
      if (pendingRef.current) void flushSaves();
    }
  }

  function leaveTiersToBoard() {
    const cur = draftRef.current;
    if (!cur) return;
    if (cur.isNew || !cur.createdAt) { setPhase('pick'); return; }
    const next = { ...cur, tiers: cleanTiers(cur.tiers) };
    setPhase('board');
    setSelectedKey(null);
    queueSave(next);
  }

  function handleTiersDone() {
    const cur = draftRef.current;
    if (!cur) return;
    if (cur.isNew) { void createTierList(); return; }
    leaveTiersToBoard();
  }

  function commitName() {
    const cur = draftRef.current;
    if (!cur || cur.isNew) return;
    const name = cur.name.replace(/\s+/g, ' ').trim().slice(0, 60) || 'Tier List';
    const next = cur.name === name ? cur : { ...cur, name };
    if (cur.name !== name) setDraftBoth(next);
    if (name !== savedNameRef.current) queueSave(next);
  }

  /** Moves a game to a tier (appending when index is null) or to the pool, keeping in-tier order. */
  function moveGameToTier(gameKey: string | null | undefined, tierId: string | null, index?: number | null) {
    const cur = draftRef.current;
    if (!cur || !gameKey) return;
    if (!cur.games.some((g) => g.key === gameKey)) return;
    if (tierId && !cur.tiers.some((x) => x.id === tierId)) return;
    const prevTier = cur.placements[gameKey] || null;
    if (prevTier === (tierId || null) && (index == null || !tierId)) { setSelectedKey(null); return; }
    const order = normalizeTierOrder(cur.tiers, cur.games, cur.placements, cur.order);
    let fromIndex = -1;
    for (const tier of cur.tiers) {
      const arr = order[tier.id];
      const at = arr.indexOf(gameKey);
      if (at >= 0) { if (tier.id === tierId) fromIndex = at; arr.splice(at, 1); }
    }
    const placements = { ...cur.placements };
    if (tierId) {
      placements[gameKey] = tierId;
      const arr = order[tierId];
      let at = index == null ? arr.length : Math.max(0, Math.min(arr.length, index));
      if (prevTier === tierId && fromIndex >= 0 && fromIndex < at) at = Math.max(0, at - 1);
      arr.splice(at, 0, gameKey);
    } else {
      delete placements[gameKey];
    }
    setSelectedKey(null);
    queueSave({ ...cur, placements, order: normalizeTierOrder(cur.tiers, cur.games, placements, order) });
  }

  function clearResetPlacements() {
    const cur = draftRef.current;
    if (!cur) return;
    setResetOpen(false);
    setSelectedKey(null);
    queueSave({ ...cur, placements: {}, order: normalizeTierOrder(cur.tiers, cur.games, {}, {}) });
  }

  async function confirmDelete() {
    const target = deleteTarget;
    if (!target || deleting) return;
    setDeleting(true);
    try {
      await api('/api/playground/tierlists/delete', { method: 'POST', body: { id: target.id } });
      onTierListDeleted(target.id);
      setDeleteTarget(null);
      toast(t('playground.tierlists.deletedToast'), 'ok', { id: 'pg-tier-delete' });
    } catch (e: any) {
      toast(errorText(e, t, 'playground.tierlists.errorDelete'), 'err');
    } finally {
      setDeleting(false);
    }
  }

  /* ---------- Tier list sharing (unlisted 8-char code) ---------- */

  async function openShare(list: TierList) {
    const seq = ++shareSeqRef.current;
    setShareTarget(list); setShareCode(null); setShareError(null); setShareLoading(true); setShareCopied(false);
    try {
      const res = await api<any>('/api/playground/tierlists/share', { method: 'POST', body: { id: list.id } });
      if (!res?.code) throw new Error('no code');
      if (seq === shareSeqRef.current && aliveRef.current) setShareCode(String(res.code));
    } catch (e: any) {
      if (seq === shareSeqRef.current && aliveRef.current) setShareError(errorText(e, t, 'playground.tierlists.shareError'));
    } finally {
      if (seq === shareSeqRef.current && aliveRef.current) setShareLoading(false);
    }
  }

  function closeShare() {
    shareSeqRef.current++;
    setShareTarget(null); setShareCode(null); setShareError(null); setShareLoading(false); setShareCopied(false); setShareBusyRevoke(false);
  }

  async function copyShareCode() {
    if (!shareCode) return;
    const ok = await copyToClipboard(shareCode);
    if (ok) {
      setShareCopied(true);
      toast(t('playground.tierlists.shareCopiedToast'), 'ok', { id: 'pg-share-copy' });
    } else {
      toast(t('playground.tierlists.shareCopyFail'), 'err', { id: 'pg-share-copy' });
    }
  }

  async function revokeShare() {
    const target = shareTarget;
    if (!target || shareBusyRevoke) return;
    setShareBusyRevoke(true);
    try {
      await api('/api/playground/tierlists/share/delete', { method: 'POST', body: { id: target.id } });
      closeShare();
      toast(t('playground.tierlists.shareRevokedToast'), 'ok', { id: 'pg-share-revoke' });
    } catch (e: any) {
      toast(errorText(e, t, 'playground.tierlists.shareRevokeError'), 'err', { id: 'pg-share-revoke' });
    } finally {
      if (aliveRef.current) setShareBusyRevoke(false);
    }
  }

  async function shareCurrentDraft() {
    const cur = draftRef.current;
    if (!cur || cur.isNew || !cur.createdAt) return;
    commitName();
    const started = Date.now();
    while ((savingRef.current || pendingRef.current) && Date.now() - started < 5000) {
      await new Promise((r) => setTimeout(r, 80));
    }
    await openShare(cur);
  }

  function openRedeem() {
    setRedeemOpen(true); setRedeemCode(''); setRedeemError(null);
  }

  function closeRedeem() {
    if (redeemBusy) return;
    setRedeemOpen(false); setRedeemCode(''); setRedeemError(null);
  }

  async function submitRedeem(e?: FormEvent) {
    e?.preventDefault();
    if (redeemBusy) return;
    const raw = redeemCode.trim();
    const norm = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (norm.length !== 8) { setRedeemError(t('playground.tierlists.redeemInvalid')); return; }
    setRedeemBusy(true); setRedeemError(null);
    try {
      const res = await api<any>('/api/playground/tierlists/redeem', { method: 'POST', body: { code: raw } });
      const saved = (res?.tierlist || null) as TierList | null;
      if (!saved) throw new Error('empty');
      onTierListSaved(saved);
      setRedeemOpen(false); setRedeemCode(''); setRedeemError(null);
      toast(t('playground.tierlists.redeemToast', { name: saved.name }), 'ok', { id: 'pg-tier-redeem' });
      openExisting(saved);
    } catch (err: any) {
      if (String(err?.message || '').includes('limit reached')) setRedeemError(t('playground.tierlists.limitReached', { max: '40' }));
      else setRedeemError(errorText(err, t, 'playground.tierlists.redeemError'));
    } finally {
      if (aliveRef.current) setRedeemBusy(false);
    }
  }

  async function downloadImage() {
    const cur = draftRef.current;
    if (!cur || downloadingImage) return;
    setDownloadingImage(true);
    try {
      await downloadTierListImage({
        name: cur.name.replace(/\s+/g, ' ').trim().slice(0, 60) || 'Tier List',
        tiers: cur.tiers.map((tier, i) => ({
          id: tier.id,
          name: tier.name.trim() || t('playground.tierlists.newTierName', { n: String(i + 1) }),
          color: tier.color,
          games: tierGamesInOrder(cur, tier.id),
        })),
      });
      if (aliveRef.current) toast(t('playground.tierlists.imageSaved'), 'ok', { id: 'pg-tier-image' });
    } catch {
      if (aliveRef.current) toast(t('playground.tierlists.imageError'), 'err', { id: 'pg-tier-image' });
    } finally {
      if (aliveRef.current) setDownloadingImage(false);
    }
  }

  const shareModals = (
    <>
      {shareTarget && (
        <Modal className="pg-share-modal" labelledBy="pg-share-title" onClose={closeShare}>
          <button type="button" className="icon-btn modal-close" onClick={closeShare} aria-label={t('common.close')}><X size={17} /></button>
          <div className="kicker gold"><Share2 size={11} aria-hidden="true" /> {t('playground.tierlists.shareKicker')}</div>
          <h2 id="pg-share-title" className="modal-title">{t('playground.tierlists.shareTitle')}</h2>
          <p className="modal-lead">{t('playground.tierlists.shareLead')}</p>
          {shareLoading ? (
            <div className="add-games-state"><Loader text={t('common.loading')} /></div>
          ) : shareError ? (
            <div className="alert err" role="alert">
              <span>{shareError}</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => { void openShare(shareTarget); }}>{t('common.retry')}</button>
            </div>
          ) : (
            <>
              <div className="pg-share-box">
                <span className="pg-share-list-name">{shareTarget.name}</span>
                <code className="pg-share-code" aria-label={t('playground.tierlists.shareCodeAria')}>{shareCode}</code>
                <button type="button" className="btn btn-accent btn-sm pg-share-copy" onClick={() => { void copyShareCode(); }}>
                  {shareCopied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />} {shareCopied ? t('playground.tierlists.shareCopied') : t('playground.tierlists.shareCopy')}
                </button>
              </div>
              <p className="pg-share-hint">{t('playground.tierlists.shareHint')}</p>
            </>
          )}
          <div className="pg-share-foot">
            <button type="button" className="btn btn-ghost btn-sm" onClick={closeShare}>{t('common.close')}</button>
            {shareCode && !shareLoading && (
              <button type="button" className="btn btn-ghost btn-sm pg-share-revoke" onClick={() => { void revokeShare(); }} disabled={shareBusyRevoke}>
                {shareBusyRevoke ? <Loader2 size={12} className="spin" aria-hidden="true" /> : <RotateCcw size={12} aria-hidden="true" />} {t('playground.tierlists.shareRevoke')}
              </button>
            )}
          </div>
        </Modal>
      )}
      {redeemOpen && (
        <Modal className="pg-share-modal" labelledBy="pg-redeem-title" onClose={closeRedeem}>
          <button type="button" className="icon-btn modal-close" onClick={closeRedeem} aria-label={t('common.close')}><X size={17} /></button>
          <div className="kicker gold"><KeyRound size={11} aria-hidden="true" /> {t('playground.tierlists.redeemKicker')}</div>
          <h2 id="pg-redeem-title" className="modal-title">{t('playground.tierlists.redeemTitle')}</h2>
          <p className="modal-lead">{t('playground.tierlists.redeemLead')}</p>
          <form className="pg-redeem-form" onSubmit={(e) => { void submitRedeem(e); }}>
            <input
              className="entry-input pg-redeem-input"
              value={redeemCode}
              onChange={(e) => { setRedeemCode(e.target.value.toUpperCase()); if (redeemError) setRedeemError(null); }}
              placeholder="ABCD-EFGH"
              maxLength={20}
              autoComplete="off" autoCapitalize="characters" spellCheck={false}
              aria-label={t('playground.tierlists.redeemInputAria')}
              disabled={redeemBusy}
              data-autofocus
            />
            {redeemError && <div className="alert err" role="alert"><span>{redeemError}</span></div>}
            <button type="submit" className="btn btn-accent pg-redeem-submit" disabled={redeemBusy || !redeemCode.trim()}>
              {redeemBusy ? <Loader2 size={14} className="spin" aria-hidden="true" /> : <KeyRound size={14} aria-hidden="true" />} {t('playground.tierlists.redeemSubmit')}
            </button>
          </form>
        </Modal>
      )}
    </>
  );

  const itemModal = itemModalOpen ? (
    <Modal className="pg-share-modal pg-tier-item-modal" labelledBy="pg-tier-item-title" onClose={closeItemModal}>
      <button type="button" className="icon-btn modal-close" onClick={closeItemModal} aria-label={t('common.close')}><X size={17} /></button>
      <div className="kicker gold"><ImagePlus size={11} aria-hidden="true" /> {t('playground.tierlists.customKicker')}</div>
      <h2 id="pg-tier-item-title" className="modal-title">{editingItemKey ? t('playground.tierlists.customEditItemTitle') : t('playground.tierlists.customAddItemTitle')}</h2>
      <form className="pg-tier-item-form" onSubmit={saveCustomItem}>
        <div className="pg-tier-item-fields">
          <div className="pg-tier-item-photo">
            {itemPhoto
              ? <img src={itemPhoto} alt="" />
              : <span className="pg-tier-item-ph" aria-hidden="true">{itemName.trim() ? itemName.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() : '?'}</span>}
          </div>
          <div className="pg-tier-item-inputs">
            <label className="pg-tier-item-label" htmlFor="pg-tier-item-name">{t('playground.tierlists.customNameLabel')}</label>
            <input
              id="pg-tier-item-name" className="entry-input pg-tier-item-name" value={itemName} maxLength={60}
              onChange={(e) => { setItemName(e.target.value); if (itemErr) setItemErr(null); }}
              placeholder={t('playground.tierlists.customNamePlaceholder')} aria-label={t('playground.tierlists.customNameAria')}
              autoComplete="off" spellCheck={false} disabled={itemPhotoBusy} data-autofocus
            />
            <span className="pg-tier-item-label">{t('playground.tierlists.customPhotoLabel')}</span>
            <div className="pg-tier-item-photo-actions">
              <label className={`btn btn-ghost btn-sm pg-tier-item-pick${itemPhotoBusy ? ' is-busy' : ''}`}>
                {itemPhotoBusy ? <Loader2 size={13} className="spin" aria-hidden="true" /> : <ImagePlus size={13} aria-hidden="true" />}
                {itemPhoto ? t('playground.tierlists.customPhotoChange') : t('playground.tierlists.customPhotoChoose')}
                <input type="file" accept="image/*" onChange={(e) => { void onPickItemPhoto(e); }} disabled={itemPhotoBusy} />
              </label>
              {itemPhoto && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setItemPhoto(null)} disabled={itemPhotoBusy}>
                  <Trash2 size={13} aria-hidden="true" /> {t('playground.tierlists.customPhotoRemove')}
                </button>
              )}
            </div>
            <span className="pg-tier-item-hint">{t('playground.tierlists.customPhotoHint')}</span>
          </div>
        </div>
        {itemErr && <div className="alert err" role="alert"><span>{itemErr}</span></div>}
        <div className="pg-share-foot">
          <button type="button" className="btn btn-ghost btn-sm" onClick={closeItemModal} disabled={itemPhotoBusy}>{t('playground.tierlists.cancel')}</button>
          <button type="submit" className="btn btn-accent btn-sm" disabled={itemPhotoBusy || !itemName.trim()}>
            {editingItemKey ? t('playground.tierlists.customSave') : t('playground.tierlists.customAdd')}
          </button>
        </div>
      </form>
    </Modal>
  ) : null;

  /* ---------- List mode (no draft open) ---------- */

  if (!draft) {
    return (
      <div className="pg-sub">
        <div className="pg-sub-head">
          <button type="button" className="btn btn-ghost btn-sm pg-back" onClick={onBack}>
            <ArrowLeft size={12} /> {t('playground.back')}
          </button>
          <div className="pg-sub-heading">
            <h2 className="pg-sub-title">{t('playground.tierlists.title')}</h2>
          </div>
        </div>

        <section className="panel pg-tier-hero">
          <div className="pg-tier-hero-copy">
            <span className="kicker gold"><ListOrdered size={11} aria-hidden="true" /> {t('playground.tierlists.kicker')}</span>
            <h3 className="panel-title">{t('playground.tierlists.heroTitle')}</h3>
          </div>
          <div className="pg-tier-hero-actions">
            <button type="button" className="btn btn-ghost pg-tier-redeem" onClick={openRedeem}>
              <KeyRound size={14} aria-hidden="true" /> {t('playground.tierlists.redeemOpen')}
            </button>
            <button type="button" className="btn btn-ghost pg-tier-custom-new" onClick={startCustomNew}>
              <ImagePlus size={14} aria-hidden="true" /> {t('playground.tierlists.customNew')}
            </button>
            <button type="button" className="btn btn-accent pg-tier-new" onClick={startNew}>
              <Plus size={14} aria-hidden="true" /> {t('playground.tierlists.new')}
            </button>
          </div>
        </section>

        <SagaVault
          kicker={t('playground.tierlists.sagasKicker')}
          countLabel={tp('playground.tierlists.sagasCount', OST_SAGAS.length, { n: fmtInt(OST_SAGAS.length) })}
          title={t('playground.tierlists.sagasTitle')}
          goLabel={t('playground.tierlists.sagasGo')}
          coverPick={sagaCoverPick}
          onPick={(s) => { void openSagaPreset(s); }}
          loadingId={sagaLoadingId}
        />

        {sagaNotice && (
          <div className="alert err" role="alert"><AlertCircle size={14} aria-hidden="true" /><span>{sagaNotice}</span></div>
        )}

        {tierlists.length === 0 ? (
          <div className="panel pg-empty-panel">
            <Empty icon={<ListOrdered size={20} />} title={t('playground.tierlists.emptyTitle')} text={t('playground.tierlists.emptyText')} />
          </div>
        ) : (
          <>
            <div className="pg-tier-saved-head">
              <span className="kicker">{t('playground.tierlists.savedKicker')}</span>
              <span className="tag">{tp('playground.tierlists.count', tierlists.length, { n: fmtInt(tierlists.length) })}</span>
            </div>
            <div className="pg-tier-cards">
              {tierlists.map((list) => (
                <TierSavedListCard key={list.id} list={list} onOpen={openExisting} onShare={(l) => { void openShare(l); }} onDelete={setDeleteTarget} t={t} tp={tp} />
              ))}
            </div>
          </>
        )}

        {deleteTarget && (
          <ConfirmDialog
            title={t('playground.tierlists.delete')}
            message={t('playground.tierlists.confirmDelete', { name: deleteTarget.name })}
            confirmLabel={t('playground.tierlists.delete')}
            danger
            busy={deleting}
            onConfirm={() => { void confirmDelete(); }}
            onCancel={() => setDeleteTarget(null)}
          />
        )}
        {shareModals}
      </div>
    );
  }

  /* ---------- Draft mode: step 1 pick, step 2 tiers, step 3 board ---------- */

  const customMode = !!draft.custom || draft.games.some(isCustomTierItem);
  const customCount = draft.games.filter(isCustomTierItem).length;
  const steps: { key: TierPhase; label: string }[] = [
    { key: 'pick', label: t(customMode ? 'playground.tierlists.customStepPick' : 'playground.tierlists.step.pick') },
    { key: 'tiers', label: t('playground.tierlists.step.tiers') },
    { key: 'board', label: t('playground.tierlists.step.board') },
  ];
  const stepIndex = phase === 'pick' ? 0 : phase === 'tiers' ? 1 : 2;
  const tiersValid = draft.tiers.length >= TIER_MIN && draft.tiers.length <= TIER_MAX && draft.tiers.every((x) => x.name.trim().length > 0);
  const selectedGame = selectedKey ? draft.games.find((g) => g.key === selectedKey) || null : null;
  const unplaced = draft.games.filter((g) => !draft.placements[g.key]);
  const placedCount = draft.games.length - unplaced.length;
  const statusNode = saving
    ? <span className="pg-save-state is-saving"><Loader2 size={12} className="spin" /> {t('playground.goty.saving')}</span>
    : savedState === 'local'
      ? <span className="pg-save-state">{t('playground.syncOffline')}</span>
      : savedState === 'saved'
        ? <span className="pg-save-state"><Check size={12} /> {t('playground.goty.saved')}</span>
        : null;

  function handleHeaderBack() {
    if (phase === 'pick') { closeDraft(); return; }
    if (phase === 'tiers') {
      if (draft!.isNew) setPhase('pick'); else leaveTiersToBoard();
      return;
    }
    closeDraft();
  }

  function renderTierGame(g: PlaygroundGame, tierId: string | null, idx: number, count: number) {
    const selected = selectedKey === g.key;
    const activeKey = dragKey || dragKeyRef.current;
    const isTierTile = tierId != null;
    const dt = dropTarget;
    const dropBefore = isTierTile && dt != null && dt.tierId === tierId && dt.index === idx && activeKey !== g.key;
    const dropAfter = isTierTile && dt != null && dt.tierId === tierId && idx === count - 1 && dt.index === count && activeKey !== g.key;
    return (
      <button
        type="button" key={g.key}
        draggable
        onDragStart={(e) => {
          e.stopPropagation();
          try { e.dataTransfer.setData('text/plain', g.key); e.dataTransfer.effectAllowed = 'move'; } catch { /* noop */ }
          dragKeyRef.current = g.key;
          setDragKey(g.key);
          dropTargetRef.current = null;
          setDropTarget(null);
        }}
        onDragEnd={() => {
          dragKeyRef.current = null;
          setDragKey(null);
          setDragOver(null);
          dropTargetRef.current = null;
          setDropTarget(null);
        }}
        onDragOver={isTierTile ? (e) => {
          if (!dragKey && !dragKeyRef.current) return;
          e.preventDefault();
          e.stopPropagation();
          try { e.dataTransfer.dropEffect = 'move'; } catch { /* noop */ }
          const rect = e.currentTarget.getBoundingClientRect();
          const after = e.clientX > rect.left + rect.width / 2;
          const next = { tierId, index: idx + (after ? 1 : 0) };
          if (!dropTargetRef.current || dropTargetRef.current.tierId !== next.tierId || dropTargetRef.current.index !== next.index) {
            dropTargetRef.current = next;
            setDropTarget(next);
          }
          if (dragOver !== tierId) setDragOver(tierId);
        } : undefined}
        onDrop={isTierTile ? (e) => {
          e.preventDefault();
          e.stopPropagation();
          const key = e.dataTransfer.getData('text/plain') || dragKeyRef.current || dragKey;
          const rect = e.currentTarget.getBoundingClientRect();
          const after = e.clientX > rect.left + rect.width / 2;
          const index = idx + (after ? 1 : 0);
          dragKeyRef.current = null;
          dropTargetRef.current = null;
          setDropTarget(null);
          setDragKey(null);
          setDragOver(null);
          moveGameToTier(key, tierId, index);
        } : undefined}
        onClick={(e) => { e.stopPropagation(); setSelectedKey((prev) => (prev === g.key ? null : g.key)); }}
        className={`pg-tier-game ${selected ? 'is-selected' : ''} ${dragKey === g.key ? 'is-dragging' : ''} ${dropBefore ? 'is-drop-before' : ''} ${dropAfter ? 'is-drop-after' : ''}`}
        aria-pressed={selected}
        aria-label={t('playground.tierlists.gameTileAria', { name: g.name })}
        title={g.name}
      >
        <span className="pg-tier-game-art">
          <Cover appid={g.steamAppid || 0} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="pg-tier-game-cover" />
          {selected && <span className="pg-tier-game-check" aria-hidden="true"><Check size={11} /></span>}
        </span>
        <span className="pg-tier-game-name">{g.name}</span>
      </button>
    );
  }

  return (
    <div className="pg-sub">
      <div className="pg-sub-head">
        <button type="button" className="btn btn-ghost btn-sm pg-back" onClick={handleHeaderBack} disabled={phase === 'tiers' && saving}>
          <ArrowLeft size={12} /> {phase === 'pick'
            ? t('playground.tierlists.backToList')
            : phase === 'tiers'
              ? (draft.isNew ? t('playground.tierlists.backToPick') : t('playground.tierlists.backToBoard'))
              : t('playground.tierlists.backToList')}
        </button>
        {phase === 'board' ? (
          <div className="pg-sub-heading pg-tier-board-heading">
            <span className="kicker gold">{t('playground.tierlists.kicker')}</span>
            <input
              className="pg-tier-title-input"
              value={draft.name}
              maxLength={60}
              onChange={(e) => { const cur = draftRef.current; if (cur) setDraftBoth({ ...cur, name: e.target.value }); }}
              onBlur={commitName}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); }
                if (e.key === 'Escape') {
                  const cur = draftRef.current;
                  if (cur) setDraftBoth({ ...cur, name: savedNameRef.current || 'Tier List' });
                  e.currentTarget.blur();
                }
              }}
              aria-label={t('playground.tierlists.nameAria')}
              placeholder={t('playground.tierlists.defaultName')}
              spellCheck={false}
            />
          </div>
        ) : (
          <div className="pg-sub-heading">
            <h2 className="pg-sub-title">{draft.presetSaga && draft.isNew ? draft.name : phase === 'pick' ? t(customMode ? 'playground.tierlists.customPickTitle' : 'playground.tierlists.stepPickTitle') : t('playground.tierlists.stepTiersTitle')}</h2>
          </div>
        )}
        {phase === 'board' && (
          <div className="pg-versus-head-actions">
            <div className="pg-save-slot" role="status" aria-live="polite">{statusNode}</div>
            <button
              type="button" className="btn btn-ghost btn-sm pg-tier-download-btn"
              onClick={() => { void downloadImage(); }} disabled={downloadingImage}
            >
              {downloadingImage ? <Loader2 size={13} className="spin" aria-hidden="true" /> : <Download size={13} aria-hidden="true" />} {downloadingImage ? t('playground.tierlists.downloadingImage') : t('playground.tierlists.downloadImage')}
            </button>
            <button
              type="button" className="btn btn-ghost btn-sm pg-tier-share-btn"
              onClick={() => { void shareCurrentDraft(); }} disabled={saving || draft.isNew}
            >
              <Share2 size={13} aria-hidden="true" /> {t('playground.tierlists.share')}
            </button>
            <button
              type="button" className="btn btn-ghost btn-sm pg-tier-add-toggle"
              onClick={() => { commitName(); setSelectedKey(null); if (customMode) openAddItem(); else setAddPickerOpen(true); }}
            >
              <Plus size={13} aria-hidden="true" /> {t(customMode ? 'playground.tierlists.customAdd' : 'playground.tierlists.addGames')}
            </button>
            <button
              type="button" className="btn btn-ghost btn-sm pg-tier-edit-toggle"
              onClick={() => { commitName(); setSelectedKey(null); setPhase('tiers'); }}
            >
              <Pencil size={13} aria-hidden="true" /> {t('playground.tierlists.editTiers')}
            </button>
          </div>
        )}
      </div>

      <ol className="pg-tier-steps" aria-label={t('playground.tierlists.stepsAria')}>
        {steps.map((s, i) => (
          <li
            key={s.key}
            className={`pg-tier-step ${i === stepIndex ? 'is-current' : ''} ${i < stepIndex ? 'is-done' : ''}`}
            aria-current={i === stepIndex ? 'step' : undefined}
          >
            <span className="pg-tier-step-num" aria-hidden="true">{i < stepIndex ? <Check size={12} /> : i + 1}</span>
            <span className="pg-tier-step-label">{s.label}</span>
          </li>
        ))}
      </ol>

      {phase === 'pick' && (
        <section className="panel pg-tier-pick">
          <div className="pg-tier-name-row">
            <label className="kicker gold" htmlFor="pg-tier-name-input">{t('playground.tierlists.nameLabel')}</label>
            <input
              id="pg-tier-name-input"
              className="pg-tier-name-input"
              value={draft.name}
              maxLength={60}
              placeholder={t('playground.tierlists.defaultName')}
              aria-label={t('playground.tierlists.nameAria')}
              spellCheck={false}
              onChange={(e) => { const cur = draftRef.current; if (cur) setDraftBoth({ ...cur, name: e.target.value }); }}
            />
          </div>
          <div className="pg-tier-pick-head">
            <div>
              <h3 className="panel-title">{t(customMode ? 'playground.tierlists.customPickHead' : 'playground.tierlists.pickTitle')}</h3>
              <p className="panel-sub">{t(customMode ? 'playground.tierlists.customPickLead' : 'playground.tierlists.pickLead')}</p>
            </div>
            <div className="pg-tier-pick-actions">
              <span className="tag gold">{customMode
                ? tp('playground.tierlists.itemsSelected', draft.games.length, { n: fmtInt(draft.games.length) })
                : tp('playground.tierlists.gamesSelected', draft.games.length, { n: fmtInt(draft.games.length) })}</span>
              <button
                type="button" className="btn btn-accent btn-sm"
                onClick={() => { if (customMode) openAddItem(); else setPickerOpen(true); }}
              >
                <Plus size={13} aria-hidden="true" /> {t(customMode ? 'playground.tierlists.customAdd' : 'playground.tierlists.addGames')}
              </button>
            </div>
          </div>
          {draft.games.length === 0 ? (
            <div className="pg-tier-pick-empty">
              <Empty
                icon={customMode ? <ImagePlus size={20} /> : <ListOrdered size={20} />}
                title={t(customMode ? 'playground.tierlists.customEmptyTitle' : 'playground.tierlists.pickEmptyTitle')}
                text={t(customMode ? 'playground.tierlists.customEmptyText' : 'playground.tierlists.pickEmptyText')}
                action={(
                  <button
                    type="button" className="btn btn-accent btn-sm"
                    onClick={() => { if (customMode) openAddItem(); else setPickerOpen(true); }}
                  >
                    <Plus size={13} aria-hidden="true" /> {t(customMode ? 'playground.tierlists.customAdd' : 'playground.tierlists.addGames')}
                  </button>
                )}
              />
            </div>
          ) : (
            <div className="pg-tier-pick-grid">
              {draft.games.map((g) => (
                <article className="pg-tier-picked" key={g.key}>
                  <div className="pg-tier-picked-art">
                    <Cover appid={g.steamAppid || 0} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="pg-tier-picked-cover" />
                    {isCustomTierItem(g) && (
                      <button
                        type="button" className="pg-tier-picked-edit" onClick={() => openEditItem(g)}
                        aria-label={t('playground.tierlists.customEditAria', { name: g.name })} title={t('playground.tierlists.customEdit')}
                      ><Pencil size={11} /></button>
                    )}
                    <button
                      type="button" className="pg-tier-picked-remove" onClick={() => removePickGame(g.key)}
                      aria-label={t('playground.tierlists.removeGameAria', { name: g.name })} title={t('playground.goty.remove')}
                    ><X size={12} /></button>
                  </div>
                  <b title={g.name}>{g.name}</b>
                </article>
              ))}
            </div>
          )}
          <div className="pg-tier-foot">
            <span className="pg-tier-foot-note">
              {customMode
                ? (draft.games.length === 0
                  ? t('playground.tierlists.customPickHintEmpty')
                  : draft.games.length < 2
                    ? t('playground.tierlists.customPickHintMin')
                    : customCount >= TIER_MAX_CUSTOM
                      ? t('playground.tierlists.customMaxItems', { max: String(TIER_MAX_CUSTOM) })
                      : t('playground.tierlists.customPickHintReady', { n: fmtInt(draft.games.length) }))
                : (draft.games.length === 0
                  ? t('playground.tierlists.pickHintEmpty')
                  : draft.games.length < 2
                    ? t('playground.tierlists.pickHintMin')
                    : draft.games.length > TIER_MAX_GAMES
                      ? t('playground.tierlists.maxGames', { max: String(TIER_MAX_GAMES) })
                      : t('playground.tierlists.pickHintReady', { n: fmtInt(draft.games.length) }))}
            </span>
            <button
              type="button" className="btn btn-accent" onClick={() => setPhase('tiers')}
              disabled={draft.games.length < 2 || draft.games.length > TIER_MAX_GAMES || (customMode && customCount > TIER_MAX_CUSTOM)}
            >
              {t('playground.tierlists.ready')} <ChevronRight size={14} aria-hidden="true" />
            </button>
          </div>
        </section>
      )}

      {phase === 'tiers' && (
        <section className="panel pg-tier-editor">
          <div className="pg-tier-editor-head">
            <div>
              <h3 className="panel-title">{t('playground.tierlists.tiersTitle')}</h3>
              <p className="panel-sub">{t('playground.tierlists.tiersLead')}</p>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={addTier} disabled={draft.tiers.length >= TIER_MAX || saving}>
              <Plus size={13} aria-hidden="true" /> {t('playground.tierlists.addTier')}
            </button>
          </div>
          <div className="pg-tier-edit-list">
            {draft.tiers.map((tier, i) => {
              const displayName = tier.name.trim() || t('playground.tierlists.newTierName', { n: String(i + 1) });
              return (
                <div className="pg-tier-edit-row" key={tier.id}>
                  <span className="pg-tier-edit-grip" aria-hidden="true"><GripVertical size={15} /></span>
                  <span className="pg-tier-edit-badge" style={{ background: tier.color, color: tierInk(tier.color), fontSize: `${tierCompactFont(displayName, 16)}px` }}>{tier.name.trim() || String(i + 1)}</span>
                  <input
                    className="pg-tier-edit-name" value={tier.name} maxLength={24}
                    placeholder={t('playground.tierlists.tierNamePlaceholder', { n: String(i + 1) })}
                    aria-label={t('playground.tierlists.tierNameAria', { n: String(i + 1) })}
                    onChange={(e) => updateTier(tier.id, { name: e.target.value })}
                  />
                  <label className="pg-tier-edit-color" style={{ background: tier.color }} title={t('playground.tierlists.tierColor')}>
                    <input
                      type="color" value={/^#[0-9a-f]{6}$/i.test(tier.color) ? tier.color : '#6E1428'}
                      onChange={(e) => updateTier(tier.id, { color: e.target.value.toUpperCase() })}
                      aria-label={t('playground.tierlists.tierColorAria', { name: displayName })}
                    />
                  </label>
                  <div className="pg-tier-edit-btns">
                    <button
                      type="button" className="icon-btn pg-tier-icon-btn" onClick={() => moveTier(i, -1)}
                      disabled={i === 0 || saving} aria-label={t('playground.tierlists.moveUp', { name: displayName })} title={t('playground.tierlists.moveUp', { name: displayName })}
                    ><ChevronUp size={15} /></button>
                    <button
                      type="button" className="icon-btn pg-tier-icon-btn" onClick={() => moveTier(i, 1)}
                      disabled={i === draft.tiers.length - 1 || saving} aria-label={t('playground.tierlists.moveDown', { name: displayName })} title={t('playground.tierlists.moveDown', { name: displayName })}
                    ><ChevronDown size={15} /></button>
                    <button
                      type="button" className="icon-btn pg-tier-icon-btn is-danger" onClick={() => removeTier(tier.id)}
                      disabled={draft.tiers.length <= TIER_MIN || saving} aria-label={t('playground.tierlists.removeTierAria', { name: displayName })} title={t('playground.tierlists.removeTierAria', { name: displayName })}
                    ><Trash2 size={14} /></button>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="pg-tier-foot">
            <span className="pg-tier-foot-note">
              {draft.tiers.length <= TIER_MIN
                ? t('playground.tierlists.tiersMinNote', { min: String(TIER_MIN) })
                : draft.tiers.length >= TIER_MAX
                  ? t('playground.tierlists.tiersMaxNote', { max: String(TIER_MAX) })
                  : t('playground.tierlists.tiersHint', { n: String(draft.tiers.length) })}
              {!draft.tiers.every((x) => x.name.trim().length > 0) && <> {t('playground.tierlists.tiersNamesRequired')}</>}
            </span>
            <div className="pg-tier-foot-actions">
              <button
                type="button" className="btn btn-ghost"
                onClick={() => { if (draft.isNew) setPhase('pick'); else leaveTiersToBoard(); }}
                disabled={saving}
              >{draft.isNew ? t('playground.tierlists.backToPick') : t('playground.tierlists.backToBoard')}</button>
              <button type="button" className="btn btn-accent" onClick={handleTiersDone} disabled={!tiersValid || saving}>
                {saving ? <Loader2 size={14} className="spin" aria-hidden="true" /> : draft.isNew ? <ListOrdered size={14} aria-hidden="true" /> : <Check size={14} aria-hidden="true" />}
                {saving ? t('playground.tierlists.saving') : draft.isNew ? t('playground.tierlists.generate') : t('playground.tierlists.tiersDone')}
              </button>
            </div>
          </div>
        </section>
      )}

      {phase === 'board' && (
        <>
          <div className={`pg-tier-selbar ${selectedGame ? 'is-on' : ''}`} role="status" aria-live="polite">
            {selectedGame ? (
              <>
                <span className="pg-tier-selbar-txt">
                  <span className="pg-tier-selbar-ic" aria-hidden="true"><Check size={13} /></span>
                  {t('playground.tierlists.selectedHint', { name: selectedGame.name })}
                </span>

                <div className="pg-tier-selbar-actions">
                  {isCustomTierItem(selectedGame) && (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => openEditItem(selectedGame)}>
                      <Pencil size={12} aria-hidden="true" /> {t('playground.tierlists.customEdit')}
                    </button>
                  )}
                  <button
                    type="button" className="btn btn-ghost btn-sm" onClick={() => moveGameToTier(selectedGame.key, null)}
                    disabled={!draft.placements[selectedGame.key]}
                  ><RotateCcw size={12} aria-hidden="true" /> {t('playground.tierlists.moveToPool')}</button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelectedKey(null)}>
                    <X size={12} aria-hidden="true" /> {t('playground.tierlists.cancel')}
                  </button>
                </div>
              </>
            ) : (
              <span className="pg-tier-selbar-hint"><GripVertical size={13} aria-hidden="true" /> {t(customMode ? 'playground.tierlists.customBoardHint' : 'playground.tierlists.boardHint')}</span>
            )}
          </div>

          <div className="pg-tier-board" role="list" aria-label={t('playground.tierlists.boardAria')}>
            {draft.tiers.map((tier) => {
              const games = tierGamesInOrder(draft, tier.id);
              return (
                <div
                  key={tier.id} role="listitem"
                  className={`pg-tier-row ${dragOver === tier.id ? 'is-over' : ''} ${selectedGame ? 'is-target' : ''}`}
                  onDragOver={(e) => {
                    if (!dragKey && !dragKeyRef.current) return;
                    e.preventDefault();
                    try { e.dataTransfer.dropEffect = 'move'; } catch { /* noop */ }
                    const next = { tierId: tier.id, index: games.length };
                    if (!dropTargetRef.current || dropTargetRef.current.tierId !== tier.id || dropTargetRef.current.index !== next.index) {
                      dropTargetRef.current = next;
                      setDropTarget(next);
                    }
                    if (dragOver !== tier.id) setDragOver(tier.id);
                  }}
                  onDragLeave={(e) => {
                    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                    if (dragOver === tier.id) setDragOver(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const key = e.dataTransfer.getData('text/plain') || dragKeyRef.current || dragKey;
                    const dt = dropTargetRef.current;
                    const index = dt && dt.tierId === tier.id ? dt.index : games.length;
                    dragKeyRef.current = null;
                    dropTargetRef.current = null;
                    setDropTarget(null);
                    setDragOver(null);
                    setDragKey(null);
                    moveGameToTier(key, tier.id, index);
                  }}
                  onClick={() => { if (selectedGame) moveGameToTier(selectedGame.key, tier.id); }}
                >
                  <div className="pg-tier-label" style={{ background: tier.color, color: tierInk(tier.color) }}>
                    <span className="pg-tier-label-name">{tier.name}</span>
                    <span className="pg-tier-label-count">{games.length}</span>
                  </div>
                  <div className="pg-tier-drop">
                    {games.length === 0 ? (
                      <span className="pg-tier-drop-hint">{selectedGame ? t('playground.tierlists.placeHere') : t(customMode ? 'playground.tierlists.customDropHere' : 'playground.tierlists.dropHere')}</span>
                    ) : games.map((g, i) => renderTierGame(g, tier.id, i, games.length))}
                  </div>
                </div>
              );
            })}
          </div>

          <section
            className={`panel pg-tier-pool ${dragOver === 'pool' ? 'is-over' : ''} ${selectedGame ? 'is-target' : ''}`}
            onDragOver={(e) => {
              if (!dragKey && !dragKeyRef.current) return;
              e.preventDefault();
              try { e.dataTransfer.dropEffect = 'move'; } catch { /* noop */ }
              if (dragOver !== 'pool') setDragOver('pool');
            }}
            onDragLeave={(e) => {
              if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
              if (dragOver === 'pool') setDragOver(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              const key = e.dataTransfer.getData('text/plain') || dragKeyRef.current || dragKey;
              dragKeyRef.current = null;
              dropTargetRef.current = null;
              setDropTarget(null);
              setDragOver(null);
              setDragKey(null);
              moveGameToTier(key, null);
            }}
            onClick={() => { if (selectedGame) moveGameToTier(selectedGame.key, null); }}
          >
            <div className="pg-tier-pool-head">
              <div>
                <span className="kicker gold">{t('playground.tierlists.poolKicker')}</span>
                <h3 className="panel-title">{t(customMode ? 'playground.tierlists.customPoolTitle' : 'playground.tierlists.poolTitle')}</h3>
              </div>
              <div className="pg-tier-pool-side">
                <span className="tag">{t('playground.tierlists.poolCount', { n: String(unplaced.length), total: String(draft.games.length) })}</span>
                {placedCount > 0 && (
                  <button
                    type="button" className="btn btn-ghost btn-sm"
                    onClick={(e) => { e.stopPropagation(); setResetOpen(true); }}
                    disabled={saving}
                  ><RotateCcw size={12} aria-hidden="true" /> {t('playground.tierlists.resetPlaces')}</button>
                )}
              </div>
            </div>
            {unplaced.length === 0 ? (
              <div className="pg-tier-pool-empty">
                {selectedGame ? (
                  <span>{t(customMode ? 'playground.tierlists.customPoolSelectedHint' : 'playground.tierlists.poolSelectedHint')}</span>
                ) : (
                  <><span className="pg-tier-pool-done" aria-hidden="true"><Check size={15} /></span><span>{t(customMode ? 'playground.tierlists.customPoolAll' : 'playground.tierlists.poolAllPlaced')}</span></>
                )}
              </div>
            ) : (
              <div className="pg-tier-pool-grid">
                {unplaced.map((g, i) => renderTierGame(g, null, i, unplaced.length))}
              </div>
            )}
          </section>

          {resetOpen && (
            <ConfirmDialog
              title={t('playground.tierlists.resetPlaces')}
              message={t('playground.tierlists.confirmReset')}
              confirmLabel={t('playground.tierlists.resetPlaces')}
              danger
              busy={saving}
              onConfirm={clearResetPlacements}
              onCancel={() => setResetOpen(false)}
            />
          )}
        </>
      )}

      {pickerOpen && phase === 'pick' && !customMode && (
        <PlaygroundPicker
          title={t('playground.tierlists.pickerTitle')}
          lang={lang}
          selectedKey={null}
          multi={{
            selectedKeys: draft.games.map((g) => g.key),
            onToggle: togglePickGame,
            onDone: () => setPickerOpen(false),
            max: TIER_MAX_GAMES,
          }}
          onClose={() => setPickerOpen(false)}
        />
      )}
      {addPickerOpen && phase === 'board' && !customMode && (
        <PlaygroundPicker
          title={t('playground.tierlists.pickerTitle')}
          lang={lang}
          selectedKey={null}
          multi={{
            selectedKeys: draft.games.map((g) => g.key),
            onToggle: togglePickGame,
            onDone: () => { setAddPickerOpen(false); commitName(); },
            max: TIER_MAX_GAMES,
          }}
          onClose={() => { setAddPickerOpen(false); commitName(); }}
        />
      )}
      {itemModal}
      {shareModals}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Reto 5: Guerra de OSTs                                              */
/* ------------------------------------------------------------------ */

function OstSavedCard({ item, onOpen, onDelete, t, tp }: {
  item: OstTournament;
  onOpen: (item: OstTournament) => void;
  onDelete: (item: OstTournament) => void;
  t: (key: string, vars?: Record<string, string>) => string;
  tp: (key: string, n: number, vars?: Record<string, string>) => string;
}) {
  const bracket = computeOstBracket(item);
  const byKey = new Map(item.games.map((g) => [g.key, g]));
  const champ = bracket.champion;
  const finalMatch = bracket.rounds[bracket.rounds.length - 1]?.[0] || null;
  const runnerUp = finalMatch && champ ? (finalMatch.left?.v === champ.v ? finalMatch.right : finalMatch.left) : null;
  const nextMatch = firstOstPlayableMatch(bracket);
  const previewMatch = nextMatch || bracket.rounds[0]?.[0] || null;
  const champGame = champ ? byKey.get(champ.gameKey) : null;
  const previewRoundCount = previewMatch ? (bracket.rounds[previewMatch.round - 1]?.length || 0) : 0;
  return (
    <article className="pg-ost-card">
      <button
        type="button" className="pg-ost-card-open" onClick={() => onOpen(item)}
        aria-label={t('playground.ost.openAria', { n: String(item.size) })}
      >
        <div className="pg-ost-card-preview" aria-hidden="true">
          {champ ? (
            <>
              <div className="pg-ost-card-champ">
                <Cover appid={champGame?.steamAppid || 0} name={champGame?.name || ''} iconUrl={champGame?.iconUrl} coverUrl={champGame?.coverImage} headerImage={champGame?.headerImage} className="pg-ost-card-cover" />
                <div className="pg-ost-card-champ-info">
                  <span className="pg-ost-card-kicker"><Crown size={11} aria-hidden="true" /> {t('playground.ost.champion')}</span>
                  <b title={champ.title}>{champ.title}</b>
                  <small title={champGame?.name || ''}>{champGame?.name || ''}</small>
                </div>
              </div>
              {runnerUp ? (
                <span className="pg-ost-card-runner">
                  <Trophy size={11} aria-hidden="true" /> {t('playground.versus.championFinal', { name: runnerUp.title })}
                </span>
              ) : null}
            </>
          ) : previewMatch ? (
            <>
              <span className="pg-ost-card-kicker">
                <Disc3 size={11} aria-hidden="true" /> {t('playground.ost.statusInProgress')}
                {previewRoundCount > 0 ? ` · ${t('playground.versus.duelOf', { n: String(previewMatch.index + 1), total: String(previewRoundCount) })}` : ''}
              </span>
              {[previewMatch.left, previewMatch.right].map((song, i) => {
                if (!song) return <div className="pg-ost-mini-row is-tbd" key={`tbd-${i}`}><span>{t('playground.versus.tbd')}</span></div>;
                const g = byKey.get(song.gameKey);
                return (
                  <div className="pg-ost-mini-row" key={`${i}-${song.v}`}>
                    <Cover appid={g?.steamAppid || 0} name={g?.name || ''} iconUrl={g?.iconUrl} coverUrl={g?.coverImage} headerImage={g?.headerImage} className="pg-ost-mini-cover" />
                    <div className="pg-ost-mini-info">
                      <b title={song.title}>{song.title}</b>
                      <small title={g?.name || ''}>{g?.name || ''}</small>
                    </div>
                  </div>
                );
              })}
            </>
          ) : null}
        </div>
        <div className="pg-ost-card-body">
          <div className="pg-ost-card-title-row">
            <h3 className="pg-ost-card-title">{t('playground.ost.title')}</h3>
            <span className={`tag ${champ ? 'gold' : ''}`}>{champ ? t('playground.ost.statusCompleted') : t('playground.ost.statusInProgress')}</span>
          </div>
          <span className="pg-ost-card-meta">
            {item.filter && item.filter !== 'manual' ? `${ostModeLabel(item.filter, item.saga, t)} · ` : ''}
            {t('playground.ost.songsCount', { n: String(item.size) })} · {tp('playground.ost.gamesCount', item.games.length, { n: String(item.games.length) })} · {t('playground.ost.progress', { picked: String(bracket.pickedCount), total: String(bracket.totalMatches) })}
          </span>
          <small className="pg-ost-card-when">{t('playground.ost.updated', { ago: timeAgo(item.updatedAt, t) })}</small>
        </div>
      </button>
      <button
        type="button" className="icon-btn pg-ost-card-del" onClick={() => onDelete(item)}
        aria-label={t('playground.ost.deleteAria')} title={t('playground.ost.delete')}
      ><Trash2 size={13} /></button>
    </article>
  );
}

function OstView({ ost, onOstSaved, onOstDeleted, onBack, lang, toast }: {
  ost: OstTournament[];
  onOstSaved: (t: OstTournament) => void;
  onOstDeleted: (id: string) => void;
  onBack: () => void;
  lang: string;
  toast: (msg: string, kind?: 'ok' | 'err', opts?: { id?: string }) => void;
}) {
  const { t, tp } = useI18n();
  const [draft, setDraft] = useState<{ filter: OstFilter; games: PlaygroundGame[]; size: 16 | 32; saga?: OstSaga | null } | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'duel' | 'bracket'>('duel');
  const [selectedMatch, setSelectedMatch] = useState<{ round: number; index: number } | null>(null);
  const [mobileRound, setMobileRound] = useState<number | null>(null);
  const [playingSide, setPlayingSide] = useState<'left' | 'right' | null>(null);
  const [saving, setSaving] = useState(false);
  const [pickingId, setPickingId] = useState<string | null>(null);
  const [savedState, setSavedState] = useState<'saved' | 'local' | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<OstTournament | null>(null);
  const [deleting, setDeleting] = useState(false);
  const sagaCoverPick = useSagaCoverPicks();

  const active = activeId ? ost.find((o) => o.id === activeId) || null : null;
  const atOstLimit = ost.length >= OST_MAX_SAVED;
  const bracket = useMemo(() => (active ? computeOstBracket(active) : null), [active]);
  const autoMatch = bracket ? firstOstPlayableMatch(bracket) : null;
  const allDone = !!bracket && !autoMatch;
  const champ = bracket?.champion || null;
  const shownMatch = (() => {
    if (!bracket || viewMode !== 'duel') return null;
    if (selectedMatch) {
      const m = bracket.rounds[selectedMatch.round - 1]?.[selectedMatch.index];
      if (m) return m;
    }
    return autoMatch;
  })();
  const showChampion = viewMode === 'duel' && allDone && !selectedMatch;
  const finalMatch = bracket ? (bracket.rounds[bracket.rounds.length - 1]?.[0] || null) : null;
  const runnerUp = finalMatch && champ ? (finalMatch.left?.v === champ.v ? finalMatch.right : finalMatch.left) : null;

  useEffect(() => {
    setMobileRound(null);
    setSelectedMatch(null);
    setViewMode('duel');
    setPickingId(null);
    setPlayingSide(null);
    setSavedState(null);
  }, [activeId]);

  useEffect(() => {
    setPlayingSide(null);
  }, [shownMatch?.id]);

  function openNew(preset?: { filter?: OstFilter; games?: PlaygroundGame[]; size?: 16 | 32; saga?: OstSaga | null }) {
    setActiveId(null);
    const filter = preset?.filter || 'manual';
    setDraft({ filter, games: preset?.games ? [...preset.games] : [], size: preset?.size || 16, saga: filter === 'saga' ? (preset?.saga || null) : null });
    setPickerOpen(false);
    setNotice(null);
    setSelectedMatch(null);
    setMobileRound(null);
    setViewMode('duel');
    setPlayingSide(null);
    setSavedState(null);
  }

  function openSaga(saga: OstSaga) {
    openNew({ filter: 'saga', saga, size: 16 });
  }

  function closeDraft() {
    setDraft(null);
    setPickerOpen(false);
    setNotice(null);
  }

  function openTournament(id: string) {
    setDraft(null);
    setActiveId(id);
    setSavedState(null);
    setNotice(null);
  }

  function toggleDraftGame(g: PlaygroundGame) {
    setDraft((d) => {
      if (!d) return d;
      const exists = d.games.some((x) => x.key === g.key);
      return { ...d, games: exists ? d.games.filter((x) => x.key !== g.key) : [...d.games, g] };
    });
    setNotice(null);
  }

  function removeDraftGame(key: string) {
    setDraft((d) => (d ? { ...d, games: d.games.filter((x) => x.key !== key) } : d));
    setNotice(null);
  }

  function changeSize(n: 16 | 32) {
    setDraft((d) => (d ? { ...d, size: n } : d));
    setNotice(null);
  }

  function changeFilter(f: OstFilter) {
    setDraft((d) => (d ? { ...d, filter: f, saga: null } : d));
    setPickerOpen(false);
    setNotice(null);
  }

  async function drawSongs() {
    if (!draft || drawing) return;
    if (ost.length >= OST_MAX_SAVED) { setNotice(t('playground.ost.limitReached', { max: String(OST_MAX_SAVED) })); return; }
    const { filter, games, size, saga } = draft;
    if (filter === 'manual') {
      if (!games.length) { setNotice(t('playground.ost.pickAtLeastOne')); return; }
      if (games.length > size) { setNotice(t('playground.ost.tooManyGames', { size: String(size) })); return; }
    }
    if (filter === 'saga' && !saga) { setNotice(t('playground.ost.errorDraw')); return; }
    setDrawing(true);
    setNotice(null);
    try {
      const body: Record<string, any> = filter === 'manual'
        ? { games, size, filter }
        : filter === 'saga'
          ? { size, filter, saga: saga!.id }
          : { size, filter };
      const res = await api<any>('/api/playground/ost/draw', {
        method: 'POST', timeoutMs: 90000, body,
      });
      const validGame = new Set(games.map((g) => g.key));
      const songs: OstSong[] = (Array.isArray(res?.songs) ? res.songs : [])
        .map((raw: any) => ({
          v: String(raw?.v || ''), title: String(raw?.title || ''), channel: String(raw?.channel || ''),
          duration: Math.max(0, Math.trunc(Number(raw?.duration) || 0)), gameKey: String(raw?.gameKey || ''),
        }))
        .filter((s: OstSong) => /^[A-Za-z0-9_-]{11}$/.test(s.v) && !!s.title && (filter !== 'manual' || validGame.has(s.gameKey)));
      const usedGames = (Array.isArray(res?.games) ? res.games : filter === 'manual' ? games : [])
        .map((g: any) => toPlaygroundGame(g)).filter(Boolean) as PlaygroundGame[];
      const usedKeys = new Set(usedGames.map((g) => g.key));
      if (songs.length !== size || new Set(songs.map((s) => s.v)).size !== size || !usedGames.length || songs.some((s) => !usedKeys.has(s.gameKey))) {
        setNotice(t('playground.ost.errorNotEnough'));
        return;
      }
      const payload: Record<string, any> = { id: randomOstId(), size, games: usedGames, songs, picks: {}, champion: null, filter };
      if (filter === 'saga' && saga) payload.saga = saga.id;
      const savedRes = await api<any>('/api/playground/ost', { method: 'POST', body: payload });
      const now = Math.floor(Date.now() / 1000);
      const saved: OstTournament = savedRes?.ost || { ...payload, completed: false, createdAt: now, updatedAt: now };
      onOstSaved(saved);
      setDraft(null);
      openTournament(saved.id);
    } catch (e: any) {
      const code = String(e?.code || '');
      const key = code === 'ost_limit_reached' ? 'playground.ost.limitReached'
        : code === 'ost_too_many_games' ? 'playground.ost.tooManyGames'
          : code === 'ost_no_songs' ? 'playground.ost.errorNoSongs'
            : code === 'ost_not_enough' ? 'playground.ost.errorNotEnough'
              : code === 'ost_no_games' ? 'playground.ost.errorNoGames'
                : code === 'ost_search_failed' ? 'playground.ost.errorSearch'
                  : code === 'rate_limited' ? 'errors.rateLimited'
                    : null;
      if (key) setNotice(t(key, { size: String(size), max: String(OST_MAX_SAVED) }));
      else setNotice(errorText(e, t, 'playground.ost.errorDraw'));
    } finally {
      setDrawing(false);
    }
  }

  async function pickWinner(match: OstBracketMatch, song: OstSong) {
    if (!active || !bracket || saving) return;
    if (match.winner?.v === song.v || !match.left || !match.right) return;
    const prev = active;
    const { picks, champion } = applyOstPick(active, match.round, match.index, song.v);
    const optimistic: OstTournament = {
      ...active, picks, champion, completed: !!champion,
      updatedAt: Math.max(Math.floor(Date.now() / 1000), Number(active.updatedAt || 0) + 1),
    };
    onOstSaved(optimistic);
    setPickingId(song.v);
    setSaving(true);
    setPlayingSide(null);
    try {
      const res = await api<any>('/api/playground/ost', {
        method: 'POST', body: { id: active.id, size: active.size, games: active.games, songs: active.songs, picks, champion, filter: active.filter || 'manual', saga: active.saga || null },
      });
      const saved: OstTournament = res?.ost || optimistic;
      if (res?.ost) onOstSaved(res.ost);
      setSavedState(res?.synced === false ? 'local' : 'saved');
      if (champion && !prev.champion) toast(t('playground.ost.championToast', { name: song.title }), 'ok', { id: 'pg-ost-champion' });
      const next = firstOstPlayableMatch(computeOstBracket(saved));
      if (next) setSelectedMatch({ round: next.round, index: next.index }); else setSelectedMatch(null);
    } catch (e: any) {
      onOstSaved(prev);
      toast(errorText(e, t, 'playground.ost.errorSave'), 'err');
    } finally {
      setSaving(false);
      setPickingId(null);
    }
  }

  async function confirmDelete() {
    const target = deleteTarget;
    if (!target || deleting) return;
    setDeleting(true);
    try {
      await api('/api/playground/ost/delete', { method: 'POST', body: { id: target.id } });
      onOstDeleted(target.id);
      setDeleteTarget(null);
      toast(t('playground.ost.deletedToast'), 'ok', { id: 'pg-ost-delete' });
    } catch (e: any) {
      toast(errorText(e, t, 'playground.ost.errorDelete'), 'err');
    } finally {
      setDeleting(false);
    }
  }

  function toggleView() {
    if (!bracket) return;
    if (viewMode === 'bracket') { setViewMode('duel'); return; }
    setPlayingSide(null);
    setMobileRound(shownMatch?.round || bracket.currentRound);
    setViewMode('bracket');
  }

  /* ---------- List mode ---------- */

  if (!draft && !(active && bracket)) {
    return (
      <div className="pg-sub">
        <div className="pg-sub-head">
          <button type="button" className="btn btn-ghost btn-sm pg-back" onClick={onBack}>
            <ArrowLeft size={12} /> {t('playground.back')}
          </button>
          <div className="pg-sub-heading">
            <h2 className="pg-sub-title">{t('playground.ost.title')}</h2>
          </div>
        </div>

        <section className="panel pg-tier-hero pg-ost-hero">
          <div className="pg-tier-hero-copy">
            <span className="kicker gold"><Disc3 size={11} aria-hidden="true" /> {t('playground.ost.kicker')}</span>
            <h3 className="panel-title">{t('playground.ost.heroTitle')}</h3>
            <p className="panel-sub">{t('playground.ost.heroLead')}</p>
          </div>
          <div className="pg-tier-hero-actions">
            <button type="button" className="btn btn-accent pg-tier-new" onClick={() => openNew()}>
              <Plus size={14} aria-hidden="true" /> {t('playground.ost.new')}
            </button>
          </div>
        </section>

        <SagaVault
          kicker={t('playground.ost.sagasKicker')}
          countLabel={tp('playground.ost.sagasCount', OST_SAGAS.length, { n: fmtInt(OST_SAGAS.length) })}
          title={t('playground.ost.sagasTitle')}
          goLabel={t('playground.ost.sagasGo')}
          coverPick={sagaCoverPick}
          onPick={openSaga}
        />

        {ost.length === 0 ? (
          <div className="panel pg-empty-panel">
            <Empty icon={<Disc3 size={20} />} title={t('playground.ost.emptyTitle')} text={t('playground.ost.emptyText')} />
          </div>
        ) : (
          <>
            <div className="pg-tier-saved-head">
              <span className="kicker">{t('playground.ost.savedKicker')}</span>
              <span className="tag">{tp('playground.ost.count', ost.length, { n: fmtInt(ost.length) })}</span>
            </div>
            <div className="pg-ost-cards">
              {ost.map((item) => (
                <OstSavedCard key={item.id} item={item} onOpen={(o) => openTournament(o.id)} onDelete={setDeleteTarget} t={t} tp={tp} />
              ))}
            </div>
          </>
        )}

        {deleteTarget && (
          <ConfirmDialog
            title={t('playground.ost.delete')}
            message={t('playground.ost.confirmDelete', { songs: String(deleteTarget.size) })}
            confirmLabel={t('playground.ost.delete')}
            danger
            busy={deleting}
            onConfirm={() => { void confirmDelete(); }}
            onCancel={() => setDeleteTarget(null)}
          />
        )}
      </div>
    );
  }

  /* ---------- Setup mode ---------- */

  if (draft) {
    const tooMany = draft.filter === 'manual' && draft.games.length > draft.size;
    const AutoIcon = OST_FILTER_ICONS[draft.filter];
    const isSagaDraft = draft.filter === 'saga' && !!draft.saga;
    return (
      <div className="pg-sub">
        <div className="pg-sub-head">
          <button type="button" className="btn btn-ghost btn-sm pg-back" onClick={closeDraft}>
            <ArrowLeft size={12} /> {t('playground.ost.backToList')}
          </button>
          <div className="pg-sub-heading">
            <h2 className="pg-sub-title">{isSagaDraft ? draft.saga!.name : t('playground.ost.newTitle')}</h2>
          </div>
        </div>

        <section className="panel pg-ost-setup">
          <div className="pg-ost-setup-top">
            <div>
              <span className="kicker gold"><Disc3 size={11} aria-hidden="true" /> {t('playground.ost.kicker')}</span>
              <h3 className="panel-title">{t('playground.ost.setupTitle')}</h3>
            </div>
            <Disc3 size={26} className="pg-vs-setup-ic" aria-hidden="true" />
          </div>

          {isSagaDraft ? (
            <div className="pg-vs-field">
              <span className="pg-vs-field-label">{t('playground.ost.sagaLabel')}</span>
              <div className="pg-ost-auto pg-ost-auto-saga">
                <span className="pg-ost-auto-ic" aria-hidden="true"><Swords size={20} /></span>
                <div className="pg-ost-auto-copy">
                  <b>{draft.saga!.name}</b>
                  <p>{t('playground.ost.sagaLead')}</p>
                </div>
              </div>
            </div>
          ) : (
          <>
          <div className="pg-vs-field">
            <span className="pg-vs-field-label">{t('playground.ost.filterTitle')}</span>
            <div className="pg-vs-filters pg-ost-filters" role="radiogroup" aria-label={t('playground.ost.filterTitle')}>
              {OST_FILTERS.map((f) => {
                const on = draft.filter === f;
                const FilterIcon = OST_FILTER_ICONS[f];
                return (
                  <button
                    key={f} type="button" role="radio" aria-checked={on}
                    className={`pg-vs-filter pg-ost-filter ${on ? 'on' : ''}`} onClick={() => changeFilter(f)} disabled={drawing}
                  >
                    <span className="pg-vs-filter-ic" aria-hidden="true"><FilterIcon size={15} /></span>
                    <span className="pg-vs-filter-info">
                      <b>{t(`playground.ost.filter.${f}`)}</b>
                      <small>{t(`playground.ost.filter.${f}Sub`)}</small>
                    </span>
                    <span className="pg-vs-filter-radio" aria-hidden="true">{on && <Check size={11} />}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {draft.filter === 'manual' ? (
          <div className="pg-ost-field">
            <div className="pg-ost-field-head">
              <span className="pg-vs-field-label">{t('playground.ost.gamesLabel')}</span>
              <div className="pg-tier-pick-actions">
                <span className="tag gold">{tp('playground.ost.gamesSelected', draft.games.length, { n: fmtInt(draft.games.length) })}</span>
                <button type="button" className="btn btn-accent btn-sm" onClick={() => setPickerOpen(true)} disabled={drawing}>
                  <Plus size={13} aria-hidden="true" /> {t('playground.ost.addGames')}
                </button>
              </div>
            </div>
            {draft.games.length === 0 ? (
              <div className="pg-ost-pick-empty">
                <Empty
                  icon={<Disc3 size={20} />}
                  title={t('playground.ost.emptyGamesTitle')}
                  text={t('playground.ost.emptyGamesText')}
                  action={(
                    <button type="button" className="btn btn-accent btn-sm" onClick={() => setPickerOpen(true)}>
                      <Plus size={13} aria-hidden="true" /> {t('playground.ost.addGames')}
                    </button>
                  )}
                />
              </div>
            ) : (
              <div className="pg-tier-pick-grid">
                {draft.games.map((g) => (
                  <article className="pg-tier-picked" key={g.key}>
                    <div className="pg-tier-picked-art">
                      <Cover appid={g.steamAppid || 0} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="pg-tier-picked-cover" />
                      <button
                        type="button" className="pg-tier-picked-remove" onClick={() => removeDraftGame(g.key)} disabled={drawing}
                        aria-label={t('playground.ost.removeGameAria', { name: g.name })} title={t('playground.goty.remove')}
                      ><X size={12} /></button>
                    </div>
                    <b title={g.name}>{g.name}</b>
                  </article>
                ))}
              </div>
            )}
          </div>
          ) : (
            <div className={`pg-ost-auto pg-ost-auto-${draft.filter}`}>
              <span className="pg-ost-auto-ic" aria-hidden="true"><AutoIcon size={20} /></span>
              <div className="pg-ost-auto-copy">
                <b>{t(`playground.ost.filter.${draft.filter}`)}</b>
                <p>{t(`playground.ost.auto.${draft.filter}`)}</p>
              </div>
            </div>
          )}
          </>
          )}

          <div className="pg-vs-field">
            <span className="pg-vs-field-label">{t('playground.ost.sizeLabel')}</span>
            <div className="pg-vs-sizes" role="radiogroup" aria-label={t('playground.ost.sizeLabel')}>
              {([16, 32] as const).map((n) => {
                const on = draft.size === n;
                return (
                  <button
                    key={n} type="button" role="radio" aria-checked={on}
                    className={`pg-vs-size ${on ? 'on' : ''}`} onClick={() => changeSize(n)} disabled={drawing}
                  >
                    <span className="pg-vs-size-num">{n}</span>
                    <span className="pg-vs-size-info">
                      <b>{t(n === 16 ? 'playground.ost.option16' : 'playground.ost.option32')}</b>
                      <small>{t(n === 16 ? 'playground.ost.option16Sub' : 'playground.ost.option32Sub')}</small>
                    </span>
                    <span className="pg-vs-size-radio" aria-hidden="true">{on && <Check size={12} />}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {(notice || tooMany || atOstLimit) && (
            <div className="alert err" role="alert"><AlertCircle size={14} /><span>{atOstLimit ? t('playground.ost.limitReached', { max: String(OST_MAX_SAVED) }) : notice || t('playground.ost.tooManyGames', { size: String(draft.size) })}</span></div>
          )}

          <div className="pg-ost-foot">
            <button
              type="button" className="btn btn-accent pg-vs-draw pg-ost-draw" onClick={() => { void drawSongs(); }}
              disabled={drawing || atOstLimit || (draft.filter === 'manual' && (draft.games.length === 0 || tooMany))}
            >
              {drawing ? <Loader2 size={14} className="spin" aria-hidden="true" /> : <Shuffle size={14} aria-hidden="true" />}
              {drawing ? t('playground.ost.drawing') : t('playground.ost.draw')}
            </button>
          </div>
        </section>

        {pickerOpen && draft.filter === 'manual' && (
          <PlaygroundPicker
            title={t('playground.ost.pickerTitle')}
            lang={lang}
            selectedKey={null}
            multi={{
              selectedKeys: draft.games.map((g) => g.key),
              onToggle: toggleDraftGame,
              onDone: () => setPickerOpen(false),
              max: 32,
            }}
            onClose={() => setPickerOpen(false)}
          />
        )}
      </div>
    );
  }

  if (!active || !bracket) return null;

  /* ---------- Active tournament mode ---------- */

  const shownRound = mobileRound ?? bracket.currentRound;
  const roundMatches = shownMatch ? (bracket.rounds[shownMatch.round - 1] || []) : [];
  const playableRound = roundMatches.filter((m) => !!m.left && !!m.right);
  const playablePos = shownMatch ? playableRound.findIndex((m) => m.index === shownMatch.index) : -1;
  const prevRoundMatch = playablePos > 0 ? playableRound[playablePos - 1] : null;
  const nextRoundMatch = playablePos >= 0 && playablePos < playableRound.length - 1 ? playableRound[playablePos + 1] : null;
  const gameByKey = new Map(active.games.map((g) => [g.key, g]));
  const champGame = champ ? gameByKey.get(champ.gameKey) : null;
  const statusNode = saving
    ? <span className="pg-save-state is-saving"><Loader2 size={12} className="spin" /> {t('playground.goty.saving')}</span>
    : savedState === 'local'
      ? <span className="pg-save-state">{t('playground.syncOffline')}</span>
      : savedState === 'saved'
        ? <span className="pg-save-state"><Check size={12} /> {t('playground.goty.saved')}</span>
        : null;

  function renderOstSide(song: OstSong | null, side: 'left' | 'right', match: OstBracketMatch) {
    if (!song) {
      return <div className={`pg-ost-side is-tbd ${side}`}><span className="pg-duel-tbd">{t('playground.versus.tbd')}</span></div>;
    }
    const game = gameByKey.get(song.gameKey);
    const isWinner = match.winner?.v === song.v;
    const isLoser = !!match.winner && !isWinner;
    const isPicking = pickingId === song.v;
    const canPick = !saving && !isWinner && !!match.left && !!match.right;
    const playing = playingSide === side;
    return (
      <div className={`pg-ost-side ${side} ${isWinner ? 'is-winner' : ''} ${isLoser ? 'is-loser' : ''}`}>
        <div className="pg-ost-song-head">
          <span className="pg-ost-cover-wrap">
            <Cover appid={game?.steamAppid || 0} name={game?.name || ''} iconUrl={game?.iconUrl} coverUrl={game?.coverImage} headerImage={game?.headerImage} className="pg-ost-cover" />
          </span>
          <div className="pg-ost-song-meta">
            <h3 className="pg-ost-song-title" title={song.title}>{song.title}</h3>
            <span className="pg-ost-song-sub">
              {song.channel ? <span className="pg-ost-channel" title={song.channel}>{song.channel}</span> : null}
              {song.duration > 0 ? <span className="pg-ost-dur">{formatOstDuration(song.duration)}</span> : null}
            </span>
          </div>
        </div>
        <div className="pg-ost-stage">
          {isWinner && !playing && <span className="pg-ost-win-badge"><Check size={12} aria-hidden="true" /> {t('playground.versus.winner')}</span>}
          {playing ? (
            <iframe
              key={`${match.id}-${side}-${song.v}`}
              className="pg-ost-frame"
              src={ostEmbedUrl(song.v)}
              title={t('playground.ost.playerTitle', { name: song.title })}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              referrerPolicy="strict-origin-when-cross-origin"
              allowFullScreen
            />
          ) : (
            <button type="button" className="pg-ost-thumb" onClick={() => setPlayingSide(side)} aria-label={t('playground.ost.playAria', { name: song.title })}>
              <img src={`https://i.ytimg.com/vi/${song.v}/hqdefault.jpg`} alt="" loading="lazy" decoding="async" draggable={false} />
              <span className="pg-ost-play" aria-hidden="true"><Play size={23} fill="currentColor" /></span>
              <span className="pg-ost-play-label">{t('playground.ost.play')}</span>
            </button>
          )}
        </div>
        <div className="pg-ost-side-actions">
          <button
            type="button" className={`btn ${isWinner ? 'btn-accent' : 'btn-ghost'} btn-sm pg-ost-pick ${isWinner ? 'is-winner' : ''}`}
            onClick={() => { void pickWinner(match, song); }} disabled={!canPick} aria-pressed={isWinner}
          >
            {isPicking ? <Loader2 size={13} className="spin" aria-hidden="true" /> : isWinner ? <Check size={13} aria-hidden="true" /> : <Trophy size={13} aria-hidden="true" />}
            {isWinner ? t('playground.versus.winner') : t('playground.versus.pickWinner')}
          </button>
          <a
            className="pg-ost-yt-link" href={`https://www.youtube.com/watch?v=${song.v}`} target="_blank" rel="noopener noreferrer"
            onClick={(e) => openExternal(`https://www.youtube.com/watch?v=${song.v}`, e)}
          ><ExternalLink size={12} aria-hidden="true" /> {t('playground.ost.openYt')}</a>
        </div>
      </div>
    );
  }

  return (
    <div className="pg-sub">
      <div className="pg-sub-head">
        <button
          type="button" className="btn btn-ghost btn-sm pg-back"
          onClick={() => { setActiveId(null); setSelectedMatch(null); setViewMode('duel'); setPlayingSide(null); }}
        >
          <ArrowLeft size={12} /> {t('playground.ost.backToList')}
        </button>
        <div className="pg-sub-heading">
          <h2 className="pg-sub-title">{t('playground.ost.titleFor', { size: String(active.size) })}</h2>
          <p className="mast-sub">
            {t('playground.versus.progress', { picked: String(bracket.pickedCount), total: String(bracket.totalMatches) })}
            {active.filter && active.filter !== 'manual' ? ` · ${ostModeLabel(active.filter, active.saga, t)}` : ''}
          </p>
        </div>
        <div className="pg-versus-head-actions">
          <div className="pg-save-slot" role="status" aria-live="polite">{statusNode}</div>
          <button type="button" className="btn btn-ghost btn-sm pg-view-toggle" onClick={toggleView}>
            {viewMode === 'bracket' ? <Swords size={13} aria-hidden="true" /> : <LayoutGrid size={13} aria-hidden="true" />}
            {viewMode === 'bracket' ? t('playground.versus.toDuel') : t('playground.versus.viewBracket')}
          </button>
        </div>
      </div>

      {viewMode === 'bracket' ? (
        <>
          <div className="pg-round-tabs" role="tablist" aria-label={t('playground.versus.roundsAria')}>
            {bracket.rounds.map((matches, ri) => {
              const r = ri + 1;
              const on = shownRound === r;
              const done = matches.every((m) => !!m.winner);
              return (
                <button
                  key={r} type="button" role="tab" aria-selected={on}
                  className={`pg-round-tab ${on ? 'on' : ''} ${done ? 'is-done' : ''}`}
                  onClick={() => setMobileRound(r)}
                >
                  {roundLabel(t, matches.length * 2)}
                  {done && <Check size={11} aria-hidden="true" />}
                </button>
              );
            })}
          </div>

          <div className="pg-bracket-wrap">
            <div className="pg-bracket">
              {bracket.rounds.map((matches, ri) => {
                const r = ri + 1;
                const label = roundLabel(t, matches.length * 2);
                return (
                  <section className={`pg-round ${shownRound === r ? 'is-mobile-active' : ''}`} key={r} aria-label={label}>
                    <div className="pg-round-head">
                      <span className="pg-round-name">{label}</span>
                      <span className="pg-round-count">{matches.filter((m) => m.winner).length}/{matches.length}</span>
                    </div>
                    <div className="pg-round-matches">
                      {matches.map((m) => {
                        const playable = !!m.left && !!m.right;
                        const isNext = autoMatch?.id === m.id;
                        const inner = (
                          <>
                            {[m.left, m.right].map((song, slot) => {
                              if (!song) return <span className="pg-slot is-tbd" key={`tbd-${slot}`}><span className="pg-slot-name">{t('playground.versus.tbd')}</span></span>;
                              const g = gameByKey.get(song.gameKey);
                              const isWinner = m.winner?.v === song.v;
                              const isLoser = !!m.winner && !isWinner;
                              return (
                                <span className={`pg-slot ${isWinner ? 'is-winner' : ''} ${isLoser ? 'is-loser' : ''}`} key={song.v} title={`${song.title} — ${g?.name || ''}`}>
                                  <Cover appid={g?.steamAppid || 0} name={g?.name || ''} iconUrl={g?.iconUrl} coverUrl={g?.coverImage} headerImage={g?.headerImage} className="pg-slot-cover" />
                                  <span className="pg-slot-name">{song.title}</span>
                                  {isWinner && <Check size={13} className="pg-slot-check" aria-hidden="true" />}
                                </span>
                              );
                            })}
                          </>
                        );
                        if (!playable) return <div className={`pg-match ${m.winner ? 'is-done' : ''}`} key={m.id}>{inner}</div>;
                        return (
                          <button
                            type="button" key={m.id}
                            className={`pg-match pg-match-btn ${m.winner ? 'is-done' : ''} ${isNext ? 'is-open' : ''}`}
                            onClick={() => { setPlayingSide(null); setSelectedMatch({ round: m.round, index: m.index }); setViewMode('duel'); }}
                            aria-label={t('playground.versus.openDuel')} title={t('playground.versus.openDuel')}
                          >{inner}</button>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
              <section className={`pg-round pg-round-champ ${shownRound === bracket.rounds.length ? 'is-mobile-active' : ''}`} aria-label={t('playground.ost.champion')}>
                <div className="pg-round-head"><span className="pg-round-name">{t('playground.ost.champion')}</span></div>
                <div className="pg-champ-slot">
                  {champ ? (
                    <>
                      <span className="pg-champ-cover-wrap">
                        <Cover appid={champGame?.steamAppid || 0} name={champGame?.name || ''} iconUrl={champGame?.iconUrl} coverUrl={champGame?.coverImage} headerImage={champGame?.headerImage} className="pg-champ-cover" />
                        <Crown size={18} className="pg-champ-crown" aria-hidden="true" />
                      </span>
                      <b className="pg-champ-name">{champ.title}</b>
                      <span className="pg-champ-tag">{champGame?.name || ''}</span>
                    </>
                  ) : (
                    <div className="pg-champ-empty">
                      <Trophy size={22} aria-hidden="true" />
                      <span>{t('playground.versus.championEmpty')}</span>
                    </div>
                  )}
                </div>
              </section>
            </div>
          </div>
        </>
      ) : showChampion && champ ? (
        <section className="panel pg-champion pg-ost-champion">
          <div className="pg-champion-glow" aria-hidden="true" />
          <div className="pg-champion-art">
            <Cover appid={champGame?.steamAppid || 0} name={champGame?.name || ''} iconUrl={champGame?.iconUrl} coverUrl={champGame?.coverImage} headerImage={champGame?.headerImage} className="pg-champion-cover" />
            <span className="pg-champion-crown"><Crown size={20} aria-hidden="true" /></span>
          </div>
          <div className="pg-champion-info">
            <span className="kicker gold">{t('playground.ost.championKicker')}</span>
            <h3 className="pg-champion-title">{t('playground.ost.championTitle', { name: champ.title })}</h3>
            <p className="pg-champion-sub">
              {runnerUp ? `${t('playground.versus.championFinal', { name: runnerUp.title })} ` : ''}
              {t('playground.ost.championSub', { game: champGame?.name || '', size: String(active.size) })}
            </p>
            <div className="pg-champion-actions">
              <button
                type="button" className="btn btn-accent btn-sm"
                onClick={() => openNew({
                  filter: active.filter || 'manual',
                  games: (active.filter || 'manual') === 'manual' ? active.games : [],
                  size: active.size,
                  saga: active.filter === 'saga' ? ostSagaById(active.saga) : null,
                })}
              >
                <Shuffle size={13} aria-hidden="true" /> {active.filter === 'saga' ? t('playground.ost.rematchSaga') : (active.filter || 'manual') === 'manual' ? t('playground.ost.rematch') : t('playground.ost.rematchAuto')}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setPlayingSide(null); setMobileRound(bracket.rounds.length); setViewMode('bracket'); }}>
                <LayoutGrid size={13} aria-hidden="true" /> {t('playground.versus.viewBracket')}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => openNew()}>
                <Plus size={13} aria-hidden="true" /> {t('playground.ost.new')}
              </button>
            </div>
          </div>
        </section>
      ) : shownMatch ? (
        <section className="panel pg-duel pg-ost-duel">
          <div className="pg-duel-top">
            <div className="pg-duel-meta">
              <span className="kicker gold">{roundLabel(t, roundMatches.length * 2)}</span>
              <span className="pg-duel-count">{t('playground.versus.duelOf', { n: String(shownMatch.index + 1), total: String(roundMatches.length) })}</span>
            </div>
            <div className="pg-duel-nav">
              <button
                type="button" className="icon-btn pg-duel-nav-btn"
                onClick={() => prevRoundMatch && setSelectedMatch({ round: prevRoundMatch.round, index: prevRoundMatch.index })}
                disabled={!prevRoundMatch || saving} aria-label={t('playground.versus.prevMatch')} title={t('playground.versus.prevMatch')}
              ><ChevronLeft size={16} /></button>
              <button
                type="button" className="icon-btn pg-duel-nav-btn"
                onClick={() => nextRoundMatch && setSelectedMatch({ round: nextRoundMatch.round, index: nextRoundMatch.index })}
                disabled={!nextRoundMatch || saving} aria-label={t('playground.versus.nextMatch')} title={t('playground.versus.nextMatch')}
              ><ChevronRight size={16} /></button>
            </div>
          </div>

          <div className="pg-duel-arena pg-ost-arena">
            {renderOstSide(shownMatch.left, 'left', shownMatch)}
            <div className="pg-duel-vs" aria-hidden="true">
              <span className="pg-duel-vs-txt">vs</span>
            </div>
            {renderOstSide(shownMatch.right, 'right', shownMatch)}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function SuggestionsPanel({ suggestions, linked, cloudOk, onSuggestion, onRetry }: {
  suggestions: PlaygroundSuggestion[];
  linked: boolean;
  cloudOk: boolean;
  onSuggestion: (s: PlaygroundSuggestion) => void;
  onRetry: () => void;
}) {
  const { t, tp } = useI18n();
  const { toast } = useApp();
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const ready = linked && cloudOk;
  const trimmed = message.trim();
  const canSend = ready && !sending && trimmed.length >= 4;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!canSend) return;
    setSending(true);
    try {
      const res = await api<any>('/api/playground/suggestions', { method: 'POST', body: { message: trimmed } });
      if (res?.suggestion) onSuggestion(res.suggestion);
      setMessage('');
      toast(t('playground.suggestions.sent'), 'ok', { id: 'pg-suggestion-sent' });
    } catch (err: any) {
      toast(errorText(err, t, 'playground.suggestions.error'), 'err');
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="panel pg-suggest-panel">
      <div className="pg-suggest-intro">
        <span className="kicker gold"><Lightbulb size={11} aria-hidden="true" /> {t('playground.suggestions.kicker')}</span>
        <h2 className="panel-title">{t('playground.suggestions.title')}</h2>
      </div>
      <div className="pg-suggest-cols">
        <form className="pg-suggest-form" onSubmit={submit}>
          <label className="entry-field" htmlFor="pg-suggest-input">
            <span>{t('playground.suggestions.label')}</span>
            <textarea
              id="pg-suggest-input" className="entry-textarea pg-suggest-textarea" rows={4} maxLength={280}
              value={message}
              onChange={(e) => setMessage(e.target.value)} disabled={sending || !ready}
            />
          </label>
          <div className="pg-suggest-form-foot">
            <span className="pg-suggest-count" aria-hidden="true">{message.length}/280</span>
            <button type="submit" className="btn btn-accent btn-sm" disabled={!canSend}>
              {sending ? <Loader2 size={13} className="spin" /> : <Send size={13} />}
              {sending ? t('playground.suggestions.sending') : t('playground.suggestions.send')}
            </button>
          </div>
          {!linked && (
            <div className="catalog-note info" role="note"><AlertCircle size={14} /><span>{t('playground.suggestions.unlinked')}</span></div>
          )}
          {linked && !cloudOk && (
            <div className="catalog-note info" role="status">
              <AlertCircle size={14} /><span>{t('playground.suggestions.cloudDown')}</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={onRetry}>{t('common.retry')}</button>
            </div>
          )}
        </form>
        <div className="pg-suggest-feed">
          <div className="pg-suggest-feed-head">
            <span className="kicker">{t('playground.suggestions.listTitle')}</span>
            {cloudOk && <span className="tag">{tp('playground.suggestions.count', suggestions.length, { n: fmtInt(suggestions.length) })}</span>}
          </div>
          {cloudOk && suggestions.length === 0 && (
            <div className="pg-suggest-empty">
              <MessageCirclePlus size={20} aria-hidden="true" />
              <b>{t('playground.suggestions.emptyTitle')}</b>
              <span>{t('playground.suggestions.emptyText')}</span>
            </div>
          )}
          {suggestions.length > 0 && (
            <ul className="pg-suggest-list">
              {suggestions.map((s) => (
                <li key={s.id} className={`pg-suggest-item ${s.mine ? 'is-mine' : ''}`}>
                  <Avatar name={s.authorName} url={s.authorAvatar} size={32} />
                  <div className="pg-suggest-body">
                    <div className="pg-suggest-head">
                      <b>{s.authorName}</b>
                      {s.mine && <span className="tag gold pg-suggest-you">{t('playground.suggestions.you')}</span>}
                      <span className="pg-suggest-when">{timeAgo(s.createdAt, t)}</span>
                    </div>
                    <p className="pg-suggest-text">{s.message}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Playground page                                                     */
/* ------------------------------------------------------------------ */

export default function PlaygroundPage() {
  const { t, tp, lang } = useI18n();
  const { toast } = useApp();
  const [params, setParams] = useSearchParams();
  const rawReto = params.get('reto');
  const reto: RetoKey | null = rawReto === 'goty' || rawReto === 'gotys' || rawReto === 'favoritos' || rawReto === 'versus' || rawReto === 'tierlists' || rawReto === 'ost' ? rawReto : null;
  const [data, setData] = useState<any>(() => peekCache('/api/playground'));
  const [err, setErr] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [repertoireGames, setRepertoireGames] = useState<PlaygroundGame[]>([]);

  useEffect(() => {
    let alive = true;
    const ctrl = new AbortController();
    api<any>('/api/lists/picker?q=', { signal: ctrl.signal }).then((res) => {
      if (!alive) return;
      const list = (Array.isArray(res?.games) ? res.games : [])
        .map((g: any) => toPlaygroundGame(g))
        .filter(Boolean) as PlaygroundGame[];
      setRepertoireGames(list);
    }).catch(() => { /* cards fall back to emblems if the repertoire is unavailable */ });
    return () => { alive = false; try { ctrl.abort(); } catch { /* noop */ } };
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [reto]);

  useEffect(() => {
    let alive = true;
    const ctrl = new AbortController();
    api<any>('/api/playground', { signal: ctrl.signal, fresh: true }).then((res) => {
      if (!alive) return;
      setData(res);
      setErr(null);
    }).catch((e: any) => {
      if (!alive || e?.aborted) return;
      setErr(friendlyError(e, t, 'playground.errorLoad'));
    });
    return () => { alive = false; try { ctrl.abort(); } catch { /* noop */ } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadTick]);

  // Keep Playground shared across devices: refresh when the window/tab becomes visible again and
  // every 60 s while visible. On desktop /api/playground also pushes pending local changes and pulls
  // cloud tombstones; on web it reads the shared cloud state directly.
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') setReloadTick((n) => n + 1); };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    const id = window.setInterval(refresh, 60000);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
      window.clearInterval(id);
    };
  }, []);

  function selectReto(key: RetoKey | null) {
    const p = new URLSearchParams(params);
    if (key) p.set('reto', key); else p.delete('reto');
    setParams(p, { replace: false });
  }

  function handleBallotChange(year: number, ballot: GotyBallot | null) {
    setData((prev: any) => {
      const rest = (prev?.goty || []).filter((b: GotyBallot) => Number(b.year) !== Number(year));
      const next = ballot ? [ballot, ...rest].sort((a: GotyBallot, b: GotyBallot) => b.year - a.year) : rest;
      return { ...(prev || {}), goty: next };
    });
  }

  function handleGotysChange(year: number, ballot: GotyBallot | null) {
    setData((prev: any) => {
      const rest = (prev?.gotys || []).filter((b: GotyBallot) => Number(b.year) !== Number(year));
      const next = ballot ? [ballot, ...rest].sort((a: GotyBallot, b: GotyBallot) => b.year - a.year) : rest;
      return { ...(prev || {}), gotys: next };
    });
  }

  function handleFavoriteChange(year: number, favorite: YearFavorite | null) {
    setData((prev: any) => {
      const rest = (prev?.favorites || []).filter((f: YearFavorite) => Number(f.year) !== Number(year));
      const next = favorite ? [favorite, ...rest].sort((a: YearFavorite, b: YearFavorite) => b.year - a.year) : rest;
      return { ...(prev || {}), favorites: next };
    });
  }

  function handleVersusSaved(v: VersusTournament) {
    setData((prev: any) => {
      const rest = (prev?.versus || []).filter((x: VersusTournament) => x.id !== v.id);
      const next = [v, ...rest].sort((a: VersusTournament, b: VersusTournament) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0)).slice(0, 12);
      return { ...(prev || {}), versus: next };
    });
  }

  function handleSuggestion(s: PlaygroundSuggestion) {
    setData((prev: any) => {
      const rest = (prev?.suggestions || []).filter((x: PlaygroundSuggestion) => x.id !== s.id);
      return { ...(prev || {}), suggestions: [s, ...rest].slice(0, 50) };
    });
  }

  function handleTierListSaved(saved: TierList) {
    setData((prev: any) => {
      const rest = (prev?.tierlists || []).filter((x: TierList) => x.id !== saved.id);
      const next = [saved, ...rest].sort((a: TierList, b: TierList) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0)).slice(0, 40);
      return { ...(prev || {}), tierlists: next };
    });
  }

  function handleTierListDeleted(id: string) {
    setData((prev: any) => ({
      ...(prev || {}),
      tierlists: (prev?.tierlists || []).filter((x: TierList) => x.id !== id),
    }));
  }

  function handleOstSaved(saved: OstTournament) {
    setData((prev: any) => {
      const rest = (prev?.ost || []).filter((x: OstTournament) => x.id !== saved.id);
      const next = [saved, ...rest].sort((a: OstTournament, b: OstTournament) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0)).slice(0, 12);
      return { ...(prev || {}), ost: next };
    });
  }

  function handleOstDeleted(id: string) {
    setData((prev: any) => ({
      ...(prev || {}),
      ost: (prev?.ost || []).filter((x: OstTournament) => x.id !== id),
    }));
  }

  // Cover collages for reto cards without saved picks, built from the user's repertoire (hooks must stay above early returns).
  const collage = useMemo(() => {
    const withArt = repertoireGames.filter((g) => !!g.coverImage || !!g.steamAppid);
    const shuffled = seededShuffle(withArt.length ? withArt : repertoireGames, 20261227);
    // Keep genuinely illustrated covers first; missing art becomes initials plates at the end.
    const ordered = [...shuffled.filter((g) => !!g.coverImage), ...shuffled.filter((g) => !g.coverImage)];
    return { goty: ordered.slice(0, 5), fav: ordered.slice(5, 9), versus: ordered.slice(9, 11), tier: ordered.slice(11, 15), ost: ordered.slice(15, 19) };
  }, [repertoireGames]);

  if (err && !data) {
    return (
      <div className="panel">
        <Empty
          title={t('common.error')} text={err}
          action={<button type="button" className="btn btn-primary btn-sm" onClick={() => setReloadTick((n) => n + 1)}>{t('common.retry')}</button>}
        />
      </div>
    );
  }
  if (!data) return <div className="page-loader"><Loader text={t('common.loading')} /></div>;

  const ballots: GotyBallot[] = Array.isArray(data.goty) ? data.goty : [];
  const gotysBallots: GotyBallot[] = Array.isArray(data.gotys) ? data.gotys : [];
  const favorites: YearFavorite[] = Array.isArray(data.favorites) ? data.favorites : [];
  const versus: VersusTournament[] = Array.isArray(data.versus) ? data.versus : [];
  const tierlists: TierList[] = Array.isArray(data.tierlists) ? data.tierlists : [];
  const ostList: OstTournament[] = Array.isArray(data.ost) ? data.ost : [];
  const suggestions: PlaygroundSuggestion[] = Array.isArray(data.suggestions) ? data.suggestions : [];
  const linked = data.linked !== false;
  const cloudOk = data.cloudOk !== false;

  // Card previews come from the user's own saved picks; when a reto has no picks yet, each card
  // shows a cover collage built from the user's repertoire instead of a generic emblem icon.
  const gotyPreview = ballots
    .map((b) => b.categories?.goty || null)
    .filter(Boolean) as PlaygroundGame[];
  const gotysPreview = gotysBallots
    .map((b) => b.categories?.goty || null)
    .filter(Boolean) as PlaygroundGame[];
  const favPreview = [...favorites].sort((a, b) => b.year - a.year).slice(0, 3);
  const latestVersus = versus[0] || null;
  const versusChampionGame = latestVersus ? latestVersus.games.find((g) => g.key === latestVersus.champion) || null : null;
  const versusLeft = (latestVersus ? (versusChampionGame || latestVersus.games[0] || null) : null) || collage.versus[0] || null;
  const versusRight = (latestVersus ? (latestVersus.games.find((g) => g.key !== versusLeft?.key) || null) : null) || collage.versus[1] || null;
  const latestTierList = tierlists[0] || null;
  const tierPreview = latestTierList
    ? latestTierList.tiers.slice(0, 3).map((tier) => ({
      tier,
      games: latestTierList.games.filter((g) => latestTierList.placements[g.key] === tier.id).slice(0, 3),
    }))
    : [];
  const latestOst = ostList[0] || null;
  const latestOstBracket = latestOst ? computeOstBracket(latestOst) : null;
  const ostChampSong = latestOstBracket?.champion || null;
  const ostFinalMatch = latestOstBracket ? (latestOstBracket.rounds[latestOstBracket.rounds.length - 1]?.[0] || null) : null;
  const ostRunnerUp = ostFinalMatch && ostChampSong ? (ostFinalMatch.left?.v === ostChampSong.v ? ostFinalMatch.right : ostFinalMatch.left) : null;
  const ostFirstSong = latestOstBracket?.rounds[0]?.find((m) => !!m.left)?.left || null;
  const ostFirstGame = latestOst
    ? (latestOst.games.find((g) => g.key === ostChampSong?.gameKey) || latestOst.games.find((g) => g.key === ostFirstSong?.gameKey) || latestOst.games[0] || null)
    : null;
  const ostSecondGame = latestOst
    ? (latestOst.games.find((g) => g.key === ostRunnerUp?.gameKey && g.key !== ostFirstGame?.key) || latestOst.games.find((g) => !ostFirstGame || g.key !== ostFirstGame.key) || null)
    : null;
  const ostLeft = ostFirstGame || collage.ost[0] || null;
  const ostRight = ostSecondGame || collage.ost[1] || null;
  const currentYear = maxAllowedYear();

  return (
    <>
      {err && <RetryBanner onRetry={() => setReloadTick((n) => n + 1)} />}
      <header className="masthead">
        <div>
          <h1 className="mast-title">{t('playground.title')}</h1>
        </div>
      </header>

      {reto === 'goty' ? (
        <GotyView ballots={ballots} onBallotChange={handleBallotChange} onBack={() => selectReto(null)} lang={lang} />
      ) : reto === 'gotys' ? (
        <GotyView ballots={gotysBallots} onBallotChange={handleGotysChange} onBack={() => selectReto(null)} lang={lang} variant="year" />
      ) : reto === 'favoritos' ? (
        <FavoritesView favorites={favorites} onFavoriteChange={handleFavoriteChange} onBack={() => selectReto(null)} lang={lang} />
      ) : reto === 'versus' ? (
        <VersusView versus={versus} onVersusSaved={handleVersusSaved} onBack={() => selectReto(null)} toast={toast} />
      ) : reto === 'tierlists' ? (
        <TierListsView
          tierlists={tierlists} onTierListSaved={handleTierListSaved} onTierListDeleted={handleTierListDeleted}
          onBack={() => selectReto(null)} lang={lang} toast={toast}
        />
      ) : reto === 'ost' ? (
        <OstView ost={ostList} onOstSaved={handleOstSaved} onOstDeleted={handleOstDeleted} onBack={() => selectReto(null)} lang={lang} toast={toast} />
      ) : (
        <>
          <div className="lists-grid pg-grid">
            <article className="list-card pg-card pg-card-goty">
              <button type="button" className="list-card-open pg-card-open" onClick={() => selectReto('goty')}>
                <div className="pg-card-art">
                  {gotyPreview.length > 0 ? (
                    <div className="pg-card-stack">
                      {gotyPreview.slice(0, 3).map((g, i) => (
                        <Cover key={g.key} appid={g.steamAppid || 0} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className={`pg-card-stack-cover pg-stack-${i}`} />
                      ))}
                      <span className="pg-card-stack-crown" aria-hidden="true"><Crown size={15} /></span>
                    </div>
                  ) : collage.goty.length > 0 ? (
                    <div className="pg-collage pg-collage-goty" aria-hidden="true">
                      {collage.goty.map((g, i) => (
                        <span key={g.key} className={`pg-collage-slot pg-goty-slot-${i}`}>
                          <Cover appid={g.steamAppid || 0} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="pg-collage-cover" />
                          {i === 2 && <span className="pg-collage-crown"><Crown size={14} /></span>}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div className="pg-card-emblem pg-emblem-goty">
                      <span className="pg-card-emblem-ring" aria-hidden="true"><Trophy size={30} strokeWidth={1.4} /></span>
                      <span className="pg-emblem-word">GOTY</span>
                    </div>
                  )}
                </div>
                <div className="list-card-body pg-card-body">
                  <h2 className="list-card-title">{t('playground.goty.title')}</h2>
                </div>
              </button>
            </article>

            <article className="list-card pg-card pg-card-goty pg-card-gotys">
              <button type="button" className="list-card-open pg-card-open" onClick={() => selectReto('gotys')}>
                <div className="pg-card-art">
                  {gotysPreview.length > 0 ? (
                    <div className="pg-card-stack">
                      {gotysPreview.slice(0, 3).map((g, i) => (
                        <Cover key={g.key} appid={g.steamAppid || 0} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className={`pg-card-stack-cover pg-stack-${i}`} />
                      ))}
                      <span className="pg-card-stack-crown" aria-hidden="true"><Crown size={15} /></span>
                    </div>
                  ) : (
                    <div className="pg-card-emblem pg-emblem-goty">
                      <span className="pg-card-emblem-ring" aria-hidden="true"><CalendarHeart size={30} strokeWidth={1.4} /></span>
                      <span className="pg-emblem-word">GOTYs</span>
                    </div>
                  )}
                </div>
                <div className="list-card-body pg-card-body">
                  <h2 className="list-card-title">{t('playground.gotys.title')}</h2>
                </div>
              </button>
            </article>

            <article className="list-card pg-card pg-card-fav">
              <button type="button" className="list-card-open pg-card-open" onClick={() => selectReto('favoritos')}>
                <div className="pg-card-art">
                  <span className="pg-card-ghost-year" aria-hidden="true">{favPreview[0]?.year || currentYear}</span>
                  {favPreview.length > 0 ? (
                    <div className="pg-card-stack">
                      {favPreview.map((f, i) => (
                        <Cover key={f.year} appid={f.game.steamAppid || 0} name={f.game.name} iconUrl={f.game.iconUrl} coverUrl={f.game.coverImage} headerImage={f.game.headerImage} className={`pg-card-stack-cover pg-stack-${i}`} />
                      ))}
                    </div>
                  ) : collage.fav.length > 0 ? (
                    <div className="pg-collage pg-collage-fav" aria-hidden="true">
                      {collage.fav.map((g, i) => (
                        <span key={g.key} className={`pg-collage-slot pg-fav-slot-${i}`}>
                          <Cover appid={g.steamAppid || 0} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="pg-collage-cover" />
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div className="pg-card-emblem pg-emblem-fav">
                      <span className="pg-card-emblem-ring" aria-hidden="true"><CalendarHeart size={30} strokeWidth={1.4} /></span>
                      <span className="pg-emblem-word">{t('playground.fav.unit')}</span>
                    </div>
                  )}
                </div>
                <div className="list-card-body pg-card-body">
                  <h2 className="list-card-title">{t('playground.fav.title')}</h2>
                </div>
              </button>
            </article>

            <article className="list-card pg-card pg-card-versus">
              <button type="button" className="list-card-open pg-card-open" onClick={() => selectReto('versus')}>
                <div className="pg-card-art pg-card-art-versus">
                  {versusLeft && versusRight ? (
                    <div className="pg-vs-mini">
                      <Cover appid={versusLeft.steamAppid || 0} name={versusLeft.name} iconUrl={versusLeft.iconUrl} coverUrl={versusLeft.coverImage} headerImage={versusLeft.headerImage} className="pg-vs-mini-cover is-left" />
                      <span className="pg-vs-mini-badge">VS</span>
                      <Cover appid={versusRight.steamAppid || 0} name={versusRight.name} iconUrl={versusRight.iconUrl} coverUrl={versusRight.coverImage} headerImage={versusRight.headerImage} className="pg-vs-mini-cover is-right" />
                    </div>
                  ) : (
                    <div className="pg-card-emblem pg-emblem-vs">
                      <span className="pg-card-emblem-ring" aria-hidden="true"><Swords size={30} strokeWidth={1.4} /></span>
                      <span className="pg-emblem-word">16 · 32</span>
                    </div>
                  )}
                </div>
                <div className="list-card-body pg-card-body">
                  <h2 className="list-card-title">{t('playground.versus.title')}</h2>
                </div>
              </button>
            </article>

            <article className="list-card pg-card pg-card-tiers">
              <button type="button" className="list-card-open pg-card-open" onClick={() => selectReto('tierlists')}>
                <div className="pg-card-art pg-card-art-tiers">
                  {tierPreview.length > 0 ? (
                    <div className="pg-tier-card-mini" aria-hidden="true">
                      {tierPreview.map(({ tier, games }) => (
                        <div className="pg-tier-card-mini-row" key={tier.id}>
                          <span className="pg-tier-card-mini-label" style={{ background: tier.color, color: tierInk(tier.color), fontSize: `${tierCompactFont(tier.name, 13)}px` }}>{tier.name}</span>
                          <span className="pg-tier-card-mini-games">
                            {games.length > 0
                              ? games.map((g) => (
                                <Cover key={g.key} appid={g.steamAppid || 0} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="pg-tier-card-mini-cover" />
                              ))
                              : <span className="pg-tier-card-mini-empty" />}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : collage.tier.length > 0 ? (
                    <div className="pg-collage pg-collage-fav" aria-hidden="true">
                      {collage.tier.map((g, i) => (
                        <span key={g.key} className={`pg-collage-slot pg-fav-slot-${i}`}>
                          <Cover appid={g.steamAppid || 0} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="pg-collage-cover" />
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div className="pg-card-emblem pg-emblem-tiers">
                      <span className="pg-card-emblem-ring" aria-hidden="true"><ListOrdered size={30} strokeWidth={1.4} /></span>
                      <span className="pg-emblem-word">S · A · B · C</span>
                    </div>
                  )}
                </div>
                <div className="list-card-body pg-card-body">
                  <h2 className="list-card-title">{t('playground.tierlists.title')}</h2>
                </div>
              </button>
            </article>

            <article className="list-card pg-card pg-card-ost">
              <button type="button" className="list-card-open pg-card-open" onClick={() => selectReto('ost')}>
                <div className="pg-card-art pg-card-art-ost">
                  {ostLeft && ostRight ? (
                    <div className="pg-vs-mini pg-ost-mini" aria-hidden="true">
                      <Cover appid={ostLeft.steamAppid || 0} name={ostLeft.name} iconUrl={ostLeft.iconUrl} coverUrl={ostLeft.coverImage} headerImage={ostLeft.headerImage} className="pg-vs-mini-cover is-left" />
                      <span className="pg-vs-mini-badge pg-ost-mini-badge"><Disc3 size={19} /></span>
                      <Cover appid={ostRight.steamAppid || 0} name={ostRight.name} iconUrl={ostRight.iconUrl} coverUrl={ostRight.coverImage} headerImage={ostRight.headerImage} className="pg-vs-mini-cover is-right" />
                    </div>
                  ) : (
                    <div className="pg-card-emblem pg-emblem-ost">
                      <span className="pg-card-emblem-ring" aria-hidden="true"><Disc3 size={30} strokeWidth={1.4} /></span>
                      <span className="pg-emblem-word">♪ OST</span>
                    </div>
                  )}
                </div>
                <div className="list-card-body pg-card-body">
                  <h2 className="list-card-title">{t('playground.ost.title')}</h2>
                </div>
              </button>
            </article>
          </div>

          <SuggestionsPanel
            suggestions={suggestions}
            linked={linked}
            cloudOk={cloudOk}
            onSuggestion={handleSuggestion}
            onRetry={() => setReloadTick((n) => n + 1)}
          />
        </>
      )}
    </>
  );
}
