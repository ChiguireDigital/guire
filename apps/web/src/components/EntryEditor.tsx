import { useEffect, useId, useState } from 'react';
import type { FormEvent } from 'react';
import { AlertCircle, Check, Cloud, ExternalLink, Loader2, Trash2, X } from 'lucide-react';
import { api } from '../api';
import { openExternal } from '../external';
import { useI18n } from '../i18n';
import { useApp } from '../store';
import { localizeGenre } from '../format';
import { Cover } from './Bits';

export type EntryInitial = {
  source: 'steam' | 'igdb';
  sourceId: string;
  steamAppid?: number | null;
  igdbId?: number | null;
  name: string;
  coverImage?: string | null;
  headerImage?: string | null;
  iconUrl?: string | null;
  releaseYear?: number | null;
  genres?: string[];
  platforms?: string[];
  summary?: string;
  sourceUrl?: string | null;
  owned?: boolean;
};

const PLATFORM_SUGGESTIONS = [
  'PC', 'Steam Deck', 'Windows', 'macOS', 'Linux', 'PlayStation 5', 'PlayStation 4', 'PlayStation 3',
  'Xbox Series X|S', 'Xbox One', 'Xbox 360', 'Nintendo Switch', 'Nintendo Switch 2', 'Nintendo 3DS',
  'Mobile', 'Retro', 'Other',
];

