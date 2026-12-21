import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';

/** Review text collapsed to N lines when long, with a Read more / Read less toggle. */
export default function ReviewText({ text, className = '', lines = 4 }: { text: string; className?: string; lines?: number }) {
  const { t } = useI18n();
  const ref = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [clamped, setClamped] = useState(false);

  useEffect(() => {
    setExpanded(false);
  }, [text]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      if (!el || expanded) return;
      setClamped(el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1);
    };
    measure();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure);
      ro.observe(el);
    } else {
      window.addEventListener('resize', measure);
    }
    return () => {
      if (ro) ro.disconnect();
      else window.removeEventListener('resize', measure);
    };
  }, [text, expanded, lines, className]);

  if (!text) return null;
  return (
    <>
      <p
        ref={ref}
        className={`review-clamp-text ${className}${expanded ? ' is-expanded' : ''}`}
        style={expanded ? undefined : ({ WebkitLineClamp: lines } as any)}
      >
        {text}
      </p>
      {clamped && (
        <button type="button" className="review-more-btn" onClick={() => setExpanded((v) => !v)} aria-expanded={expanded}>
          {expanded ? t('reviews.readLess') : t('reviews.readMore')}
        </button>
      )}
    </>
  );
}
