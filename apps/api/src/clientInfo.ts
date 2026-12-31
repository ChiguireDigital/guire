import { APP_VERSION } from './env.ts';

/** Headers sent by the desktop app on every Cloud request so the admin panel can tell the
 *  connected client platform and the exact desktop version (used by /admin → linked accounts). */
export function desktopCloudHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const platform = process.platform || 'unknown';
  return {
    'x-guire-client': 'desktop',
    'x-guire-app-version': APP_VERSION,
    'x-guire-platform': platform,
    'user-agent': `Guire/${APP_VERSION} (${platform}; desktop)`,
    ...extra,
  };
}
