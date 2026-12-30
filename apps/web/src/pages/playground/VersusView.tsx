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
import { copyToClipboard, GOTY_CATEGORIES, GOTY_CAT_ICONS, VERSUS_FILTERS, VERSUS_FILTER_ICONS, VERSUS_SIZES, isAutoVersusFilter, OST_FILTERS, OST_FILTER_ICONS, OST_SAGAS, ostSagaById, ostModeLabel, useSagaCoverPicks, SagaVault, MIN_YEAR, OST_MAX_SAVED, TIER_MAX, TIER_MIN, TIER_MAX_GAMES, TIER_MAX_CUSTOM, TIERLIST_MAX_SAVED, TIER_PALETTE, normalizeTierOrder, tierGamesInOrder, isCustomTierItem, newCustomTierId, compressTierPhoto, defaultTiers, randomTierListId, tierInk, tierCompactFont, nextTierId, firstPlayableMatch, maxAllowedYear, clampYear, gameHref, gameSourceLabel, versusFilterLabel, useVersusSagas, randomTournamentId, seededShuffle, versusRoundsCount, matchId, matchesInRound, roundLabel, computeBracket, applyPick, randomOstId, formatOstDuration, ostEmbedUrl, computeOstBracket, firstOstPlayableMatch, applyOstPick, YearStepper } from './common';
import type { RetoKey, GotyCategory, VersusFilter, VersusAutoFilter, VersusSize, GotyBallot, YearFavorite, VersusTournament, TierListTier, TierList, TierDraft, TierPhase, OstFilter, OstSaga, OstSong, OstTournament, OstBracketMatch, OstBracket, BracketMatch, Bracket, PlaygroundShot, VersusSaga } from './common';

/* ------------------------------------------------------------------ */
/* Reto 3: Versus knockout                                            */
/* ------------------------------------------------------------------ */

export default function VersusView({ versus, onVersusSaved, onBack, toast }: {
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


