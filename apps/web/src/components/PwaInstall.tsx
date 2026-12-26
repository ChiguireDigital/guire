import { useSyncExternalStore } from 'react';

/**
 * Installable web app (PWA) plumbing for Güire Web.
 * `beforeinstallprompt` is captured once at startup (apps/site/src/main.tsx calls initPwaInstall);
 * the More sheet and Settings read the state through usePwaInstall().
 * On iPhone/iPad Safari there is no prompt event, so the UI shows the Share → Add to Home Screen steps.
 */
type PwaState = {
  canInstall: boolean;
  standalone: boolean;
  ios: boolean;
};

let deferredPrompt: any = null;
let state: PwaState = { canInstall: false, standalone: false, ios: false };
const listeners = new Set<() => void>();
let started = false;

function emit() {
  for (const listener of listeners) listener();
}

function isStandalone(): boolean {
  try {
    if (window.matchMedia('(display-mode: standalone)').matches) return true;
    if (window.matchMedia('(display-mode: fullscreen)').matches) return true;
    return (navigator as any).standalone === true;
  } catch {
    return false;
  }
}

function isIosDevice(): boolean {
  const ua = navigator.userAgent || '';
  const iosUa = /iPad|iPhone|iPod/.test(ua);
  // iPadOS 13+ reports a desktop Macintosh UA but has touch points.
  const iPadOs = /Macintosh/.test(ua) && typeof document !== 'undefined' && 'ontouchend' in document;
  return (iosUa || iPadOs) && !isStandalone();
}

export function initPwaInstall(): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  state = { canInstall: false, standalone: isStandalone(), ios: isIosDevice() };
  window.addEventListener('beforeinstallprompt', (event: Event) => {
    event.preventDefault();
    deferredPrompt = event;
    state = { canInstall: true, standalone: false, ios: false };
    emit();
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    state = { canInstall: false, standalone: true, ios: false };
    emit();
  });
  try {
    const mq = window.matchMedia('(display-mode: standalone)');
    mq.addEventListener('change', () => {
      state = { ...state, standalone: isStandalone() };
      if (state.standalone) state.canInstall = false;
      emit();
    });
  } catch { /* noop */ }
  emit();
}

async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const promptEvent = deferredPrompt;
  if (!promptEvent) return 'unavailable';
  try {
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    deferredPrompt = null;
    const accepted = choice?.outcome === 'accepted';
    state = { ...state, canInstall: false, standalone: accepted ? true : state.standalone };
    emit();
    return accepted ? 'accepted' : 'dismissed';
  } catch {
    return 'unavailable';
  }
}

function subscribe(callback: () => void) {
  listeners.add(callback);
  return () => { listeners.delete(callback); };
}

export function usePwaInstall() {
  const snapshot = useSyncExternalStore(subscribe, () => state, () => state);
  return { ...snapshot, promptInstall };
}
