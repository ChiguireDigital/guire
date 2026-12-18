import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { api } from './api';
import { AlertCircle, Check, Copy, ExternalLink, Heart, X } from 'lucide-react';
import { fmtMoney } from './format';
import FeedbackModal from './components/FeedbackModal';

const Ctx = createContext<any>(null);
export function useApp() {
  return useContext(Ctx);
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [supportOpen, setSupportOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [toasts, setToasts] = useState<any[]>([]);

  const refreshMe = useCallback(async () => {
    try {
      const d = await api('/api/me');
      setMe(d);
      return d;
    } catch {
      setMe(null);
      return null;
    }
  }, []);

  useEffect(() => {
    refreshMe().finally(() => setLoading(false));
  }, [refreshMe]);

  const toast = useCallback((text: string, kind: 'ok' | 'err' = 'ok') => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t, { id, text, kind }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4000);
  }, []);

  const openSupport = useCallback(() => setSupportOpen(true), []);
  const openFeedback = useCallback(() => setFeedbackOpen(true), []);

  const recordSupport = useCallback(async (amountCents: number, method: string) => {
    const res = await api('/api/support/thanks', { method: 'POST', body: { amountCents, method } });
    await refreshMe();
    return res;
  }, [refreshMe]);

  return (
    <Ctx.Provider value={{ me, setMe, refreshMe, loading, toast, supportOpen, setSupportOpen, openSupport, recordSupport, feedbackOpen, setFeedbackOpen, openFeedback }}>
      {children}
      {supportOpen && <SupportModal onClose={() => setSupportOpen(false)} recordSupport={recordSupport} toast={toast} />}
      {feedbackOpen && <FeedbackModal onClose={() => setFeedbackOpen(false)} />}
      <div className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            {t.kind === 'err' ? <AlertCircle size={15} /> : <Check size={15} />}
            <span>{t.text}</span>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

const AMOUNTS = [500, 1000, 2000, 3000];

function SupportModal({ onClose, recordSupport, toast }: { onClose: () => void; recordSupport: (c: number, m: string) => Promise<any>; toast: (t: string, k?: 'ok' | 'err') => void }) {
  const [info, setInfo] = useState<any>(null);
  const [amount, setAmount] = useState(1000);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<any>(null);
  const [sentAmount, setSentAmount] = useState(1000);

  useEffect(() => {
    api('/api/support/info').then(setInfo).catch(() => setInfo({ configured: false }));
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onClose(); }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const methods: any[] = info
    ? [
        info.yape && { key: 'yape', label: 'Yape', value: info.yape, kind: 'phone' },
        info.plin && { key: 'plin', label: 'Plin', value: info.plin, kind: 'phone' },
        info.paypal && { key: 'paypal', label: 'PayPal', href: info.paypal, kind: 'link' },
        info.kofi && { key: 'kofi', label: 'Ko-fi', href: info.kofi, kind: 'link' },
      ].filter(Boolean)
    : [];
  const configured = methods.length > 0;
  const hasLocal = methods.some((m) => m.kind === 'phone');
  const primaryMethod = configured ? methods[0].key : 'simulado';
  const refAmount = hasLocal ? amount : 0;

  async function support() {
    setBusy(true);
    try {
      setSentAmount(refAmount);
      const res = await recordSupport(refAmount, primaryMethod);
      setDone(res);
      toast('Gracias por tu apoyo.');
    } catch (e: any) {
      toast(e.message || 'No se pudo registrar el apoyo', 'err');
    } finally {
      setBusy(false);
    }
  }

  function copyText(text: string, label: string) {
    navigator.clipboard?.writeText(text).then(() => toast(`${label} copiado`)).catch(() => {});
  }

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal support-modal" role="dialog" aria-modal="true" aria-labelledby="support-title" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="icon-btn modal-close" onClick={onClose} aria-label="Cerrar"><X size={17} /></button>
        {done ? (
          <div className="thanks-box">
            <div className="kicker gold">GRACIAS</div>
            <h2 id="support-title">Gracias por tu apoyo.</h2>
            <p className="modal-lead">
              {sentAmount > 0 ? `Registramos tu apoyo de ${fmtMoney(sentAmount)}.` : 'Registramos tu apoyo.'} Tu contribución ayuda a mantener Güire.
              {done.totalCents ? ` Llevas ${fmtMoney(done.totalCents)} en total.` : ''}
            </p>
            <button className="btn btn-primary btn-block" onClick={onClose} style={{ marginTop: 16 }}>Cerrar</button>
          </div>
        ) : (
          <>
            <div className="kicker gold">APOYO AL PROYECTO</div>
            <h2 id="support-title" className="modal-title">Apoyar a Güire</h2>
            <p className="modal-lead">
              Güire es gratuito y todas las funciones están disponibles. Si quieres apoyar el proyecto, puedes usar cualquiera de estos medios.
            </p>
            {configured ? (
              <>
                {hasLocal && (
                  <>
                    <div className="fb-label">Monto de referencia</div>
                    <div className="support-amounts">
                      {AMOUNTS.map((a) => (
                        <button type="button" key={a} className={`amount-option ${amount === a ? 'sel' : ''}`} onClick={() => setAmount(a)}>
                          {fmtMoney(a)}
                        </button>
                      ))}
                    </div>
                  </>
                )}
                <div className="support-methods">
                  {methods.map((m) => (
                    <div className="support-method-row" key={m.key}>
                      <div className="sm-info"><b>{m.label}</b><span>{m.kind === 'phone' ? m.value : m.href.replace(/^https?:\/\//, '')}</span></div>
                      {m.kind === 'phone' ? (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => copyText(m.value, m.label)}><Copy size={12} /> Copiar</button>
                      ) : (
                        <a className="btn btn-ghost btn-sm" href={m.href} target="_blank" rel="noreferrer">Abrir <ExternalLink size={12} /></a>
                      )}
                    </div>
                  ))}
                  <p className="fineprint">
                    Envía tu apoyo por el medio que prefieras y pulsa el botón para registrarlo.{info.name ? ` A nombre de ${info.name}.` : ''}
                  </p>
                </div>
              </>
            ) : (
              <div className="support-note">
                Los medios de apoyo se publicarán aquí próximamente.
              </div>
            )}
            <button type="button" className="btn btn-gold btn-block" onClick={support} disabled={busy || !info || !configured}>
              <Heart size={13} fill="currentColor" /> {busy ? 'Registrando…' : configured ? (refAmount > 0 ? `Ya apoyé · registrar ${fmtMoney(refAmount)}` : 'Ya apoyé · registrar apoyo') : 'Apoyo aún no disponible'}
            </button>
            <p className="fineprint center">El apoyo es opcional y no desbloquea ninguna función.</p>
          </>
        )}
      </div>
    </div>
  );
}
