import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useI18n } from '../i18n';
import { fmtRating, timeAgo } from '../format';
import ReviewArt from './ReviewArt';

export default function ProfileReviewRow({ review }: { review: any }) {
  const { t } = useI18n();
  const external = review.kind === 'gameKey' || !!review.gameKey;
  const platform = String(review.platform || '').replace(/\s+/g, ' ').trim();
  const originLabel = external ? (platform || t('feed.externalLabel')) : t('feed.fromSteam');
  return (
    <article className="pf-rev-row">
      <ReviewArt review={review} variant="row" />
      <div className="pf-rev-content">
        <div className="pf-rev-title-row">
          <div className="pf-rev-title">{review.gameName}</div>
          <span className="pf-rev-date">{timeAgo(review.updatedAt, t)}</span>
        </div>
        {review.text ? <p className="pf-rev-text">{review.text}</p> : <p className="pf-rev-empty">{t('feed.noText')}</p>}
        <div className="pf-rev-foot">
          <span>{originLabel}</span>
          <span>·</span>
          <span>{t('feed.scoreLine', { n: fmtRating(review.rating) })}</span>
          {review.gameHref && (
            <Link to={review.gameHref} className="pf-rev-link">{t('profile.viewGame')} <ArrowRight size={12} /></Link>
          )}
        </div>
      </div>
    </article>
  );
}
