import { Disc3, Music2, PlayCircle } from 'lucide-react';
import { useI18n } from '../i18n';
import { openExternal } from '../external';
import { resolveSoundtrackGame, soundtrackSearchLinks } from '../soundtracks';

type Props = {
  steamAppid?: number | string | null;
  igdbId?: number | string | null;
  title?: string | null;
};

/**
 * "Banda sonora" panel (test build 1.2.8-next.1: only 5 games).
 * Option 1: search buttons for Spotify, Apple Music and YouTube Music (no APIs, no playback).
 */
export default function GameOstPanel({ steamAppid, igdbId, title }: Props) {
  const { t } = useI18n();
  const game = resolveSoundtrackGame({ steamAppid, igdbId, title });
  if (!game) return null;
  const links = soundtrackSearchLinks(game);
  const items = [
    { key: 'spotify', label: t('ost.spotify'), url: links.spotify, icon: <Disc3 size={13} /> },
    { key: 'appleMusic', label: t('ost.appleMusic'), url: links.appleMusic, icon: <Music2 size={13} /> },
    { key: 'youtubeMusic', label: t('ost.youtubeMusic'), url: links.youtubeMusic, icon: <PlayCircle size={13} /> },
  ];
  return (
    <section className="panel ost-panel" id="banda-sonora" aria-label={t('ost.title')}>
      <div className="panel-head ost-head">
        <div>
          <h2 className="panel-title">{t('ost.title')}</h2>
          <p className="panel-sub">{t('ost.sub')}</p>
        </div>
        <div className="ost-actions">
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`btn btn-ghost btn-sm ost-btn ost-${item.key}`}
              title={t('ost.searchTitle', { platform: item.label })}
              onClick={(e) => openExternal(item.url, e)}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
