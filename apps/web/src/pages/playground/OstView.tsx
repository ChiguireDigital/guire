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

export default function OstView({ ost, onOstSaved, onOstDeleted, onBack, lang, toast }: {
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
