import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { invoke } from '@tauri-apps/api/core';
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

type ReleaseInfo = { version?: string | null; body?: string | null };

const Ctx = createContext<UpdateCtxValue | null>(null);

export function useUpdate(): UpdateCtxValue {
  const ctx = useContext(Ctx);
  // Public web pages render without UpdateProvider (only the Tauri runtime needs it): expose the
  // inert desktop-updater state so Shell/Settings keep working with the Download app button.
  if (!ctx) return { supported: false, state: { phase: 'idle' }, busy: false, checkAndUpdate: async () => {} };
  return ctx;
}

export function isTauriApp(): boolean {
  return typeof window !== 'undefined' && !!(window as any).__TAURI_INTERNALS__;
}

const sleep = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

/** Tauri IPC is loaded on demand so the public web entry never downloads @tauri-apps/api. */
async function invokeCmd<T = any>(cmd: string, args?: Record<string, any>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return args === undefined ? invokeCmd<T>(cmd) : invokeCmd<T>(cmd, args);
}

const CHECK_RETRY_DELAYS = [900, 2200];

/**
 * GitHub (and the mirror) can fail transiently; retry the manifest check before giving up.
 * The updater runs in Rust (custom `update_check` command) so the remote UI never gets the
 * generic updater/process capabilities.
 */
async function checkWithRetry(): Promise<ReleaseInfo | null> {
  let lastError: any = null;
  for (let attempt = 0; attempt <= CHECK_RETRY_DELAYS.length; attempt++) {
    try {
      return await invokeCmd<ReleaseInfo | null>('update_check');
    } catch (e) {
      lastError = e;
      if (attempt < CHECK_RETRY_DELAYS.length) await sleep(CHECK_RETRY_DELAYS[attempt]);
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
    let unlisten: (() => void) | null = null;
    try {
      const update = await checkWithRetry();
      if (!update) {
        setState({ phase: 'up-to-date', version: APP_VERSION, checkedAt: Date.now() });
        return;
      }
      const nextVersion = String(update.version || '');
      const notes = update.body ? String(update.body).slice(0, 4000) : null;
      setState({ phase: 'available', version: nextVersion, notes });
      await sleep(700);

      setState({ phase: 'downloading', version: nextVersion, progress: 0, notes });
      // Progress events are emitted by the Rust `update_install` command (download + signature
      // verification + install). The command retries transient download errors itself.
      const { listen } = await import('@tauri-apps/api/event');
      let total = 0;
      let downloaded = 0;
      unlisten = await listen<any>('guire-update-progress', (event) => {
        const d = event.payload || {};
        if (d.event === 'reset' || d.event === 'retry') {
          total = 0;
          downloaded = 0;
          setState((prev) => prev.phase === 'downloading' ? { ...prev, progress: 0 } : prev);
          return;
        }
        if (d.event !== 'progress') return;
        if (Number(d.contentLength) > 0) total = Number(d.contentLength);
        downloaded += Number(d.chunkLength || 0);
        const pct = total > 0 ? Math.max(1, Math.min(99, Math.round((downloaded / total) * 100))) : null;
        setState((prev) => {
          if (prev.phase !== 'downloading') return prev;
          if (pct !== null && pct >= 99) return { phase: 'restarting', version: nextVersion, progress: 100, notes };
          return { ...prev, progress: pct ?? prev.progress ?? 0 };
        });
      });

      await invokeCmd('update_install');

      // On Windows the installer closes Güire and reopens it automatically. On other platforms the
      // command returns after installing, so relaunch explicitly.
      setState((prev) => prev.phase === 'restarting' ? prev : { phase: 'restarting', version: nextVersion, progress: 100, notes });
      try {
        await invokeCmd('relaunch_app');
      } catch { /* the app will close anyway */ }
    } catch (e: any) {
      console.warn('[update] failed', e);
      setState({ phase: 'error', error: updateErrorMessage(String(e?.message || e || ''), t) });
    } finally {
      try { unlisten?.(); } catch { /* noop */ }
      busyRef.current = false;
    }
  }, [supported, t]);

  const autoCheck = useCallback(async () => {
    if (!supported || busyRef.current || autoBusyRef.current) return;
    autoBusyRef.current = true;
    try {
      const update = await checkWithRetry();
      const nextVersion = update ? String(update.version || '') : null;
      const notes = update?.body ? String(update.body).slice(0, 4000) : null;
      setState((prev) => resolveAutoCheckState(prev, nextVersion, APP_VERSION, Date.now(), notes));
    } catch (e) {
      // Background checks are silent: keep the current UI state if the request fails.
      console.warn('[update] background check failed', e);
    } finally {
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
