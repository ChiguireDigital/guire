import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, ChevronDown, Lock, RefreshCw, Search, Star } from 'lucide-react';
import { api, peekCache } from '../api';
import { friendlyError } from '../errors';
import { useI18n } from '../i18n';
import { timeAgo } from '../format';
import { Avatar, Empty, Loader } from '../components/Bits';
import ReviewArt from '../components/ReviewArt';
import ReviewText from '../components/ReviewText';

const PAGE_SIZE = 24;
const SCOPES = ['all', 'mine', 'friends'] as const;
type Scope = typeof SCOPES[number];

function normText(s: string): string {
  try { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  catch { return String(s || '').toLowerCase(); }
}

export default function ReviewsFeed() {
  const { t } = useI18n();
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
  const [sort, setSort] = useState<'recent' | 'rating'>('recent');
  const reqId = useRef(0);

  async function load(targetScope: Scope, opts: { fresh?: boolean; force?: boolean } = {}) {
    const id = ++reqId.current;
    setLoading(true);
    setErr(null);
    try {
      const res = await api<any>(`/api/reviews/feed?scope=${targetScope}&limit=${PAGE_SIZE}${opts.force ? '&refresh=1' : ''}`, { fresh: opts.fresh });
      if (id !== reqId.current) return;
      setReviews(res.reviews || []);
      setHasMore(!!res.hasMore);
      setNextBefore(res.nextBefore ?? null);
      setCounts(res.counts || null);
      setLinked(res.linked !== false);
    } catch (e: any) {
      if (id !== reqId.current) return;
      setErr(friendlyError(e, t, 'feed.error'));
    } finally {
      if (id === reqId.current) setLoading(false);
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
    load(scope, { fresh: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope]);

  function setScope(next: Scope) {
    if (next === scope) return;
    const p = new URLSearchParams(params);
    if (next === 'all') p.delete('scope'); else p.set('scope', next);
    setParams(p, { replace: true });
  }

  async function loadMore() {
    if (loadingMore || !hasMore || nextBefore == null) return;
    setLoadingMore(true);
    try {
      const res = await api<any>(`/api/reviews/feed?scope=${scope}&limit=${PAGE_SIZE}&before=${nextBefore}`);
      setReviews((prev) => {
        const seen = new Set(prev.map((r) => r.key));
        return [...prev, ...(res.reviews || []).filter((r: any) => !seen.has(r.key))];
      });
      setHasMore(!!res.hasMore);
      setNextBefore(res.nextBefore ?? null);
      if (res.counts) setCounts(res.counts);
    } catch (e: any) {
      setErr(friendlyError(e, t, 'feed.error'));
    } finally {
      setLoadingMore(false);
    }
  }

  const visible = useMemo(() => {
    const needle = normText(q.trim());
    let list = needle
      ? reviews.filter((r) => normText(`${r.gameName} ${r.author?.name || ''} ${r.text || ''}`).includes(needle))
      : reviews.slice();
    if (sort === 'rating') list = list.slice().sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0) || Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
    else list = list.slice().sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
    return list;
  }, [reviews, q, sort]);

  const total = counts?.all ?? reviews.length;

  return (
    <>
      <header className="masthead">
        <div>
          <h1 className="mast-title">{t('feed.title')}</h1>
          <p className="mast-sub">{t('feed.sub')}</p>
        </div>
        <div className="mast-side">
          <span className="tag gold">{t('feed.tag', { n: total })}</span>
        </div>
      </header>

      <div className="feed-toolbar">
        <div className="feed-tabs" role="tablist" aria-label={t('feed.tabsAria')}>
          {SCOPES.map((s) => (
            <button
              key={s} type="button" role="tab" aria-selected={scope === s}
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
        <label className="feed-sort">
          <select value={sort} onChange={(e) => setSort(e.target.value as any)} aria-label={t('feed.sortAria')}>
            <option value="recent">{t('feed.sortRecent')}</option>
            <option value="rating">{t('feed.sortRating')}</option>
          </select>
          <ChevronDown size={12} />
        </label>
        <button type="button" className="icon-btn feed-refresh" onClick={() => load(scope, { fresh: true, force: true })} disabled={loading} title={t('feed.refresh')} aria-label={t('feed.refresh')}>
          <RefreshCw size={13} className={loading ? 'spin' : ''} />
        </button>
      </div>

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
                  </div>
                </article>
              ))}
            </div>
          )}
          {hasMore && !q.trim() && sort === 'recent' && (
            <div className="feed-more">
              <button type="button" className="btn btn-ghost btn-sm" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? t('feed.loadingMore') : t('feed.loadMore')} {!loadingMore && <ArrowRight size={12} />}
              </button>
            </div>
          )}
        </>
      ) : null}
    </>
  );
}
