import { useEffect, useMemo, useState } from 'react';
import '../styles-widget.css';
import { useI18n } from '../i18n';
import { steamHeaderUrl } from '../format';

function fmtElapsed(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

/** Small always-on-top taskbar widget shown by the desktop app while a Steam game is running. */
export default function GameWidget() {
  const { t } = useI18n();
  const [game, setGame] = useState<any>(null);
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  const [bgIdx, setBgIdx] = useState(0);

  useEffect(() => {
    document.documentElement.classList.add('widget-body');
    document.body.classList.add('widget-body');
    return () => {
      document.documentElement.classList.remove('widget-body');
      document.body.classList.remove('widget-body');
    };
  }, []);

  useEffect(() => {
    let alive = true;
    async function poll() {
      try {
        const r = await fetch('/api/local/now-playing-info', { cache: 'no-store' });
        if (!r.ok) return;
        const d = await r.json();
        if (!alive) return;
        setGame(d?.game || null);
      } catch { /* keep the last known game */ }
    }
    poll();
    const id = window.setInterval(() => { if (document.visibilityState === 'visible') poll(); }, 4000);
    const onVisible = () => { if (document.visibilityState === 'visible') poll(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      alive = false;
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, []);

  useEffect(() => {
    if (!game) return;
    setNow(Math.floor(Date.now() / 1000));
    const id = window.setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => window.clearInterval(id);
  }, [game?.appid, game?.startedAt]);

  // Horizontal art for the full-bleed background: cached store header first, then other cached art.
  const rawSources = game
    ? [game.headerImage, game.cardImage, steamHeaderUrl(game.appid), game.coverImage]
    : [];
  const bgSources = Array.from(new Set(rawSources.map((u) => String(u || '').trim()).filter(Boolean)));
  const bgKey = bgSources.join('|');
  useEffect(() => { setBgIdx(0); }, [bgKey]);
  const bg = bgSources[Math.min(bgIdx, bgSources.length - 1)] || null;

  const elapsed = game ? Math.max(0, now - Number(game.startedAt || now)) : 0;

  return (
    <div className="gw-root">
      {game && (
        <div className="gw-card" role="status" aria-label={t('shell.playingAria', { name: game.name })}>
          {bg && (
            <img
              key={bg}
              className="gw-bg"
              src={bg}
              alt=""
              loading="eager"
              decoding="async"
              fetchPriority="high"
              draggable={false}
              onError={() => setBgIdx((i) => i + 1)}
            />
          )}
          <div className="gw-scrim" aria-hidden="true" />
          <div className="gw-inner">
            <div className="gw-title" title={game.name}>{game.name}</div>
            <div className="gw-time">{fmtElapsed(elapsed)}</div>
          </div>
          <div className="gw-alt" title={t('widget.hideHint')} aria-hidden="true"><b>Alt</b>+A</div>
        </div>
      )}
    </div>
  );
}
