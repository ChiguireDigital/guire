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

const cache = new Map<string, { at: number; data: any }>();
const inflight = new Map<string, Promise<any>>();
const NO_CACHE = [/^\/api\/me\b/, /^\/api\/sync\/status\b/, /^\/api\/health\b/, /^\/api\/local\//, /^\/api\/live\b/, /^\/api\/backups\b/];
const DEFAULT_TIMEOUT_MS = 45000;

let unauthorizedHandler: (() => void) | null = null;

/** Registers the global 401 handler (AppProvider clears the session so Protected redirects to /login). */
export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

/** Last in-memory data to paint a screen instantly while revalidating. */
export function peekCache<T = any>(path: string): T | null {
  const hit = cache.get(path);
  if (!hit) return null;
  if (Date.now() - hit.at > 60000) {
    cache.delete(path);
    return null;
  }
  return hit.data as T;
}

export function clearApiCache(): void {
  cache.clear();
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
    // Collection detail reviews live under /api/collection/detail/...; collection edits also affect
    // the library lists, goals and achievements counts.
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
  if (section === 'feedback' || section === 'support') {
    return;
  }
  if (section === 'backups') {
    invalidateCache(['/api/backups', '/api/dashboard', '/api/games', '/api/achievements', '/api/friends', '/api/goals', '/api/collection', '/api/challenges', '/api/reviews', '/api/profile', '/api/live']);
    return;
  }
  // Fallback: drop only the same resource collection (for example /api/catalog/search).
  if (section) invalidateCache([`/api/${section}`]);
}

export async function api<T = any>(path: string, opts: ApiOpts = {}): Promise<T> {
  const method = (opts.method || 'GET').toUpperCase();
  const cacheable = method === 'GET' && !NO_CACHE.some((re) => re.test(path));
  if (cacheable && !opts.fresh) {
    const hit = cache.get(path);
    if (hit && Date.now() - hit.at < 15000) return hit.data as T;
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
      res = await fetch(path, { method, credentials: 'include', headers, body, signal: ctrl.signal });
    } catch (e: any) {
      if (externallyAborted) throw new ApiError('aborted', { code: 'aborted', aborted: true });
      if (timedOut) throw new ApiError('timeout', { code: 'timeout', timeout: true });
      throw new ApiError('network', { code: 'network', network: true });
    } finally {
      if (timer) clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onExternalAbort);
    }
    let data: any = null;
    try { data = await res.json(); } catch { /* non-JSON response */ }
    if (!res.ok) {
      const unauthorized = res.status === 401;
      if (unauthorized) {
        cache.clear();
        // /api/me handles its own 401 in refreshMe (for example right after an explicit sign-out).
        if (path.split('?')[0] !== '/api/me') {
          try { unauthorizedHandler?.(); } catch { /* noop */ }
        }
      }
      const fallbackCode = unauthorized ? 'auth_required'
        : res.status === 403 ? 'forbidden'
        : res.status === 404 ? 'not_found'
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
    else if (cacheable) cache.set(path, { at: Date.now(), data });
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
