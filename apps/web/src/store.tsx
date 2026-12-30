import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { api, clearApiCache, prefetchApi, setUnauthorizedHandler } from './api';
import { AlertCircle, Check, ExternalLink, Heart, X } from 'lucide-react';
import { useI18n } from './i18n';
import { openExternal, syncWidgetAuth } from './external';
import FeedbackModal from './components/FeedbackModal';
import Modal from './components/Modal';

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
  const refreshMe = useCallback(async (fresh = true) => {
    try {
      // First boot call passes fresh=false so it can reuse the /api/me request prefetched while the
      // preferences were loading; explicit refreshes (fresh=true) always bypass the 15 s cache.
      const d = await api('/api/me', fresh ? { fresh: true } : {});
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
    refreshMe(false).then((d) => {
      // Landing on Home: start the dashboard right away so its compute overlaps the lazy Home chunk.
      if (d && typeof window !== 'undefined' && window.location.pathname === '/') prefetchApi('/api/dashboard');
    }).finally(() => setLoading(false));
  }, [refreshMe]);

  const toastTimers = useRef<Map<string, number>>(new Map());
  useEffect(() => () => {
    for (const timer of toastTimers.current.values()) window.clearTimeout(timer);
    toastTimers.current.clear();
  }, []);
  const toast = useCallback((text: string, kind: 'ok' | 'err' = 'ok', opts: { id?: string; durationMs?: number } = {}) => {
    // A caller-provided id replaces the previous toast in place (for example while adding several
    // list games in a row) so notifications never pile up over an open modal. Keep at most 3.
    const id = opts.id ? String(opts.id) : Math.random().toString(36).slice(2);
    const previous = toastTimers.current.get(id);
    if (previous) window.clearTimeout(previous);
    setToasts((t) => [...t.filter((x) => x.id !== id), { id, text, kind }].slice(-3));
    const timer = window.setTimeout(() => {
      setToasts((t) => t.filter((x) => x.id !== id));
      toastTimers.current.delete(id);
    }, opts.durationMs ?? 3600);
    toastTimers.current.set(id, timer);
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
      <div className="toasts" role="status" aria-live="polite" aria-atomic="false">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`} role={t.kind === 'err' ? 'alert' : 'status'}>
            {t.kind === 'err' ? <AlertCircle size={15} aria-hidden="true" /> : <Check size={15} aria-hidden="true" />}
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

  const methods: any[] = info && info.kofi
    ? [{ key: 'kofi', label: 'Ko-fi', value: info.kofi }]
    : [];
  const configured = methods.length > 0;

  return (
    <Modal className="support-modal" labelledBy="support-title" onClose={onClose}>
      <button type="button" className="icon-btn modal-close" onClick={onClose} aria-label={t('common.close')}><X size={17} /></button>
      <div className="kicker gold">{t('support.kicker')}</div>
      <h2 id="support-title" className="modal-title">{t('support.title')}</h2>
      <p className="modal-lead">{t('support.lead')}</p>
      {configured ? (
        <div className="support-methods">
          {methods.map((m) => (
            <div className="support-method-row" key={m.key}>
              <div className="sm-info"><b>{m.label}</b><span>{String(m.value || '').replace(/^https?:\/\//, '')}</span></div>
              <a className="btn btn-gold btn-sm" href={m.value} target="_blank" rel="noreferrer" onClick={(e) => openExternal(m.value, e)}><Heart size={13} fill="currentColor" aria-hidden="true" /> {t('support.open')} <ExternalLink size={12} /></a>
            </div>
          ))}
          <p className="fineprint">
            {info.name ? t('support.fineprintName', { name: info.name }) : t('support.fineprint')}
          </p>
        </div>
      ) : !info ? (
        <div className="support-note">{t('settings.supportLoading')}</div>
      ) : (
        <div className="support-note">{t('support.note')}</div>
      )}
      <p className="fineprint center">{t('support.optionalFineprint')}</p>
    </Modal>
  );
}
