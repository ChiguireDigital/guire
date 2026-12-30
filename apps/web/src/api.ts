import { isWebApp } from './version';

type ApiOpts = { method?: string; body?: any; fresh?: boolean; signal?: AbortSignal; timeoutMs?: number };

/** Typed API error: HTTP status + stable backend code, or a network/timeout/abort category. */
export class ApiError extends Error {
  status: number;
  code: string;
  network: boolean;
  timeout: boolean;
  aborted: boolean;
  constructor(message: string, opts: { status?: number; code?: string; network?: boolean; timeout?: boolean; aborted?: boolean } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = opts.status ?? 0;
    this.code = opts.code ?? '';
    this.network = !!opts.network;
    this.timeout = !!opts.timeout;
    this.aborted = !!opts.aborted;
  }
}

type PersistEntry = { data: any; at: number; etag?: string | null };

const cache = new Map<string, { at: number; data: any }>();
const inflight = new Map<string, Promise<any>>();
const revalidating = new Set<string>();
const NO_CACHE = [/^\/api\/me\b/, /^\/api\/sync\/status\b/, /^\/api\/health\b/, /^\/api\/local\//, /^\/api\/live\b/, /^\/api\/web\/live\b/, /^\/api\/backups\b/];
const PERSIST_RE = [
  /^\/api\/games(\/|$)/, /^\/api\/dashboard$/, /^\/api\/collection(\/|$)/, /^\/api\/friends(\/|$)/,
  /^\/api\/achievements(\/|$)/, /^\/api\/profile(\/|$)/, /^\/api\/goals(\/|$)/, /^\/api\/lists(\/|$)/,
  /^\/api\/reviews\/mine\/keys$/, /^\/api\/catalog(\/|$)/, /^\/api\/playground(\/|$)/,
];
const PERSIST_PREFIX = 'guire_api_v1:';
const PERSIST_TTL_MS = 30 * 1000;
const PEEK_MAX_AGE_MS = 5 * 60 * 1000;
const DEFAULT_TIMEOUT_MS = 45000;

let apiUser: string | null = null;
try {
  if (typeof window !== 'undefined') apiUser = window.localStorage.getItem('guire_cache_user') || null;
} catch { /* noop */ }

export type ApiStatus = { offline: boolean; cached: boolean };
let apiStatus: ApiStatus = { offline: false, cached: false };
const statusListeners = new Set<() => void>();

export function subscribeApiStatus(cb: () => void): () => void {
  statusListeners.add(cb);
  return () => { statusListeners.delete(cb); };
}
export function getApiStatus(): ApiStatus { return apiStatus; }
function setApiStatus(patch: Partial<ApiStatus>): void {
  const next = { ...apiStatus, ...patch };
  if (next.offline === apiStatus.offline && next.cached === apiStatus.cached) return;
  apiStatus = next;
  for (const cb of statusListeners) { try { cb(); } catch { /* noop */ } }
}
export function markApiOffline(cached = true): void { setApiStatus({ offline: true, cached }); }
export function markApiOnline(): void { setApiStatus({ offline: false, cached: false }); }

/** Sets the signed-in user namespace for persistent read caches (clears old keys when the user changes). */
export function setApiCacheUser(steamid: string | null): void {
  const next = steamid ? String(steamid) : null;
  if (apiUser && next && apiUser !== next) clearPersistentCache();
  apiUser = next;
  try {
    if (next) window.localStorage.setItem('guire_cache_user', next);
    else window.localStorage.removeItem('guire_cache_user');
  } catch { /* noop */ }
}
export function getApiCacheUser(): string | null { return apiUser; }

function normCachePath(path: string): string {
  const [p, q] = path.split('?');
  if (!q) return p;
  const params = new URLSearchParams(q);
  params.delete('fresh');
  const rest = params.toString();
  return rest ? `${p}?${rest}` : p;
}
function persistKey(path: string): string {
  return `${PERSIST_PREFIX}${apiUser || ''}:${encodeURIComponent(normCachePath(path))}`;
}
function canPersist(path: string): boolean {
  if (!isWebApp() || !apiUser) return false;
  const clean = path.split('?')[0];
  return PERSIST_RE.some((re) => re.test(clean));
}
function readPersistEntry(path: string): PersistEntry | null {
  if (!canPersist(path)) return null;
  try {
    const raw = window.localStorage.getItem(persistKey(path));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.data || !Number.isFinite(Number(parsed.at))) return null;
    return { data: parsed.data, at: Number(parsed.at), etag: parsed.etag || null };
  } catch { return null; }
}
function writePersistEntry(path: string, data: any, etag?: string | null): void {
  if (!canPersist(path)) return;
  try {
    window.localStorage.setItem(persistKey(path), JSON.stringify({ data, at: Date.now(), etag: etag || null }));
  } catch {
    // Quota exceeded: drop the oldest persistent entries (never fail the request).
    try {
      const keys = Object.keys(window.localStorage).filter((k) => k.startsWith(`${PERSIST_PREFIX}${apiUser}:`));
      for (const key of keys) window.localStorage.removeItem(key);
      window.localStorage.setItem(persistKey(path), JSON.stringify({ data, at: Date.now(), etag: etag || null }));
    } catch { /* ignore */ }
  }
}
function deletePersistMatching(prefixes: string[]): void {
  if (typeof window === 'undefined' || !prefixes.length) return;
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (!key.startsWith(PERSIST_PREFIX)) continue;
      const tail = key.slice(key.indexOf(':', PERSIST_PREFIX.length) + 1);
      let path = '';
      try { path = decodeURIComponent(tail); } catch { path = tail; }
      if (prefixes.some((p) => path === p || path.startsWith(p))) window.localStorage.removeItem(key);
    }
  } catch { /* noop */ }
}
function clearPersistentCache(): void {
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (key.startsWith(PERSIST_PREFIX)) window.localStorage.removeItem(key);
    }
  } catch { /* noop */ }
}

