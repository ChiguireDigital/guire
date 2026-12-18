import { invoke } from '@tauri-apps/api/core';

/** Opens an external http/https link in the system browser (Tauri blocks remote navigation inside the local webview). */
export function openExternal(url: string, event?: { preventDefault: () => void }): void {
  event?.preventDefault();
  if (!url || !/^https?:\/\//i.test(url)) return;
  if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
    void invoke('open_external', { url }).catch(() => {});
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

/** Tells the native tray thread whether a user is signed in, so the game widget stays hidden on the login screen. */
export function syncWidgetAuth(loggedIn: boolean): void {
  if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
    void invoke('set_widget_logged_in', { loggedIn }).catch(() => {});
  }
}
