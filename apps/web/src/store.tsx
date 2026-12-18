import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { api } from './api';
import { AlertCircle, Check, Copy, ExternalLink, Heart, X } from 'lucide-react';
import { fmtMoney } from './format';
import { useI18n } from './i18n';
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
      const d = await api('/api/me', { fresh: true });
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
  const { t } = useI18n();
  const [info, setInfo] = useState<any>(null);
  const [amount, setAmount] = useState(1000);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<any>(null);
  const [sentAmount, setSentAmount] = useState(1000);

  useEffect(() => {
    api('/api/support/info', { fresh: true }).then(setInfo).catch(() => setInfo({ configured: false }));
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
        info.paypal && { key: 'paypal', label: 'PayPal', value: info.paypal, kind: 'link' },
        info.kofi && { key: 'kofi', label: 'Ko-fi', value: info.kofi, kind: 'link' },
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
      toast(t('support.recordedToast'));
    } catch (e: any) {
      toast(e.message || t('support.errorToast'), 'err');
    } finally {
      setBusy(false);
    }
  }

  function copyText(text: string, label: string) {
    navigator.clipboard?.writeText(text).then(() => toast(t('common.copied', { label }))).catch(() => {});
  }

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal support-modal" role="dialog" aria-modal="true" aria-labelledby="support-title" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="icon-btn modal-close" onClick={onClose} aria-label={t('common.close')}><X size={17} /></button>
        {done ? (
          <div className="thanks-box">
            <div className="kicker gold">{t('support.thanksKicker')}</div>
            <h2 id="support-title">{t('support.thanksTitle')}</h2>
            <p className="modal-lead">
              {sentAmount > 0 ? t('support.thanksText', { amount: fmtMoney(sentAmount) }) : t('support.thanksTextNoAmount')}
              {done.totalCents ? t('support.thanksTotal', { total: fmtMoney(done.totalCents) }) : ''}
            </p>
            <button className="btn btn-primary btn-block" onClick={onClose} style={{ marginTop: 16 }}>{t('common.close')}</button>
          </div>
        ) : (
          <>
            <div className="kicker gold">{t('support.kicker')}</div>
            <h2 id="support-title" className="modal-title">{t('support.title')}</h2>
            <p className="modal-lead">{t('support.lead')}</p>
            {configured ? (
              <>
                {hasLocal && (
                  <>
                    <div className="fb-label">{t('support.amountLabel')}</div>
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
                      <div className="sm-info"><b>{m.label}</b><span>{m.kind === 'phone' ? m.value : String(m.value || '').replace(/^https?:\/\//, '')}</span></div>
                      {m.kind === 'phone' ? (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => copyText(m.value, m.label)}><Copy size={12} /> {t('support.copy')}</button>
                      ) : (
                        <a className="btn btn-ghost btn-sm" href={m.value} target="_blank" rel="noreferrer">{t('support.open')} <ExternalLink size={12} /></a>
                      )}
                    </div>
                  ))}
                  <p className="fineprint">
                    {info.name ? t('support.fineprintName', { name: info.name }) : t('support.fineprint')}
                  </p>
                </div>
              </>
            ) : (
              <div className="support-note">{t('support.note')}</div>
            )}
            <button type="button" className="btn btn-gold btn-block" onClick={support} disabled={busy || !info || !configured}>
              <Heart size={13} fill="currentColor" /> {busy ? t('support.registering') : configured ? (refAmount > 0 ? t('support.registeredAmount', { amount: fmtMoney(refAmount) }) : t('support.registered')) : t('support.unavailable')}
            </button>
            <p className="fineprint center">{t('support.optionalFineprint')}</p>
          </>
        )}
      </div>
    </div>
  );
}