function browserOffline(): boolean {
  try { return typeof navigator !== 'undefined' && (navigator as any).onLine === false; } catch { return false; }
}

let unauthorizedHandler: (() => void) | null = null;

/** Registers the global 401 handler (AppProvider clears the session so Protected redirects to /login). */
export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

/** Last in-memory (or persistent, for the active user) data to paint a screen instantly while revalidating. */
export function peekCache<T = any>(path: string): T | null {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at <= 60000) return hit.data as T;
  if (hit) cache.delete(path);
  const persisted = readPersistEntry(path);
  if (persisted && Date.now() - persisted.at <= PEEK_MAX_AGE_MS) return persisted.data as T;
  return null;
}

export function clearApiCache(): void {
  cache.clear();
  clearPersistentCache();
  try { window.localStorage.removeItem('guire_me_cache_v1'); } catch { /* noop */ }
}

/**
 * Starts a GET request in the background (and remembers it in the in-flight/cache maps) so the boot
 * sequence can overlap independent requests (prefs + session + home dashboard) instead of chaining them.
 */
export function prefetchApi(path: string): void {
  const cacheable = !NO_CACHE.some((re) => re.test(path));
  if (cacheable) {
    const hit = cache.get(path);
    if (hit && Date.now() - hit.at < 15000) return;
  }
  void api(path).catch(() => { /* the real caller handles errors */ });
}

/** Invalidates only the cached GET paths that start with any of the given prefixes. */
export function invalidateCache(prefixes: string[]): void {
  if (!prefixes.length) return;
  for (const key of [...cache.keys()]) {
    if (prefixes.some((p) => key === p || key.startsWith(p))) cache.delete(key);
  }
  deletePersistMatching(prefixes);
}

/**
 * Selective cache invalidation after a mutation (issue #19): unrelated screens keep their cached
 * data (no full cache.clear() on every POST/PUT/DELETE, and markSeen only drops challenge/live data).
 */
