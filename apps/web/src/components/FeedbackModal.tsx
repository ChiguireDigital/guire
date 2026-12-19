import { useEffect, useRef, useState } from 'react';
import { AlertCircle, ImagePlus, Send, Trash2, X } from 'lucide-react';
import { api } from '../api';
import { useI18n } from '../i18n';

const MAX_FILE_MB = 12;
const MAX_DATA_URL_CHARS = 850000;
type TFunc = (key: string, vars?: Record<string, string | number>) => string;

async function compressImage(file: File, t: TFunc): Promise<string> {
  if (!/^image\/(png|jpeg|webp)$/i.test(file.type)) {
    throw new Error(t('feedback.formatError'));
  }
  if (file.size > MAX_FILE_MB * 1024 * 1024) {
    throw new Error(t('feedback.sizeError', { mb: MAX_FILE_MB }));
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(t('feedback.readError')));
      el.src = url;
    });
    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH) throw new Error(t('feedback.invalidImage'));
    let width = Math.min(srcW, 1280);
    let height = Math.max(1, Math.round(srcH * (width / srcW)));
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error(t('feedback.processError'));
    for (const quality of [0.78, 0.66, 0.55, 0.45]) {
      canvas.width = width;
      canvas.height = height;
      ctx.fillStyle = '#090405';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      if (dataUrl.length <= MAX_DATA_URL_CHARS) return dataUrl;
      width = Math.round(width * 0.8);
      height = Math.max(1, Math.round(height * 0.8));
    }
    throw new Error(t('feedback.tooBig'));
  } finally {
    URL.revokeObjectURL(url);
  }
}

export default function FeedbackModal({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const [message, setMessage] = useState('');
  const [screenshot, setScreenshot] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const [processing, setProcessing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const textRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    textRef.current?.focus();
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape' && !busy) onClose(); }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy]);

  async function pickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setProcessing(true);
    try {
      const dataUrl = await compressImage(file, t);
      setScreenshot(dataUrl);
      setFileName(file.name || t('feedback.captureFallback'));
    } catch (err: any) {
      setError(err?.message || t('feedback.attachError'));
    } finally {
      setProcessing(false);
    }
  }

  async function submit() {
    const text = message.trim();
    if (text.length < 10) { setError(t('feedback.minLength')); return; }
    setBusy(true);
    setError(null);
    try {
      await api('/api/feedback', {
        method: 'POST',
        body: {
          message: text,
          screenshot,
          page: window.location.pathname + window.location.search,
        },
      });
      setDone(true);
    } catch (e: any) {
      setError(e.message || t('feedback.sendError'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="overlay" onClick={() => { if (!busy) onClose(); }}>
      <div className="modal feedback-modal" role="dialog" aria-modal="true" aria-labelledby="fb-title" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="icon-btn modal-close" onClick={onClose} aria-label={t('common.close')} disabled={busy}><X size={17} /></button>
        {done ? (
          <div className="thanks-box">
            <div className="kicker">{t('feedback.sentKicker')}</div>
            <h2 id="fb-title" className="modal-title">{t('feedback.sentTitle')}</h2>
            <p className="modal-lead">{t('feedback.sentText')}</p>
            <button type="button" className="btn btn-primary btn-block" onClick={onClose} style={{ marginTop: 16 }}>{t('common.close')}</button>
          </div>
        ) : (
          <>
            <div className="kicker">{t('feedback.kicker')}</div>
            <h2 id="fb-title" className="modal-title">{t('feedback.title')}</h2>
            <p className="modal-lead">{t('feedback.lead')}</p>

            <label className="fb-label" htmlFor="fb-message">{t('feedback.label')}</label>
            <textarea
              id="fb-message"
              ref={textRef}
              className="fb-textarea"
              rows={5}
              maxLength={2000}
              placeholder={t('feedback.placeholder')}
              value={message}
              onChange={(e) => { setMessage(e.target.value); if (error) setError(null); }}
              disabled={busy}
            />
            <div className="fb-counter">{message.trim().length}/2000</div>

            <div className="fb-attach-row">
              <label className={`btn btn-ghost btn-sm fb-attach ${processing || busy ? 'is-disabled' : ''}`}>
                <ImagePlus size={13} /> {processing ? t('feedback.processing') : screenshot ? t('feedback.changeCapture') : t('feedback.attachCapture')}
                <input type="file" accept="image/png,image/jpeg,image/webp" onChange={pickFile} disabled={processing || busy} />
              </label>
              <span className="fb-hint">{t('feedback.hint')}</span>
            </div>

            {screenshot && (
              <div className="fb-preview-box">
                <img src={screenshot} alt={t('feedback.previewAlt')} className="fb-preview" />
                <div className="fb-preview-meta">
                  <span title={fileName}>{fileName}</span>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setScreenshot(null); setFileName(''); }} disabled={busy}>
                    <Trash2 size={12} /> {t('feedback.remove')}
                  </button>
                </div>
              </div>
            )}

            {error && <div className="alert err fb-error"><AlertCircle size={14} /> <span>{error}</span></div>}

            <button type="button" className="btn btn-accent btn-block fb-submit" onClick={submit} disabled={busy || processing || message.trim().length < 10}>
              <Send size={13} /> {busy ? t('feedback.sending') : t('feedback.send')}
            </button>
            <p className="fineprint center">{t('feedback.fineprint')}</p>
            {typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__ && (
              <button
                type="button"
                className="fb-logs-link"
                onClick={async () => {
                  try {
                    const { invoke } = await import('@tauri-apps/api/core');
                    await invoke('open_data_folder');
                  } catch { /* noop */ }
                }}
              >
                {t('feedback.openLogs')}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
