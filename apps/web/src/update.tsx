import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { APP_VERSION } from './version';
import { useI18n } from './i18n';

type TFunc = (key: string, vars?: Record<string, string | number>) => string;

export type UpdatePhase = 'idle' | 'checking' | 'up-to-date' | 'available' | 'downloading' | 'restarting' | 'error';
export type UpdateState = {
  phase: UpdatePhase;
  version?: string | null;
  progress?: number | null;
  error?: string | null;
  checkedAt?: number;
};

type UpdateCtxValue = {
  supported: boolean;
  state: UpdateState;
  busy: boolean;
  checkAndUpdate: () => Promise<void>;
};

const Ctx = createContext<UpdateCtxValue | null>(null);

export function useUpdate(): UpdateCtxValue {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useUpdate fuera de UpdateProvider');
  return ctx;
}

export function isTauriApp(): boolean {
  return typeof window !== 'undefined' && !!(window as any).__TAURI_INTERNALS__;
}

export function updateButtonLabel(state: UpdateState, t: TFunc): string {
  switch (state.phase) {
    case 'checking': return t('update.checking');
    case 'up-to-date': return t('update.upToDate');
    case 'available': return t('update.available', { version: state.version || '' });
    case 'downloading': return state.progress ? t('update.downloadingPct', { n: state.progress }) : t('update.downloading');
    case 'restarting': return t('update.restarting');
    case 'error': return t('update.retry');
    default: return t('update.update');
  }
}

export function updateStatusText(state: UpdateState, t: TFunc): string {
  switch (state.phase) {
    case 'checking': return t('update.statusChecking');
    case 'up-to-date': return t('update.statusUpToDate', { version: APP_VERSION });
    case 'available': return t('update.statusAvailable', { version: state.version || '' });
    case 'downloading': return t('update.statusDownloading', { version: state.version || '' });
    case 'restarting': return t('update.statusRestarting');
    case 'error': return state.error || t('update.errDefault');
    default: return t('update.statusIdle');
  }
}

const sleep = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

function friendlyUpdateError(e: any, t: TFunc): string {
  const raw = String(e?.message || e || '').replace(/^Error:\s*/i, '').trim();
  if (/network|fetch|dns|connect|timed? ?out|timeout|offline|unreachable/i.test(raw)) {
    return t('update.errNetwork');
  }
  if (/signature|firma|verify/i.test(raw)) {
    return t('update.errSignature');
  }
  return raw ? raw.slice(0, 180) : t('update.errRetry');
}

export function UpdateProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const supported = useMemo(() => isTauriApp(), []);
  const [state, setState] = useState<UpdateState>({ phase: 'idle' });
  const busyRef = useRef(false);
  const busy = state.phase === 'checking' || state.phase === 'available' || state.phase === 'downloading' || state.phase === 'restarting';

  const checkAndUpdate = useCallback(async () => {
    if (!supported || busyRef.current) return;
    busyRef.current = true;
    setState({ phase: 'checking' });
    let update: any = null;
    try {
      const { check } = await import('@tauri-apps/plugin-updater');
      update = await check({ timeout: 20000 });
      if (!update) {
        setState({ phase: 'up-to-date', version: APP_VERSION, checkedAt: Date.now() });
        return;
      }
      const nextVersion = String(update.version || '');
      setState({ phase: 'available', version: nextVersion });
      await sleep(700);

      let total = 0;
      let downloaded = 0;
      setState({ phase: 'downloading', version: nextVersion, progress: 0 });
      await update.download((event: any) => {
        if (event?.event === 'Started') {
          total = Number(event.data?.contentLength || 0);
        } else if (event?.event === 'Progress') {
          downloaded += Number(event.data?.chunkLength || 0);
          const pct = total > 0 ? Math.max(1, Math.min(99, Math.round((downloaded / total) * 100))) : null;
          setState((prev) => prev.phase === 'downloading' ? { ...prev, progress: pct ?? prev.progress ?? 0 } : prev);
        } else if (event?.event === 'Finished') {
          setState({ phase: 'restarting', version: nextVersion, progress: 100 });
        }
      }, { timeout: 180000 });

      // En Windows, install() lanza el instalador y sale con std::process::exit(0). El Job Object
      // KILL_ON_JOB_CLOSE del shell mata automáticamente al sidecar Node al morir el proceso, así que
      // el instalador puede reemplazar node.exe y Güire.exe sin archivos bloqueados.
      setState((prev) => prev.phase === 'restarting' ? prev : { phase: 'restarting', version: nextVersion, progress: 100 });
      await update.install({ restartAfterInstall: true });

      // En Windows install cierra Güire y el instalador lo vuelve a abrir; en otras plataformas relanzamos.
      try {
        const { relaunch } = await import('@tauri-apps/plugin-process');
        await relaunch();
      } catch { /* la app se cerrará igualmente */ }
    } catch (e: any) {
      try { if (update?.close) await update.close(); } catch { /* noop */ }
      setState({ phase: 'error', error: friendlyUpdateError(e, t) });
    } finally {
      busyRef.current = false;
    }
  }, [supported, t]);

  const value = useMemo<UpdateCtxValue>(() => ({ supported, state, busy, checkAndUpdate }), [supported, state, busy, checkAndUpdate]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