function invalidateForMutation(path: string): void {
  const p = path.split('?')[0];
  const api = p.match(/^\/api\/([^/]+)(?:\/([^/]+))?/);
  const section = api?.[1] || '';
  const second = api?.[2] || '';
  if (p === '/api/challenges/seen') {
    invalidateCache(['/api/challenges', '/api/live']);
    return;
  }
  if (p === '/api/account' || p === '/api/auth/logout') {
    cache.clear();
    clearPersistentCache();
    return;
  }
  if (p === '/api/sync') {
    invalidateCache(['/api/dashboard', '/api/live', '/api/games', '/api/achievements', '/api/friends', '/api/goals', '/api/collection', '/api/challenges', '/api/reviews', '/api/profile']);
    return;
  }
  if (section === 'profile') {
    invalidateCache(['/api/profile', '/api/reviews', '/api/friends']);
    return;
  }
  if (section === 'favorites') {
    invalidateCache(['/api/favorites', '/api/profile']);
    return;
  }
  if (section === 'goals') {
    invalidateCache(['/api/goals', '/api/dashboard']);
    return;
  }
  if (section === 'collection') {
    if (p.includes('/reviews')) invalidateCache(['/api/collection', '/api/reviews', '/api/profile', '/api/games/reviews']);
    else invalidateCache(['/api/collection', '/api/games', '/api/achievements', '/api/goals', '/api/dashboard', '/api/profile', '/api/reviews']);
    return;
  }
  if (section === 'games') {
    if (second === 'reviews') invalidateCache(['/api/games/reviews']);
    invalidateCache(['/api/games', '/api/reviews', '/api/profile', '/api/achievements', '/api/dashboard']);
    return;
  }
  if (section === 'import' || section === 'review-import') {
    invalidateCache(['/api/collection', '/api/games', '/api/achievements', '/api/goals', '/api/reviews', '/api/profile', '/api/dashboard', '/api/catalog']);
    return;
  }
  if (section === 'feedback' || section === 'support') return;
  if (section === 'backups') {
    invalidateCache(['/api/backups', '/api/dashboard', '/api/games', '/api/achievements', '/api/friends', '/api/goals', '/api/collection', '/api/challenges', '/api/reviews', '/api/profile', '/api/live']);
    return;
  }
  if (section) invalidateCache([`/api/${section}`]);
}

function dispatchApiRevalidated(path: string, data: any, changed: boolean): void {
  try {
    window.dispatchEvent(new CustomEvent('guire:api-revalidated', { detail: { path: normCachePath(path), data, changed } }));
  } catch { /* noop */ }
}

async function revalidatePersistent(path: string, entry: PersistEntry): Promise<void> {
  const key = normCachePath(path);
  if (revalidating.has(key) || browserOffline()) return;
  revalidating.add(key);
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20000);
    const headers: Record<string, string> = {};
    if (entry.etag) headers['If-None-Match'] = entry.etag;
    let res: Response;
    try {
      res = await fetch(path, { method: 'GET', credentials: 'include', headers, cache: 'no-store', signal: ctrl.signal });
    } catch {
      setApiStatus({ offline: browserOffline(), cached: true });
      return;
    } finally { clearTimeout(timer); }
    if (res.status === 304) {
      const at = Date.now();
      writePersistEntry(path, entry.data, entry.etag);
      cache.set(path, { at, data: entry.data });
      setApiStatus({ offline: false, cached: false });
      dispatchApiRevalidated(path, entry.data, false);
      return;
    }
    if (res.status === 401) {
      cache.clear();
      try { unauthorizedHandler?.(); } catch { /* noop */ }
      return;
    }
    if (!res.ok) return;
    const data = await res.json().catch(() => null);
    if (data == null) return;
    const etag = res.headers.get('etag') || null;
    cache.set(path, { at: Date.now(), data });
    writePersistEntry(path, data, etag);
    setApiStatus({ offline: false, cached: false });
    dispatchApiRevalidated(path, data, true);
  } finally {
    revalidating.delete(key);
  }
}

