import { useEffect, useRef, useState } from 'react';
import { AlertCircle, ImagePlus, Send, Trash2, X } from 'lucide-react';
import { api } from '../api';

const MAX_FILE_MB = 12;
const MAX_DATA_URL_CHARS = 850000;

async function compressImage(file: File): Promise<string> {
  if (!/^image\/(png|jpeg|webp)$/i.test(file.type)) {
    throw new Error('Formato no admitido. Usa una imagen PNG, JPG o WebP.');
  }
  if (file.size > MAX_FILE_MB * 1024 * 1024) {
    throw new Error(`La imagen es demasiado grande (máximo ${MAX_FILE_MB} MB).`);
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('No se pudo leer la imagen.'));
      el.src = url;
    });
    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH) throw new Error('La imagen no es válida.');
    let width = Math.min(srcW, 1280);
    let height = Math.max(1, Math.round(srcH * (width / srcW)));
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No se pudo procesar la imagen.');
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
    throw new Error('La imagen sigue siendo demasiado grande. Prueba con una captura más pequeña.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

export default function FeedbackModal({ onClose }: { onClose: () => void }) {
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
      const dataUrl = await compressImage(file);
      setScreenshot(dataUrl);
      setFileName(file.name || 'captura');
    } catch (err: any) {
      setError(err?.message || 'No se pudo adjuntar la imagen.');
    } finally {
      setProcessing(false);
    }
  }

  async function submit() {
    const text = message.trim();
    if (text.length < 10) { setError('Describe el problema con un poco más de detalle.'); return; }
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
      setError(e.message || 'No pudimos enviar el reporte. Inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="overlay" onClick={() => { if (!busy) onClose(); }}>
      <div className="modal feedback-modal" role="dialog" aria-modal="true" aria-labelledby="fb-title" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="icon-btn modal-close" onClick={onClose} aria-label="Cerrar" disabled={busy}><X size={17} /></button>
        {done ? (
          <div className="thanks-box">
            <div className="kicker">REPORTE ENVIADO</div>
            <h2 id="fb-title" className="modal-title">Gracias por avisarnos.</h2>
            <p className="modal-lead">Recibimos tu mensaje. Lo revisaremos para corregirlo en una próxima actualización.</p>
            <button type="button" className="btn btn-primary btn-block" onClick={onClose} style={{ marginTop: 16 }}>Cerrar</button>
          </div>
        ) : (
          <>
            <div className="kicker">SOPORTE</div>
            <h2 id="fb-title" className="modal-title">Reportar un problema</h2>
            <p className="modal-lead">Describe lo que ocurrió o lo que te gustaría mejorar. Puedes adjuntar una captura de pantalla.</p>

            <label className="fb-label" htmlFor="fb-message">Descripción</label>
            <textarea
              id="fb-message"
              ref={textRef}
              className="fb-textarea"
              rows={5}
              maxLength={2000}
              placeholder="¿Qué pasó? ¿Qué esperabas que ocurriera?"
              value={message}
              onChange={(e) => { setMessage(e.target.value); if (error) setError(null); }}
              disabled={busy}
            />
            <div className="fb-counter">{message.trim().length}/2000</div>

            <div className="fb-attach-row">
              <label className={`btn btn-ghost btn-sm fb-attach ${processing || busy ? 'is-disabled' : ''}`}>
                <ImagePlus size={13} /> {processing ? 'Procesando…' : screenshot ? 'Cambiar captura' : 'Adjuntar captura'}
                <input type="file" accept="image/png,image/jpeg,image/webp" onChange={pickFile} disabled={processing || busy} />
              </label>
              <span className="fb-hint">Opcional · PNG, JPG o WebP</span>
            </div>

            {screenshot && (
              <div className="fb-preview-box">
                <img src={screenshot} alt="Captura adjunta" className="fb-preview" />
                <div className="fb-preview-meta">
                  <span title={fileName}>{fileName}</span>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setScreenshot(null); setFileName(''); }} disabled={busy}>
                    <Trash2 size={12} /> Quitar
                  </button>
                </div>
              </div>
            )}

            {error && <div className="alert err fb-error"><AlertCircle size={14} /> <span>{error}</span></div>}

            <button type="button" className="btn btn-accent btn-block fb-submit" onClick={submit} disabled={busy || processing || message.trim().length < 10}>
              <Send size={13} /> {busy ? 'Enviando…' : 'Enviar reporte'}
            </button>
            <p className="fineprint center">El reporte se envía junto con la versión de la app y tu SteamID si tienes sesión iniciada.</p>
          </>
        )}
      </div>
    </div>
  );
}
