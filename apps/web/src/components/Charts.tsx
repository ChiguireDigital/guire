import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { fmtDate } from '../format';
import { useI18n } from '../i18n';
import { Cover } from './Bits';

export type PlatinumGame = {
  appid: number; name: string; iconUrl?: string | null; coverImage?: string | null; headerImage?: string | null;
  total?: number; unlockTime?: number;
};
export type YearDatum = { year: number; count: number; platinums?: number; platinumGames?: PlatinumGame[] };

type PopState = { year: number; games: PlatinumGame[]; left: number; top: number; below: boolean };
const POP_W = 288;
const POP_H = 236;

/**
 * Barras de logros por año con medallón de platinos. El medallón ★ abre una pestañita
 * de tamaño fijo con la lista desplazable de platinos de ese año.
 */
export function YearBars({ data, big = false, currentYear }: { data: YearDatum[]; big?: boolean; currentYear?: number }) {
  const { t } = useI18n();
  const [open, setOpen] = useState<PopState | null>(null);
  const closeTimer = useRef<number | null>(null);

  function clearTimer() {
    if (closeTimer.current) { window.clearTimeout(closeTimer.current); closeTimer.current = null; }
  }
  function scheduleClose() {
    clearTimer();
    closeTimer.current = window.setTimeout(() => setOpen(null), 150);
  }
  useEffect(() => () => clearTimer(), []);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') setOpen(null); }
    function onDown(e: PointerEvent) {
      const t = e.target as Element | null;
      if (t && (t.closest('.plat-pop') || t.closest('.ybar-plat'))) return;
      setOpen(null);
    }
    function onViewportChange() { setOpen(null); }
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('scroll', onViewportChange);
    window.addEventListener('resize', onViewportChange);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('scroll', onViewportChange);
      window.removeEventListener('resize', onViewportChange);
    };
  }, [open]);

  if (!data || data.length === 0) {
    return (
      <div className="ybars-empty">
        <div className="empty-title">{t('charts.emptyTitle')}</div>
        <div className="empty-text">{t('charts.emptyText')}</div>
      </div>
    );
  }
  const max = Math.max(...data.map((d) => d.count), 1);
  const maxH = big ? 190 : 142;
  const heroIdx = data.reduce((best, d, i) => (d.count > data[best].count ? i : best), 0);
  const nowYear = currentYear || new Date().getFullYear();

  function showPop(e: { currentTarget: EventTarget | null }, d: YearDatum) {
    const games = d.platinumGames || [];
    if (!games.length) return;
    const el = e.currentTarget as HTMLElement | null;
    if (!el) return;
    clearTimer();
    const r = el.getBoundingClientRect();
    const left = Math.max(10, Math.min(window.innerWidth - POP_W - 10, r.left + r.width / 2 - POP_W / 2));
    const below = r.top < POP_H + 24;
    const top = below ? r.bottom + 10 : r.top - 10;
    setOpen({ year: d.year, games, left, top, below });
  }

  return (
    <>
      <div className={`ybars ${big ? 'big' : ''}`}>
        {data.map((d, i) => {
          const h = Math.max(26, Math.round((d.count / max) * maxH));
          const isHero = i === heroIdx;
          const plats = Number(d.platinums || 0);
          const platGames = d.platinumGames || [];
          const hasList = plats > 0 && platGames.length > 0;
          return (
            <div className="ybar-col" key={d.year} title={t('charts.barTitle', { year: d.year, count: d.count, plats: plats === 1 ? t('charts.platOne', { n: plats }) : t('charts.platMany', { n: plats }) })}>
              <div className={`ybar-val ${isHero ? 'hero' : ''}`}>{d.count}</div>
              <div className="ybar-track">
                <div className={`ybar ${isHero ? 'hero' : ''}`} style={{ height: h, ['--i' as any]: i }}>
                  {hasList ? (
                    <button
                      type="button"
                      className="ybar-plat has"
                      aria-label={t('charts.platsAria', { n: plats, year: d.year })}
                      aria-haspopup="dialog"
                      aria-expanded={open?.year === d.year}
                      onMouseEnter={(e) => showPop(e, d)}
                      onMouseLeave={scheduleClose}
                      onFocus={(e) => showPop(e, d)}
                      onBlur={scheduleClose}
                      onClick={(e) => showPop(e, d)}
                    >
                      ★ {plats}
                    </button>
                  ) : (
                    <span className="ybar-plat" aria-hidden="true">★ {plats}</span>
                  )}
                </div>
              </div>
              <div className={`ybar-year ${d.year === nowYear ? 'now' : ''}`}>{d.year}</div>
            </div>
          );
        })}
      </div>

      {open && typeof document !== 'undefined' && createPortal(
        <div
          className={`plat-pop ${open.below ? 'below' : ''}`}
          role="dialog"
          aria-label={t('charts.popAria', { year: open.year })}
          style={{ left: open.left, top: open.top, width: POP_W, height: POP_H }}
          onMouseEnter={clearTimer}
          onMouseLeave={scheduleClose}
          onFocus={clearTimer}
          onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) scheduleClose(); }}
        >
          <div className="plat-pop-head">
            <div>
              <div className="pp-kicker">{t('charts.popKicker')}</div>
              <div className="plat-pop-title">{t('charts.popTitle', { year: open.year })}</div>
            </div>
            <span className="plat-pop-count">{open.games.length}</span>
          </div>
          <div className="plat-pop-scroll">
            {open.games.map((g) => (
              <Link to={`/juegos/${g.appid}`} key={g.appid} className="plat-pop-item" onClick={() => setOpen(null)} title={t('charts.viewGame', { name: g.name })}>
                <Cover appid={g.appid} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="c-xs" />
                <span className="ppi-info">
                  <span className="ppi-name">{g.name}</span>
                  <span className="ppi-meta">
                    {g.unlockTime ? fmtDate(g.unlockTime, { day: 'numeric', month: 'short', year: 'numeric' }) : '100%'}
                    {g.total ? t('charts.achCount', { n: g.total }) : ''}
                  </span>
                </span>
                <span className="ppi-star" aria-hidden="true">★</span>
              </Link>
            ))}
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
