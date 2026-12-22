import { Loader2, ThumbsDown, ThumbsUp } from 'lucide-react';
import { useI18n } from '../i18n';

export type ReviewSortMode = 'recent' | 'positive' | 'negative';

/** Sorts a profile's reviews by rating: positive = best first, negative = worst first. */
export function sortProfileReviews<T extends { rating?: number | string | null; updatedAt?: number | null }>(list: T[], mode: ReviewSortMode): T[] {
  if (mode === 'recent' || !Array.isArray(list) || list.length < 2) return list;
  const dir = mode === 'positive' ? -1 : 1;
  return list.slice().sort((a, b) => {
    const diff = (Number(a.rating || 0) - Number(b.rating || 0)) * dir;
    if (diff !== 0) return diff;
    return Number(b.updatedAt || 0) - Number(a.updatedAt || 0);
  });
}

export default function ReviewSortButtons({ mode, loading, onSelect }: {
  mode: ReviewSortMode;
  loading: boolean;
  onSelect: (mode: ReviewSortMode) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="pf-sort-btns" role="group" aria-label={t('profile.sortAria')}>
      <button
        type="button"
        className={`pf-sort-btn pos ${mode === 'positive' ? 'on' : ''}`}
        aria-pressed={mode === 'positive'}
        title={t('profile.sortPositiveTitle')}
        disabled={loading}
        onClick={() => onSelect('positive')}
      >
        {loading && mode === 'positive' ? <Loader2 size={11} className="spin" /> : <ThumbsUp size={11} />}
        <span>{t('profile.sortPositive')}</span>
      </button>
      <button
        type="button"
        className={`pf-sort-btn neg ${mode === 'negative' ? 'on' : ''}`}
        aria-pressed={mode === 'negative'}
        title={t('profile.sortNegativeTitle')}
        disabled={loading}
        onClick={() => onSelect('negative')}
      >
        {loading && mode === 'negative' ? <Loader2 size={11} className="spin" /> : <ThumbsDown size={11} />}
        <span>{t('profile.sortNegative')}</span>
      </button>
    </div>
  );
}
