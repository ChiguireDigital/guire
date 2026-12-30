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
/* Reto 1: Personal GOTYS                                                */
/* ------------------------------------------------------------------ */

export default function GotyView({ ballots, onBallotChange, onBack, lang, variant = 'personal' }: {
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
