import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle, ArrowLeft, BookOpen, CalendarHeart, Check, ChevronLeft, ChevronRight, Crown, Gamepad2, Image as ImageIcon,
  LayoutGrid, Lightbulb, Loader2, Maximize2, MessageCirclePlus, Music2, Palette, Plus, Send, Shuffle, Swords, Trash2, Trophy, Users, X,
} from 'lucide-react';
import { api, peekCache } from '../api';
import { errorText, friendlyError } from '../errors';
import RetryBanner from '../components/RetryBanner';
import { useApp } from '../store';
import { useI18n } from '../i18n';
import { fmtInt, timeAgo } from '../format';
import { Avatar, Cover, Empty, Loader } from '../components/Bits';
import ConfirmDialog from '../components/ConfirmDialog';
import Modal from '../components/Modal';
import PlaygroundPicker, { toPlaygroundGame } from '../components/PlaygroundPicker';
import type { PlaygroundGame } from '../components/PlaygroundPicker';

/* ------------------------------------------------------------------ */
/* Types and helpers                                                   */
/* ------------------------------------------------------------------ */

type RetoKey = 'goty' | 'favoritos' | 'versus';
type GotyCategory = 'goty' | 'gameplay' | 'narrative' | 'art' | 'soundtrack' | 'multiplayer';

type GotyBallot = { year: number; categories: Partial<Record<GotyCategory, PlaygroundGame | null>>; updatedAt: number };
type YearFavorite = { year: number; game: PlaygroundGame; updatedAt: number };
type VersusTournament = {
  id: string; size: 16 | 32; games: PlaygroundGame[]; picks: Record<string, string>;
  champion: string | null; completed: boolean; createdAt: number; updatedAt: number;
};
type PlaygroundSuggestion = {
  id: number; message: string; authorName: string; authorAvatar: string | null; createdAt: number; mine: boolean;
};

type BracketMatch = {
  id: string; round: number; index: number;
  left: PlaygroundGame | null; right: PlaygroundGame | null; winner: PlaygroundGame | null;
};
type Bracket = { rounds: BracketMatch[][]; champion: PlaygroundGame | null; totalMatches: number; pickedCount: number; currentRound: number };
type PlaygroundShot = { thumb: string; full: string };

const GOTY_CATEGORIES: GotyCategory[] = ['goty', 'gameplay', 'narrative', 'art', 'soundtrack', 'multiplayer'];
const GOTY_CAT_ICONS = { goty: Crown, gameplay: Gamepad2, narrative: BookOpen, art: Palette, soundtrack: Music2, multiplayer: Users } as const;
const MIN_YEAR = 1970;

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
  return size === 32 ? 5 : 4;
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

