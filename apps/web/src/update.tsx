import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { APP_VERSION } from './version';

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

export function updateButtonLabel(state: UpdateState): string {
  switch (state.phase) {
    case 'checking': return 'Buscando…';
    case 'up-to-date': return 'Al día';
    case 'available': return `Nueva versión v${state.version || ''}`;
    case 'downloading': return state.progress ? `Descargando ${state.progress}%` : 'Descargando…';
    case 'restarting': return 'Reiniciando…';
    case 'error': return 'Reintentar';
    default: return 'Actualizar';
  }
}

export function updateStatusText(state: UpdateState): string {
  switch (state.phase) {
    case 'checking': return 'Consultando GitHub Releases…';
    case 'up-to-date': return `Tienes la última versión (v${APP_VERSION}).`;
    case 'available': return `Nueva versión v${state.version || ''} disponible. Iniciando descarga…`;
    case 'downloading': return `Descargando Güire v${state.version || ''} firmado desde GitHub.`;
    case 'restarting': return 'Instalando y reiniciando Güire. Tus datos se conservan.';
    case 'error': return state.error || 'No pudimos comprobar la actualización.';
    default: return 'Comprueba si hay una versión nueva.';
  }
}

const sleep = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

function friendlyUpdateError(e: any): string {
  const raw = String(e?.message || e || '').replace(/^Error:\s*/i, '').trim();
  if (/network|fetch|dns|connect|timed? ?out|timeout|offline|unreachable/i.test(raw)) {
    return 'Sin conexión con GitHub. Revisa tu internet e inténtalo de nuevo.';
  }
  if (/signature|firma|verify/i.test(raw)) {
    return 'La firma de la actualización no es válida. Descárgala manualmente desde GitHub Releases.';
  }
  return raw ? raw.slice(0, 180) : 'No pudimos comprobar la actualización. Inténtalo de nuevo.';
}

export function UpdateProvider({ children }: { children: ReactNode }) {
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

      // Detenemos el motor local (SQLite + sidecar Node) antes de instalar para que el instalador
      // pueda reemplazar node.exe y Güire.exe sin archivos bloqueados.
      setState((prev) => prev.phase === 'restarting' ? prev : { phase: 'restarting', version: nextVersion, progress: 100 });
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        await invoke('stop_backend');
      } catch { /* si ya no está disponible, el instalador cerrará la app igualmente */ }
      await update.install({ restartAfterInstall: true });

      // En Windows install cierra Güire y el instalador lo vuelve a abrir; en otras plataformas relanzamos.
      try {
        const { relaunch } = await import('@tauri-apps/plugin-process');
        await relaunch();
      } catch { /* la app se cerrará igualmente */ }
    } catch (e: any) {
      try { if (update?.close) await update.close(); } catch { /* noop */ }
      setState({ phase: 'error', error: friendlyUpdateError(e) });
    } finally {
      busyRef.current = false;
    }
  }, [supported]);

  const value = useMemo<UpdateCtxValue>(() => ({ supported, state, busy, checkAndUpdate }), [supported, state, busy, checkAndUpdate]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
