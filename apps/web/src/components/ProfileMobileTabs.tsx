import { useI18n } from '../i18n';

export type ProfileMobileTab = 'summary' | 'reviews';

/** Phone-only segmented tabs for profile pages: Overview (Top 5 + most played + activity) vs Reviews. */
export default function ProfileMobileTabs({
  tab,
  onChange,
  reviewsCount,
}: {
  tab: ProfileMobileTab;
  onChange: (tab: ProfileMobileTab) => void;
  reviewsCount?: number;
}) {
  const { t } = useI18n();
  return (
    <div className="pf-mobile-tabs" role="tablist" aria-label={t('profile.tabsAria')}>
      <button
        type="button" role="tab" aria-selected={tab === 'summary'} data-pf-tab="summary"
        className={`pf-mobile-tab${tab === 'summary' ? ' is-active' : ''}`}
        onClick={() => onChange('summary')}
      >
        {t('profile.tabSummary')}
      </button>
      <button
        type="button" role="tab" aria-selected={tab === 'reviews'} data-pf-tab="reviews"
        className={`pf-mobile-tab${tab === 'reviews' ? ' is-active' : ''}`}
        onClick={() => onChange('reviews')}
      >
        {t('profile.tabReviews')}
        {typeof reviewsCount === 'number' && <span className="pf-mobile-tab-count">{reviewsCount}</span>}
      </button>
    </div>
  );
}
