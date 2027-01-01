import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { AlertCircle, ArrowLeft, ArrowRight, Flag, Loader2, Send } from 'lucide-react';
import { api } from '../api';
import { useI18n } from '../i18n';
import { useApp } from '../store';
import { fmtPlaytime, fmtRating } from '../format';
import { Cover, Empty } from './Bits';

const PLATFORM_SUGGESTIONS = [
  'PC', 'Steam Deck', 'Windows', 'macOS', 'Linux', 'PlayStation 5', 'PlayStation 4', 'PlayStation 3',
  'Xbox Series X|S', 'Xbox One', 'Xbox 360', 'Nintendo Switch', 'Nintendo Switch 2', 'Nintendo 3DS',
  'Mobile', 'Retro', 'Other',
];

function reviewErrorText(e: any, t: (key: string, vars?: Record<string, string | number>) => string, isExternal: boolean): string {
  const code = String(e?.code || '');
  const raw = String(e?.message || '');
  const both = `${code} ${raw}`;
  if (code === 'cloud_unlinked' || /cloud account not linked/i.test(both)) return t('reviews.errCloud');
  if (/rating must be between/i.test(both)) return t('reviews.errRating');
  if (code === 'not_found' || /game not found|no longer in your collection/i.test(both)) {
    return t(isExternal ? 'reviews.errNotFoundCollection' : 'reviews.errNotFound');
  }
  return t('rush.errorSave');
}

/**
 * Rush de notas: fast queue of games in Mis juegos without a public review yet.
 * Saving publishes the public review (required rating + optional text) and stores the completion
 * fields in Mis juegos. Steam library games only edit completion date/day (hours come from Steam);
 * external entries also prefill and edit platform + hours from their collection entry.
 */