function GotyView({ ballots, onBallotChange, onBack, lang }: {
  ballots: GotyBallot[];
  onBallotChange: (year: number, ballot: GotyBallot | null) => void;
  onBack: () => void;
  lang: string;
}) {
  const { t, tp } = useI18n();
  const { toast } = useApp();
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
      const res = await api<any>('/api/playground/goty', { method: 'POST', body: { year: targetYear, categories: nextCategories } });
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
          <h2 className="pg-sub-title">{t('playground.goty.title')}</h2>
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
            <p className="panel-sub">{t('playground.fav.pickLead')}</p>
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
  const { t } = useI18n();
  const [repTotal, setRepTotal] = useState<number | null>(null);
  const [size, setSize] = useState<16 | 32>(16);
  const [drawing, setDrawing] = useState<16 | 32 | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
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

  async function startVersus(pickSize: 16 | 32) {
    if (drawing != null) return;
    setDrawing(pickSize);
    setNotice(null);
    try {
      const draw = await api<any>(`/api/playground/versus/random?size=${pickSize}`, { fresh: true });
      const total = Number(draw?.total);
      if (Number.isFinite(total)) setRepTotal(total);
      const games = (Array.isArray(draw?.games) ? draw.games : []).map((g: any) => toPlaygroundGame(g)).filter(Boolean) as PlaygroundGame[];
      if (games.length !== pickSize) {
        setNotice(t('playground.versus.notEnough', { n: String(pickSize) }));
        return;
      }
      const payload = { id: randomTournamentId(), size: pickSize, games, picks: {}, champion: null };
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
        method: 'POST', body: { id: active.id, size: active.size, games: active.games, picks, champion },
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
                <button
                  type="button" className="btn btn-accent btn-sm" onClick={() => { void startVersus(active.size); }}
                  disabled={drawing != null || (repTotal != null && repTotal < active.size)}
                >
                  <Shuffle size={13} aria-hidden="true" /> {t('playground.versus.new')}
                </button>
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
                <span className="pg-duel-vs-line" />
                <span className="pg-duel-vs-txt">VS</span>
                <span className="pg-duel-vs-line" />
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
        <div className="pg-vs-sizes" role="radiogroup" aria-label={t('playground.versus.setupTitle')}>
          {([16, 32] as const).map((n) => {
            const enough = repTotal == null || repTotal >= n;
            const on = size === n;
            return (
              <button
                key={n} type="button" role="radio" aria-checked={on}
                className={`pg-vs-size ${on ? 'on' : ''}`} onClick={() => { setSize(n); setNotice(null); }} disabled={!enough}
              >
                <span className="pg-vs-size-num">{n}</span>
                <span className="pg-vs-size-info">
                  <b>{t(n === 16 ? 'playground.versus.option16' : 'playground.versus.option32')}</b>
                  <small>{t(n === 16 ? 'playground.versus.option16Sub' : 'playground.versus.option32Sub')}</small>
                  {!enough && <em>{t('playground.versus.notEnough', { n: String(n) })}</em>}
                </span>
                <span className="pg-vs-size-radio" aria-hidden="true">{on && <Check size={12} />}</span>
              </button>
            );
          })}
        </div>
        {(notice || (repTotal != null && repTotal < 16)) && (
          <div className="alert err" role="alert"><AlertCircle size={14} /><span>{notice || t('playground.versus.notEnough', { n: '16' })}</span></div>
        )}
        <div className="pg-vs-setup-actions">
          <button
            type="button" className="btn btn-accent pg-vs-draw" onClick={() => { void startVersus(size); }}
            disabled={drawing != null || (repTotal != null && repTotal < size)}
          >
            {drawing != null ? <Loader2 size={14} className="spin" /> : <Shuffle size={14} />}
            {drawing != null ? t('playground.versus.drawing') : t('playground.versus.draw')}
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
                      {t('playground.versus.gamesCount', { n: String(v.size) })} · {b.champion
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
  const reto: RetoKey | null = rawReto === 'goty' || rawReto === 'favoritos' || rawReto === 'versus' ? rawReto : null;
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
    api<any>('/api/playground', { signal: ctrl.signal }).then((res) => {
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

  // Cover collages for reto cards without saved picks, built from the user's repertoire (hooks must stay above early returns).
  const collage = useMemo(() => {
    const withArt = repertoireGames.filter((g) => !!g.coverImage || !!g.steamAppid);
    const shuffled = seededShuffle(withArt.length ? withArt : repertoireGames, 20261227);
    // Keep genuinely illustrated covers first; missing art becomes initials plates at the end.
    const ordered = [...shuffled.filter((g) => !!g.coverImage), ...shuffled.filter((g) => !g.coverImage)];
    return { goty: ordered.slice(0, 5), fav: ordered.slice(5, 9), versus: ordered.slice(9, 11) };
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
  const favorites: YearFavorite[] = Array.isArray(data.favorites) ? data.favorites : [];
  const versus: VersusTournament[] = Array.isArray(data.versus) ? data.versus : [];
  const suggestions: PlaygroundSuggestion[] = Array.isArray(data.suggestions) ? data.suggestions : [];
  const linked = data.linked !== false;
  const cloudOk = data.cloudOk !== false;

  // Card previews come from the user's own saved picks; when a reto has no picks yet, each card
  // shows a cover collage built from the user's repertoire instead of a generic emblem icon.
  const gotyPreview = ballots
    .map((b) => b.categories?.goty || null)
    .filter(Boolean) as PlaygroundGame[];
  const favPreview = [...favorites].sort((a, b) => b.year - a.year).slice(0, 3);
  const latestVersus = versus[0] || null;
  const versusChampionGame = latestVersus ? latestVersus.games.find((g) => g.key === latestVersus.champion) || null : null;
  const versusLeft = (latestVersus ? (versusChampionGame || latestVersus.games[0] || null) : null) || collage.versus[0] || null;
  const versusRight = (latestVersus ? (latestVersus.games.find((g) => g.key !== versusLeft?.key) || null) : null) || collage.versus[1] || null;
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
      ) : reto === 'favoritos' ? (
        <FavoritesView favorites={favorites} onFavoriteChange={handleFavoriteChange} onBack={() => selectReto(null)} lang={lang} />
      ) : reto === 'versus' ? (
        <VersusView versus={versus} onVersusSaved={handleVersusSaved} onBack={() => selectReto(null)} toast={toast} />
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
