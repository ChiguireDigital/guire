import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { APP_VERSION } from './version';
import { useI18n } from './i18n';
import { updateErrorMessage } from './update-errors';
import {
  UPDATE_CHECK_INITIAL_DELAY_MS,
  UPDATE_CHECK_INTERVAL_MS,
  resolveAutoCheckState,
  updateButtonLabel,
  updateStatusText,
} from './update-logic';
import type { UpdateState } from './update-logic';

export { updateButtonLabel, updateStatusText } from './update-logic';
export type { UpdatePhase, UpdateState } from './update-logic';

type UpdateCtxValue = {
  supported: boolean;
  state: UpdateState;
  busy: boolean;
  checkAndUpdate: () => Promise<void>;
};

const Ctx = createContext<UpdateCtxValue | null>(null);

export function useUpdate(): UpdateCtxValue {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useUpdate outside UpdateProvider');
  return ctx;
}

export function isTauriApp(): boolean {
  return typeof window !== 'undefined' && !!(window as any).__TAURI_INTERNALS__;
}

const sleep = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

const CHECK_TIMEOUT_MS = 15000;
const CHECK_RETRY_DELAYS = [900, 2200];
const DOWNLOAD_TIMEOUT_MS = 180000;
const DOWNLOAD_RETRY_DELAYS = [800, 2000];

/** GitHub (and the mirror) can fail transiently; retry the manifest check before giving up. */
async function checkWithRetry(check: (options: { timeout: number }) => Promise<any>) {
  let lastError: any = null;
  for (let attempt = 0; attempt <= CHECK_RETRY_DELAYS.length; attempt++) {
    try {
      return await check({ timeout: CHECK_TIMEOUT_MS });
    } catch (e) {
      lastError = e;
      if (attempt < CHECK_RETRY_DELAYS.length) await sleep(CHECK_RETRY_DELAYS[attempt]);
    }
  }
  throw lastError;
}

/** Downloads with retries and resets progress when an attempt restarts. */
async function downloadWithRetry(
  update: any,
  nextVersion: string,
  setState: (value: UpdateState | ((prev: UpdateState) => UpdateState)) => void,
  notes: string | null = null,
) {
  let lastError: any = null;
  for (let attempt = 0; attempt <= DOWNLOAD_RETRY_DELAYS.length; attempt++) {
    let total = 0;
    let downloaded = 0;
    try {
      setState({ phase: 'downloading', version: nextVersion, progress: 0, notes });
      await update.download((event: any) => {
        if (event?.event === 'Started') {
          total = Number(event.data?.contentLength || 0);
        } else if (event?.event === 'Progress') {
          downloaded += Number(event.data?.chunkLength || 0);
          const pct = total > 0 ? Math.max(1, Math.min(99, Math.round((downloaded / total) * 100))) : null;
          setState((prev) => prev.phase === 'downloading' ? { ...prev, progress: pct ?? prev.progress ?? 0 } : prev);
        } else if (event?.event === 'Finished') {
          setState({ phase: 'restarting', version: nextVersion, progress: 100, notes });
        }
      }, { timeout: DOWNLOAD_TIMEOUT_MS });
      return;
    } catch (e) {
      lastError = e;
      if (attempt < DOWNLOAD_RETRY_DELAYS.length) {
        setState({ phase: 'downloading', version: nextVersion, progress: 0, notes });
        await sleep(DOWNLOAD_RETRY_DELAYS[attempt]);
      }
    }
  }
  throw lastError;
}

export function UpdateProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const supported = useMemo(() => isTauriApp(), []);
  const [state, setState] = useState<UpdateState>({ phase: 'idle' });
  const busyRef = useRef(false);
  const autoBusyRef = useRef(false);
  const busy = state.phase === 'checking' || state.phase === 'available' || state.phase === 'downloading' || state.phase === 'restarting';

  const checkAndUpdate = useCallback(async () => {
    if (!supported || busyRef.current) return;
    busyRef.current = true;
    setState({ phase: 'checking' });
    let update: any = null;
    try {
      const { check } = await import('@tauri-apps/plugin-updater');
      update = await checkWithRetry(check);
      if (!update) {
        setState({ phase: 'up-to-date', version: APP_VERSION, checkedAt: Date.now() });
        return;
      }
      const nextVersion = String(update.version || '');
      const notes = update?.body ? String(update.body).slice(0, 4000) : null;
      setState({ phase: 'available', version: nextVersion, notes });
      await sleep(700);

      await downloadWithRetry(update, nextVersion, setState as any, notes);

      // On Windows, install() launches the installer and exits with std::process::exit(0). The shell's
      // KILL_ON_JOB_CLOSE Job Object automatically kills the Node sidecar when the process dies, so
      // the installer can replace node.exe and Güire.exe without locked files.
      setState((prev) => prev.phase === 'restarting' ? prev : { phase: 'restarting', version: nextVersion, progress: 100, notes });
      await update.install({ restartAfterInstall: true });

      // On Windows, install closes Güire and the installer reopens it; on other platforms we relaunch.
      try {
        const { relaunch } = await import('@tauri-apps/plugin-process');
        await relaunch();
      } catch { /* the app will close anyway */ }
    } catch (e: any) {
      try { if (update?.close) await update.close(); } catch { /* noop */ }
      console.warn('[update] failed', e);
      setState({ phase: 'error', error: updateErrorMessage(String(e?.message || e || ''), t) });
    } finally {
      busyRef.current = false;
    }
  }, [supported, t]);

  const autoCheck = useCallback(async () => {
    if (!supported || busyRef.current || autoBusyRef.current) return;
    autoBusyRef.current = true;
    let update: any = null;
    try {
      const { check } = await import('@tauri-apps/plugin-updater');
      update = await checkWithRetry(check);
      const nextVersion = update ? String(update.version || '') : null;
      const notes = update?.body ? String(update.body).slice(0, 4000) : null;
      setState((prev) => resolveAutoCheckState(prev, nextVersion, APP_VERSION, Date.now(), notes));
    } catch (e) {
      // Background checks are silent: keep the current UI state if the request fails.
      console.warn('[update] background check failed', e);
    } finally {
      try { if (update?.close) await update.close(); } catch { /* noop */ }
      autoBusyRef.current = false;
    }
  }, [supported]);

  useEffect(() => {
    if (!supported) return;
    const initial = window.setTimeout(() => { void autoCheck(); }, UPDATE_CHECK_INITIAL_DELAY_MS);
    const timer = window.setInterval(() => { void autoCheck(); }, UPDATE_CHECK_INTERVAL_MS);
    const onVisible = () => { if (!document.hidden) void autoCheck(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [supported, autoCheck]);

  const value = useMemo<UpdateCtxValue>(() => ({ supported, state, busy, checkAndUpdate }), [supported, state, busy, checkAndUpdate]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
