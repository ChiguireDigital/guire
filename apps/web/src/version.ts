export const APP_VERSION = '1.2.13-next.41';
export const REPO_URL = 'https://github.com/ChiguireDigital/guire';
export const RELEASES_URL = `${REPO_URL}/releases/latest`;

declare const __WEB_VERSION__: string | undefined;

/** True when the shared renderer is running inside Güire Web (apps/site) instead of the Tauri app. */
export function isWebApp(): boolean {
  return typeof document !== 'undefined' && document.documentElement.classList.contains('guire-web');
}

/** Web build version injected from apps/site/package.json (single source of truth); desktop keeps APP_VERSION. */
export const WEB_VERSION = typeof __WEB_VERSION__ === 'string' && __WEB_VERSION__ ? __WEB_VERSION__ : 'dev';

/** The version the user should see in the UI: web version on guire.app, desktop app version in Tauri. */
export function displayVersion(): string {
  return isWebApp() ? WEB_VERSION : APP_VERSION;
}
