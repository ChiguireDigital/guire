import { Suspense, createContext, lazy, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { api, clearApiCache, prefetchApi, setUnauthorizedHandler, setApiCacheUser, markApiOffline, markApiOnline } from './api';
import { AlertCircle, Check } from 'lucide-react';
import { useI18n } from './i18n';
import { syncWidgetAuth } from './external';
const FeedbackModal = lazy(() => import('./components/FeedbackModal'));
const SupportModal = lazy(() => import('./components/SupportModal'));

const ME_CACHE_KEY = 'guire_me_cache_v1';
// Session-only personal snapshot cache (issue #70): cleared on sign-out and when the tab closes.
function readMeCache(): any {
  try {
    const raw = window.sessionStorage.getItem(ME_CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}
function writeMeCache(data: any): void {
  try { window.sessionStorage.setItem(ME_CACHE_KEY, JSON.stringify({ at: Date.now(), data })); } catch { /* noop */ }
}

const Ctx = createContext<any>(null);
export function useApp() {
  return useContext(Ctx);
}

export function AppProvider({ children }: { children: ReactNode }) {
  const { t, ensureFull } = useI18n();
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
      if (d && d.authenticated !== false && d.user) {
        setApiCacheUser(d.user.steamid64 || d.user.steamid ? String(d.user.steamid64 || d.user.steamid) : null);
        writeMeCache(d);
        setMe(d);
        hadSessionRef.current = true;
        markApiOnline();
        syncWidgetAuth(true);
        try { window.dispatchEvent(new CustomEvent('guire:session', { detail: { authenticated: true } })); } catch { /* noop */ }
        return d;
      }
      // Güire Web answers signed-out /api/me with 200 { authenticated:false } (no console 401).
      clearApiCache();
      hadSessionRef.current = false;
      setMe(null);
      markApiOnline();
      syncWidgetAuth(false);
      return null;
    } catch (e: any) {
      // Only a real 401 means the session is gone. A network blip or a 5xx keeps the current session.
      if (e?.status === 401) {
        clearApiCache();
        hadSessionRef.current = false;
        setMe(null);
        syncWidgetAuth(false);
        return null;
      }
      if (e?.network || e?.timeout) {
        markApiOffline(true);
        // Offline boot: restore the last signed-in snapshot so Home/Mis juegos can paint saved data.
        if (!fresh) {
          try {
            const cached = readMeCache();
            if (cached?.data?.user) {
              setApiCacheUser(cached.data.user.steamid64 || cached.data.user.steamid ? String(cached.data.user.steamid64 || cached.data.user.steamid) : null);
              setMe(cached.data);
              hadSessionRef.current = true;
              syncWidgetAuth(true);
              try { window.dispatchEvent(new CustomEvent('guire:session', { detail: { authenticated: true } })); } catch { /* noop */ }
              return cached.data;
            }
          } catch { /* ignore corrupt cache */ }
        }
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
  // Public login can open the report dialog before the full locale chunk is needed: load it first.
  const openFeedback = useCallback(() => {
    void ensureFull().catch(() => {}).finally(() => setFeedbackOpen(true));
  }, [ensureFull]);

  return (
    <Ctx.Provider value={{ me, setMe, refreshMe, loading, toast, supportOpen, setSupportOpen, openSupport, feedbackOpen, setFeedbackOpen, openFeedback }}>
      {children}
      <Suspense fallback={null}>
        {supportOpen && <SupportModal onClose={() => setSupportOpen(false)} />}
        {feedbackOpen && <FeedbackModal onClose={() => setFeedbackOpen(false)} />}
      </Suspense>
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
