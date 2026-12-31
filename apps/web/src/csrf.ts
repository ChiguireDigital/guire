import { isWebApp } from './version';

/**
 * CSRF handshake for the local desktop API (issue #68).
 * The sidecar exposes a per-launch token on GET /api/health (the desktop shell's launch nonce
 * when present; otherwise a random per-process token). Cross-origin local pages cannot read
 * that response because the API sends no CORS headers, and browsers cannot send the custom
 * X-Guire-CSRF header on a simple cross-origin request without a preflight.
 */
let token: string | null = null;
let pending: Promise<string | null> | null = null;

export function resetCsrfToken(): void {
  token = null;
  pending = null;
}

async function getCsrfToken(force = false): Promise<string | null> {
  if (isWebApp()) return null;
  if (token && !force) return token;
  if (pending && !force) return pending;
  pending = (async () => {
    try {
      const res = await fetch('/api/health', { cache: 'no-store', credentials: 'same-origin' });
      if (!res.ok) return null;
      const data: any = await res.json().catch(() => null);
      const next = typeof data?.csrf === 'string' && data.csrf
        ? data.csrf
        : (typeof data?.nonce === 'string' && data.nonce ? data.nonce : null);
      token = next;
      return token;
    } catch {
      return null;
    } finally {
      pending = null;
    }
  })();
  return pending;
}

/** Returns the custom CSRF header for local API mutations (empty on G�ire Web). */
export async function csrfHeader(force = false): Promise<Record<string, string>> {
  const value = await getCsrfToken(force);
  return value ? { 'X-Guire-CSRF': value } : {};
}
