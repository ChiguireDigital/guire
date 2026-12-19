import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { AlertCircle, ArrowRight, Flag, Loader2, Save, Star, X } from 'lucide-react';
import { api } from '../api';
import { useI18n } from '../i18n';
import { useApp } from '../store';
import { fmtPlaytime, fmtRating } from '../format';
import { Cover, Empty } from './Bits';
import { COLLECTION_STATUSES } from './EntryEditor';

const PLATFORM_SUGGESTIONS = [
  'PC', 'Steam Deck', 'Windows', 'macOS', 'Linux', 'PlayStation 5', 'PlayStation 4', 'PlayStation 3',
  'Xbox Series X|S', 'Xbox One', 'Xbox 360', 'Nintendo Switch', 'Nintendo Switch 2', 'Nintendo 3DS',
  'Mobile', 'Retro', 'Other',
];

/** True when the entry already has a personal note/review or rating (so it does not need to appear in Notes Rush). */
export function hasPersonalNote(entry: any): boolean {
  if (!entry) return false;
  return !!(String(entry.review || '').trim() || String(entry.notes || '').trim() || entry.rating != null);
}

export default function NotesRush({ allGames, onEntries, onLeave }: {
  allGames: any[];
  onEntries: (entries: any[]) => void;
  onLeave: () => void;
}) {
  const { t } = useI18n();
  const { toast } = useApp();
  const fid = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [queue] = useState<any[]>(() => allGames.filter((g) => !hasPersonalNote(g.entry)));
  const [idx, setIdx] = useState(0);
  const [status, setStatus] = useState('played');
  // '' means "not rated": Rush never assigns a score unless the user chooses to rate the game.
  const [rating, setRating] = useState('');
  const [platform, setPlatform] = useState('');
  const [hours, setHours] = useState('');
  const [completedMonth, setCompletedMonth] = useState('');
  const [completedDay, setCompletedDay] = useState('');
  const [review, setReview] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const current = idx < queue.length ? queue[idx] : null;

  // Reset the form whenever the current game changes (the queue items have no `key` field, and
  // depending on `current?.key` left the previous game's notes/review/date/rating on the form).
  useEffect(() => {
    const e = current?.entry || null;
    setStatus(e?.status || 'played');
    setRating(e?.rating != null ? String(e.rating) : '');
    setPlatform(e?.platform || '');
    setHours(e?.hours != null ? String(e.hours) : '');
    const cd = e?.completedDate ? String(e.completedDate) : '';
    setCompletedMonth(cd ? cd.slice(0, 7) : '');
    setCompletedDay(cd && !e?.completedMonthOnly ? String(Number(cd.slice(8, 10))) : '');
    setReview(e?.review || '');
    setNotes(e?.notes || '');
    setError(null);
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
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!current) return;
    setError(null);
    const isExternal = !!current.isExternal;
    const r = String(rating ?? '').trim().replace(',', '.');
    let ratingValue: number | null = null;
    if (r !== '') {
      const ratingNum = Number(r);
      if (!Number.isFinite(ratingNum) || ratingNum < 1 || ratingNum > 10) { setError(t('collection.errorRating')); return; }
      ratingValue = Math.round(ratingNum * 10) / 10;
    }
    const h = hours.trim().replace(',', '.');
    if (isExternal && h !== '') {
      const n = Number(h);
      if (!Number.isFinite(n) || n < 0) { setError(t('collection.errorHours')); return; }
    }
    let completedDate: string | null = null;
    let completedMonthOnly = false;
    if (completedMonth) {
      if (!/^\d{4}-\d{2}$/.test(completedMonth)) { setError(t('collection.errorCompleted')); return; }
      const y = Number(completedMonth.slice(0, 4));
      const mo = Number(completedMonth.slice(5, 7));
      const maxDay = new Date(Date.UTC(y, mo, 0)).getUTCDate();
      const dayRaw = completedDay.trim();
      if (dayRaw === '') {
        // Month-only: stored as YYYY-MM-01 with completedMonthOnly = true (shown as month + year).
        completedDate = completedMonth;
        completedMonthOnly = true;
      } else {
        const dayNum = Number(dayRaw);
        if (!Number.isInteger(dayNum) || dayNum < 1 || dayNum > maxDay) { setError(t('collection.errorCompleted')); return; }
        completedDate = `${completedMonth}-${String(dayNum).padStart(2, '0')}`;
      }
    } else if (completedDay.trim() !== '') {
      setError(t('collection.errorCompleted'));
      return;
    }
    setSaving(true);
    try {
      const entry = current.entry || null;
      const body: any = {
        status,
        rating: ratingValue,
        completedDate,
        completedMonthOnly,
        review: review.trim(),
        notes: notes.trim(),
        name: current.name,
        coverImage: current.coverImage ?? null,
        headerImage: current.headerImage ?? null,
        iconUrl: current.iconUrl ?? null,
        igdbId: current.igdbId ?? entry?.igdbId ?? null,
        genres: current.genres || [],
        platforms: entry?.platforms || current.platforms || [],
        summary: current.summary || entry?.summary || '',
        releaseYear: current.releaseYear ?? entry?.releaseYear ?? null,
        sourceUrl: current.sourceUrl || entry?.sourceUrl || null,
      };
      if (isExternal) {
        body.platform = platform.trim();
        body.hours = h === '' ? null : Number(h);
      }
      if (current.source === 'steam') {
        body.steamAppid = Number(current.steamAppid || current.sourceId);
      } else if (current.steamAppid) {
        body.steamAppid = Number(current.steamAppid);
      }
      const source = current.source === 'igdb' ? 'igdb' : 'steam';
      const res = await api(`/api/collection/${encodeURIComponent(source)}/${encodeURIComponent(current.sourceId)}`, { method: 'PUT', body });
      if (Array.isArray(res.entries)) onEntries(res.entries);
      toast(t('rush.savedToast'), 'ok');
      advance();
    } catch (err: any) {
      setError(t('rush.errorSave'));
    } finally { setSaving(false); }
  }

  if (!current) {
    return (
      <div className="panel rush-done">
        <Empty
          icon={<Flag size={22} />}
          title={t('rush.doneTitle')}
          text={t('rush.doneText')}
          action={<button type="button" className="btn btn-accent btn-sm" onClick={onLeave}>{t('rush.leave')}</button>}
        />
      </div>
    );
  }

  const sourceLabel = t(current.source === 'igdb' ? 'games.externalPillIgdb' : 'games.externalPillSteam');
  const isExternal = !!current.isExternal;
  const total = queue.length;
  const currentNum = idx + 1;
  const pct = Math.round((idx / total) * 100);
  const subBits = [
    ...((current.genres || []).slice(0, 2) as string[]),
    ...((current.platforms || []).slice(0, current.genres?.length ? 0 : 1) as string[]),
  ].filter(Boolean);
  const hoursLabel = current.isExternal
    ? (current.hours != null ? fmtPlaytime(current.hours) : '')
    : (current.playtimeHours != null ? fmtPlaytime(current.playtimeHours) : '');

  return (
    <div className="rush-panel">
      <div className="rush-top">
        <span className="rush-progress-text">{t('rush.progress', { current: currentNum, total })}</span>
        <div className="rush-bar"><i style={{ width: `${Math.max(3, pct)}%` }} /></div>
        <span className="rush-left">{t('rush.left', { n: Math.max(0, total - currentNum) })}</span>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onLeave}>{t('rush.leave')}</button>
      </div>

      <div className="rush-card">
        <div className="rush-side">
          <Cover
            appid={current.steamAppid || 0}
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
            {current.entry?.rating != null && <span>★ {fmtRating(current.entry.rating)} / 10</span>}
          </div>
        </div>

        <div className="rush-main">
          <div className="rush-source-tags">
            <span className="tag">{sourceLabel}</span>
            {current.entry?.status && <span className="tag gold">{t(`collection.status.${current.entry.status}`)}</span>}
          </div>
          <h2 className="rush-game-title">{current.name}</h2>
          {subBits.length > 0 && <div className="rush-game-sub">{subBits.join(' · ')}</div>}

          <form ref={formRef} className="rush-form" onSubmit={save}>
            <div className="entry-field rush-rating-field">
              <div className="rush-rating-head">
                <span>{t('collection.ratingLabel')}</span>
                {rating !== '' ? (
                  <button type="button" className="rush-rating-toggle" onClick={() => setRating('')} disabled={saving} title={t('rush.clearRating')} aria-label={t('rush.clearRating')}>
                    <X size={11} /> {t('rush.noRating')}
                  </button>
                ) : (
                  <button type="button" className="rush-rating-toggle is-off" onClick={() => setRating('8.5')} disabled={saving}>
                    <Star size={11} /> {t('rush.rateBtn')}
                  </button>
                )}
              </div>
              {rating === '' ? (
                <div className="rush-rating-empty">
                  <span className="rush-rating-none">— <em>/ 10</em></span>
                  <span className="rush-rating-hint">{t('rush.sliderHint')}</span>
                </div>
              ) : (
                <div className="rating-row rush-rating-row">
                  <div className="rating-big"><b>{fmtRating(Number(rating))}</b><span>/ 10</span></div>
                  <div className="rating-control">
                    <input
                      type="range" min={1} max={10} step={0.1} value={Number(rating)}
                      onChange={(e) => setRating(e.target.value)}
                      aria-label={t('reviews.ratingAria')}
                      disabled={saving}
                      style={{ ['--pct' as any]: `${((Number(rating) - 1) / 9) * 100}%` }}
                    />
                    <div className="rating-scale"><span>1</span><span>5</span><span>10</span></div>
                  </div>
                </div>
              )}
            </div>

            {isExternal ? (
              <>
                <div className="entry-grid entry-grid-3">
                  <label className="entry-field" htmlFor={`${fid}-status`}>
                    <span>{t('collection.statusLabel')}</span>
                    <select id={`${fid}-status`} className="entry-input" value={status} onChange={(e) => setStatus(e.target.value)} disabled={saving}>
                      {COLLECTION_STATUSES.map((s) => <option key={s} value={s}>{t(`collection.status.${s}`)}</option>)}
                    </select>
                  </label>
                  <label className="entry-field" htmlFor={`${fid}-platform`}>
                    <span>{t('collection.platformLabel')}</span>
                    <input id={`${fid}-platform`} className="entry-input" type="text" list={`${fid}-platforms`} maxLength={60} placeholder={t('collection.platformPlaceholder')} value={platform} onChange={(e) => setPlatform(e.target.value)} disabled={saving} />
                    <datalist id={`${fid}-platforms`}>{PLATFORM_SUGGESTIONS.map((p) => <option key={p} value={p} />)}</datalist>
                  </label>
                  <label className="entry-field" htmlFor={`${fid}-hours`}>
                    <span>{t('collection.hoursLabel')}</span>
                    <input id={`${fid}-hours`} className="entry-input" type="number" min={0} step={0.1} inputMode="decimal" placeholder={t('collection.hoursPlaceholder')} value={hours} onChange={(e) => setHours(e.target.value)} disabled={saving} />
                  </label>
                </div>
                <div className="entry-grid entry-grid-2">
                  <label className="entry-field" htmlFor={`${fid}-month`}>
                    <span>{t('collection.completedMonthLabel')}</span>
                    <input id={`${fid}-month`} className="entry-input" type="month" min="1950-01" max="2100-12" value={completedMonth} onChange={(e) => setCompletedMonth(e.target.value)} disabled={saving} />
                  </label>
                  <label className="entry-field" htmlFor={`${fid}-day`}>
                    <span>{t('collection.completedDayLabel')}</span>
                    <input id={`${fid}-day`} className="entry-input" type="number" min={1} max={31} step={1} inputMode="numeric" placeholder="—" value={completedDay} onChange={(e) => setCompletedDay(e.target.value)} disabled={saving} />
                  </label>
                </div>
              </>
            ) : (
              <div className="entry-grid entry-grid-3">
                <label className="entry-field" htmlFor={`${fid}-status`}>
                  <span>{t('collection.statusLabel')}</span>
                  <select id={`${fid}-status`} className="entry-input" value={status} onChange={(e) => setStatus(e.target.value)} disabled={saving}>
                    {COLLECTION_STATUSES.map((s) => <option key={s} value={s}>{t(`collection.status.${s}`)}</option>)}
                  </select>
                </label>
                <label className="entry-field" htmlFor={`${fid}-month`}>
                  <span>{t('collection.completedMonthLabel')}</span>
                  <input id={`${fid}-month`} className="entry-input" type="month" min="1950-01" max="2100-12" value={completedMonth} onChange={(e) => setCompletedMonth(e.target.value)} disabled={saving} />
                </label>
                <label className="entry-field" htmlFor={`${fid}-day`}>
                  <span>{t('collection.completedDayLabel')}</span>
                  <input id={`${fid}-day`} className="entry-input" type="number" min={1} max={31} step={1} inputMode="numeric" placeholder="—" value={completedDay} onChange={(e) => setCompletedDay(e.target.value)} disabled={saving} />
                </label>
              </div>
            )}

            <label className="entry-field" htmlFor={`${fid}-review`}>
              <span>{t('collection.reviewLabel')}</span>
              <textarea id={`${fid}-review`} className="entry-textarea" rows={3} maxLength={4000} placeholder={t('collection.reviewPlaceholder')} value={review} onChange={(e) => setReview(e.target.value)} disabled={saving} />
            </label>
            <label className="entry-field" htmlFor={`${fid}-notes`}>
              <span>{t('collection.notesLabel')}</span>
              <textarea id={`${fid}-notes`} className="entry-textarea" rows={2} maxLength={2000} placeholder={t('collection.notesPlaceholder')} value={notes} onChange={(e) => setNotes(e.target.value)} disabled={saving} />
            </label>

            {error && <div className="alert err entry-error" role="alert"><AlertCircle size={14} /><span>{error}</span></div>}

            <div className="rush-actions">
              <span className="rush-hint">{t('rush.hint')}</span>
              <div className="rush-actions-right">
                <button type="button" className="btn btn-ghost btn-sm" onClick={advance} disabled={saving}>
                  <ArrowRight size={13} /> {t('rush.next')}
                </button>
                <button type="submit" className="btn btn-accent btn-sm" disabled={saving}>
                  {saving ? <Loader2 size={13} className="spin" /> : <Save size={13} />}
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
