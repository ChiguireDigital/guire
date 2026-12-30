import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ExternalLink, Lock, Settings as SettingsIcon, Star } from 'lucide-react';
import { api, peekCache } from '../api';
import { errorText, friendlyError } from '../errors';
import RetryBanner from '../components/RetryBanner';
import { useI18n } from '../i18n';
import { useApp } from '../store';
import { openExternal } from '../external';
import { fmtHours, fmtInt, fmtPlaytime, fmtRating } from '../format';
import { Cover, Empty, PageLoader } from '../components/Bits';
import ProfileHero from '../components/ProfileBits';
import ProfileAbout from '../components/ProfileAbout';
import type { CoverValue } from '../components/ProfileBits';
import ProfileReviewRow from '../components/ProfileReviewRow';
import ReviewSortButtons, { sortProfileReviews } from '../components/ProfileReviewSort';
import type { ReviewSortMode } from '../components/ProfileReviewSort';
import TopFiveShowcase, { topFiveKey } from '../components/TopFive';
import type { TopFiveItem, TopFiveState } from '../components/TopFive';
import ProfileMobileTabs from '../components/ProfileMobileTabs';
import type { ProfileMobileTab } from '../components/ProfileMobileTabs';

const PAGE_SIZE = 20;

function favState(raw: any): TopFiveState {
  return raw && Array.isArray(raw.items)
    ? { items: raw.items, favoriteKey: raw.favoriteKey ?? null, updatedAt: Number(raw.updatedAt || 0) }
    : { items: [], favoriteKey: null, updatedAt: 0 };
}

