import { useMemo, useRef, useState } from 'react';
import { AlertCircle, Check, FileUp, Loader2, RefreshCw, Star } from 'lucide-react';
import { api } from '../api';
import { useI18n } from '../i18n';
import { fmtRating } from '../format';
import { Empty } from './Bits';

const MAX_FILE_CHARS = 1_500_000;

type ReviewImportOption = {
  key: string;
  kind: 'owned' | 'existing' | 'external';
  source: 'steam' | 'igdb';
  sourceId: string;
  name: string;
  steamAppid: number | null;
  igdbId: number | null;
  releaseYear: number | null;
};

type ReviewImportRow = {
  index: number;
  title: string;
  stars: number | null;
  rating: number | null;
  review: string;
  reviewLength: number;
  invalidRating: boolean;
  options: ReviewImportOption[];
  defaultKey: string | null;
  matchKind: string;
  ambiguous: boolean;
};

type Preview = {
  rows: ReviewImportRow[];
  summary: { total: number; rows: number; withRating: number; withReview: number; withoutData: number; owned: number; ambiguous: number; external: number; unmatched: number; skipped: number };
};

function fileErrorText(e: any, t: (key: string, vars?: Record<string, string | number>) => string): string {
  const code = String(e?.code || e?.message || '');
  if (/cloud account not linked/i.test(code)) return t('reviews.errCloud');
  if (/file is empty/i.test(code)) return t('export.emptyFile');
  if (/too large/i.test(code)) return t('import.errorLarge');
  if (/no title column|no stars or review/i.test(code)) return t('export.badFormat');
  return code || t('export.error');
}

function importErrorText(code: string, t: (key: string, vars?: Record<string, string | number>) => string): string {
  if (code === 'cloud_unlinked' || /cloud account not linked/i.test(code)) return t('reviews.errCloud');
  if (code === 'not_owned' || code === 'invalid_target' || code === 'external_entry_failed') return t('export.error');
  if (code === 'invalid_rating') return t('export.invalidRating');
  if (code === 'review_without_rating') return t('export.needStars');
  return code || t('export.error');
}

