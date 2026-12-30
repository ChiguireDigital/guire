/**
 * Single web poller (mounted inside the authenticated Shell): one aggregated
 * GET /api/web/live every 12 s while the tab is visible, and zero timers while hidden.
 * Replaces the old separate Home /api/live, NotificationsBell summary and Shell challenges timers.
 */
import { useEffect } from 'react';
import { useApp } from '../store';
import { isWebApp } from '../version';

export default function WebLive() {
  const { me } = useApp();
  const active = isWebApp() && !!me;
  useEffect(() => {
    if (!active) return;
    let alive = true;
    let inFlight = false;
    let abort: AbortController | null = null;
    let lastFingerprint = '';
    async function tick() {
      if (!alive || inFlight || document.visibilityState !== 'visible') return;
      inFlight = true;
      abort = new AbortController();
      try {
        const r = await fetch('/api/web/live', { cache: 'no-store', credentials: 'include', signal: abort.signal });
        if (!r.ok) return;
        const d = await r.json().catch(() => null);
        if (!alive || !d) return;
        const fp = JSON.stringify({
          recent: d.recentSessions || null,
          friends: d.friendSessions || null,
          challenges: d.challengeSummary?.unread || null,
          notifications: d.notificationsSummary?.unread ?? null,
        });
        if (fp === lastFingerprint) return;
        lastFingerprint = fp;
        window.dispatchEvent(new CustomEvent('guire:live-data', { detail: d }));
        if (d.challengeSummary) window.dispatchEvent(new CustomEvent('guire:challenges-data', { detail: d.challengeSummary }));
        if (d.notificationsSummary) window.dispatchEvent(new CustomEvent('guire:notifications-data', { detail: d.notificationsSummary }));
      } catch { /* offline or signed out */ }
      finally { inFlight = false; }
    }
    const first = window.setTimeout(() => { void tick(); }, 220);
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void tick(); }, 12000);
    const onVisible = () => { if (document.visibilityState === 'visible') void tick(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      window.clearTimeout(first);
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      try { abort?.abort(); } catch { /* noop */ }
    };
  }, [active]);
  return null;
}
