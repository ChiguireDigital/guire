import { Disc3, Music2, PlayCircle } from 'lucide-react';
import { useI18n } from '../i18n';
import { openExternal } from '../external';
import { resolveSoundtrackName, soundtrackSearchLinks } from '../soundtracks';

type Props = {
  steamAppid?: number | string | null;
  igdbId?: number | string | null;
  title?: string | null;
  className?: string;
};

/**
 * "Banda sonora" panel (every game).
 * Search buttons for Spotify, Apple Music and YouTube Music (no APIs, no playback).
 */
export default function GameOstPanel({ steamAppid, igdbId, title, className = '' }: Props) {
  const { t } = useI18n();
  const name = resolveSoundtrackName({ steamAppid, igdbId, title });
  if (!name) return null;
  const links = soundtrackSearchLinks({ name });
  const items = [
    { key: 'spotify', label: t('ost.spotify'), url: links.spotify, icon: <Disc3 size={13} /> },
    { key: 'appleMusic', label: t('ost.appleMusic'), url: links.appleMusic, icon: <Music2 size={13} /> },
    { key: 'youtubeMusic', label: t('ost.youtubeMusic'), url: links.youtubeMusic, icon: <PlayCircle size={13} /> },
  ];
  return (
    <section className={`panel ost-panel ${className}`.trim()} id="banda-sonora" aria-label={t('ost.title')}>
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
