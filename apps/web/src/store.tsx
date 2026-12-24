import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { api, clearApiCache, setUnauthorizedHandler } from './api';
import { AlertCircle, Check, ExternalLink, X } from 'lucide-react';
import { useI18n } from './i18n';
import { openExternal, syncWidgetAuth } from './external';
import FeedbackModal from './components/FeedbackModal';

const Ctx = createContext<any>(null);
export function useApp() {
  return useContext(Ctx);
}

export function AppProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [me, setMe] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [supportOpen, setSupportOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [toasts, setToasts] = useState<any[]>([]);

  const hadSessionRef = useRef(false);
  const refreshMe = useCallback(async () => {
    try {
      const d = await api('/api/me', { fresh: true });
      setMe(d);
      hadSessionRef.current = true;
      syncWidgetAuth(true);
      return d;
    } catch (e: any) {
      // Only a real 401 means the session is gone. A network blip or a 5xx keeps the current session.
      if (e?.status === 401) {
        hadSessionRef.current = false;
        setMe(null);
        syncWidgetAuth(false);
      }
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

  // Global 401 handling: any real "session expired" response clears the session and lets Protected
  // redirect to /login. Never triggered by network errors or timeouts.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearApiCache();
      if (hadSessionRef.current) toast(t('errors.sessionExpired'), 'err');
      hadSessionRef.current = false;
      setMe(null);
      syncWidgetAuth(false);
    });
    return () => setUnauthorizedHandler(null);
  }, [toast, t]);

  const openSupport = useCallback(() => setSupportOpen(true), []);
  const openFeedback = useCallback(() => setFeedbackOpen(true), []);

  return (
    <Ctx.Provider value={{ me, setMe, refreshMe, loading, toast, supportOpen, setSupportOpen, openSupport, feedbackOpen, setFeedbackOpen, openFeedback }}>
      {children}
      {supportOpen && <SupportModal onClose={() => setSupportOpen(false)} />}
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

function SupportModal({ onClose }: { onClose: () => void }) {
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

  const methods: any[] = info && info.kofi
    ? [{ key: 'kofi', label: 'Ko-fi', value: info.kofi }]
    : [];
  const configured = methods.length > 0;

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
                <div className="sm-info"><b>{m.label}</b><span>{String(m.value || '').replace(/^https?:\/\//, '')}</span></div>
                <a className="btn btn-ghost btn-sm" href={m.value} target="_blank" rel="noreferrer" onClick={(e) => openExternal(m.value, e)}>{t('support.open')} <ExternalLink size={12} /></a>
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