export default function NotesRush({ initialQueue, onEntries, onReviewSaved, onLeave }: {
  initialQueue: any[];
  onEntries: (entries: any[]) => void;
  onReviewSaved: (reviewKey: string, review: { rating: number; text: string }) => void;
  onLeave: () => void;
}) {
  const { t, tp } = useI18n();
  const { toast } = useApp();
  const fid = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [queue] = useState<any[]>(() => initialQueue.slice());
  const [idx, setIdx] = useState(0);
  const [rating, setRating] = useState('8.5');
  const [reviewText, setReviewText] = useState('');
  const [platform, setPlatform] = useState('');
  const [hours, setHours] = useState('');
  const [hoursMode, setHoursMode] = useState<'steam' | 'custom'>('steam');
  const [completedMonth, setCompletedMonth] = useState('');
  const [completedDay, setCompletedDay] = useState('');
  const [savedReviews, setSavedReviews] = useState<Record<string, { rating: number; text: string }>>({});
  const savedCount = Object.keys(savedReviews).length;
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const current = idx < queue.length ? queue[idx] : null;

  useEffect(() => {
    const e = current?.entry || null;
    const prior = current ? savedReviews[String(current.reviewKey)] : null;
    setRating(prior ? String(prior.rating) : '8.5');
    setReviewText(prior?.text || '');
    setPlatform(e?.platform || '');
    const externalGame = !!current?.isExternal;
    const custom = !externalGame && (current?.customHours != null || (e && (e.hours != null || e.hoursOffset != null)));
    setHoursMode(custom ? 'custom' : 'steam');
    setHours(externalGame
      ? (e?.hours != null ? String(e.hours) : '')
      : (current?.playtimeHours != null ? String(current.playtimeHours) : (current?.customHours != null ? String(current.customHours) : '')));
    const cd = e?.completedDate ? String(e.completedDate) : '';
    setCompletedMonth(cd ? cd.slice(0, 7) : '');
    const dayNum = cd.length >= 10 ? Number(cd.slice(8, 10)) : NaN;
    setCompletedDay(cd && !e?.completedMonthOnly && Number.isFinite(dayNum) && dayNum > 0 ? String(dayNum) : '');
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);

  useEffect(() => {
    function onKey(ev: KeyboardEvent) {
      if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter' && current && !saving) {
        ev.preventDefault();
        formRef.current?.requestSubmit();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [current, saving]);

  function advance() {
    setIdx((i) => i + 1);
    setError(null);
  }

  function goPrev() {
    if (saving || idx <= 0) return;
    setIdx((i) => Math.max(0, i - 1));
    setError(null);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!current || saving) return;
    setError(null);
    const r = Number(rating);
    if (!Number.isFinite(r) || r < 1 || r > 10) {
      setError(t('reviews.errRating'));
      return;
    }
    const isExternal = !!current.isExternal;
    const h = hours.trim().replace(',', '.');
    const customSteamHours = !isExternal && hoursMode === 'custom';
    if (isExternal || customSteamHours) {
      if (customSteamHours && h === '') {
        setError(t('collection.errorHours'));
        return;
      }
      if (h !== '') {
        const n = Number(h);
        if (!Number.isFinite(n) || n < 0) {
          setError(t('collection.errorHours'));
          return;
        }
      }
    }
    let completedDate: string | null = null;
    let completedMonthOnly = false;
    if (completedMonth) {
      if (!/^\d{4}-\d{2}$/.test(completedMonth)) {
        setError(t('collection.errorCompleted'));
        return;
      }
      const y = Number(completedMonth.slice(0, 4));
      const mo = Number(completedMonth.slice(5, 7));
      const maxDay = new Date(Date.UTC(y, mo, 0)).getUTCDate();
      const dayRaw = completedDay.trim();
      if (dayRaw === '') {
        // Month-only: sent as "YYYY-MM"; the server keeps completedMonthOnly = true.
        completedDate = completedMonth;
        completedMonthOnly = true;
      } else {
        const dayNum = Number(dayRaw);
        if (!Number.isInteger(dayNum) || dayNum < 1 || dayNum > maxDay) {
          setError(t('collection.errorCompleted'));
          return;
        }
        completedDate = `${completedMonth}-${String(dayNum).padStart(2, '0')}`;
      }
    } else if (completedDay.trim() !== '') {
      setError(t('collection.errorCompleted'));
      return;
    }
    const rounded = Math.round(r * 10) / 10;
    const text = reviewText.trim().slice(0, 4000);
    setSaving(true);
    try {
      const entry = current.entry || null;
      // Steam library games only need a collection row when one already exists, the user set custom
      // hours or a completion date; otherwise rating + review alone must not create an empty note.
      const writeCollection = isExternal || !!entry || customSteamHours || !!completedMonth || completedDay.trim() !== '';
      if (writeCollection) {
        const body: any = {
          completedDate,
          completedMonthOnly,
          external: isExternal,
        };
        if (isExternal) {
          body.platform = platform.trim().slice(0, 60);
          body.hours = h === '' ? null : Number(h);
        } else {
          // Owned Steam games: null = keep Steam hours (clears any custom override); a number = custom
          // total hours. The server stores the offset vs current Steam hours so it keeps growing.
          body.hours = customSteamHours ? Number(h) : null;
        }
        const source = isExternal ? (current.source === 'igdb' ? 'igdb' : 'steam') : 'steam';
        const sourceId = isExternal ? String(current.sourceId) : String(current.appid);
        const saved = await api(`/api/collection/${encodeURIComponent(source)}/${encodeURIComponent(sourceId)}`, { method: 'PUT', body });
        if (Array.isArray(saved?.entries)) onEntries(saved.entries);
      }
      const reviewPath = isExternal
        ? `/api/collection/detail/${encodeURIComponent(current.source)}/${encodeURIComponent(current.sourceId)}/reviews`
        : `/api/games/${Number(current.appid)}/reviews`;
      await api(reviewPath, { method: 'POST', body: { rating: rounded, text } });
      onReviewSaved(current.reviewKey, { rating: rounded, text });
      setSavedReviews((prev) => ({ ...prev, [String(current.reviewKey)]: { rating: rounded, text } }));
      toast(t('rush.savedToast'), 'ok');
      advance();
    } catch (err: any) {
      setError(reviewErrorText(err, t, isExternal));
    } finally {
      setSaving(false);
    }
  }

  if (!current) {
    const allSaved = queue.length === 0 || savedCount >= queue.length;
    const remaining = Math.max(0, queue.length - savedCount);
    return (
      <div className="panel rush-done">
        <Empty
          icon={<Flag size={22} />}
          title={allSaved ? t('rush.doneTitle') : t('rush.finishedTitle')}
          text={allSaved ? t('rush.doneText') : t('rush.finishedText', { n: remaining })}
          action={(
            <>
              {idx > 0 && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setIdx((i) => Math.max(0, i - 1)); setError(null); }}>
                  <ArrowLeft size={13} /> {t('rush.prev')}
                </button>
              )}
              <button type="button" className="btn btn-accent btn-sm" onClick={onLeave}>{t('rush.leave')}</button>
            </>
          )}
        />
      </div>
    );
  }

  const isExternal = !!current.isExternal;
  const sourceLabel = t(current.source === 'igdb' ? 'games.externalPillIgdb' : 'games.externalPillSteam');
  const total = queue.length;
  const currentNum = idx + 1;
  const pct = total > 0 ? Math.round((idx / total) * 100) : 0;
  const subBits = [
    ...((current.genres || []).slice(0, 2) as string[]),
    ...((current.platforms || []).slice(0, current.genres?.length ? 0 : 1) as string[]),
  ].filter(Boolean);
  const ownedCustomHours = !isExternal
    ? (current.customHours != null ? Number(current.customHours) : (current.entry?.hours != null ? Number(current.entry.hours) : null))
    : null;
  const hoursLabel = isExternal
    ? (current.hours != null ? fmtPlaytime(current.hours) : '')
    : (ownedCustomHours != null ? fmtPlaytime(ownedCustomHours) : (current.playtimeHours != null ? fmtPlaytime(current.playtimeHours) : ''));
  const ratingNum = Number(rating);

  return (
    <div className="rush-panel">
      <div className="rush-top">
        <span className="rush-progress-text">{t('rush.progress', { current: currentNum, total })}</span>
        <div className="rush-bar"><i style={{ width: `${Math.max(3, pct)}%` }} /></div>
        <span className="rush-left">{tp('rush.left', Math.max(0, total - currentNum), { n: Math.max(0, total - currentNum) })}</span>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onLeave}>{t('rush.leave')}</button>
      </div>

      <div className="rush-card">
        <div className="rush-side">
          <Cover
            appid={current.steamAppid || current.appid || 0}
            name={current.name}
            iconUrl={current.iconUrl}
            coverUrl={current.coverImage}
            headerImage={current.headerImage}
            className="rush-cover"
            eager
          />
          <div className="rush-side-meta">
            <b>{current.name}</b>
            {hoursLabel && <span>{hoursLabel}</span>}
          </div>
        </div>

        <div className="rush-main">
          <div className="rush-source-tags">
            <span className="tag">{sourceLabel}</span>
            {isExternal && current.platform && <span className="tag">{current.platform}</span>}
          </div>
          <h2 className="rush-game-title">{current.name}</h2>
          {subBits.length > 0 && <div className="rush-game-sub">{subBits.join(' · ')}</div>}

          <form ref={formRef} className="rush-form" onSubmit={save}>
            <div className="review-form-head">
              <span className="kicker">{t('reviews.yourKicker')}</span>
              <b>{t('reviews.formTitle')}</b>
            </div>

            <div className="rating-row rush-rating-row">
              <div className="rating-big"><b>{fmtRating(ratingNum)}</b><span>/ 10</span></div>
              <div className="rating-control">
                <input
                  type="range" min={1} max={10} step={0.1} value={ratingNum}
                  onChange={(e) => setRating(e.target.value)}
                  aria-label={t('reviews.ratingAria')}
                  disabled={saving}
                  style={{ ['--pct' as any]: `${((ratingNum - 1) / 9) * 100}%` }}
                />
                <div className="rating-scale"><span>1</span><span>5</span><span>10</span></div>
              </div>
            </div>

            <textarea
              id={`${fid}-review`}
              className="review-textarea rush-review-text"
              rows={4}
              maxLength={4000}
              value={reviewText}
              onChange={(e) => setReviewText(e.target.value)}
              placeholder={t('reviews.textPlaceholder')}
              aria-label={t('reviews.textAria')}
              disabled={saving}
            />

            {isExternal && (
              <div className="entry-grid entry-grid-2">
                <label className="entry-field" htmlFor={`${fid}-platform`}>
                  <span>{t('collection.platformLabel')}</span>
                  <input
                    id={`${fid}-platform`}
                    className="entry-input"
                    type="text"
                    list={`${fid}-platforms`}
                    maxLength={60}
                    placeholder={t('collection.platformPlaceholder')}
                    value={platform}
                    onChange={(e) => setPlatform(e.target.value)}
                    disabled={saving}
                  />
                  <datalist id={`${fid}-platforms`}>
                    {PLATFORM_SUGGESTIONS.map((p) => <option key={p} value={p} />)}
                  </datalist>
                </label>
                <label className="entry-field" htmlFor={`${fid}-hours`}>
                  <span>{t('collection.hoursLabel')}</span>
                  <input
                    id={`${fid}-hours`}
                    className="entry-input"
                    type="number"
                    min={0}
                    step={0.1}
                    inputMode="decimal"
                    placeholder={t('collection.hoursPlaceholder')}
                    value={hours}
                    onChange={(e) => setHours(e.target.value)}
                    disabled={saving}
                  />
                </label>
              </div>
            )}

            {!isExternal && (
              <div className={`entry-hours-mode${hoursMode === 'custom' ? ' is-custom' : ''}`}>
                <div className="entry-field">
                  <span>{t('collection.hoursLabel')}</span>
                  <div className="entry-hours-options" role="radiogroup" aria-label={t('collection.hoursLabel')}>
                    <label className={`entry-hours-option${hoursMode === 'steam' ? ' is-on' : ''}`}>
                      <input type="radio" name={`${fid}-hours-mode`} checked={hoursMode === 'steam'} onChange={() => setHoursMode('steam')} disabled={saving} />
                      <span>{t('collection.hoursModeSteam')}</span>
                    </label>
                    <label className={`entry-hours-option${hoursMode === 'custom' ? ' is-on' : ''}`}>
                      <input type="radio" name={`${fid}-hours-mode`} checked={hoursMode === 'custom'} onChange={() => setHoursMode('custom')} disabled={saving} />
                      <span>{t('collection.hoursModeCustom')}</span>
                    </label>
                  </div>
                  <p className="entry-hours-hint">{t('collection.hoursModeHint')}</p>
                </div>
                {hoursMode === 'custom' && (
                  <label className="entry-field" htmlFor={`${fid}-hours`}>
                    <span>{t('collection.customHoursLabel')}</span>
                    <input
                      id={`${fid}-hours`}
                      className="entry-input"
                      type="number"
                      min={0}
                      step={0.1}
                      inputMode="decimal"
                      placeholder={t('collection.hoursPlaceholder')}
                      value={hours}
                      onChange={(e) => setHours(e.target.value)}
                      disabled={saving}
                    />
                  </label>
                )}
              </div>
            )}

            <div className="entry-grid entry-grid-2">
              <label className="entry-field" htmlFor={`${fid}-month`}>
                <span>{t('collection.completedMonthLabel')}</span>
                <input
                  id={`${fid}-month`}
                  className="entry-input"
                  type="month"
                  min="1950-01"
                  max="2100-12"
                  value={completedMonth}
                  onChange={(e) => setCompletedMonth(e.target.value)}
                  disabled={saving}
                />
              </label>
              <label className="entry-field" htmlFor={`${fid}-day`}>
                <span>{t('collection.completedDayLabel')}</span>
                <input
                  id={`${fid}-day`}
                  className="entry-input"
                  type="number"
                  min={1}
                  max={31}
                  step={1}
                  inputMode="numeric"
                  placeholder="—"
                  value={completedDay}
                  onChange={(e) => setCompletedDay(e.target.value)}
                  disabled={saving}
                />
              </label>
            </div>

            {error && <div className="alert err entry-error" role="alert"><AlertCircle size={14} /><span>{error}</span></div>}

            <div className="rush-actions">
              <span className="rush-hint">{t('rush.hint')}</span>
              <div className="rush-actions-right">
                <button type="button" className="btn btn-ghost btn-sm" onClick={goPrev} disabled={saving || idx === 0}>
                  <ArrowLeft size={13} /> {t('rush.prev')}
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={advance} disabled={saving}>
                  <ArrowRight size={13} /> {t('rush.next')}
                </button>
                <button type="submit" className="btn btn-accent btn-sm" disabled={saving}>
                  {saving ? <Loader2 size={13} className="spin" /> : <Send size={13} />}
                  {saving ? t('rush.saving') : t('rush.saveNext')}
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
