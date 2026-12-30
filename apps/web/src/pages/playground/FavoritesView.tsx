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

export default function FavoritesView({ favorites, onFavoriteChange, onBack, lang }: {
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
