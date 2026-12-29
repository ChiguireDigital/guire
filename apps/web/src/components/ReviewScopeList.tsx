import { useEffect, useRef, useState } from 'react';
import { Star } from 'lucide-react';
import { api } from '../api';
import { errorText } from '../errors';
import { useI18n } from '../i18n';
import { fmtInt, fmtRating, timeAgo } from '../format';
import { Avatar } from './Bits';
import ReviewText from './ReviewText';
import ReviewLikes from './ReviewLikes';
import ReviewComments from './ReviewComments';

type Scope = 'friends' | 'general';

function reviewKey(r: any, index: number): string {
  if (r?.key) return String(r.key);
  const kind = r?.kind === 'gameKey' || r?.gameKey ? 'gameKey' : 'steam';
  const target = kind === 'gameKey' ? String(r?.gameKey || '') : String(r?.appid ?? '');
  return `${kind}:${target}:${String(r?.steamid || index)}`;
}

function ReviewCard({ r }: { r: any }) {
  const { t } = useI18n();
  return (
    <article className={`review-card ${r.isMe ? 'is-me' : ''}`}>
      <div className="review-card-head">
        <Avatar name={r.name || '?'} url={r.avatarUrl} size={32} />
        <div className="review-who">
          <b>{r.name || 'Steam user'}{r.isMe && <span className="tag gold review-you">{t('reviews.you')}</span>}</b>
          <span>{r.updatedAt ? timeAgo(r.updatedAt, t) : ''}</span>
        </div>
        <span className="review-score"><Star size={11} fill="currentColor" /> {fmtRating(r.rating)}<small>/10</small></span>
      </div>
      {r.text && <ReviewText text={r.text} className="review-body" lines={5} />}
      <div className="review-card-foot">
        <ReviewLikes review={r} />
        <ReviewComments review={r} />
      </div>
    </article>
  );
}

/**
 * Game-detail review column with the "Friends" / "General" scope buttons. Friends' reviews come
 * from the parent (already loaded with the dossier); general reviews load lazily, page by page,
 * and include likes for every visible review.
 */
