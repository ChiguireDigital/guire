import { useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, Loader2, Map as MapIcon, Maximize2, Minimize2 } from 'lucide-react';
import { useI18n } from '../i18n';
import { openExternal } from '../external';
import { mapGenieEmbedUrl, mapGenieMapUrl, resolveMapGenieGame } from '../mapgenie';

type Props = {
  steamAppid?: number | string | null;
  igdbId?: number | string | null;
  title?: string | null;
};

const STORAGE_PREFIX = 'guire:mapgenie:';

/**
 * Map Genie interactive map (Option 3): inline iframe inside the game detail, below the
 * achievement plan / achievements (Steam) or between the hero and reviews (external games).
 * Mounted lazily when the panel approaches the viewport; supports several maps per game
 * (e.g. base game + DLC) and a fullscreen overlay inside Güire.
 */
export default function GameMapPanel({ steamAppid, igdbId, title }: Props) {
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
  const [fullscreen, setFullscreen] = useState(false);
  const frameRef = useRef<HTMLDivElement>(null);

  const map = maps.find((m) => m.slug === selected) || maps[0] || null;

  // Reset state when navigating to another game and restore the last map picked for this game.
  useEffect(() => {
    setFullscreen(false);
    setVisible(false);
    setLoaded(false);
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

  // Fullscreen overlay: lock page scroll and close with Escape.
  useEffect(() => {
    if (!fullscreen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFullscreen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [fullscreen]);

  if (!game || !map) return null;

  function selectMap(slug: string) {
    if (slug === map?.slug) return;
    setSelected(slug);
    setLoaded(false);
    try { window.localStorage.setItem(STORAGE_PREFIX + game!.key, slug); } catch { /* noop */ }
  }

  const embedUrl = mapGenieEmbedUrl(game, map);
  const externalUrl = mapGenieMapUrl(game, map);

  return (
    <section className={`panel map-panel ${fullscreen ? 'is-fullscreen' : ''}`} id="mapa" aria-label={t('map.title')}>
      <div className="panel-head map-head">
        <div>
          <div className="kicker">{t('map.kicker')}</div>
          <h2 className="panel-title">{t('map.title')}</h2>
          <p className="panel-sub">{t('map.sub', { map: map.name, game: game.name })}</p>
        </div>
        <div className="map-head-side">
          <span className="tag gold">MAP GENIE</span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setFullscreen((v) => !v)}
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
        <div className="map-tabs" role="tablist" aria-label={t('map.tabsAria', { game: game.name })}>
          {maps.map((m) => (
            <button
              key={m.slug}
              type="button"
              role="tab"
              aria-selected={m.slug === map.slug}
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

      <div className={`map-frame ${loaded ? 'is-loaded' : ''}`} ref={frameRef} aria-busy={!loaded}>
        {visible ? (
          <iframe
            key={`${game.key}:${map.slug}`}
            src={embedUrl}
            title={t('map.iframeTitle', { game: game.name, map: map.name })}
            allowFullScreen
            onLoad={() => setLoaded(true)}
          />
        ) : null}
        {!loaded && (
          <div className="map-placeholder">
            {visible ? <Loader2 size={18} className="spin" /> : <MapIcon size={22} />}
            <span>{t('map.loading')}</span>
          </div>
        )}
      </div>

      <div className="map-foot">
        <p className="note">{t('map.note')}</p>
        <span className="map-foot-right"><ExternalLink size={11} /> {t('map.footRight')}</span>
      </div>
    </section>
  );
}
