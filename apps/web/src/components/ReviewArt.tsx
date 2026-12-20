import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { fmtRating } from '../format';

function gameInitials(name: string): string {
  const words = String(name || '').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  return words.slice(0, 3).map((w) => w[0]).join('').toUpperCase();
}

/** Review artwork used by the feed cards and the profile review rows.
 *  Square corners (no border-radius), game header image or initials fallback, source tag and score badge. */
export default function ReviewArt({ review, variant = 'row' }: { review: any; variant?: 'card' | 'row' }) {
  const { t } = useI18n();
  const [err, setErr] = useState(false);
  useEffect(() => { setErr(false); }, [review.gameHeader, review.gameCover]);
  const src = !err ? (review.gameHeader || review.gameCover || null) : null;
  const external = review.kind === 'gameKey' || review.gameKey;
  const platform = String(review.platform || '').replace(/\s+/g, ' ').trim();
  const sourceLabel = external ? (platform || t('feed.externalLabel')) : t('feed.sourceSteam');
  return (
    <div className={`rv-art rv-art-${variant}`}>
      {src ? (
        <img src={src} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setErr(true)} />
      ) : (
        <div className="rv-art-fallback" aria-hidden="true"><b>{gameInitials(review.gameName)}</b></div>
      )}
      <div className="rv-art-shade" aria-hidden="true" />
      <span className="rv-source">{sourceLabel}</span>
      <span className="rv-score">{fmtRating(review.rating)}<small>/10</small></span>
    </div>
  );
}
