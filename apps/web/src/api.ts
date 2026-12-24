type ApiOpts = { method?: string; body?: any; fresh?: boolean };

const cache = new Map<string, { at: number; data: any }>();
const NO_CACHE = [/^\/api\/me\b/, /^\/api\/sync\/status\b/, /^\/api\/health\b/, /^\/api\/local\//, /^\/api\/live\b/];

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

export async function api<T = any>(path: string, opts: ApiOpts = {}): Promise<T> {
  const method = (opts.method || 'GET').toUpperCase();
  const cacheable = method === 'GET' && !NO_CACHE.some((re) => re.test(path));
  if (cacheable && !opts.fresh) {
    const hit = cache.get(path);
    if (hit && Date.now() - hit.at < 15000) return hit.data as T;
  }
  const headers: Record<string, string> = {};
  let body: string | undefined;
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  const res = await fetch(path, { method, credentials: 'include', headers, body });
  let data: any = null;
  try { data = await res.json(); } catch { /* noop */ }
  if (!res.ok) {
    const unauthorized = res.status === 401;
    if (unauthorized) {
      cache.clear();
      // /api/me handles its own 401 in refreshMe (for example right after an explicit sign-out).
      if (path.split('?')[0] !== '/api/me') {
        try { unauthorizedHandler?.(); } catch { /* noop */ }
      }
    }
    const err: any = new Error(unauthorized ? 'unauthorized' : (data?.message || data?.error || `Error ${res.status}`));
    err.status = res.status;
    err.code = unauthorized ? 'unauthorized' : data?.error;
    throw err;
  }
  if (method !== 'GET') cache.clear();
  else if (cacheable) cache.set(path, { at: Date.now(), data });
  return data as T;
}
