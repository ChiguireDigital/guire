/**
 * Web-only realtime bridge. The shared desktop pages already poll the endpoints that matter
 * (/api/live every 4 s on Home, /api/local/now-playing every 4 s in Shell, notifications and
 * challenge summaries every 30 s). On the web we nudge notifications and challenge badges more
 * often while the tab is visible, so activity from the desktop app (sessions, challenges, likes)
 * shows up within seconds without waiting for the full 30 s desktop interval.
 */
import { useEffect } from 'react';

export default function WebRealtime() {
  useEffect(() => {
    let hidden = false;
    const tick = () => {
      if (hidden || document.visibilityState !== 'visible') return;
      window.dispatchEvent(new CustomEvent('guire:notifications-refresh'));
      window.dispatchEvent(new CustomEvent('guire:challenges-refresh'));
    };
    const onVisible = () => {
      hidden = document.hidden;
      if (!hidden) tick();
    };
    // First nudge shortly after mount so stale badges refresh once the session is ready.
    const first = window.setTimeout(tick, 2500);
    const timer = window.setInterval(tick, 12000);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  return null;
}