export default function ReviewScopeList({ basePath, friendsRev, resolved }: {
  basePath: string;
  friendsRev: any;
  resolved: boolean;
}) {
  const { t, tp } = useI18n();
  const [scope, setScope] = useState<Scope>('friends');
  const [general, setGeneral] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const seq = useRef(0);
  const abort = useRef<AbortController | null>(null);
  const moreAbort = useRef<AbortController | null>(null);
  const generalRef = useRef<any>(null);
  generalRef.current = general;
  const scopeRef = useRef<Scope>('friends');
  scopeRef.current = scope;

  function resetAll() {
    seq.current += 1;
    try { abort.current?.abort(); } catch { /* noop */ }
    try { moreAbort.current?.abort(); } catch { /* noop */ }
    setScope('friends');
    setGeneral(null);
    setLoading(false);
    setLoadingMore(false);
    setErr(null);
  }

  useEffect(() => {
    resetAll();
    return () => {
      seq.current += 1;
      try { abort.current?.abort(); } catch { /* noop */ }
      try { moreAbort.current?.abort(); } catch { /* noop */ }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [basePath]);

  async function loadPage(before: string | null, append: boolean, opts: { fresh?: boolean } = {}) {
    if (append) {
      if (loadingMore || !generalRef.current?.hasMore) return;
    } else if (loading) return;
    const id = append ? seq.current : ++seq.current;
    const ctrl = new AbortController();
    if (append) {
      try { moreAbort.current?.abort(); } catch { /* noop */ }
      moreAbort.current = ctrl;
      setLoadingMore(true);
    } else {
      try { abort.current?.abort(); } catch { /* noop */ }
      abort.current = ctrl;
      setLoading(true);
      setErr(null);
    }
    try {
      const qs = new URLSearchParams({ scope: 'general', limit: '20' });
      if (before) qs.set('before', before);
      const res = await api<any>(`${basePath}?${qs.toString()}`, { ...(opts.fresh ? { fresh: true } : {}), signal: ctrl.signal });
      if (id !== seq.current || ctrl.signal.aborted || scopeRef.current !== 'general') return;
      const page = res?.reviews || {};
      if (page.error && !page.items?.length) {
        setErr(t('reviews.generalError'));
        if (!append) setGeneral({ linked: page.linked !== false, items: [], summary: { count: 0, average: 0 }, hasMore: false, nextBefore: null });
        return;
      }
      if (append) {
        setGeneral((prev: any) => {
          const seen = new Set((prev?.items || []).map((r: any, i: number) => reviewKey(r, i)));
          const extra = (page.items || []).filter((r: any, i: number) => !seen.has(reviewKey(r, i)));
          return {
            ...prev, ...page,
            items: [...(prev?.items || []), ...extra],
          };
        });
      } else {
        setGeneral(page);
      }
    } catch (e: any) {
      if (id !== seq.current || e?.aborted || ctrl.signal.aborted) return;
      if (append) setErr(errorText(e, t, 'reviews.generalError'));
      else {
        setErr(errorText(e, t, 'reviews.generalError'));
        setGeneral({ linked: true, items: [], summary: { count: 0, average: 0 }, hasMore: false, nextBefore: null });
      }
    } finally {
      if (id === seq.current) {
        if (append) setLoadingMore(false);
        else setLoading(false);
      }
    }
  }

  function chooseScope(next: Scope) {
    if (next === scope) return;
    scopeRef.current = next;
    if (next === 'general') {
      setScope('general');
      if (!generalRef.current) void loadPage(null, false);
    } else {
      setScope('friends');
      seq.current += 1;
      try { abort.current?.abort(); } catch { /* noop */ }
      try { moreAbort.current?.abort(); } catch { /* noop */ }
      setLoading(false);
      setLoadingMore(false);
    }
  }

  const generalActive = scope === 'general';
  const summary = generalActive ? general?.summary : friendsRev?.summary;
  const summaryText = summary?.count > 0
    ? tp('reviews.summary', summary.count, { avg: fmtRating(summary.average), n: fmtInt(summary.count) })
    : (generalActive && loading ? t('common.loading') : t('reviews.emptyShort'));

  return (
    <div className="reviews-list-wrap">
      <div className="reviews-list-head">
        <div className="review-scope-btns" role="group" aria-label={t('reviews.scopeAria')}>
          <button
            type="button"
            className={`review-scope-btn ${scope === 'friends' ? 'on' : ''}`}
            aria-pressed={scope === 'friends'}
            onClick={() => chooseScope('friends')}
          >
            {t('reviews.tabFriends')}
          </button>
          <button
            type="button"
            className={`review-scope-btn ${scope === 'general' ? 'on' : ''}`}
            aria-pressed={scope === 'general'}
            onClick={() => chooseScope('general')}
          >
            {t('reviews.tabGeneral')}
          </button>
        </div>
        <span className="mono-dim">{summaryText}</span>
      </div>

      {!generalActive ? (
        !resolved ? (
          <div className="inline-empty">{t('common.loading')}</div>
        ) : friendsRev?.items?.length ? (
          <div className="reviews-list">
            {friendsRev.items.map((r: any, i: number) => <ReviewCard key={reviewKey(r, i)} r={r} />)}
          </div>
        ) : (
          <div className="inline-empty">{friendsRev?.linked === false ? t('reviews.unlinked') : t('reviews.empty')}</div>
        )
      ) : loading && !general?.items?.length ? (
        <div className="inline-empty">{t('common.loading')}</div>
      ) : err && !general?.items?.length ? (
        <div className="inline-empty review-list-error" role="alert">
          <span>{err}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => { void loadPage(null, false, { fresh: true }); }}>{t('common.retry')}</button>
        </div>
      ) : general?.items?.length ? (
        <>
          <div className="reviews-list">
            {general.items.map((r: any, i: number) => <ReviewCard key={reviewKey(r, i)} r={r} />)}
          </div>
          {err && <div className="inline-empty review-list-error" role="alert">{err}</div>}
          {general.hasMore && general.nextBefore != null && (
            <div className="load-more-row">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => { void loadPage(String(general.nextBefore), true); }}
                disabled={loadingMore}
              >
                {loadingMore ? t('feed.loadingMore') : t('reviews.loadMore')}
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="inline-empty">{general?.linked === false ? t('reviews.unlinked') : t('reviews.emptyGeneral')}</div>
      )}
    </div>
  );
}
