import { useEffect, useState } from 'react';
import '../styles-widget.css';
import { useI18n } from '../i18n';
import { Cover } from '../components/Bits';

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

  const elapsed = game ? Math.max(0, now - Number(game.startedAt || now)) : 0;
  const playing = t('shell.jugando');

  return (
    <div className="gw-root">
      {game && (
        <div className="gw-card" role="status" aria-label={t('shell.playingAria', { name: game.name })}>
          <Cover
            appid={game.appid}
            name={game.name}
            iconUrl={game.iconUrl}
            coverUrl={game.coverImage}
            headerImage={game.headerImage || game.cardImage}
            className="gw-cover"
            eager
          />
          <div className="gw-info">
            <div className="gw-kicker">{playing}</div>
            <div className="gw-name" title={game.name}>{game.name}</div>
            <div className="gw-time">{fmtElapsed(elapsed)}</div>
            <div className="gw-hint">{t('widget.hideHint')}</div>
          </div>
        </div>
      )}
    </div>
  );
}
