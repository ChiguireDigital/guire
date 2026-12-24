import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, Lock, RefreshCw, Search, Star } from 'lucide-react';
import { api, peekCache } from '../api';
import { errorText, friendlyError } from '../errors';
import { useI18n } from '../i18n';
import { useApp } from '../store';
import { timeAgo } from '../format';
import { Avatar, Empty, Loader } from '../components/Bits';
import ReviewArt from '../components/ReviewArt';
import ReviewText from '../components/ReviewText';
import ReviewLikes from '../components/ReviewLikes';
import ReviewSortButtons, { sortProfileReviews } from '../components/ProfileReviewSort';
import type { ReviewSortMode } from '../components/ProfileReviewSort';
import { tabKeyNav } from '../components/Tabs';

const PAGE_SIZE = 24;
const SCOPES = ['all', 'mine', 'friends'] as const;
type Scope = typeof SCOPES[number];

function normText(s: string): string {
  try { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  catch { return String(s || '').toLowerCase(); }
}

export default function ReviewsFeed() {
  const { t, tp } = useI18n();
  const { toast } = useApp();
  const [params, setParams] = useSearchParams();
  const scopeParam = params.get('scope');
  const scope: Scope = SCOPES.includes(scopeParam as Scope) ? scopeParam as Scope : 'all';
  const cacheKey = `/api/reviews/feed?scope=${scope}&limit=${PAGE_SIZE}`;
  const [reviews, setReviews] = useState<any[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [nextBefore, setNextBefore] = useState<number | null>(null);
  const [counts, setCounts] = useState<{ all: number; mine: number; friends: number } | null>(null);
  const [linked, setLinked] = useState(true);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState('');
  // Each tab keeps its own sort filter (recent by default, positive/negative like profile reviews).
  const [sortModes, setSortModes] = useState<Record<Scope, ReviewSortMode>>({ all: 'recent', mine: 'recent', friends: 'recent' });
  const sortMode = sortModes[scope];
  const sortModesRef = useRef(sortModes);
  sortModesRef.current = sortModes;
  const [sortLoading, setSortLoading] = useState(false);
  const [sortTruncated, setSortTruncated] = useState(false);
  const allLoadedRef = useRef(false);
  const reqId = useRef(0);
  const loadAbort = useRef<AbortController | null>(null);
  const loadMoreAbort = useRef<AbortController | null>(null);
  const sortAbort = useRef<AbortController | null>(null);

  async function load(targetScope: Scope, opts: { fresh?: boolean; force?: boolean } = {}) {
    const id = ++reqId.current;
    // A new scope/refresh cancels any pagination request from the previous scope so its rows can never mix in.
    try { loadMoreAbort.current?.abort(); } catch { /* noop */ }
    try { loadAbort.current?.abort(); } catch { /* noop */ }
    try { sortAbort.current?.abort(); } catch { /* noop */ }
    const ctrl = new AbortController();
    loadAbort.current = ctrl;
    setLoading(true);
    setLoadingMore(false);
    setSortLoading(false);
    setSortTruncated(false);
    setErr(null);
    try {
      const res = await api<any>(`/api/reviews/feed?scope=${targetScope}&limit=${PAGE_SIZE}${opts.force ? '&refresh=1' : ''}`, { fresh: opts.fresh, signal: ctrl.signal });
      if (id !== reqId.current || ctrl.signal.aborted) return;
      const items = Array.isArray(res.reviews) ? res.reviews.slice() : [];
      let more = !!res.hasMore;
      let before = res.nextBefore ?? null;
      const activeMode = sortModesRef.current[targetScope] || 'recent';
      if (activeMode !== 'recent' && more && before != null) {
        // Positive/negative sorting needs the whole (capped at 2,000) list, like profile reviews.
        setSortLoading(true);
        const seen = new Set(items.map((r: any) => r.key));
        let guard = 0;
        while (more && before != null && guard < 40) {
          if (id !== reqId.current || ctrl.signal.aborted) return;
          guard += 1;
          const next = await api<any>(`/api/reviews/feed?scope=${targetScope}&limit=50&before=${before}`, { signal: ctrl.signal });
          if (id !== reqId.current || ctrl.signal.aborted) return;
          const batch = Array.isArray(next.reviews) ? next.reviews : [];
          for (const r of batch) if (!seen.has(r.key)) { seen.add(r.key); items.push(r); }
          more = !!next.hasMore;
          before = next.nextBefore ?? null;
          if (!batch.length) break;
        }
        if (id !== reqId.current || ctrl.signal.aborted) return;
        allLoadedRef.current = !more;
        setSortTruncated(more);
        setSortLoading(false);
      } else {
        allLoadedRef.current = !more;
      }
      setReviews(items);
      setHasMore(more);
      setNextBefore(before);
      setCounts(res.counts || null);
      setLinked(res.linked !== false);
    } catch (e: any) {
      if (id !== reqId.current || e?.aborted || ctrl.signal.aborted) return;
      setErr(friendlyError(e, t, 'feed.error'));
    } finally {
      if (id === reqId.current) {
        setLoading(false);
        setSortLoading(false);
      }
    }
  }

  async function chooseSort(next: ReviewSortMode) {
    if (sortLoading) return;
    const target: ReviewSortMode = next === sortMode ? 'recent' : next;
    if (target === 'recent' || !hasMore || allLoadedRef.current) {
      setSortModes((prev) => ({ ...prev, [scope]: target }));
      setSortTruncated(false);
      return;
    }
    const id = reqId.current;
    const targetScope = scope;
    const ctrl = new AbortController();
    try { sortAbort.current?.abort(); } catch { /* noop */ }
    sortAbort.current = ctrl;
    setSortModes((prev) => ({ ...prev, [targetScope]: target }));
    setSortLoading(true);
    setSortTruncated(false);
    setErr(null);
    try {
      const acc = reviews.slice();
      const seen = new Set(acc.map((r: any) => r.key));
      let before = nextBefore;
      let more: boolean = hasMore;
      let guard = 0;
      while (more && before != null && guard < 40) {
        if (id !== reqId.current || ctrl.signal.aborted) return;
        guard += 1;
        const res = await api<any>(`/api/reviews/feed?scope=${targetScope}&limit=50&before=${before}`, { signal: ctrl.signal });
        if (id !== reqId.current || ctrl.signal.aborted) return;
        const batch = res.reviews || [];
        for (const r of batch) if (!seen.has(r.key)) { seen.add(r.key); acc.push(r); }
        more = !!res.hasMore;
        before = res.nextBefore ?? null;
        if (!batch.length) break;
      }
      if (id !== reqId.current || ctrl.signal.aborted) return;
      allLoadedRef.current = !more;
      setReviews(acc);
      setHasMore(more);
      setNextBefore(before);
      setSortTruncated(more);
    } catch (e: any) {
      if (id !== reqId.current || e?.aborted || ctrl.signal.aborted) return;
      setSortModes((prev) => ({ ...prev, [targetScope]: 'recent' }));
      toast(errorText(e, t, 'common.error'), 'err');
    } finally {
      if (id === reqId.current) setSortLoading(false);
    }
  }

  useEffect(() => {
    const cached = peekCache<any>(cacheKey);
    if (cached) {
      setReviews(cached.reviews || []);
      setHasMore(!!cached.hasMore);
      setNextBefore(cached.nextBefore ?? null);
      setCounts(cached.counts || null);
      setLinked(cached.linked !== false);
    } else {
      setReviews([]);
      setHasMore(false);
      setNextBefore(null);
    }
    allLoadedRef.current = false;
    setSortLoading(false);
    setSortTruncated(false);
    load(scope, { fresh: true });
    return () => {
      try { loadAbort.current?.abort(); } catch { /* noop */ }
      try { loadMoreAbort.current?.abort(); } catch { /* noop */ }
      try { sortAbort.current?.abort(); } catch { /* noop */ }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope]);

  function setScope(next: Scope) {
    if (next === scope) return;
    const p = new URLSearchParams(params);
    if (next === 'all') p.delete('scope'); else p.set('scope', next);
    setParams(p, { replace: true });
  }

  async function loadMore() {
    if (loadingMore || sortLoading || sortMode !== 'recent' || !hasMore || nextBefore == null) return;
    const id = reqId.current;
    const targetScope = scope;
    const before = nextBefore;
    const ctrl = new AbortController();
    try { loadMoreAbort.current?.abort(); } catch { /* noop */ }
    loadMoreAbort.current = ctrl;
    setLoadingMore(true);
    try {
      const res = await api<any>(`/api/reviews/feed?scope=${targetScope}&limit=${PAGE_SIZE}&before=${before}`, { signal: ctrl.signal });
      // Discard late responses if the scope changed or another load started while this page was in flight.
      if (id !== reqId.current || targetScope !== scope || ctrl.signal.aborted) return;
      setReviews((prev) => {
        const seen = new Set(prev.map((r) => r.key));
        return [...prev, ...(res.reviews || []).filter((r: any) => !seen.has(r.key))];
      });
      setHasMore(!!res.hasMore);
      setNextBefore(res.nextBefore ?? null);
      if (!res.hasMore) allLoadedRef.current = true;
      if (res.counts) setCounts(res.counts);
    } catch (e: any) {
      if (id !== reqId.current || e?.aborted || ctrl.signal.aborted) return;
      setErr(friendlyError(e, t, 'feed.error'));
    } finally {
      if (id === reqId.current) setLoadingMore(false);
    }
  }

  const visible = useMemo(() => {
    const needle = normText(q.trim());
    let list = needle
      ? reviews.filter((r) => normText(`${r.gameName} ${r.author?.name || ''} ${r.text || ''}`).includes(needle))
      : reviews.slice();
    if (sortMode === 'recent') list = list.slice().sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
    else list = sortProfileReviews(list, sortMode);
    return list;
  }, [reviews, q, sortMode]);

  const total = counts?.all ?? reviews.length;

  return (
    <>
      <header className="masthead">
        <div>
          <h1 className="mast-title">{t('feed.title')}</h1>
          <p className="mast-sub">{t('feed.sub')}</p>
        </div>
        <div className="mast-side">
          <span className="tag gold">{tp('feed.tag', total)}</span>
        </div>
      </header>

      <div className="feed-toolbar">
        <div className="feed-tabs" role="tablist" aria-label={t('feed.tabsAria')} onKeyDown={tabKeyNav(SCOPES, scope, setScope)}>
          {SCOPES.map((s) => (
            <button
              key={s} type="button" role="tab" id={`feed-tab-${s}`} data-tab-id={s}
              aria-selected={scope === s} aria-controls="feed-panel" tabIndex={scope === s ? 0 : -1}
              className={`feed-tab ${scope === s ? 'on' : ''}`}
              onClick={() => setScope(s)}
            >
              {t(s === 'all' ? 'feed.tabAll' : s === 'mine' ? 'feed.tabMine' : 'feed.tabFriends')}
              <span className="n">{counts ? counts[s] : '—'}</span>
            </button>
          ))}
        </div>
        <label className="feed-search">
          <Search size={13} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('feed.searchPlaceholder')} aria-label={t('feed.searchPlaceholder')} />
        </label>
        <div className="feed-sort-btns" aria-label={t('feed.sortAria')}>
          <ReviewSortButtons mode={sortMode} loading={sortLoading || loading} onSelect={chooseSort} />
        </div>
        <button type="button" className="icon-btn feed-refresh" onClick={() => load(scope, { fresh: true, force: true })} disabled={loading || sortLoading} title={t('feed.refresh')} aria-label={t('feed.refresh')}>
          <RefreshCw size={13} className={loading || sortLoading ? 'spin' : ''} />
        </button>
      </div>
      {sortTruncated && <p className="pf-notice feed-sort-note" role="status">{t('profile.sortTruncated')}</p>}

      <div id="feed-panel" role="tabpanel" aria-labelledby={`feed-tab-${scope}`}>
      {!linked && (
        <div className="panel feed-notice">
          <Lock size={16} />
          <div><b>{t('feed.unlinkedTitle')}</b><span>{t('feed.unlinked')}</span></div>
        </div>
      )}

      {err && (
        <div className="panel feed-error" role="alert">
          <div><b>{t('feed.error')}</b><span>{err}</span></div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => load(scope, { fresh: true, force: true })}>{t('feed.retry')}</button>
        </div>
      )}

      {loading && !reviews.length ? (
        <div className="page-loader"><Loader text={t('feed.loading')} /></div>
      ) : linked && !err && reviews.length === 0 ? (
        <div className="panel feed-empty-panel">
          <Empty icon={<Star size={20} />} title={t('feed.emptyTitle')} text={t('feed.empty')} />
        </div>
      ) : linked ? (
        <>
          {visible.length === 0 ? (
            <div className="panel feed-empty-panel">
              <Empty icon={<Search size={20} />} title={t('feed.emptyFilteredTitle')} text={t('feed.emptyFiltered')} />
            </div>
          ) : (
            <div className="feed-grid">
              {visible.map((r) => (
                <article className={`feed-card${r.author?.isMe ? ' is-me' : ''}`} key={r.key}>
                  <div className="feed-art-wrap">
                    <ReviewArt review={r} variant="card" />
                    <Link
                      to={r.author?.isMe ? '/perfil' : `/amigos/${r.author?.steamid}`}
                      className="feed-author-chip" title={r.author?.isMe ? t('profile.openOwn') : t('profile.openFriend', { name: r.author?.name || '' })}
                    >
                      <Avatar name={r.author?.name || '?'} url={r.author?.avatarUrl} size={27} />
                      <b>{r.author?.name || t('shell.steamUser')}</b>
                      {r.author?.isMe && <span className="feed-you">{t('feed.you')}</span>}
                    </Link>
                  </div>
                  <div className="feed-card-body">
                    <h2 className="feed-game">{r.gameName}</h2>
                    {r.text ? <ReviewText text={r.text} className="feed-text" lines={3} /> : null}
                    <div className="feed-foot">
                      <span className="feed-when">
                        {timeAgo(r.updatedAt, t)}<i className="dot" />
                        {r.kind === 'gameKey' ? (String(r.platform || '').trim() || t('feed.externalLabel')) : t('feed.fromSteam')}
                      </span>
                      {r.gameHref ? (
                        <Link to={r.gameHref} className="feed-link">{t('feed.viewReview')} <ArrowRight size={12} /></Link>
                      ) : null}
                    </div>
                    <ReviewLikes review={r} className="feed-likes" />
                  </div>
                </article>
              ))}
            </div>
          )}
          {hasMore && !q.trim() && sortMode === 'recent' && !sortLoading && (
            <div className="feed-more">
              <button type="button" className="btn btn-ghost btn-sm" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? t('feed.loadingMore') : t('feed.loadMore')} {!loadingMore && <ArrowRight size={12} />}
              </button>
            </div>
          )}
        </>
      ) : null}
      </div>
    </>
  );
}
