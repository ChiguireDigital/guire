import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { api } from './api';
import { AlertCircle, Check, Copy, ExternalLink, X } from 'lucide-react';
import { useI18n } from './i18n';
import { openExternal, syncWidgetAuth } from './external';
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
      syncWidgetAuth(true);
      return d;
    } catch {
      setMe(null);
      syncWidgetAuth(false);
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

  return (
    <Ctx.Provider value={{ me, setMe, refreshMe, loading, toast, supportOpen, setSupportOpen, openSupport, feedbackOpen, setFeedbackOpen, openFeedback }}>
      {children}
      {supportOpen && <SupportModal onClose={() => setSupportOpen(false)} toast={toast} />}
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

function SupportModal({ onClose, toast }: { onClose: () => void; toast: (t: string, k?: 'ok' | 'err') => void }) {
  const { t } = useI18n();
  const [info, setInfo] = useState<any>(null);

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

  function copyText(text: string, label: string) {
    navigator.clipboard?.writeText(text).then(() => toast(t('common.copied', { label }))).catch(() => {});
  }

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal support-modal" role="dialog" aria-modal="true" aria-labelledby="support-title" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="icon-btn modal-close" onClick={onClose} aria-label={t('common.close')}><X size={17} /></button>
        <div className="kicker gold">{t('support.kicker')}</div>
        <h2 id="support-title" className="modal-title">{t('support.title')}</h2>
        <p className="modal-lead">{t('support.lead')}</p>
        {configured ? (
          <div className="support-methods">
            {methods.map((m) => (
              <div className="support-method-row" key={m.key}>
                <div className="sm-info"><b>{m.label}</b><span>{m.kind === 'phone' ? m.value : String(m.value || '').replace(/^https?:\/\//, '')}</span></div>
                {m.kind === 'phone' ? (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => copyText(m.value, m.label)}><Copy size={12} /> {t('support.copy')}</button>
                ) : (
                  <a className="btn btn-ghost btn-sm" href={m.value} target="_blank" rel="noreferrer" onClick={(e) => openExternal(m.value, e)}>{t('support.open')} <ExternalLink size={12} /></a>
                )}
              </div>
            ))}
            <p className="fineprint">
              {info.name ? t('support.fineprintName', { name: info.name }) : t('support.fineprint')}
            </p>
          </div>
        ) : (
          <div className="support-note">{t('support.note')}</div>
        )}
        <p className="fineprint center">{t('support.optionalFineprint')}</p>
      </div>
    </div>
  );
}
