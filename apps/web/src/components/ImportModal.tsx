import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, Check, FileUp, Loader2, RotateCcw, X } from 'lucide-react';
import { api } from '../api';
import { useI18n } from '../i18n';
import { useApp } from '../store';
import { Loader } from './Bits';

type PreviewRow = {
  index: number;
  title: string;
  fields: Record<string, any>;
  target: { kind: 'owned' | 'existing' | 'new'; source: string; sourceId: string; name: string } | null;
  action: 'update' | 'create' | 'skip';
  reason?: string;
};

type Preview = {
  ok: boolean;
  kind: string;
  format: string;
  rows: PreviewRow[];
  goals: { index: number; title: string; action: string }[];
  summary: { total: number; create: number; update: number; skip: number; goalsCreate: number };
  /** Pure review-format CSV (stars + optional review, no collection columns): must be imported from Mis juegos -> Import reviews. */
  reviewCsv?: boolean;
  /** Non-Güire CSV mixing collection columns with stars/review columns. */
  legacyReviewColumns?: boolean;
};

const MAX_FILE_CHARS = 1_500_000;

export default function ImportModal({ onClose, onImported }: { onClose: () => void; onImported?: (res: any) => void }) {
  const { t, lang } = useI18n();
  const { toast } = useApp();
  const navigate = useNavigate();
  const [fileName, setFileName] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState<'read' | 'apply' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<any>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape' && !busy) onClose(); }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy]);

  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setPreview(null);
    setDone(null);
    setBusy('read');
    setFileName(file.name || '');
    try {
      if (file.size > MAX_FILE_CHARS * 1.1) {
        setError(t('import.errorLarge'));
        return;
      }
      const content = await file.text();
      if (content.length > MAX_FILE_CHARS) { setError(t('import.errorLarge')); return; }
      const res = await api('/api/import/preview', { method: 'POST', body: { kind: 'auto', content, lang } });
      setPreview(res);
    } catch (err: any) {
      setError(err?.message || t('import.errorRead'));
    } finally {
      setBusy(null);
    }
  }

  async function applyImport() {
    if (!preview || busy) return;
    setBusy('apply');
    setError(null);
    try {
      const res = await api('/api/import/apply', {
        method: 'POST',
        body: { rows: preview.rows, goals: preview.goals },
      });
      setDone(res);
      onImported?.(res);
      toast(t('import.doneTitle'), 'ok');
    } catch (err: any) {
      setError(err?.message || t('common.error'));
    } finally {
      setBusy(null);
    }
  }

  function reasonLabel(reason?: string): string {
    if (reason === 'no_match') return t('import.reasonNoMatch');
    if (reason === 'invalid') return t('import.reasonInvalid');
    if (reason === 'limit') return t('import.reasonLimit');
    if (reason === 'catalog_error') return t('import.reasonCatalog');
    return reason || '';
  }

  function targetLabel(row: PreviewRow): string {
    if (!row.target) return t('import.targetNone');
    const kindKey = row.target.kind === 'owned' ? 'import.targetOwned' : row.target.kind === 'existing' ? 'import.targetExisting' : 'import.targetNew';
    return `${t(kindKey)} · ${row.target.name}`;
  }

  function goReviewImport() {
    onClose();
    navigate('/juegos?tab=import');
  }

  const isReviewCsv = !!preview?.reviewCsv;
  const showLegacyReviewNote = !!preview?.legacyReviewColumns;
  const toImport = preview && !isReviewCsv ? preview.summary.create + preview.summary.update : 0;
  const goalsToImport = preview && !isReviewCsv ? preview.summary.goalsCreate : 0;
  const applyLabel = !preview || (toImport === 0 && goalsToImport === 0)
    ? t('import.applyNone')
    : goalsToImport > 0
      ? t('import.applyGoals', { n: toImport, g: goalsToImport })
      : t('import.apply', { n: toImport });

  return (
    <div className="overlay" onClick={() => { if (!busy) onClose(); }}>
      <div className="modal import-modal" role="dialog" aria-modal="true" aria-labelledby="import-title" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="icon-btn modal-close" onClick={onClose} disabled={!!busy} aria-label={t('common.close')}><X size={17} /></button>

        {done ? (
          <div className="import-done">
            <div className="import-done-ic"><Check size={22} /></div>
            <div className="kicker gold">{t('import.doneTitle')}</div>
            <h2 id="import-title" className="modal-title">{t('import.doneTitle')}</h2>
            <p className="modal-lead">{t('import.doneText', { imported: done.imported, created: done.created, updated: done.updated })}</p>
            {done.goalsCreated > 0 && <p className="import-goals-line">{t('import.goalsSummary', { n: done.goalsCreated })}</p>}
            {done.errors?.length > 0 && <div className="alert warn"><AlertCircle size={14} /><span>{t('import.doneErrors', { n: done.errors.length })}</span></div>}
            <button type="button" className="btn btn-accent btn-block" onClick={onClose} style={{ marginTop: 16 }}>{t('import.close')}</button>
          </div>
        ) : (
          <>
            <div className="kicker gold">{t('settings.dataKicker')}</div>
            <h2 id="import-title" className="modal-title">{t('import.title')}</h2>
            <p className="modal-lead">{t('import.lead')}</p>

            <div className="import-pick">
              <input ref={inputRef} type="file" accept=".csv,.json,.txt,text/csv,application/json" onChange={pick} style={{ display: 'none' }} />
              <button type="button" className="btn btn-accent" onClick={() => inputRef.current?.click()} disabled={!!busy}>
                {busy === 'read' ? <Loader2 size={14} className="spin" /> : <FileUp size={14} />}
                {busy === 'read' ? t('import.analyzing') : (preview ? t('import.retry') : t('import.chooseFile'))}
              </button>
              <span className="import-file-hint">{fileName || t('import.fileHint')}</span>
            </div>

            {error && <div className="alert err" style={{ marginTop: 12 }}><AlertCircle size={14} /><span>{error}</span></div>}

            {busy === 'read' && !preview && (
              <div className="import-loading"><Loader text={t('import.analyzing')} /></div>
            )}

            {preview && (
              isReviewCsv ? (
                <div className="alert warn import-review-csv" role="alert">
                  <AlertCircle size={14} />
                  <span>{t('import.reviewCsvNotice')}</span>
                </div>
              ) : (
                <>
                  <div className="import-summary">
                    <span className="tag">{t('import.typeHint', { kind: preview.format === 'guire-backup' ? t('import.kindBackup') : preview.format === 'guire-csv' ? t('import.kindCsv') : preview.format === 'json' ? t('import.kindJson') : t('import.kindCsv') })}</span>
                    <span className="import-summary-text">{t('import.summary', { create: preview.summary.create, update: preview.summary.update, skip: preview.summary.skip })}</span>
                  </div>
                  {goalsToImport > 0 && <div className="import-goals-line">{t('import.goalsSummary', { n: goalsToImport })}</div>}
                  {showLegacyReviewNote && (
                    <div className="alert warn import-legacy-review" role="alert">
                      <AlertCircle size={14} />
                      <span>{t('import.legacyReviewNotice')}</span>
                    </div>
                  )}

                  {preview.rows.length > 0 && (
                    <div className="import-table" role="table" aria-label={t('import.previewTitle')}>
                      <div className="import-row import-head" role="row">
                        <span role="columnheader">{t('import.colTitle')}</span>
                        <span role="columnheader">{t('import.colTarget')}</span>
                        <span role="columnheader">{t('import.colAction')}</span>
                      </div>
                      <div className="import-body">
                        {preview.rows.map((row) => (
                          <div key={row.index} className={`import-row action-${row.action}`} role="row">
                            <span className="import-title" role="cell" title={row.title}>{row.title}</span>
                            <span className="import-target" role="cell" title={targetLabel(row)}>{targetLabel(row)}</span>
                            <span className="import-action" role="cell">
                              <b>{t(row.action === 'create' ? 'import.actionCreate' : row.action === 'update' ? 'import.actionUpdate' : 'import.actionSkip')}</b>
                              {row.action === 'skip' && row.reason && <small title={reasonLabel(row.reason)}>{reasonLabel(row.reason)}</small>}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )
            )}

            <div className="entry-actions import-actions">
              <div className="entry-actions-right">
                <button type="button" className="btn btn-ghost" onClick={onClose} disabled={!!busy}>{t('import.close')}</button>
                {preview && isReviewCsv && (
                  <button type="button" className="btn btn-accent" onClick={goReviewImport}>
                    <FileUp size={14} /> {t('import.reviewCsvGo')}
                  </button>
                )}
                {preview && !isReviewCsv && (
                  <button type="button" className="btn btn-accent" onClick={applyImport} disabled={!!busy || (toImport === 0 && goalsToImport === 0)}>
                    {busy === 'apply' ? <Loader2 size={14} className="spin" /> : <RotateCcw size={13} style={{ transform: 'rotate(90deg)' }} />}
                    {busy === 'apply' ? t('import.applying') : applyLabel}
                  </button>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
