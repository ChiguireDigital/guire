export const APP_VERSION = '1.2.13-next.11';
export const REPO_URL = 'https://github.com/ChiguireDigital/guire';
export const RELEASES_URL = `${REPO_URL}/releases/latest`;

/** True when the shared renderer is running inside Güire Web (apps/site) instead of the Tauri app. */
export function isWebApp(): boolean {
  return typeof document !== 'undefined' && document.documentElement.classList.contains('guire-web');
}