export default function ReviewImport({ onEntries, onApplied, onLeave }: {
  onEntries: (entries: any[]) => void;
  onApplied?: () => void;
  onLeave: () => void;
}) {
  const { t, lang } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState<'read' | 'apply' | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [selected, setSelected] = useState<Record<number, boolean>>({});
  const [choice, setChoice] = useState<Record<number, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<any | null>(null);

  const selectedRows = useMemo(() => {
    if (!preview) return [];
    return preview.rows.filter((row) => selected[row.index] && !row.invalidRating && row.options.length > 0);
  }, [preview, selected]);

  function resetAll() {
    setFileName('');
    setPreview(null);
    setSelected({});
    setChoice({});
    setErr(null);
    setResult(null);
    setBusy(null);
    if (inputRef.current) inputRef.current.value = '';
  }

  async function onFile(file: File | null | undefined) {
    if (!file) return;
    setErr(null);
    setResult(null);
    setPreview(null);
    setFileName(file.name);
    setBusy('read');
    try {
      if (file.size > MAX_FILE_CHARS) throw new Error(t('import.errorLarge'));
      const content = await file.text();
      if (content.length > MAX_FILE_CHARS) throw new Error(t('import.errorLarge'));
      const res = await api<Preview & { error?: string }>('/api/review-import/preview', { method: 'POST', body: { kind: 'csv', content, lang } });
      const rows = Array.isArray(res?.rows) ? res.rows : [];
      const nextSelected: Record<number, boolean> = {};
      const nextChoice: Record<number, string> = {};
      for (const row of rows) {
        const hasOnlyOwned = row.rating == null && !row.review && row.options.length > 0 && row.options.every((o) => o.kind === 'owned');
        const canSelect = !row.invalidRating && row.options.length > 0 && !hasOnlyOwned;
        nextSelected[row.index] = canSelect;
        nextChoice[row.index] = row.defaultKey || row.options[0]?.key || '';
      }
      setPreview({ rows, summary: res.summary });
      setSelected(nextSelected);
      setChoice(nextChoice);
    } catch (e: any) {
      setErr(fileErrorText(e, t));
    } finally {
      setBusy(null);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  function toggleRow(row: ReviewImportRow) {
    if (row.invalidRating || !row.options.length) return;
    setSelected((s) => ({ ...s, [row.index]: !s[row.index] }));
  }

  function choose(row: ReviewImportRow, key: string) {
    setChoice((c) => ({ ...c, [row.index]: key }));
    setSelected((s) => ({ ...s, [row.index]: true }));
  }

  async function apply() {
    if (!preview || !selectedRows.length || busy) return;
    setErr(null);
    setBusy('apply');
    try {
      const payloadRows = selectedRows.map((row) => {
        const key = choice[row.index] || row.defaultKey || row.options[0]?.key;
        const target = row.options.find((o) => o.key === key) || row.options[0];
        return { index: row.index, title: row.title, rating: row.rating, review: row.review, invalidRating: row.invalidRating, target };
      });
      const res = await api<any>('/api/review-import/apply', { method: 'POST', body: { lang, rows: payloadRows } });
      if (Array.isArray(res?.entries)) onEntries(res.entries);
      setResult(res);
      onApplied?.();
    } catch (e: any) {
      setErr(fileErrorText(e, t));
    } finally {
      setBusy(null);
    }
  }

  function optionTag(opt: ReviewImportOption): string {
    if (opt.kind === 'owned') return t('import.targetOwned');
    if (opt.kind === 'existing') return t('import.targetExisting');
    return t('export.externalTarget');
  }

  function optionSource(opt: ReviewImportOption): string {
    return opt.source === 'igdb' ? 'IGDB' : 'Steam';
  }

  function rowCanSelect(row: ReviewImportRow): boolean {
    const hasOnlyOwned = row.rating == null && !row.review && row.options.length > 0 && row.options.every((o) => o.kind === 'owned');
    return !row.invalidRating && row.options.length > 0 && !hasOnlyOwned;
  }

  const fileInput = (
    <input
      ref={inputRef}
      type="file"
      accept=".csv,text/csv"
      className="export-file-input"
      onChange={(e) => { void onFile(e.target.files?.[0]); }}
      aria-label={t('export.chooseCsv')}
    />
  );

  if (result) {
    const errors: any[] = Array.isArray(result.errors) ? result.errors : [];
    return (
      <div className="panel export-done">
        <Empty
          icon={<Check size={22} />}
          title={t('export.doneTitle')}
          text={t('export.doneText', { reviews: Number(result.reviews || 0), external: Number(result.externalAdded || 0) })}
          action={(
            <div className="export-done-actions">
              <button type="button" className="btn btn-accent btn-sm" onClick={onLeave}>{t('export.viewCollection')}</button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={resetAll}>{t('export.another')}</button>
            </div>
          )}
        />
        {Number(result.unchanged || 0) > 0 && <p className="export-done-note">{t('export.doneUnchanged', { n: Number(result.unchanged) })}</p>}
        {errors.length > 0 && (
          <div className="alert warn export-done-errors" role="alert">
            <AlertCircle size={14} />
            <div>
              <b>{t('export.doneErrors', { n: errors.length })}</b>
              <ul>
                {errors.slice(0, 6).map((x: any) => (
                  <li key={`${x.index}-${x.title}`}>{x.title}: {importErrorText(String(x.error || ''), t)}</li>
                ))}
                {errors.length > 6 && <li>+{errors.length - 6}</li>}
              </ul>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (!preview) {
    return (
      <div className="panel export-start">
        <div className="export-pick">
          <div className="export-pick-icon"><FileUp size={22} /></div>
          <div className="export-pick-copy">
            <b>{t('export.pickTitle')}</b>
            <span>{t('export.fileHint')}</span>
          </div>
          <button type="button" className="btn btn-accent" onClick={() => inputRef.current?.click()} disabled={busy === 'read'}>
            {busy === 'read' ? <Loader2 size={14} className="spin" /> : <FileUp size={14} />}
            {busy === 'read' ? t('import.analyzing') : t('export.chooseCsv')}
          </button>
          {fileInput}
        </div>
        {busy === 'read' && <div className="export-reading"><Loader2 size={14} className="spin" /> {t('import.analyzing')}</div>}
        {err && <div className="alert err export-alert" role="alert"><AlertCircle size={14} /><span>{err}</span></div>}
      </div>
    );
  }

  return (
    <div className="export-panel">
      <div className="panel export-toolbar">
        <div className="export-file-info">
          <b>{fileName}</b>
          <span>{t('export.selectedSummary', { selected: selectedRows.length, total: preview.rows.length })}</span>
        </div>
        <div className="export-toolbar-actions">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => inputRef.current?.click()} disabled={!!busy}>
            <RefreshCw size={13} /> {t('import.retry')}
          </button>
          <button type="button" className="btn btn-accent btn-sm" onClick={() => { void apply(); }} disabled={!selectedRows.length || !!busy}>
            {busy === 'apply' ? <Loader2 size={13} className="spin" /> : <Check size={13} />}
            {busy === 'apply' ? t('import.applying') : t('export.apply', { n: selectedRows.length })}
          </button>
        </div>
        {fileInput}
      </div>

      {err && <div className="alert err export-alert" role="alert"><AlertCircle size={14} /><span>{err}</span></div>}

      <div className="export-list" role="table" aria-label={t('import.previewTitle')}>
        {preview.rows.map((row) => {
          const canSelect = rowCanSelect(row);
          const isSelected = canSelect && !!selected[row.index];
          const chosenKey = choice[row.index] || row.defaultKey || row.options[0]?.key || '';
          const chosen = row.options.find((o) => o.key === chosenKey) || row.options[0] || null;
          const hasOnlyOwned = row.rating == null && !row.review && row.options.length > 0 && row.options.every((o) => o.kind === 'owned');
          return (
            <div className={`export-row${isSelected ? ' is-selected' : ''}${!canSelect ? ' is-disabled' : ''}`} key={row.index} role="row">
              <div className="export-row-main">
                <input
                  type="checkbox"
                  className="export-check"
                  checked={isSelected}
                  disabled={!canSelect}
                  onChange={() => toggleRow(row)}
                  aria-label={t('export.includeAria', { name: row.title })}
                />
                <div className="export-row-text">
                  <div className="export-row-title">{row.title}</div>
                  <div className="export-row-meta">
                    {row.rating != null && row.stars != null ? (
                      <span className="export-score"><Star size={10} fill="currentColor" /> {t('export.scoreConverted', { stars: row.stars, score: fmtRating(row.rating) })}</span>
                    ) : row.invalidRating ? (
                      <span className="export-bad">{t('export.invalidRating')}</span>
                    ) : (
                      <span className="export-noscore">{t('export.noStars')}</span>
                    )}
                    {row.review ? (
                      <span>{t('export.hasReview', { n: row.reviewLength })}</span>
                    ) : row.rating == null ? (
                      <span>{t('export.noData')}</span>
                    ) : (
                      <span>{t('export.noReview')}</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="export-row-target">
                {row.options.length === 0 ? (
                  <span className="export-target-empty">{row.invalidRating ? t('export.invalidRating') : t('export.noMatch')}</span>
                ) : hasOnlyOwned ? (
                  <div className="export-target-single">
                    <span className="export-badge owned">{optionSource(row.options[0])}</span>
                    <span className="export-option-tag">{optionTag(row.options[0])}</span>
                    <span className="export-option-name">{row.options[0].name}</span>
                    <span className="export-nochange">{t('export.noChange')}</span>
                  </div>
                ) : row.options.length === 1 ? (
                  <div className="export-target-single">
                    <span className={`export-badge ${row.options[0].kind}`}>{optionSource(row.options[0])}</span>
                    <span className="export-option-tag">{optionTag(row.options[0])}</span>
                    <span className="export-option-name">{row.options[0].name}{row.options[0].releaseYear ? ` (${row.options[0].releaseYear})` : ''}</span>
                  </div>
                ) : (
                  <div className="export-options" role="radiogroup" aria-label={t('export.chooseAria', { name: row.title })}>
                    {row.options.map((opt) => (
                      <label className={`export-option${chosenKey === opt.key ? ' is-on' : ''}`} key={opt.key}>
                        <input
                          type="radio"
                          name={`export-target-${row.index}`}
                          checked={chosenKey === opt.key}
                          onChange={() => choose(row, opt.key)}
                          disabled={row.invalidRating || !!busy}
                        />
                        <span className={`export-badge ${opt.kind}`}>{optionSource(opt)}</span>
                        <span className="export-option-tag">{optionTag(opt)}</span>
                        <span className="export-option-name">{opt.name}{opt.releaseYear ? ` (${opt.releaseYear})` : ''}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="export-bottom">
        <span className="export-bottom-count">{t('export.selectedSummary', { selected: selectedRows.length, total: preview.rows.length })}</span>
        <button type="button" className="btn btn-accent btn-sm" onClick={() => { void apply(); }} disabled={!selectedRows.length || !!busy}>
          {busy === 'apply' ? <Loader2 size={13} className="spin" /> : <Check size={13} />}
          {busy === 'apply' ? t('import.applying') : t('export.apply', { n: selectedRows.length })}
        </button>
      </div>
    </div>
  );
}