export default function MyProfile() {
  const { t, tp } = useI18n();
  const { me, toast } = useApp();
  const basePath = '/api/profile';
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
  const [err, setErr] = useState<string | null>(null);
  const [favorites, setFavorites] = useState<TopFiveState>(() => favState(peekCache(apiPath)?.favorites));
  const [favBusy, setFavBusy] = useState<string | null>(null);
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
    setFavorites(favState(res.favorites));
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
      setErr(friendlyError(e, t, 'profile.errorTitle'));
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
    if (cached) applyData(cached);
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
      // Drop late pages if the profile or request sequence changed while "Load more" was in flight.
      if (id !== reqRef.current || ctrl.signal.aborted) return;
      setReviews((prev) => {
        const seen = new Set(prev.map((r) => r.key));
        return [...prev, ...(res.reviews || []).filter((r: any) => !seen.has(r.key))];
      });
      setHasMore(!!res.hasMore);
      setNextBefore(res.nextBefore ?? null);
      if (!res.hasMore) allLoadedRef.current = true;
    } catch {
      /* keep current list (aborted or transient error) */
    } finally {
      if (id === reqRef.current) setLoadingMore(false);
    }
  }

  /**
   * Positive / negative sort needs every review; load the remaining pages once (50 per request).
   * The API caps the feed at 2,000 reviews for client-side sorting: if that cap is reached the UI
   * shows a localized notice instead of silently sorting only part of the list.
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
      toast(errorText(e, t, 'common.error'), 'err');
    } finally {
      if (id === reqRef.current) setSortLoading(false);
    }
  }

  async function saveCover(cover: CoverValue) {
    try {
      const res = await api<any>('/api/profile/cover', { method: 'PUT', body: { coverUrl: cover.url, zoom: cover.zoom, x: cover.x, y: cover.y } });
      const saved = { ...cover, ...(res?.cover || {}) };
      setData((d: any) => (d ? { ...d, cover: { url: saved.url, video: d.cover?.video ?? null, zoom: saved.zoom, x: saved.x, y: saved.y, saved: true } } : d));
      toast(t('profile.coverSaved'), 'ok');
    } catch (e: any) {
      toast(errorText(e, t, 'profile.coverError'), 'err');
      throw e;
    }
  }

  async function persistFavorites(items: TopFiveItem[], favoriteKey: string | null, busyKey: string, toastKey: string) {
    if (favBusy) return;
    setFavBusy(busyKey);
    try {
      const res = await api<any>('/api/favorites', { method: 'PUT', body: { items, favoriteKey } });
      const next = favState(res);
      setFavorites(next);
      setData((d: any) => (d ? { ...d, favorites: next } : d));
      if (toastKey) toast(t(toastKey), 'ok');
    } catch (e: any) {
      toast(errorText(e, t, 'favorites.errorToast'), 'err');
    } finally {
      setFavBusy(null);
    }
  }

  function removeFavorite(item: TopFiveItem) {
    const key = item.key || topFiveKey(item);
    const items = favorites.items.filter((x) => (x.key || topFiveKey(x)) !== key);
    const isFav = !!favorites.favoriteKey && favorites.favoriteKey === key;
    return persistFavorites(items, isFav ? null : favorites.favoriteKey, key, 'favorites.removedToast');
  }

  function setFavorite(item: TopFiveItem, nextKey: string | null) {
    const key = item.key || topFiveKey(item);
    return persistFavorites(favorites.items, nextKey, key, nextKey ? 'favorites.favoriteSetToast' : 'favorites.favoriteClearedToast');
  }

  function changeMobileTab(next: ProfileMobileTab) {
    if (next === mobileTab) return;
    setMobileTab(next);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'auto' });
  }

  if (!data && loading) return <PageLoader label={t('profile.loading')} />;
  if (!data && err) {
    return (
      <div className="panel pf-error-panel">
        <Empty icon={<Star size={20} />} title={t('profile.errorTitle')} text={err} action={<button type="button" className="btn btn-ghost btn-sm" onClick={() => load(true)}>{t('feed.retry')}</button>} />
      </div>
    );
  }
  if (!data) return null;

  const p = data.profile || {};
  const stats = data.reviewStats || { count: 0, average: 0 };
  const shownReviews = sortProfileReviews(reviews, sortMode);
  const lib = data.library || { games: 0, minutes: 0, hours: 0, achievements: 0, repertoireHours: 0, repertoireExtraHours: 0, repertoireGames: 0, repertoireExternalGames: 0, activeGoal: null, topGames: [] };
  const ageYears = Number(p.steamAgeYears != null ? Math.floor(p.steamAgeYears) : (me?.steamAgeYears ? Math.floor(me.steamAgeYears) : 0));
  const ageLabel = ageYears > 0 ? t(ageYears === 1 ? 'shell.steamYearOne' : 'shell.steamYears', { n: ageYears }) : t('shell.steamAccount');
  const editable = !!data.linked && !!data.cover?.url;

  const sub = (
    <>
      <span>SteamID <b className="mono-inline">{p.steamid}</b></span><i />
      <span>{ageLabel}</span>
    </>
  );
  const actions = (
    <>
      <button type="button" className="btn btn-ghost btn-sm" onClick={(e) => openExternal(p.steamUrl || `https://steamcommunity.com/profiles/${p.steamid}`, e)}>
        <ExternalLink size={12} /> {t('profile.viewSteam')}
      </button>
      <Link to="/ajustes" className="btn btn-accent btn-sm">
        <SettingsIcon size={12} /> {t('profile.settings')}
      </Link>
    </>
  );
  const repHours = Number(lib.repertoireHours ?? 0);
  const repExtra = Number(lib.repertoireExtraHours ?? 0);
  const repGames = Number(lib.repertoireGames ?? lib.games ?? 0);
  const repExtraGames = Number(lib.repertoireExternalGames ?? Math.max(0, repGames - Number(lib.games || 0)));
  const kpis = [
    { key: 'reviews', k: t('profile.kpiReviews'), value: fmtInt(stats.count), sub: t('profile.kpiReviewsOwnSub') },
    {
      key: 'average', k: t('profile.kpiAverage'),
      value: stats.count > 0 ? <><em>{fmtRating(stats.average)}</em><small>/ 10</small></> : '—',
      sub: t('profile.kpiAverageSub'),
    },
    {
      key: 'library', k: t('profile.kpiLibrary'),
      value: <>{fmtInt(lib.games)} <small>{t('profile.gamesUnit')}</small></>,
      sub: (
        <>
          {t('profile.kpiLibrarySteamSub')}
          {repGames > 0 && repGames > Number(lib.games || 0) && (
            <span className="hero-repertoire prof-kpi-rep" title={t('profile.repertoireGamesInfo')}>
              <span>{t('home.repertoireLabel')}</span>
              <b>{fmtInt(repGames)} {t('profile.gamesUnit')}</b>
              {repExtraGames > 0 && (
                <span className="hero-repertoire-sub">{t('profile.repertoireGamesBreakdown', { steam: fmtInt(lib.games), extra: fmtInt(repExtraGames) })}</span>
              )}
            </span>
          )}
        </>
      ),
    },
    {
      key: 'hours', k: t('profile.kpiHours'),
      value: fmtPlaytime(lib.hours),
      sub: (
        <>
          {t('profile.kpiHoursOwnSub', { n: fmtInt(lib.minutes) })}
          {repHours > 0 && (repExtra > 0 || Math.abs(repHours - Number(lib.hours || 0)) > 0.05) && (
            <span className="hero-repertoire prof-kpi-rep" title={t('home.repertoireInfo')}>
              <span>{t('home.repertoireLabel')}</span>
              <b>{fmtPlaytime(repHours)}</b>
              {repExtra > 0 && (
                <span className="hero-repertoire-sub">{t('home.repertoireBreakdown', { steam: fmtPlaytime(lib.hours), extra: fmtPlaytime(repExtra) })}</span>
              )}
            </span>
          )}
        </>
      ),
    },
  ];

  return (
    <>
      {err && <RetryBanner onRetry={() => load(true)} />}
      <ProfileHero
        profile={{ name: p.personaName || me?.user?.personaName || t('shell.steamUser'), avatarUrl: p.avatarUrl || me?.user?.avatarUrl }}
        sub={sub} actions={actions} kpis={kpis}
        cover={data.cover} editable={editable} onSaveCover={saveCover}
      />

      <ProfileMobileTabs tab={mobileTab} onChange={changeMobileTab} reviewsCount={stats.count} />

      <ProfileAbout
        about={data.about}
        editable={!!data.linked}
        mobileHidden={mobileTab !== 'summary'}
        onSaved={(about) => setData((d: any) => (d ? { ...d, about } : d))}
      />

      <TopFiveShowcase
        favorites={favorites}
        editable
        mobileHidden={mobileTab !== 'summary'}
        busyKey={favBusy}
        onRemove={removeFavorite}
        onSetFavorite={setFavorite}
      />

      <div className="pf-layout">
        <section className="panel pf-panel" data-mobile-hidden={mobileTab !== 'reviews' ? 'true' : undefined}>
          <div className="pf-panel-head">
            <div>
              <div className="kicker">{t('profile.reviewsKicker')}</div>
              <h2 className="panel-title">{t('profile.ownReviewsTitle')}</h2>
              <p className="panel-sub">{t('profile.ownReviewsSub')}</p>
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
              <Empty icon={<Star size={20} />} title={t('profile.noReviewsTitle')} text={t('profile.noReviewsOwn')} />
            </div>
          ) : null}

          <Link to="/resenas?scope=mine" className="pf-panel-more">
            {t('profile.allReviewsMine')} <ArrowRight size={12} />
          </Link>
        </section>

        <aside className="pf-side" data-mobile-hidden={mobileTab !== 'summary' ? 'true' : undefined}>
          <section className="panel pf-side-panel">
            <div className="kicker">{t('profile.ownLibraryKicker')}</div>
            <h3>{t('profile.ownLibraryTitle')}</h3>
            <p className="pf-side-sub">{t('profile.ownLibrarySub', { games: fmtInt(lib.games), hours: fmtHours(lib.hours) })}</p>
            {lib.topGames?.length > 0 && (
              <div className="pf-common-list">
                {lib.topGames.map((g: any) => (
                  <Link key={g.appid} to={`/juegos/${g.appid}`} className="pf-common-row">
                    <Cover appid={g.appid} name={g.name} coverUrl={g.coverImage} headerImage={g.headerImage} className="pf-common-cover" />
                    <div className="pf-common-info">
                      <b>{g.name}</b>
                      <span>{t('profile.playedHours', { n: fmtPlaytime(g.hours) })}</span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
            <Link to="/juegos" className="pf-side-link">{t('profile.openGames')} <ArrowRight size={12} /></Link>
          </section>

          <section className="panel pf-side-panel">
            <div className="kicker gold">{t('profile.summaryKicker')}</div>
            <h3>{t('profile.summaryTitle')}</h3>
            <div className="pf-sum-list">
              <div className="pf-sum-row"><span>{t('profile.achievements')}</span><b>{fmtInt(lib.achievements)}</b></div>
              <div className="pf-sum-row"><span>{t('profile.friendsSteam')}</span><b>{fmtInt(p.friendsCount)}</b></div>
              {lib.activeGoal && (
                <div className="pf-sum-row"><span>{t('profile.activeGoal')}</span><b>{lib.activeGoal.title}</b></div>
              )}
            </div>
          </section>

          <section className="panel pf-side-panel">
            <div className="pf-privacy"><Lock size={12} /><span><b>{t('profile.privacyOwnBold')}</b> {t('profile.privacyOwn')}</span></div>
          </section>
        </aside>
      </div>
    </>
  );
}
