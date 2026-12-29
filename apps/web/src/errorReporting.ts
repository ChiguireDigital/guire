import { APP_VERSION, isWebApp } from './version';

/**
 * Lightweight operational error reporting for the web app (guire.app).
 * Sends only technical data (message, stack, route, app version, browser) to the web Worker, which
 * stores it in D1 `error_events` for 30 days and emails a throttled alert to soporte@guire.app.
 * Never includes query strings, form values, tokens or Steam credentials.
 */
type ReportKind = 'error' | 'unhandledrejection' | 'boundary';

const recent = new Map<string, number>();
let installed = false;

// Network/noise errors caused by connectivity, aborted requests or browser extensions are ignored.
const IGNORE_RE = /^(Script error\.?|ResizeObserver loop.*|Failed to fetch|NetworkError.*|Load failed|AbortError.*|The user aborted a request.*|Cancelled|Loading chunk .* failed|Importing a module script failed)/i;

function send(kind: ReportKind, message: string, stack: string) {
  try {
    if (!isWebApp() || typeof window === 'undefined') return;
    const msg = String(message || '').replace(/\s+/g, ' ').trim().slice(0, 400);
    if (!msg || IGNORE_RE.test(msg)) return;
    const route = (window.location.pathname || '/').split(/[?#]/)[0].slice(0, 160) || '/';
    const key = `${kind}|${route}|${msg.slice(0, 160)}`;
    const now = Date.now();
    if (recent.has(key) && now - (recent.get(key) || 0) < 60000) return;
    if (recent.size > 60) recent.clear();
    recent.set(key, now);
    const body = JSON.stringify({ kind, message: msg, stack: String(stack || '').slice(0, 1800), route, version: APP_VERSION });
    fetch('/api/telemetry/error', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      keepalive: true,
      credentials: 'same-origin',
    }).catch(() => {});
  } catch { /* reporting must never break the app */ }
}

function describeReason(reason: unknown): { message: string; stack: string } {
  if (reason && typeof reason === 'object') {
    const r = reason as { message?: unknown; stack?: unknown };
    return { message: String(r.message || reason), stack: String(r.stack || '') };
  }
  return { message: String(reason || ''), stack: '' };
}

/** Installs global window error listeners once (web target only; no-op on desktop). */
export function initErrorReporting(): void {
  if (installed || typeof window === 'undefined' || !isWebApp()) return;
  installed = true;
  window.addEventListener('error', (e) => {
    // Resource load errors bubble as plain Events without an error object; only report script errors.
    const err = (e as ErrorEvent).error;
    const message = (e as ErrorEvent).message || (err && (err as Error).message) || '';
    const filename = String((e as ErrorEvent).filename || '');
    if (!message) return;
    if (filename && !filename.startsWith(window.location.origin)) return;
    send('error', message, (err && (err as Error).stack) || '');
  });
  window.addEventListener('unhandledrejection', (e) => {
    const { message, stack } = describeReason((e as PromiseRejectionEvent).reason);
    send('unhandledrejection', message, stack);
  });
}

/** Called by the React ErrorBoundary with the render error and component stack. */
export function reportBoundaryError(error: Error, componentStack?: string | null): void {
  const stack = `${error?.stack || ''}${componentStack ? `\nComponent stack:${componentStack}` : ''}`;
  send('boundary', error?.message || String(error), stack);
}
