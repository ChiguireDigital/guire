import { useMemo, useRef, useState } from 'react';
import { AlertCircle, Check, Cloud, FileUp, Loader2, RefreshCw, Star } from 'lucide-react';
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
  pending?: boolean;
  queryKey?: string | null;
};

type Preview = {
  rows: ReviewImportRow[];
  summary: { total: number; rows: number; withRating: number; withReview: number; withoutData: number; owned: number; ambiguous: number; external: number; unmatched: number; skipped: number; catalogPending?: number };
  pendingTitles?: { key: string; title: string }[];
};

type SearchResponse = {
  ok: boolean;
  results: Record<string, { targets: ReviewImportOption[]; incomplete: boolean }>;
};

const SEARCH_BATCH = 12;

function sleep(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function mergeRowOptions(local: ReviewImportOption[], extra: ReviewImportOption[]): ReviewImportOption[] {
  const out: ReviewImportOption[] = [];
  const seen = new Set<string>();
  for (const opt of [...local, ...extra]) {
    if (!opt || !opt.key || seen.has(opt.key)) continue;
    seen.add(opt.key);
    out.push(opt);
  }
  return out;
}

function deriveRow(options: ReviewImportOption[]): Pick<ReviewImportRow, 'options' | 'defaultKey' | 'matchKind' | 'ambiguous' | 'pending' | 'queryKey'> {
  const defaultKey = options.length ? options[0].key : null;
  let matchKind = 'none';
  if (options.length > 1) matchKind = 'ambiguous';
  else if (options.length === 1) matchKind = options[0].kind === 'owned' ? 'owned' : (options[0].kind === 'existing' ? 'existing' : 'external');
  return { options, defaultKey, matchKind, ambiguous: options.length > 1, pending: false, queryKey: null };
}

function fileErrorText(e: any, t: (key: string, vars?: Record<string, string | number>) => string): string {
  const code = String(e?.code || '');
  const raw = String(e?.message || '');
  const both = `${code} ${raw}`;
  if (code === 'cloud_unlinked' || /cloud account not linked/i.test(both)) return t('reviews.errCloud');
  if (/file is empty/i.test(both)) return t('export.emptyFile');
  if (code === 'payload_too_large' || /too large/i.test(both)) return t('import.errorLarge');
  if (/no title column|no stars or review/i.test(both)) return t('export.badFormat');
  return t('export.error');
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
  const { t, tp, lang } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState<'read' | 'search' | 'apply' | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [catalogProgress, setCatalogProgress] = useState<{ done: number; total: number } | null>(null);
  const [selected, setSelected] = useState<Record<number, boolean>>({});
  const [choice, setChoice] = useState<Record<number, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<any | null>(null);

  const pendingCount = useMemo(() => (preview ? preview.rows.filter((row) => row.pending).length : 0), [preview]);
  const selectedRows = useMemo(() => {
    if (!preview) return [];
    return preview.rows.filter((row) => !row.pending && selected[row.index] && !row.invalidRating && row.options.length > 0);
  }, [preview, selected]);

  function selectionMaps(rows: ReviewImportRow[]) {
    const nextSelected: Record<number, boolean> = {};
    const nextChoice: Record<number, string> = {};
    for (const row of rows) {
      const hasOnlyOwned = row.rating == null && !row.review && row.options.length > 0 && row.options.every((o) => o.kind === 'owned');
      const canSelect = !row.invalidRating && row.options.length > 0 && !hasOnlyOwned;
      nextSelected[row.index] = canSelect;
      nextChoice[row.index] = row.defaultKey || row.options[0]?.key || '';
    }
    return { nextSelected, nextChoice };
  }

  /** Resolves uncached catalog candidates in small batches with live progress (large CSVs have no hard search cap). */
  async function resolveCatalog(pendingTitles: { key: string; title: string }[], initialRows: ReviewImportRow[]): Promise<ReviewImportRow[]> {
    let rows = initialRows;
    const titleByKey = new Map(pendingTitles.map((p) => [p.key, p.title]));
    const attempts = new Map<string, number>();
    const resolved = new Set<string>();
    const total = pendingTitles.length;
    let queue = pendingTitles.map((p) => p.key);
    setCatalogProgress({ done: 0, total });
    while (queue.length) {
      const batchKeys = queue.slice(0, SEARCH_BATCH);
      queue = queue.slice(SEARCH_BATCH);
      const batchTitles = batchKeys.map((key) => ({ key, title: titleByKey.get(key) || key }));
      let res: SearchResponse | null = null;
      let lastError: any = null;
      for (let attempt = 0; attempt < 3 && !res; attempt++) {
        try {
          res = await api<SearchResponse>('/api/review-import/search', { method: 'POST', body: { lang, titles: batchTitles } });
        } catch (e) {
          lastError = e;
          await sleep(700 * (attempt + 1));
        }
      }
      if (!res) throw lastError || new Error(t('export.searchError'));
      const retryKeys: string[] = [];
      const targetsByKey = new Map<string, ReviewImportOption[]>();
      for (const key of batchKeys) {
        const item = res.results?.[key];
        const tries = (attempts.get(key) || 0) + 1;
        attempts.set(key, tries);
        if (item?.incomplete && tries <= 2) {
          retryKeys.push(key);
          continue;
        }
        targetsByKey.set(key, Array.isArray(item?.targets) ? item.targets : []);
      }
      if (targetsByKey.size) {
        rows = rows.map((row) => {
          if (!row.pending || !row.queryKey || !targetsByKey.has(row.queryKey)) return row;
          const merged = mergeRowOptions(row.options, targetsByKey.get(row.queryKey) || []);
          return { ...row, ...deriveRow(merged) };
        });
        for (const key of targetsByKey.keys()) resolved.add(key);
        setPreview((prev) => (prev ? { ...prev, rows } : prev));
        setCatalogProgress({ done: resolved.size, total });
      }
      if (retryKeys.length) {
        await sleep(900);
        queue.push(...retryKeys);
      }
    }
    return rows;
  }

  function resetAll() {
    setFileName('');
    setPreview(null);
    setCatalogProgress(null);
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
    setCatalogProgress(null);
    setSelected({});
    setChoice({});
    setFileName(file.name);
    setBusy('read');
    try {
      if (file.size > MAX_FILE_CHARS) throw new Error(t('import.errorLarge'));
      const content = await file.text();
      if (content.length > MAX_FILE_CHARS) throw new Error(t('import.errorLarge'));
      const res = await api<Preview & { error?: string }>('/api/review-import/preview', { method: 'POST', body: { kind: 'csv', content, lang } });
      let rows: ReviewImportRow[] = (Array.isArray(res?.rows) ? res.rows : []).map((row) => ({ ...row, options: Array.isArray(row.options) ? row.options : [] }));
      setPreview({ rows, summary: res.summary });
      if (res.pendingTitles?.length) {
        setBusy('search');
        rows = await resolveCatalog(res.pendingTitles, rows);
      }
      const { nextSelected, nextChoice } = selectionMaps(rows);
      setPreview((prev) => ({ rows, summary: prev?.summary || res.summary }));
      setSelected(nextSelected);
      setChoice(nextChoice);
    } catch (e: any) {
      setErr(fileErrorText(e, t));
      setPreview(null);
      setSelected({});
      setChoice({});
    } finally {
      setBusy(null);
      setCatalogProgress(null);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  function toggleRow(row: ReviewImportRow) {
    if (row.pending || row.invalidRating || !row.options.length) return;
    setSelected((s) => ({ ...s, [row.index]: !s[row.index] }));
  }

  function choose(row: ReviewImportRow, key: string) {
    if (row.pending) return;
    setChoice((c) => ({ ...c, [row.index]: key }));
    setSelected((s) => ({ ...s, [row.index]: true }));
  }

  async function apply() {
    if (!preview || !selectedRows.length || busy || pendingCount > 0) return;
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
    if (row.pending) return false;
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
        {Number(result.unchanged || 0) > 0 && <p className="export-done-note">{tp('export.doneUnchanged', Number(result.unchanged))}</p>}
        {Number(result.duplicates || 0) > 0 && <p className="export-done-note export-done-dupes">{tp('export.doneDuplicates', Number(result.duplicates))}</p>}
        {result.cloudSynced === true && (
          <p className="export-done-note export-done-cloud"><Cloud size={12} /> {t('export.cloudSyncedNote')}</p>
        )}
        {result.cloudSynced === false && (
          <div className="alert warn export-cloud-warn" role="alert">
            <AlertCircle size={14} /><span>{t('export.cloudSyncWarning')}</span>
          </div>
        )}
        {errors.length > 0 && (
          <div className="alert warn export-done-errors" role="alert">
            <AlertCircle size={14} />
            <div>
              <b>{tp('export.doneErrors', errors.length)}</b>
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
          <button type="button" className="btn btn-accent btn-sm" onClick={() => { void apply(); }} disabled={!selectedRows.length || !!busy || pendingCount > 0}>
            {busy === 'apply' ? <Loader2 size={13} className="spin" /> : <Check size={13} />}
            {busy === 'apply' ? t('import.applying') : t('export.apply', { n: selectedRows.length })}
          </button>
        </div>
        {fileInput}
      </div>

      {catalogProgress && (
        <div className="panel export-progress" role="status" aria-live="polite">
          <Loader2 size={13} className="spin" />
          <span>{t('export.searchingProgress', { done: catalogProgress.done, total: catalogProgress.total })}</span>
        </div>
      )}

      {err && <div className="alert err export-alert" role="alert"><AlertCircle size={14} /><span>{err}</span></div>}

      <div className="export-list" role="table" aria-label={t('import.previewTitle')}>
        {preview.rows.map((row) => {
          const canSelect = rowCanSelect(row);
          const isSelected = canSelect && !!selected[row.index];
          const chosenKey = choice[row.index] || row.defaultKey || row.options[0]?.key || '';
          const chosen = row.options.find((o) => o.key === chosenKey) || row.options[0] || null;
          const hasOnlyOwned = row.rating == null && !row.review && row.options.length > 0 && row.options.every((o) => o.kind === 'owned');
          return (
            <div className={`export-row${isSelected ? ' is-selected' : ''}${!canSelect && !row.pending ? ' is-disabled' : ''}${row.pending ? ' is-pending' : ''}`} key={row.index} role="row">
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
                  row.pending ? (
                    <span className="export-target-pending"><Loader2 size={12} className="spin" /> {t('export.searching')}</span>
                  ) : (
                    <span className="export-target-empty">{row.invalidRating ? t('export.invalidRating') : t('export.noMatch')}</span>
                  )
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
                          disabled={row.invalidRating || !!busy || !!row.pending}
                        />
                        <span className={`export-badge ${opt.kind}`}>{optionSource(opt)}</span>
                        <span className="export-option-tag">{optionTag(opt)}</span>
                        <span className="export-option-name">{opt.name}{opt.releaseYear ? ` (${opt.releaseYear})` : ''}</span>
                      </label>
                    ))}
                  </div>
                )}
                {row.pending && row.options.length > 0 && (
                  <span className="export-target-pending"><Loader2 size={12} className="spin" /> {t('export.searching')}</span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="export-bottom">
        <span className="export-bottom-count">{t('export.selectedSummary', { selected: selectedRows.length, total: preview.rows.length })}</span>
        <button type="button" className="btn btn-accent btn-sm" onClick={() => { void apply(); }} disabled={!selectedRows.length || !!busy || pendingCount > 0}>
          {busy === 'apply' ? <Loader2 size={13} className="spin" /> : <Check size={13} />}
          {busy === 'apply' ? t('import.applying') : t('export.apply', { n: selectedRows.length })}
        </button>
      </div>
    </div>
  );
}