export async function api<T = any>(path: string, opts: ApiOpts = {}): Promise<T> {
  const method = (opts.method || 'GET').toUpperCase();
  const cacheable = method === 'GET' && !NO_CACHE.some((re) => re.test(path));
  if (cacheable && !opts.fresh) {
    const hit = cache.get(path);
    if (hit && Date.now() - hit.at < 15000) return hit.data as T;
    const persisted = readPersistEntry(path);
    if (persisted) {
      cache.set(path, { at: Date.now(), data: persisted.data });
      const age = Date.now() - persisted.at;
      const offline = browserOffline();
      if (offline) {
        setApiStatus({ offline: true, cached: true });
      } else if (age < PERSIST_TTL_MS) {
        setApiStatus({ offline: false, cached: false });
      } else {
        setApiStatus({ offline: false, cached: true });
        void revalidatePersistent(path, persisted);
      }
      return persisted.data as T;
    }
  }
  const canDedupe = method === 'GET' && !opts.fresh && !opts.signal;
  if (canDedupe) {
    const pending = inflight.get(path);
    if (pending) return pending as Promise<T>;
  }
  const run = (async (): Promise<T> => {
    const headers: Record<string, string> = {};
    let body: string | undefined;
    if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(opts.body);
    }
    const ctrl = new AbortController();
    let timedOut = false;
    let externallyAborted = false;
    const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const timer = timeoutMs > 0 ? setTimeout(() => { timedOut = true; ctrl.abort(); }, timeoutMs) : null;
    const onExternalAbort = () => { externallyAborted = true; ctrl.abort(); };
    if (opts.signal) {
      if (opts.signal.aborted) onExternalAbort();
      else opts.signal.addEventListener('abort', onExternalAbort, { once: true });
    }
    let res: Response;
    try {
      res = await fetch(path, { method, credentials: 'include', headers, body, signal: ctrl.signal, cache: opts.fresh ? 'no-store' : 'default' });
    } catch (e: any) {
      if (externallyAborted) throw new ApiError('aborted', { code: 'aborted', aborted: true });
      if (timedOut) throw new ApiError('timeout', { code: 'timeout', timeout: true });
      // Offline / network failure: fall back to the last persisted copy for this user when available.
      if (method === 'GET') {
        const fallback = readPersistEntry(path);
        setApiStatus({ offline: true, cached: !!fallback });
        if (fallback) {
          cache.set(path, { at: Date.now(), data: fallback.data });
          return fallback.data as T;
        }
        markApiOffline(false);
      }
      throw new ApiError('network', { code: 'network', network: true });
    } finally {
      if (timer) clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onExternalAbort);
    }
    let data: any = null;
    try { data = await res.json(); } catch { /* non-JSON response */ }
    if (!res.ok) {
      setApiStatus({ offline: false, cached: false });
      const unauthorized = res.status === 401;
      if (unauthorized) {
        cache.clear();
        if (path.split('?')[0] !== '/api/me') {
          try { unauthorizedHandler?.(); } catch { /* noop */ }
        }
      }
      const fallbackCode = unauthorized ? 'auth_required'
        : res.status === 403 ? 'forbidden'
        : res.status === 404 ? 'not_found'
        : res.status === 409 ? 'conflict'
        : res.status === 413 ? 'payload_too_large'
        : res.status === 429 ? 'rate_limited'
        : res.status >= 500 ? 'server_error'
        : res.status === 400 ? 'invalid_input'
        : 'error';
      const code = String(data?.code || (unauthorized ? 'auth_required' : fallbackCode));
      throw new ApiError(
        unauthorized ? 'unauthorized' : String(data?.message || data?.error || `Error ${res.status}`),
        { status: res.status, code },
      );
    }
    if (method !== 'GET') invalidateForMutation(path);
    else {
      if (cacheable) cache.set(path, { at: Date.now(), data });
      if (canPersist(path)) writePersistEntry(path, data, res.headers.get('etag') || null);
    }
    if (method === 'GET') setApiStatus({ offline: false, cached: false });
    return data as T;
  })();
  if (canDedupe) {
    inflight.set(path, run);
    try {
      return await run;
    } finally {
      inflight.delete(path);
    }
  }
  return run;
}
