import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { ArrowRight, ExternalLink, GitCompareArrows, Lock, Star, Users } from 'lucide-react';
import { api, peekCache } from '../api';
import { errorText, friendlyError } from '../errors';
import RetryBanner from '../components/RetryBanner';
import { useI18n } from '../i18n';
import { useApp } from '../store';
import { openExternal } from '../external';
import { fmtDate, fmtDecimal, fmtHours, fmtInt, fmtPlaytime, fmtRating } from '../format';
import { Cover, Empty, PageLoader } from '../components/Bits';
import ProfileHero from '../components/ProfileBits';
import ProfileAbout from '../components/ProfileAbout';
import ProfileReviewRow from '../components/ProfileReviewRow';
import ReviewSortButtons, { sortProfileReviews } from '../components/ProfileReviewSort';
import type { ReviewSortMode } from '../components/ProfileReviewSort';
import TopFiveShowcase from '../components/TopFive';
import ProfileMobileTabs from '../components/ProfileMobileTabs';
import type { ProfileMobileTab } from '../components/ProfileMobileTabs';

const PAGE_SIZE = 20;

export default function FriendProfile() {
  const { t, tp } = useI18n();
  const { me, toast } = useApp();
  const { steamid = '' } = useParams();
  const basePath = `/api/friends/${encodeURIComponent(steamid)}/profile`;
  const apiPath = `${basePath}?limit=${PAGE_SIZE}`;
  const [data, setData] = useState<any>(() => peekCache(apiPath));
  const [reviews, setReviews] = useState<any[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [nextBefore, setNextBefore] = useState<number | null>(null);
  const [sortMode, setSortMode] = useState<ReviewSortMode>('recent');
  const [sortLoading, setSortLoading] = useState(false);
  const [sortTruncated, setSortTruncated] = useState(false);
  const allLoadedRef = useRef<boolean>(false);
  const [loading, setLoading] = useState(!data);
  const [loadingMore, setLoadingMore] = useState(false);
  const [err, setErr] = useState<{ message: string; status?: number; code?: string; network?: boolean; timeout?: boolean } | null>(null);
  const [mobileTab, setMobileTab] = useState<ProfileMobileTab>('summary');
  const reqRef = useRef(0);
  const loadAbort = useRef<AbortController | null>(null);
  const loadMoreAbort = useRef<AbortController | null>(null);
  const sortAbort = useRef<AbortController | null>(null);

  function applyData(res: any) {
    setData(res);
    setReviews(res.reviews || []);
    setHasMore(!!res.hasMore);
    setNextBefore(res.nextBefore ?? null);
    allLoadedRef.current = !res.hasMore;
  }

  function abortTransientRequests() {
    for (const ctrl of [loadMoreAbort.current, sortAbort.current]) {
      try { ctrl?.abort(); } catch { /* noop */ }
    }
  }

  async function load(fresh = false) {
    const id = ++reqRef.current;
    abortTransientRequests();
    try { loadAbort.current?.abort(); } catch { /* noop */ }
    const ctrl = new AbortController();
    loadAbort.current = ctrl;
    if (!data) setLoading(true);
    setLoadingMore(false);
    setSortLoading(false);
    setSortTruncated(false);
    setErr(null);
    try {
      const res = await api<any>(apiPath, { fresh, signal: ctrl.signal });
      if (id !== reqRef.current || ctrl.signal.aborted) return;
      applyData(res);
    } catch (e: any) {
      if (id !== reqRef.current || e?.aborted || ctrl.signal.aborted) return;
      setErr({
        message: friendlyError(e, t, 'profile.errorTitle'), status: e?.status, code: e?.code,
        network: e?.network, timeout: e?.timeout,
      });
    } finally {
      if (id === reqRef.current) setLoading(false);
    }
  }

  useEffect(() => {
    setSortMode('recent');
    setSortLoading(false);
    setSortTruncated(false);
    allLoadedRef.current = false;
    const cached = peekCache<any>(apiPath);
    if (cached) applyData(cached); else { setData(null); setReviews([]); setHasMore(false); setNextBefore(null); }
    load(true);
    return () => {
      try { loadAbort.current?.abort(); } catch { /* noop */ }
      abortTransientRequests();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiPath]);

  async function loadMore() {
    if (loadingMore || sortLoading || !hasMore || nextBefore == null) return;
    const id = reqRef.current;
    const before = nextBefore;
    const ctrl = new AbortController();
    try { loadMoreAbort.current?.abort(); } catch { /* noop */ }
    loadMoreAbort.current = ctrl;
    setLoadingMore(true);
    try {
      const res = await api<any>(`${basePath}?limit=${PAGE_SIZE}&before=${before}`, { signal: ctrl.signal });
      // Discard late pages when the friend/profile changed while "Load more" was in flight.
      if (id !== reqRef.current || ctrl.signal.aborted) return;
      setReviews((prev) => {
        const seen = new Set(prev.map((r) => r.key));
        return [...prev, ...(res.reviews || []).filter((r: any) => !seen.has(r.key))];
      });
      setHasMore(!!res.hasMore);
      setNextBefore(res.nextBefore ?? null);
      if (!res.hasMore) allLoadedRef.current = true;
    } catch {
      /* keep current list; user can retry */
    } finally {
      if (id === reqRef.current) setLoadingMore(false);
    }
  }

  /**
   * Positive / negative sort needs every review; load the remaining pages once (50 per request).
   * The API caps this client-side sort at 2,000 reviews; when that cap is reached the UI shows a
   * localized notice instead of silently sorting only part of the list.
   */
  async function chooseSort(next: ReviewSortMode) {
    if (sortLoading) return;
    const target: ReviewSortMode = next === sortMode ? 'recent' : next;
    if (target === 'recent' || !hasMore || allLoadedRef.current) {
      setSortMode(target);
      return;
    }
    const id = reqRef.current;
    const ctrl = new AbortController();
    try { sortAbort.current?.abort(); } catch { /* noop */ }
    sortAbort.current = ctrl;
    setSortMode(target);
    setSortLoading(true);
    try {
      const acc = reviews.slice();
      const seen = new Set(acc.map((r) => r.key));
      let before = nextBefore;
      let more: boolean = hasMore;
      let guard = 0;
      while (more && before != null && guard < 40) {
        if (id !== reqRef.current || ctrl.signal.aborted) return;
        guard += 1;
        const res = await api<any>(`${basePath}?limit=50&before=${before}`, { signal: ctrl.signal });
        if (id !== reqRef.current || ctrl.signal.aborted) return;
        const batch = res.reviews || [];
        for (const r of batch) {
          if (!seen.has(r.key)) { seen.add(r.key); acc.push(r); }
        }
        more = !!res.hasMore;
        before = res.nextBefore ?? null;
        if (!batch.length) break;
      }
      if (id !== reqRef.current || ctrl.signal.aborted) return;
      allLoadedRef.current = !more;
      setReviews(acc);
      setHasMore(more);
      setNextBefore(before);
      setSortTruncated(more);
    } catch (e: any) {
      if (id !== reqRef.current || e?.aborted || ctrl.signal.aborted) return;
      setSortMode('recent');
      toast(friendlyError(e, t), 'err');
    } finally {
      if (id === reqRef.current) setSortLoading(false);
    }
  }

  const featured = useMemo(() => {
    const withText = reviews.filter((r) => String(r.text || '').trim().length > 0);
    if (!withText.length) return null;
    return withText.slice().sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0))[0];
  }, [reviews]);

  if (me?.user?.steamid64 && steamid === String(me.user.steamid64)) return <Navigate to="/perfil" replace />;

  if (!data && loading) return <PageLoader label={t('profile.loading')} />;
  if (!data && err) {
    return (
      <div className="panel pf-error-panel">
        <Empty
          icon={<Users size={20} />}
          title={err.status === 404 || err.status === 403 ? t('profile.notFoundTitle') : t('profile.errorTitle')}
          text={err.status === 404 || err.status === 403 ? t('profile.notFoundText') : errorText(err, t, 'errors.unknown')}
          action={(
            <>
              {err.status !== 404 && err.status !== 403 && (
                <button type="button" className="btn btn-primary btn-sm" onClick={() => load(true)}>{t('common.retry')}</button>
              )}
              <Link to="/amigos" className="btn btn-ghost btn-sm">{t('profile.backFriends')}</Link>
            </>
          )}
        />
      </div>
    );
  }
  if (!data) return null;

  const p = data.profile || {};
  const stats = data.reviewStats || { count: 0, average: 0 };
  const shownReviews = sortProfileReviews(reviews, sortMode);
  const common = data.common || { private: true, count: null, hours: null, games: [] };
  const hasCommon = common && !common.private && common.count != null;
  const friendSinceLabel = p.friendSince ? fmtDate(p.friendSince, { month: 'long', year: 'numeric' }) : null;

  function changeMobileTab(next: ProfileMobileTab) {
    if (next === mobileTab) return;
    setMobileTab(next);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'auto' });
  }

  const sub = (
    <>
      {friendSinceLabel && <span>{t('profile.friendSince', { date: friendSinceLabel })}</span>}
      {friendSinceLabel && p.years != null && <i />}
      {p.years != null && <span className="mono-inline">{t('profile.yearsInList', { n: fmtDecimal(Number(p.years)) })}</span>}
    </>
  );
  const actions = (
    <>
      <button type="button" className="btn btn-ghost btn-sm" onClick={(e) => openExternal(p.steamUrl || `https://steamcommunity.com/profiles/${steamid}`, e)}>
        <ExternalLink size={12} /> {t('profile.viewSteam')}
      </button>
      <Link to={`/amigos?compare=${encodeURIComponent(steamid)}`} className="btn btn-accent btn-sm">
        <GitCompareArrows size={13} /> {t('profile.compare')}
      </Link>
    </>
  );
  const friendHours = Number(common?.friendHours ?? 0);
  const kpis = [
    { key: 'reviews', k: t('profile.kpiReviews'), value: fmtInt(stats.count), sub: t('profile.kpiReviewsSub') },
    {
      key: 'average', k: t('profile.kpiAverage'),
      value: stats.count > 0 ? <><em>{fmtRating(stats.average)}</em><small>/ 10</small></> : '—',
      sub: t('profile.kpiAverageSub'),
    },
    {
      key: 'common', k: t('profile.kpiCommon'),
      value: hasCommon ? <>{fmtInt(common.count)} <small>{t('profile.gamesUnit')}</small></> : '—',
      sub: hasCommon ? t('profile.kpiCommonSub') : t('profile.commonUnavailable'),
    },
    {
      key: 'hours', k: t('profile.kpiCommonHours'),
      value: hasCommon ? fmtPlaytime(common.hours) : '—',
      sub: hasCommon ? (
        <>
          {t('profile.kpiCommonHoursSub')}
          {friendHours > 0 && (
            <span className="hero-repertoire prof-kpi-rep">
              <span>{t('profile.friendRepertoire')}</span>
              <b>{fmtPlaytime(friendHours)}</b>
            </span>
          )}
        </>
      ) : t('profile.commonUnavailable'),
    },
  ];

  return (
    <>
      {err && <RetryBanner onRetry={() => load(true)} />}
      <Link to="/amigos" className="pf-back">
        <ArrowRight size={12} style={{ transform: 'rotate(180deg)' }} /> {t('profile.backFriends')}
      </Link>

      <ProfileHero
        profile={{ name: p.personaName || t('shell.steamUser'), avatarUrl: p.avatarUrl }}
        sub={sub} actions={actions} kpis={kpis}
        cover={data.cover}
      />

      <ProfileMobileTabs tab={mobileTab} onChange={changeMobileTab} reviewsCount={stats.count} />

      <ProfileAbout about={data.about} mobileHidden={mobileTab !== 'summary'} />

      <TopFiveShowcase favorites={data.favorites} guestView mobileHidden={mobileTab !== 'summary'} />

      <div className="pf-layout">
        <section className="panel pf-panel" data-mobile-hidden={mobileTab !== 'reviews' ? 'true' : undefined}>
          <div className="pf-panel-head">
            <div>
              <div className="kicker">{t('profile.reviewsKicker')}</div>
              <h2 className="panel-title">{t('profile.friendReviewsTitle', { name: p.personaName || t('shell.steamUser') })}</h2>
              <p className="panel-sub">{t('profile.friendReviewsSub')}</p>
            </div>
            <div className="pf-panel-head-side pf-head-actions">
              <span className="tag gold">{tp('feed.tag', stats.count)}</span>
              {stats.count > 1 && <ReviewSortButtons mode={sortMode} loading={sortLoading} onSelect={chooseSort} />}
            </div>
          </div>

          {!data.linked && (
            <div className="pf-notice"><Lock size={14} /><span>{t('feed.unlinked')}</span></div>
          )}
          {data.linked && data.cloudError && (
            <div className="pf-notice err"><Lock size={14} /><span>{data.cloudError}</span></div>
          )}
          {sortTruncated && <p className="pf-notice" role="status">{t('profile.sortTruncated')}</p>}

          {reviews.length > 0 ? (
            <>
              {shownReviews.map((r) => <ProfileReviewRow key={r.key} review={r} />)}
              {hasMore && (
                <button type="button" className="pf-panel-more" onClick={loadMore} disabled={loadingMore}>
                  {loadingMore ? t('feed.loadingMore') : t('profile.loadMoreReviews')} {!loadingMore && <ArrowRight size={12} />}
                </button>
              )}
            </>
          ) : data.linked && !data.cloudError ? (
            <div className="pf-empty">
              <Empty icon={<Star size={20} />} title={t('profile.noReviewsTitle')} />
            </div>
          ) : null}
        </section>

        <aside className="pf-side" data-mobile-hidden={mobileTab !== 'summary' ? 'true' : undefined}>
          <section className="panel pf-side-panel">
            <div className="kicker">{t('profile.commonKicker')}</div>
            {hasCommon ? (
              <>
                <h3>{common.games?.length ? t('profile.commonTitle') : t('profile.commonEmptyTitle')}</h3>
                <p className="pf-side-sub">{t('profile.commonCountLine', { games: fmtInt(common.count), hours: fmtHours(common.hours) })}</p>
                {common.games?.length > 0 && (
                  <div className="pf-common-list">
                    {common.games.map((g: any) => (
                      <Link key={g.appid} to={`/juegos/${g.appid}`} className="pf-common-row">
                        <Cover appid={g.appid} name={g.name} coverUrl={g.coverImage} headerImage={g.headerImage} className="pf-common-cover" />
                        <div className="pf-common-info">
                          <b>{g.name}</b>
                          <span>{t('profile.commonHoursRow', { you: fmtHours(g.yourHours), friend: fmtHours(g.friendHours) })}</span>
                        </div>
                      </Link>
                    ))}
                  </div>
                )}
                <Link to={`/amigos?compare=${encodeURIComponent(steamid)}`} className="pf-side-link">{t('profile.openCompare')} <ArrowRight size={12} /></Link>
              </>
            ) : (
              <>
                <h3>{t('profile.commonPrivateTitle')}</h3>
                <p className="pf-side-sub">{t('profile.commonPrivateText')}</p>
              </>
            )}
          </section>

          {featured && (
            <section className="panel pf-side-panel">
              <div className="kicker gold">{t('profile.featuredKicker')}</div>
              <div className="pf-quote">“{featured.text}”<b>{featured.gameName} · {fmtRating(featured.rating)} / 10</b></div>
            </section>
          )}

          <section className="panel pf-side-panel">
            <div className="pf-privacy"><Lock size={12} /><span><b>{t('profile.privacyFriendBold')}</b> {t('profile.privacyFriend')}</span></div>
          </section>
        </aside>
      </div>
    </>
  );
}
