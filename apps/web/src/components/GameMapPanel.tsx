import { useEffect, useMemo, useRef, useState } from 'react';
import '../styles-map.css';
import { ExternalLink, ListFilter, Loader2, Map as MapIcon, Maximize2, Minimize2, X } from 'lucide-react';
import { useI18n } from '../i18n';
import { openExternal } from '../external';
import { mapGenieEmbedUrl, mapGenieMapUrl, resolveMapGenieGame } from '../mapgenie';
import { useDialogA11y } from './Modal';

type Props = {
  steamAppid?: number | string | null;
  igdbId?: number | string | null;
  title?: string | null;
  /** Extra class for mobile tab visibility (ignored on desktop). */
  className?: string;
};

const STORAGE_PREFIX = 'guire:mapgenie:';

/**
 * Map Genie interactive map (Option 3): inline iframe inside the game detail, below the
 * achievement plan / achievements (Steam) or between the hero and reviews (external games).
 * Mounted lazily when the panel approaches the viewport; supports several maps per game
 * (e.g. base game + DLC) and a fullscreen overlay inside Güire.
 */
export default function GameMapPanel({ steamAppid, igdbId, title, className = '' }: Props) {
  const { t } = useI18n();
  const game = useMemo(
    () => resolveMapGenieGame({ steamAppid, igdbId, title }),
    [steamAppid, igdbId, title],
  );
  const gameKey = game?.key || '';
  const maps = game?.maps || [];
  const [selected, setSelected] = useState<string>('');
  const [visible, setVisible] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [legendMode, setLegendMode] = useState(false);
  const frameRef = useRef<HTMLDivElement>(null);
  const fullscreenDialogRef = useDialogA11y<HTMLElement>({
    active: fullscreen,
    onClose: () => closeFullscreen(),
    // The overlay is rendered inside #root, so #root itself must stay focusable; the focus trap +
    // aria-modal keep keyboard and screen-reader focus inside the map controls instead.
    inertRoot: false,
    includeIframes: false,
  });

  const map = maps.find((m) => m.slug === selected) || maps[0] || null;

  // Reset state when navigating to another game and restore the last map picked for this game.
  useEffect(() => {
    setFullscreen(false);
    setLegendMode(false);
    setVisible(false);
    setLoaded(false);
    setTimedOut(false);
    if (!game) {
      setSelected('');
      return;
    }
    let stored = '';
    try { stored = window.localStorage.getItem(STORAGE_PREFIX + game.key) || ''; } catch { /* noop */ }
    const initial = game.maps.find((m) => m.slug === stored)?.slug || game.maps[0]?.slug || '';
    setSelected(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameKey]);

  // Lazy-mount the iframe only when the map panel is close to the viewport.
  useEffect(() => {
    if (!game || visible) return;
    const el = frameRef.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { rootMargin: '320px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [game, visible]);

  // If the third-party iframe stalls, surface a direct Map Genie action instead of an endless loader.
  useEffect(() => {
    if (!visible || loaded || legendMode) { setTimedOut(false); return; }
    const timer = window.setTimeout(() => setTimedOut(true), 9000);
    return () => window.clearTimeout(timer);
  }, [visible, loaded, legendMode, selected]);

  // Fullscreen overlay: lock page scroll. Focus trap, initial focus and Escape are handled by
  // useDialogA11y; a floating close button stays clickable even while focus is inside the iframe.
  useEffect(() => {
    if (!fullscreen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [fullscreen]);

  if (!game || !map) return null;

  function selectMap(slug: string) {
    if (slug === map?.slug) return;
    setSelected(slug);
    setLoaded(false);
    setTimedOut(false);
    try { window.localStorage.setItem(STORAGE_PREFIX + game!.key, slug); } catch { /* noop */ }
  }

  const embedUrl = mapGenieEmbedUrl(game, map);
  const externalUrl = mapGenieMapUrl(game, map);
  const iframeSrc = legendMode ? externalUrl : embedUrl;
  // The full Map Genie page keeps loading ads/analytics after its content is usable, so in legend mode
  // the iframe is shown immediately instead of waiting for the load event.
  const showFrame = loaded || legendMode;

  function closeFullscreen() {
    setFullscreen(false);
    if (legendMode) { setLegendMode(false); setLoaded(false); }
  }

  function toggleFullscreen() {
    if (fullscreen) closeFullscreen();
    else setFullscreen(true);
  }

  /** Legend/filter mode loads the full Map Genie page (sidebar with categories, search, show/hide all) in fullscreen. */
  function toggleLegend() {
    if (legendMode) {
      setLegendMode(false);
      setFullscreen(false);
    } else {
      setLegendMode(true);
      setFullscreen(true);
    }
    setLoaded(false);
  }

  function onTabKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const idx = maps.findIndex((m) => m.slug === map?.slug);
    let next = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (idx + 1) % maps.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (idx - 1 + maps.length) % maps.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = maps.length - 1;
    if (next < 0 || !maps[next]) return;
    e.preventDefault();
    const target = maps[next];
    selectMap(target.slug);
    document.getElementById(`map-tab-${target.slug}`)?.focus();
  }

  return (
    <section
      ref={fullscreenDialogRef}
      className={`panel map-panel ${fullscreen ? 'is-fullscreen' : ''} ${className}`.trim()}
      id="mapa"
      aria-label={fullscreen ? t('map.title') : t('map.title')}
      {...(fullscreen ? { role: 'dialog', 'aria-modal': true, tabIndex: -1 } : {})}
    >
      {fullscreen && (
        <button
          type="button"
          className="icon-btn map-close-float"
          onClick={closeFullscreen}
          aria-label={t('map.exitFullscreen')}
          title={t('map.exitFullscreen')}
          data-autofocus
        >
          <X size={18} />
        </button>
      )}
      {fullscreen && <p className="fineprint map-fs-hint">{t('map.fullscreenHint')}</p>}
      <div className="panel-head map-head">
        <div>
          <h2 className="panel-title">{t('map.title')}</h2>
        </div>
        <div className="map-head-side">
          <span className="tag gold">MAP GENIE</span>
          <button
            type="button"
            className={`btn btn-ghost btn-sm map-legend-btn ${legendMode ? 'on' : ''}`}
            onClick={toggleLegend}
            aria-pressed={legendMode}
            title={t('map.legendTitle')}
          >
            <ListFilter size={12} />
            {t('map.legend')}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={toggleFullscreen}
            aria-pressed={fullscreen}
          >
            {fullscreen ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
            {fullscreen ? t('map.exitFullscreen') : t('map.fullscreen')}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={(e) => openExternal(externalUrl, e)}
          >
            {t('map.openMapGenie')} <ExternalLink size={12} />
          </button>
        </div>
      </div>

      {maps.length > 1 && (
        <div className="map-tabs" role="tablist" aria-label={t('map.tabsAria', { game: game.name })} onKeyDown={onTabKeyDown}>
          {maps.map((m) => (
            <button
              key={m.slug}
              id={`map-tab-${m.slug}`}
              type="button"
              role="tab"
              aria-selected={m.slug === map.slug}
              aria-controls="map-tabpanel"
              tabIndex={m.slug === map.slug ? 0 : -1}
              className={`map-tab ${m.slug === map.slug ? 'on' : ''}`}
              title={m.dlc ? `${m.name} · ${m.dlc}` : m.name}
              onClick={() => selectMap(m.slug)}
            >
              {m.dlc && <span className="agt-dlc">{t('map.dlc')}</span>}
              <span className="agt-name">{m.name}</span>
            </button>
          ))}
        </div>
      )}

      <div
        className={`map-frame ${showFrame ? 'is-loaded' : ''}`}
        ref={frameRef}
        aria-busy={!showFrame}
        {...(maps.length > 1 ? { role: 'tabpanel', id: 'map-tabpanel', 'aria-labelledby': `map-tab-${map.slug}` } : {})}
      >
        {visible ? (
          <iframe
            key={`${game.key}:${map.slug}:${legendMode ? 'full' : 'embed'}`}
            src={iframeSrc}
            title={t('map.iframeTitle', { game: game.name, map: map.name })}
            tabIndex={fullscreen ? -1 : undefined}
            allowFullScreen
            loading="lazy"
            referrerPolicy="no-referrer"
            // Map Genie needs scripts, same-origin storage (login/PRO progress) and popups for its Steam
            // sign-in; the sandbox still blocks top navigation, plugins and arbitrary downloads.
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals"
            onLoad={() => setLoaded(true)}
          />
        ) : null}
        {!showFrame && (
          <div className={`map-placeholder${visible ? ' is-loading' : ''}${timedOut ? ' is-slow' : ''}`}>
            {visible ? <Loader2 size={18} className="spin" /> : <MapIcon size={22} />}
            <span>{timedOut ? t('map.slow') : t('map.loading')}</span>
            {timedOut && (
              <a className="btn btn-ghost btn-sm map-placeholder-action" href={externalUrl} target="_blank" rel="noreferrer" onClick={(e) => openExternal(externalUrl, e)}>
                {t('map.openMapGenie')} <ExternalLink size={12} />
              </a>
            )}
          </div>
        )}
      </div>
      <p className="fineprint map-note">{t('map.thirdPartyNote')}</p>
    </section>
  );
}
