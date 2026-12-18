import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { api } from './api';
import { AlertCircle, Check, Copy, ExternalLink, Heart, X } from 'lucide-react';
import { fmtMoney } from './format';

const Ctx = createContext<any>(null);
export function useApp() {
  return useContext(Ctx);
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [supportOpen, setSupportOpen] = useState(false);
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

  const recordSupport = useCallback(async (amountCents: number, method: string) => {
    const res = await api('/api/support/thanks', { method: 'POST', body: { amountCents, method } });
    await refreshMe();
    return res;
  }, [refreshMe]);

  return (
    <Ctx.Provider value={{ me, setMe, refreshMe, loading, toast, supportOpen, setSupportOpen, openSupport, recordSupport }}>
      {children}
      {supportOpen && <SupportModal onClose={() => setSupportOpen(false)} recordSupport={recordSupport} toast={toast} />}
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
        info.yape && { key: 'yape', label: 'Yape', value: info.yape },
        info.plin && { key: 'plin', label: 'Plin', value: info.plin },
        info.paypal && { key: 'paypal', label: 'PayPal', href: info.paypal },
        info.kofi && { key: 'kofi', label: 'Ko-fi', href: info.kofi },
      ].filter(Boolean)
    : [];
  const configured = methods.length > 0;
  const primaryMethod = configured ? methods[0].key : 'simulado';

  async function support() {
    setBusy(true);
    try {
      const res = await recordSupport(amount, primaryMethod);
      setDone(res);
      toast('¡Gracias por apoyar a Güire!');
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
      <div className="modal support-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="icon-btn modal-close" onClick={onClose} aria-label="Cerrar"><X size={17} /></button>
        {done ? (
          <div className="thanks-box">
            <div className="kicker gold">GRACIAS</div>
            <h2>¡Gracias por apoyar a Güire!</h2>
            <p className="modal-lead">
              Tu apoyo de {fmtMoney(amount)} ayuda a mantener el proyecto vivo y gratuito para todos.
              {done.totalCents ? ` Llevas ${fmtMoney(done.totalCents)} en total.` : ''}
            </p>
            <button className="btn btn-primary btn-block" onClick={onClose} style={{ marginTop: 16 }}>Cerrar</button>
          </div>
        ) : (
          <>
            <div className="kicker gold">APOYO VOLUNTARIO</div>
            <h2 className="modal-title">Güire es gratis, para siempre.</h2>
            <p className="modal-lead">
              Sin planes, sin candados y con todas las funciones libres. Si Güire te sirve, puedes apoyar al creador para mantener el proyecto vivo.
            </p>
            <div className="support-amounts">
              {AMOUNTS.map((a) => (
                <button type="button" key={a} className={`amount-option ${amount === a ? 'sel' : ''}`} onClick={() => setAmount(a)}>
                  {fmtMoney(a)}
                </button>
              ))}
            </div>
            {configured ? (
              <div className="support-methods">
                {methods.map((m) => (
                  <div className="support-method-row" key={m.key}>
                    <div className="sm-info"><b>{m.label}</b><span>{m.value || 'Abrir enlace para donar'}</span></div>
                    {m.value ? (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => copyText(m.value, m.label)}><Copy size={12} /> Copiar</button>
                    ) : (
                      <a className="btn btn-ghost btn-sm" href={m.href} target="_blank" rel="noreferrer">Abrir <ExternalLink size={12} /></a>
                    )}
                  </div>
                ))}
                <p className="fineprint">
                  Envía tu apoyo por el método que prefieras y pulsa el botón para registrarlo.{info.name ? ` A nombre de ${info.name}.` : ''}
                </p>
              </div>
            ) : (
              <div className="support-note">
                Aún no hay métodos de donación configurados por el creador. Tu apoyo se registrará de forma simbólica; cuando se configuren Yape, Plin, PayPal o Ko-fi, aparecerán aquí.
              </div>
            )}
            <button type="button" className="btn btn-gold btn-block" onClick={support} disabled={busy || !info}>
              <Heart size={13} fill="currentColor" /> {busy ? 'Registrando…' : configured ? `Ya apoyé · registrar ${fmtMoney(amount)}` : `Registrar apoyo simbólico · ${fmtMoney(amount)}`}
            </button>
            <p className="fineprint center">Donación totalmente opcional. Güire no bloquea ninguna función.</p>
          </>
        )}
      </div>
    </div>
  );
}
