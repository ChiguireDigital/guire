import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, '../../..');

/** App data folder (in the installed app: %LOCALAPPDATA%\Guire\data; in development: apps/api/data) */
export const DATA_DIR = process.env.GUIRE_DATA_DIR || path.join(ROOT, 'apps/api/data');

export function loadEnvFile() {
  const candidates = [path.join(DATA_DIR, '.dev.vars'), path.join(ROOT, '.dev.vars')];
  for (const p of candidates) {
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (!m) continue;
      const val = m[2].replace(/^["']|["']$/g, '');
      if (!process.env[m[1]]) process.env[m[1]] = val;
    }
  }
}

loadEnvFile();

/** Güire Cloud (Cloudflare Worker): Steam proxy + synchronization. The installed app does not need its own API key. */
export const DEFAULT_CLOUD_URL = 'https://guire-cloud.chiguiredigital.workers.dev';

export const STEAM_API_KEY = process.env.STEAM_API_KEY || '';
export const CLOUD_URL = (process.env.GUIRE_CLOUD_URL || process.env.CLOUD_URL || DEFAULT_CLOUD_URL).replace(/\/$/, '');
export const PORT = Number(process.env.GUIRE_PORT || process.env.PORT || 8787);
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const RAW_HOST = process.env.GUIRE_HOST || process.env.HOST || '127.0.0.1';
/**
 * The local API only listens on loopback. Setting GUIRE_HOST=0.0.0.0 (or HOST) is not enough to
 * expose it on the LAN: a separate, explicit opt-in (GUIRE_ALLOW_NON_LOOPBACK=1) is required.
 */
export const HOST_FORCED_LOOPBACK = !LOOPBACK_HOSTS.has(RAW_HOST) && process.env.GUIRE_ALLOW_NON_LOOPBACK !== '1';
export const HOST = HOST_FORCED_LOOPBACK ? '127.0.0.1' : RAW_HOST;
export const BASE_URL = process.env.BASE_URL || `http://${HOST || 'localhost'}:${PORT}`;
export const WEB_DIST = process.env.GUIRE_WEB_DIST || path.join(ROOT, 'apps/web/dist');
export const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'guire.db');
/** Default/fallback time zone for legacy data and older clients. The effective zone is a user preference. */
export const TZ = 'America/Lima';
export const APP_VERSION = '1.2.13-next.42';