export default function EntryEditor({ initial, entry, onClose, onSaved, onDeleted }: {
  initial: EntryInitial;
  entry?: any | null;
  onClose: () => void;
  onSaved: (entry: any, entries?: any[]) => void;
  onDeleted?: (entries?: any[]) => void;
}) {
  const { t } = useI18n();
  const { toast } = useApp();
  const fid = useId();
  const [platform, setPlatform] = useState<string>(entry?.platform || '');
  const [hours, setHours] = useState<string>(entry?.hours != null ? String(entry.hours) : '');
  const [hoursMode, setHoursMode] = useState<'steam' | 'custom'>(entry && !entry.external && (entry.hours != null || entry.hoursOffset != null) ? 'custom' : 'steam');
  const completedInit = entry?.completedDate ? String(entry.completedDate) : '';
  const [completedMonth, setCompletedMonth] = useState<string>(completedInit ? completedInit.slice(0, 7) : '');
  const [completedDay, setCompletedDay] = useState<string>(completedInit && !entry?.completedMonthOnly ? String(Number(completedInit.slice(8, 10))) : '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const busy = saving || deleting;
  const isOwned = !!(entry ? !entry.external : initial.owned);
  const showPlatformHours = !isOwned;
  const source = entry ? entry.source : initial.source;
  const sourceId = entry ? entry.sourceId : initial.sourceId;
  const coverAppid = initial.steamAppid || (initial.source === 'steam' ? initial.sourceId : 0);

  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape' && !busy) onClose(); }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy]);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const h = hours.trim().replace(',', '.');
    const customOwnedHours = isOwned && hoursMode === 'custom';
    if (showPlatformHours || customOwnedHours) {
      if (customOwnedHours && h === '') { setError(t('collection.errorHours')); return; }
      if (h !== '') {
        const n = Number(h);
        if (!Number.isFinite(n) || n < 0) { setError(t('collection.errorHours')); return; }
      }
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
        // Month only: store as "YYYY-MM" so the server keeps the month-only flag (shown as month + year).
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
      const body: any = {
        completedDate,
        completedMonthOnly,
        external: !isOwned,
      };
      if (showPlatformHours) {
        body.platform = platform.trim();
        body.hours = h === '' ? null : Number(h);
      } else if (isOwned) {
        // Owned Steam games: null = use Steam hours (normal); a number = custom hours shown like external games.
        body.hours = hoursMode === 'custom' && h !== '' ? Number(h) : null;
      }
      if (initial.name) body.name = initial.name;
      if (initial.steamAppid != null) body.steamAppid = initial.steamAppid;
      if (initial.igdbId != null) body.igdbId = initial.igdbId;
      if (initial.coverImage !== undefined) body.coverImage = initial.coverImage;
      if (initial.headerImage !== undefined) body.headerImage = initial.headerImage;
      if (initial.iconUrl !== undefined) body.iconUrl = initial.iconUrl;
      if (initial.releaseYear !== undefined) body.releaseYear = initial.releaseYear;
      if (initial.genres !== undefined) body.genres = initial.genres;
      if (initial.platforms !== undefined) body.platforms = initial.platforms;
      if (initial.summary !== undefined) body.summary = initial.summary;
      if (initial.sourceUrl !== undefined) body.sourceUrl = initial.sourceUrl;
      const res = await api(`/api/collection/${encodeURIComponent(source)}/${encodeURIComponent(sourceId)}`, { method: 'PUT', body });
      toast(t('collection.savedToast'), 'ok');
      onSaved(res.entry, res.entries || [res.entry]);
    } catch (err: any) {
      setError(err?.message || t('collection.errorSave'));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    const isExternalEntry = !!entry?.external;
    const confirmMsg = t(isExternalEntry ? 'collection.confirmDelete' : 'collection.confirmDeleteNote', { name: entry?.name || initial.name });
    if (!window.confirm(confirmMsg)) return;
    setError(null);
    setDeleting(true);
    try {
      const res = await api(`/api/collection/${encodeURIComponent(source)}/${encodeURIComponent(sourceId)}?external=${entry?.external ? 1 : 0}`, { method: 'DELETE' });
      toast(t(entry?.external ? 'collection.deletedToast' : 'collection.deletedNoteToast'), 'ok');
      onDeleted?.(res.entries || []);
    } catch (err: any) {
      setError(err?.message || t('collection.errorDelete'));
    } finally {
      setDeleting(false);
    }
  }

  const metaBits = [
    initial.releaseYear ? String(initial.releaseYear) : '',
    (initial.genres || []).slice(0, 3).map(localizeGenre).join(', '),
    (initial.platforms || []).slice(0, 3).join(', '),
  ].filter(Boolean);

  return (
    <div className="overlay entry-overlay" onClick={() => { if (!busy) onClose(); }}>
      <div className="modal entry-modal" role="dialog" aria-modal="true" aria-labelledby="entry-modal-title" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="icon-btn modal-close" onClick={onClose} disabled={busy} aria-label={t('common.close')}><X size={17} /></button>

        <div className="entry-head">
          <div className="entry-cover-wrap">
            <Cover appid={coverAppid} name={initial.name} iconUrl={initial.iconUrl} coverUrl={initial.coverImage} headerImage={initial.headerImage} className="entry-cover" eager />
          </div>
          <div className="entry-info">
            <div className="kicker gold">{entry ? t('collection.modalKickerEdit') : t('collection.modalKickerAdd')}</div>
            <h2 id="entry-modal-title" className="modal-title">{entry ? t('collection.modalTitleEdit') : t('collection.modalTitleAdd')}</h2>
            <div className="entry-game-name">{initial.name}</div>
            {metaBits.length > 0 && <div className="entry-game-meta">{metaBits.join(' · ')}</div>}
            <div className="entry-tags">
              {isOwned
                ? <span className="tag gold"><Check size={10} /> {t('catalog.inLibrary')}</span>
                : <span className="tag">{t(source === 'igdb' ? 'games.externalPillIgdb' : 'games.externalPillSteam')}</span>}
              {initial.sourceUrl && (
                <button type="button" className="entry-source-link" onClick={(e) => openExternal(initial.sourceUrl!, e)}>
                  <ExternalLink size={12} /> {t('collection.openSource', { source: source === 'igdb' ? t('games.externalPillIgdb') : t('games.externalPillSteam') })}
                </button>
              )}
            </div>
            {initial.summary && <p className="entry-summary">{initial.summary}</p>}
          </div>
        </div>

        <p className="entry-lead">{t('collection.modalLead')} <span className="entry-private"><Cloud size={11} /> {t('collection.privateHint')}</span></p>

        <form className="entry-form" onSubmit={save}>
          {showPlatformHours ? (
            <>
              <div className="entry-grid entry-grid-2">
                <label className="entry-field" htmlFor={`${fid}-platform`}>
                  <span>{t('collection.platformLabel')}</span>
                  <input id={`${fid}-platform`} className="entry-input" type="text" list={`${fid}-platforms`} maxLength={60} placeholder={t('collection.platformPlaceholder')} value={platform} onChange={(e) => setPlatform(e.target.value)} disabled={busy} />
                  <datalist id={`${fid}-platforms`}>
                    {PLATFORM_SUGGESTIONS.map((p) => <option key={p} value={p} />)}
                  </datalist>
                </label>
                <label className="entry-field" htmlFor={`${fid}-hours`}>
                  <span>{t('collection.hoursLabel')}</span>
                  <input id={`${fid}-hours`} className="entry-input" type="number" min={0} step={0.1} inputMode="decimal" placeholder={t('collection.hoursPlaceholder')} value={hours} onChange={(e) => setHours(e.target.value)} disabled={busy} />
                </label>
              </div>
              <div className="entry-grid entry-grid-2">
                <label className="entry-field" htmlFor={`${fid}-completed-month`}>
                  <span>{t('collection.completedMonthLabel')}</span>
                  <input id={`${fid}-completed-month`} className="entry-input" type="month" min="1950-01" max="2100-12" value={completedMonth} onChange={(e) => setCompletedMonth(e.target.value)} disabled={busy} />
                </label>
                <label className="entry-field" htmlFor={`${fid}-completed-day`}>
                  <span>{t('collection.completedDayLabel')}</span>
                  <input id={`${fid}-completed-day`} className="entry-input" type="number" min={1} max={31} step={1} inputMode="numeric" placeholder="—" value={completedDay} onChange={(e) => setCompletedDay(e.target.value)} disabled={busy} />
                </label>
              </div>
            </>
          ) : (
            <>
              <div className={`entry-hours-mode${hoursMode === 'custom' ? ' is-custom' : ''}`}>
                <div className="entry-field">
                  <span>{t('collection.hoursLabel')}</span>
                  <div className="entry-hours-options" role="radiogroup" aria-label={t('collection.hoursLabel')}>
                    <label className={`entry-hours-option${hoursMode === 'steam' ? ' is-on' : ''}`}>
                      <input type="radio" name={`${fid}-hours-mode`} checked={hoursMode === 'steam'} onChange={() => setHoursMode('steam')} disabled={busy} />
                      <span>{t('collection.hoursModeSteam')}</span>
                    </label>
                    <label className={`entry-hours-option${hoursMode === 'custom' ? ' is-on' : ''}`}>
                      <input type="radio" name={`${fid}-hours-mode`} checked={hoursMode === 'custom'} onChange={() => setHoursMode('custom')} disabled={busy} />
                      <span>{t('collection.hoursModeCustom')}</span>
                    </label>
                  </div>
                  <p className="entry-hours-hint">{t('collection.hoursModeHint')}</p>
                </div>
                {hoursMode === 'custom' && (
                  <label className="entry-field" htmlFor={`${fid}-hours`}>
                    <span>{t('collection.customHoursLabel')}</span>
                    <input id={`${fid}-hours`} className="entry-input" type="number" min={0} step={0.1} inputMode="decimal" placeholder={t('collection.hoursPlaceholder')} value={hours} onChange={(e) => setHours(e.target.value)} disabled={busy} />
                  </label>
                )}
              </div>
              <div className="entry-grid entry-grid-2">
                <label className="entry-field" htmlFor={`${fid}-completed-month`}>
                  <span>{t('collection.completedMonthLabel')}</span>
                  <input id={`${fid}-completed-month`} className="entry-input" type="month" min="1950-01" max="2100-12" value={completedMonth} onChange={(e) => setCompletedMonth(e.target.value)} disabled={busy} />
                </label>
                <label className="entry-field" htmlFor={`${fid}-completed-day`}>
                  <span>{t('collection.completedDayLabel')}</span>
                  <input id={`${fid}-completed-day`} className="entry-input" type="number" min={1} max={31} step={1} inputMode="numeric" placeholder="—" value={completedDay} onChange={(e) => setCompletedDay(e.target.value)} disabled={busy} />
                </label>
              </div>
            </>
          )}

          {error && <div className="alert err entry-error" role="alert"><AlertCircle size={14} /><span>{error}</span></div>}

          <div className="entry-actions">
            {entry && (
              <button type="button" className="btn btn-danger entry-delete" onClick={remove} disabled={busy}>
                <Trash2 size={13} /> {entry.external ? t('collection.delete') : t('collection.deleteNote')}
              </button>
            )}
            <div className="entry-actions-right">
              <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>{t('common.cancel')}</button>
              <button type="submit" className="btn btn-accent entry-save" disabled={busy}>
                {saving ? <Loader2 size={13} className="spin" /> : <Check size={13} />}
                {saving ? t('collection.saving') : t('collection.save')}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
