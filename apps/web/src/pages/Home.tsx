import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, ChevronLeft, ChevronRight, Lock, RefreshCw, Swords, Trophy } from 'lucide-react';
import { api, peekCache } from '../api';
import { errorText, friendlyError } from '../errors';
import RetryBanner from '../components/RetryBanner';
import { useApp } from '../store';
import { useI18n } from '../i18n';
import {
  fmtDate, fmtHours, fmtInt, fmtMoney, fmtPlaytime, pctLabel, timeAgo,
  steamCoverUrl, steamHeroUrl,
} from '../format';
import { getLadder } from '../ladder';
import { Avatar, BackdropArt, Cover, Empty, Loader, Ring } from '../components/Bits';
import { YearBars } from '../components/Charts';
import { tabKeyNav } from '../components/Tabs';
import { isWebApp } from '../version';

type RangeKey = 'day' | 'week' | 'month' | 'year';
type TFunc = (key: string, vars?: Record<string, string | number>) => string;

const RANGES: { key: RangeKey; tabKey: string; topKey: string; unitKey: string; bestKey: string; avgKey: string }[] = [
  { key: 'day', tabKey: 'home.rangeDay', topKey: 'home.topDay', unitKey: 'home.unitDay', bestKey: 'home.bestDay', avgKey: 'home.avgDay' },
  { key: 'week', tabKey: 'home.rangeWeek', topKey: 'home.topWeek', unitKey: 'home.unitWeek', bestKey: 'home.bestWeek', avgKey: 'home.avgWeek' },
  { key: 'month', tabKey: 'home.rangeMonth', topKey: 'home.topMonth', unitKey: 'home.unitMonth', bestKey: 'home.bestMonth', avgKey: 'home.avgMonth' },
  { key: 'year', tabKey: 'home.rangeYear', topKey: 'home.topYear', unitKey: 'home.unitYear', bestKey: 'home.bestYear', avgKey: 'home.avgYear' },
];

function addDaysStr(key: string, delta: number): string {
  const d = new Date(key + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}
function dayMonthLabel(key: string, locale: string): string {
  if (!key) return '';
  try { return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(key + 'T12:00:00Z')); } catch { return key; }
}
function dayMonthYearLabel(key: string, locale: string): string {
  if (!key) return '';
  try { return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(key + 'T12:00:00Z')); } catch { return key; }
}
function rangeCurrentLabel(range: RangeKey, cur: any, locale: string, t: TFunc): string {
  if (!cur) return '';
  if (range === 'day') return `${t('home.today')} · ${dayMonthLabel(String(cur.periodStart || ''), locale)}`;
  if (range === 'week') return t('home.last7Days');
  if (range === 'month') return t('home.last30Days');
  return t('home.last365Days');
}
function rangeBestLabel(range: RangeKey, best: any, locale: string, t: TFunc): string {
  if (!best) return '';
  const key = String(best.key || '');
  if (range === 'day') return dayMonthLabel(key, locale);
  const span = range === 'week' ? 6 : range === 'month' ? 29 : 364;
  const end = addDaysStr(key, span);
  if (range === 'year') {
    return t('home.rangeBetween', { start: dayMonthYearLabel(key, locale), end: dayMonthYearLabel(end, locale) });
  }
  return t('home.rangeBetween', { start: dayMonthLabel(key, locale), end: dayMonthLabel(end, locale) });
}

/** Background layer for the «Almost 100%» carousel: a single lightweight image per active game, with fade-in on load. */
function NearBgLayer({ game }: { game: any }) {
  const sources = useMemo(() => [
    game.cardImage, game.heroImage, steamHeroUrl(game.appid), game.coverImage, steamCoverUrl(game.appid), game.headerImage,
  ].filter(Boolean) as string[], [game.appid, game.cardImage, game.heroImage, game.coverImage, game.headerImage]);
  const [idx, setIdx] = useState(0);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => { setIdx(0); setLoaded(false); }, [game.appid, game.heroImage, game.headerImage]);
  const src = sources[Math.min(idx, sources.length - 1)] || null;
  return (
    <div className={`near-bg-layer ${loaded || !src ? 'on' : ''}`} data-appid={game.appid} data-src={src || ''} aria-hidden="true">
      {src ? (
        <img
          key={src}
          src={src}
          alt=""
          loading="lazy"
          draggable={false}
          decoding="async"
          onLoad={() => setLoaded(true)}
          onError={() => { setLoaded(false); setIdx((i) => i + 1); }}
        />
      ) : (
        <div className="near-bg-grad" />
      )}
    </div>
  );
}

function FriendSessionRow({ s }: { s: any }) {
  const { t } = useI18n();
  const inner = (
    <>
      <Avatar name={s.personaName || '?'} url={s.avatarUrl} size={28} />
      <Cover appid={s.appid} name={s.name || s.gameName} iconUrl={s.iconUrl} coverUrl={s.coverImage} headerImage={s.headerImage} className="c-sm" />
      <span className="fs-main">
        <span className="fs-name">{s.personaName || 'Steam friend'}</span>
        <span className="fs-game">{s.name || s.gameName}</span>
      </span>
      <span className="fs-side">
        {s.active ? (
          <>
            <span className="fs-now"><i className="fs-live-dot" /> {t('home.friendPlayingNow')}</span>
            <span className="fs-meta">{t('home.friendStarted', { ago: timeAgo(s.startedAt, t) })}</span>
          </>
        ) : (
          <>
            <span className="fs-dur">{fmtPlaytime(Number(s.minutes || 0) / 60)}</span>
            <span className="fs-meta">{s.endedAt ? timeAgo(s.endedAt, t) : ''}</span>
          </>
        )}
      </span>
    </>
  );
  return s.inLibrary
    ? <Link to={`/juegos/${s.appid}`} className="fs-row">{inner}</Link>
    : <div className="fs-row">{inner}</div>;
}

export default function HomePage() {
  const { me, refreshMe, toast } = useApp();
  const { t, tp, locale } = useI18n();
  const navigate = useNavigate();
  const [data, setData] = useState<any>(() => peekCache('/api/dashboard'));
  const [chSummary, setChSummary] = useState<any>(null);
  const [liveNowPlaying, setLiveNowPlaying] = useState<{ appid: number; name: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [range, setRange] = useState<RangeKey>('month');
  const [nearIdx, setNearIdx] = useState(0);
  const followUps = useRef(0);
  const refreshTimer = useRef<number | null>(null);
  const dashInFlight = useRef(false);
  const dashAbort = useRef<AbortController | null>(null);
  const liveInFlight = useRef(false);
  const liveAbort = useRef<AbortController | null>(null);
  const liveFingerprint = useRef('');
  const liveChFingerprint = useRef('');
  const user = me.user;

  // First-run web onboarding: new web accounts see the welcome guide once before Home.
  useEffect(() => {
    if (isWebApp() && me && me.webOnboardingDone === false) navigate('/onboarding', { replace: true });
  }, [me, navigate]);

  function load(fresh = false, follow = false) {
    if (!follow) followUps.current = 0;
    // Never overlap dashboard requests (intervals, focus and game-state events share the same guard).
    if (dashInFlight.current) return;
    dashInFlight.current = true;
    try { dashAbort.current?.abort(); } catch { /* noop */ }
    const ctrl = new AbortController();
    dashAbort.current = ctrl;
    // The initial load has no abort signal so it shares the /api/dashboard request that AppProvider
    // prefetched at boot (in-flight dedupe / 15 s cache). Fresh refreshes keep their own abort signal.
    const req = fresh ? api('/api/dashboard?fresh=1', { fresh: true, signal: ctrl.signal }) : api('/api/dashboard');
    req.then((d) => {
      if (ctrl.signal.aborted) return;
      setData(d); setErr(null);
      // Lightweight sync runs in the background: if it was active, refresh until it finishes.
      if (d?.syncing && followUps.current < 4) {
        followUps.current += 1;
        if (refreshTimer.current) window.clearTimeout(refreshTimer.current);
        refreshTimer.current = window.setTimeout(() => { load(true, true); void refreshMe(); }, 900);
      }
    }).catch((e) => {
      if (e?.aborted || ctrl.signal.aborted) return;
      setErr(friendlyError(e, t, 'home.errorTitle'));
    }).finally(() => {
      if (dashAbort.current === ctrl) dashInFlight.current = false;
    });
  }

  useEffect(() => {
    load();
    // While Home is visible on desktop, refresh every 30 s so playtime updates on its own.
    // On the web the single WebLive poller feeds live sessions and the dashboard updates on focus/events.
    const liveTimer = isWebApp() ? 0 : window.setInterval(() => {
      if (document.visibilityState === 'visible') load(true);
    }, 30000);
    const fullTimer = window.setInterval(() => {
      if (me?.user?.syncStatus === 'running') { load(true); void refreshMe(); }
    }, 5000);
    const onWake = () => {
      if (document.visibilityState === 'visible') { load(true); void refreshMe(); }
    };
    let gameRefresh: number | null = null;
    const onGameState = () => {
      if (gameRefresh) window.clearTimeout(gameRefresh);
      gameRefresh = window.setTimeout(() => {
        load(true);
        gameRefresh = window.setTimeout(() => { load(true); void refreshMe(); }, 2500);
      }, 400);
    };
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('focus', onWake);
    window.addEventListener('guire:game-state', onGameState as EventListener);
    return () => {
      if (liveTimer) window.clearInterval(liveTimer);
      if (fullTimer) window.clearInterval(fullTimer);
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('focus', onWake);
      window.removeEventListener('guire:game-state', onGameState as EventListener);
      if (gameRefresh) window.clearTimeout(gameRefresh);
      if (refreshTimer.current) window.clearTimeout(refreshTimer.current);
      try { dashAbort.current?.abort(); } catch { /* noop */ }
      dashInFlight.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.supporter, user.syncStatus]);

  useEffect(() => {
    let alive = true;
    let liveInterval: number | null = null;
    const apply = (d: any) => { if (alive && d) setChSummary(d); };
    // Unread challenges arrive through Shell's summary poll and through /api/live below (no extra cloud call here).
    const onCh = (e: Event) => apply((e as CustomEvent).detail);
    window.addEventListener('guire:challenges', onCh);

    // Live snapshot: desktop polls /api/live every 4 s; web consumes the single WebLive aggregate event.
    // Only commits to React state when sessions actually changed and never overlaps requests.
    function applyLive(j: any, broadcast: boolean) {
      if (!alive || !j) return;
      const recent = Array.isArray(j.recentSessions) ? j.recentSessions : null;
      const friends = j.friendSessions || null;
      const fp = JSON.stringify({ recent, friends });
      if (fp !== liveFingerprint.current) {
        liveFingerprint.current = fp;
        setData((prev: any) => (prev ? {
          ...prev,
          recentSessions: recent ?? prev.recentSessions,
          friendSessions: friends ?? prev.friendSessions,
        } : prev));
      }
      if (j.challengeSummary) {
        const chFp = JSON.stringify(j.challengeSummary.unread || null);
        if (chFp !== liveChFingerprint.current) {
          liveChFingerprint.current = chFp;
          setChSummary(j.challengeSummary);
          if (broadcast) window.dispatchEvent(new CustomEvent('guire:challenges-data', { detail: { unread: j.challengeSummary.unread } }));
        }
      }
    }
    async function pollLive() {
      if (liveInFlight.current) return;
      liveInFlight.current = true;
      const ctrl = new AbortController();
      liveAbort.current = ctrl;
      try {
        const r = await fetch('/api/live', { cache: 'no-store', credentials: 'include', signal: ctrl.signal });
        if (!r.ok) return;
        const j = await r.json();
        if (!alive || ctrl.signal.aborted) return;
        applyLive(j, true);
      } catch { /* keep the last snapshot (also ignores aborted requests) */ }
      finally {
        if (liveAbort.current === ctrl) liveInFlight.current = false;
      }
    }
    const onWebLive = (e: Event) => applyLive((e as CustomEvent).detail, false);
    // Shell polls the running Steam game for the whole app; use it to flip the focus card immediately.
    const onGameState = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      const g = detail?.playing && detail?.game?.appid
        ? { appid: Number(detail.game.appid), name: String(detail.game.name || '') }
        : null;
      setLiveNowPlaying(g);
      if (!isWebApp()) void pollLive();
    };
    if (isWebApp()) window.addEventListener('guire:live-data', onWebLive);
    else {
      pollLive();
      // Desktop: 4 s for a snappy "playing now" from the local engine.
      const liveId = window.setInterval(() => { if (document.visibilityState === 'visible') pollLive(); }, 4000);
      liveInterval = liveId;
    }
    const onLiveWake = () => { if (!isWebApp() && document.visibilityState === 'visible') pollLive(); };
    document.addEventListener('visibilitychange', onLiveWake);
    window.addEventListener('focus', onLiveWake);
    window.addEventListener('guire:game-state', onGameState as EventListener);
    return () => {
      alive = false;
      if (liveInterval) window.clearInterval(liveInterval);
      try { liveAbort.current?.abort(); } catch { /* noop */ }
      document.removeEventListener('visibilitychange', onLiveWake);
      window.removeEventListener('focus', onLiveWake);
      window.removeEventListener('guire:game-state', onGameState as EventListener);
      window.removeEventListener('guire:challenges', onCh);
      window.removeEventListener('guire:live-data', onWebLive);
    };
  }, []);

  async function retrySync() {
    setSyncing(true);
    try {
      await api('/api/sync', { method: 'POST' });
      await refreshMe();
      navigate('/onboarding');
    } catch (e: any) {
      toast(errorText(e, t, 'settings.toastSyncError'), 'err');
      setSyncing(false);
    }
  }

  if (err && !data) {
    return (
      <div className="panel">
        <Empty icon={<Lock size={22} />} title={t('home.errorTitle')} text={err} action={<button className="btn btn-primary" onClick={() => load(true)}>{t('common.retry')}</button>} />
      </div>
    );
  }
  if (!data) return <div className="page-loader"><Loader text={t('common.loading')} /></div>;

  const { kpis, achievementsByYear, topGames, nearComplete, lastPlayed, recentSessions = [], friendSessions = { active: [], recent: [] }, ranges = {} } = data;
  const fsActive: any[] = friendSessions.active || [];
  const fsRecent: any[] = friendSessions.recent || [];
  const challengeUnread = Number(chSummary?.unread?.total || 0);
  const isDemoAccount = user.isDemo;
  const firstYear = achievementsByYear.length ? achievementsByYear[0].year : null;
  const rangeMeta = RANGES.find((r) => r.key === range)!;
  const rangeData = ranges[range] || { points: [], hasData: false, current: null, stats: null };
  const cur = rangeData.current;
  const curPct = cur && cur.daysTotal > 0 ? Math.min(100, Math.round((cur.daysRegistered / cur.daysTotal) * 100)) : 0;
  const sinceLabel = data.trackedSince ? fmtDate(data.trackedSince, { day: 'numeric', month: 'short' }) : '';
  const rtop: any[] = cur?.topGames || [];
  const st: any = rangeData.stats;
  const freeCount = Number(kpis.freeGameCount || 0);
  const familyCount = Number(kpis.familyGameCount || 0);
  const ownedCount = Number(kpis.ownedGameCount ?? kpis.gameCount ?? 0);
  const libraryCount = Number(kpis.gameCount ?? ownedCount);
  const valueCurrency = String(kpis.libraryValueCurrency || 'USD');
  const repertoireHours = Number(kpis.repertoireHours ?? kpis.totalHours ?? 0);
  const repertoireExtraHours = Number(kpis.repertoireExtraHours ?? 0);
  const showRepertoire = repertoireHours > 0 && (repertoireExtraHours > 0 || Math.abs(repertoireHours - Number(kpis.totalHours || 0)) > 0.05);

  // Star game = the one with the most hours; its hero art decorates the main spread (a single image, without downloading 3 versions)
  const starGame = topGames?.[0] || null;
  const starArt = starGame ? [starGame.cardImage, starGame.heroImage, steamHeroUrl(starGame.appid), starGame.coverImage, starGame.headerImage] : [];
  const stackCovers = topGames ? topGames.slice(0, 3).slice().reverse() : [];

  // Focus card: while a Steam game is running it becomes "Jugando ahora"; when it closes it returns to "Último jugado".
  const activeRow = recentSessions.find((s: any) => s && s.active) || null;
  let playingSession: any = null;
  if (liveNowPlaying && liveNowPlaying.appid) {
    if (activeRow && Number(activeRow.appid) === Number(liveNowPlaying.appid)) {
      playingSession = activeRow;
    } else {
      const sameLast = lastPlayed && Number(lastPlayed.appid) === Number(liveNowPlaying.appid) ? lastPlayed : null;
      playingSession = {
        appid: Number(liveNowPlaying.appid), name: liveNowPlaying.name || activeRow?.name || sameLast?.name || '',
        iconUrl: sameLast?.iconUrl || null, coverImage: sameLast?.coverImage || null, cardImage: sameLast?.cardImage || null,
        headerImage: sameLast?.headerImage || null, heroImage: sameLast?.heroImage || null,
        playtimeHours: sameLast?.playtimeHours ?? null, minutes: activeRow?.minutes || 1, active: true,
      };
    }
  } else if (activeRow) {
    playingSession = activeRow;
  }
  const playingNow = !!playingSession;
  const focusGame = playingSession
    ? { ...playingSession, isPlaying: true }
    : lastPlayed ? { ...lastPlayed, isPlaying: false } : null;
  // When the most-played game is also the last played one (not currently playing), show a single
  // hero instead of duplicating the same art/card; the "last played" time moves into the star meta.
  const sameAsStar = !playingNow && !!starGame && !!focusGame && Number(starGame.appid) === Number(focusGame.appid);
  const lastArt = focusGame ? [focusGame.cardImage, focusGame.heroImage, steamHeroUrl(focusGame.appid), focusGame.coverImage, focusGame.headerImage].filter(Boolean) : [];

  // Almost 100%
  const nearList: any[] = nearComplete || [];
  const activeIdx = nearList.length ? ((nearIdx % nearList.length) + nearList.length) % nearList.length : 0;
  const near0 = nearList[activeIdx] || null;
  function stepNear(delta: number) {
    if (nearList.length) setNearIdx((i) => (i + delta + nearList.length) % nearList.length);
  }

  const ladder = near0?.nextAchievement?.globalPercent != null ? getLadder(near0.nextAchievement.globalPercent) : null;
  const hiddenPlaytime = data?.user?.playtimeHidden || user.playtimeHidden;

  return (
    <>
      {err && <RetryBanner onRetry={() => load(true)} />}
      {user.isPrivate && !isDemoAccount && (
        <div className="alert warn">
          <Lock size={15} />
          <div>
            <b>{t('home.privateTitle')}</b> {t('home.privateText')}
            <button className="btn btn-sm btn-primary" style={{ marginLeft: 10 }} onClick={retrySync} disabled={syncing}><RefreshCw size={12} /> {syncing ? t('home.retrying') : t('home.retrySync')}</button>
          </div>
        </div>
      )}
      {hiddenPlaytime && !isDemoAccount && (
        <div className="alert warn">
          <Lock size={15} />
          <div>
            <b>{t('home.hiddenTitle')}</b> {t('home.hiddenText')}
          </div>
        </div>
      )}
      {user.syncStatus === 'running' && !isDemoAccount && (
        <div className="alert info">
          <span className="mini-spinner" /> {t('home.syncing', { pct: user.syncProgress })}
          <Link to="/onboarding" className="alert-link">{t('home.syncingLink')}</Link>
        </div>
      )}
      {challengeUnread > 0 && (
        <Link to="/retos" className="alert info challenge-alert">
          <Swords size={15} />
          <div>
            <b>{t('challenges.bannerTitle')}</b> {tp('challenges.bannerText', challengeUnread)}
          </div>
          <span className="alert-link">{t('challenges.open')}</span>
        </Link>
      )}

      {/* Masthead */}
      <header className="masthead">
        <div>
          <h1 className="mast-title">{t('home.title')}</h1>
        </div>
      </header>

      {/* Hero spread: giant figure + star game with art */}
      <section className={`home-hero ${starGame ? '' : 'solo'}`}>
        <div className="hero-numbers">
          <div className="kicker">{t('home.heroKicker')}</div>
          <div className="hero-big">
            <span className="hero-big-num">{fmtInt(Math.round(kpis.totalHours))}</span>
            <span className="hero-big-unit">h</span>
          </div>
          <div className="hero-big-cap">{t('home.heroCaption')}</div>
          {showRepertoire && (
            <div className="hero-repertoire" title={t('home.repertoireInfo')}>
              <span>{t('home.repertoireLabel')}</span>
              <b>{fmtPlaytime(repertoireHours)}</b>
              {repertoireExtraHours > 0 && (
                <span className="hero-repertoire-sub">
                  {t('home.repertoireBreakdown', { steam: fmtPlaytime(kpis.totalHours), extra: fmtPlaytime(repertoireExtraHours) })}
                </span>
              )}
            </div>
          )}
          <div className="hero-ledger">
            <div className="hl-item">
              <span className="k">{t('home.kpiGames')}</span>
              <span className="v">{fmtInt(libraryCount)}</span>
              <span className="s">
                {familyCount > 0 ? t('home.kpiOwnedFamilySub', { owned: fmtInt(ownedCount), family: fmtInt(familyCount) }) : t('home.kpiOwnedSub')}
                {freeCount > 0 ? <> · <em>{t('home.kpiFreeSub', { n: fmtInt(freeCount) })}</em></> : null}
              </span>
            </div>
            <div className="hl-item">
              <span className="k">{t('home.kpiAchievements')}</span>
              <span className="v">{fmtInt(kpis.achievementsUnlocked)}</span>
              <span className="s">{firstYear ? <>{t('home.kpiAchSubPrefix')} <em>{firstYear}</em></> : t('home.kpiAchievementsSyncing')}</span>
            </div>
            {(!isWebApp() || kpis.libraryValueCents > 0) && (
              <div className="hl-item">
                <span className="k">{t('home.kpiValue')}</span>
                <span className="v">{fmtMoney(kpis.libraryValueCents, valueCurrency)}</span>
                <span className="s">{kpis.costPerHourCents > 0 ? <>{t('home.kpiValueSub')} · <em>{fmtMoney(kpis.costPerHourCents, valueCurrency)}/h</em></> : t('home.kpiValueSub')}</span>
              </div>
            )}
          </div>
        </div>

        {starGame && (
          <Link to={`/juegos/${starGame.appid}`} className="hero-game">
            <BackdropArt className="hero-game-art" sources={starArt} eager />
            <div className="hero-game-shade" />
            <div className="hero-game-copy">
              <div className="kicker gold">{t('home.mostPlayed')}</div>
              <div className="hero-game-name">{starGame.name}</div>
              <div className="hero-game-meta">
                <span><b>{fmtPlaytime(starGame.playtimeHours)}</b> {t('home.hoursPlayedSuffix')}</span>
                <i />
                <span><b>{starGame.sharePct}%</b> {t('home.shareOfTimeSuffix')}</span>
                {starGame.completion && (
                  <>
                    <i />
                    <span><b>{starGame.completion.earned}/{starGame.completion.total}</b> {t('home.achMetaSuffix')} · {pctLabel(starGame.completion.pct)}</span>
                  </>
                )}
                {sameAsStar && starGame.lastPlayed && (
                  <>
                    <i />
                    <span>{t('detail.lastPlayed', { ago: timeAgo(starGame.lastPlayed, t) })}</span>
                  </>
                )}
              </div>
            </div>
            <div className="hero-covers" aria-hidden="true">
              {stackCovers.map((g: any, i: number) => (
                <Cover key={g.appid} appid={g.appid} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className={`hc hc-${i}`} eager={i === 0} />
              ))}
            </div>
          </Link>
        )}
      </section>

      {/* Last played / playing now + recent play sessions */}
      {(focusGame || recentSessions.length > 0) && (
        <section className={`home-recent${!focusGame || sameAsStar ? ' is-single' : ''}`}>
          {focusGame && !sameAsStar && (
            <Link to={`/juegos/${focusGame.appid}`} className={`last-played-card ${playingNow ? 'is-playing' : ''}`}>
              <BackdropArt className="hero-game-art" sources={lastArt} eager />
              <div className="hero-game-shade" />
              <div className="last-played-copy">
                <div className={`kicker last-played-kicker ${playingNow ? 'is-playing' : 'gold'}`}>
                  {playingNow && <span className="last-live-dot" aria-hidden="true" />}
                  {playingNow ? t('home.recentNow') : t('home.lastPlayed')}
                </div>
                <div className="hero-game-name">{focusGame.name}</div>
                <div className="hero-game-meta">
                  {focusGame.playtimeHours != null && (
                    <>
                      <span><b>{fmtPlaytime(focusGame.playtimeHours)}</b> {t('home.hoursPlayedSuffix')}</span>
                      <i />
                    </>
                  )}
                  {playingNow ? (
                    <span className="last-playing-now">
                      <span className="last-live-dot" aria-hidden="true" />
                      {t('home.currentSession', { time: fmtPlaytime(Number(playingSession?.minutes || 1) / 60) })}
                    </span>
                  ) : (
                    <span>{focusGame.lastPlayed ? t('detail.lastPlayed', { ago: timeAgo(focusGame.lastPlayed, t) }) : t('detail.neverPlayed')}</span>
                  )}
                </div>
              </div>
            </Link>
          )}
          <div className="panel recent-panel">
            <div className="panel-head">
              <div>
                <div className="kicker">{t('home.recentKicker')}</div>
                <h2 className="panel-title">{t('home.recentTitle')}</h2>
              </div>
            </div>
            {recentSessions.length === 0 ? (
              <div className="inline-empty">{t('home.recentEmpty')}</div>
            ) : (
              <div className="recent-list">
                {recentSessions.slice(0, 3).map((s: any) => (
                  <Link to={`/juegos/${s.appid}`} key={s.id} className="recent-row">
                    <Cover appid={s.appid} name={s.name} iconUrl={s.iconUrl} coverUrl={s.coverImage} headerImage={s.headerImage} className="c-sm" />
                    <span className="recent-main">
                      <span className="recent-name">{s.name}</span>
                      <span className="recent-meta">
                        {s.endedAt ? fmtDate(s.endedAt, { day: 'numeric', month: 'short' }) : t('home.recentNow')}
                      </span>
                    </span>
                    <span className={`recent-dur ${s.active ? 'is-live' : ''}`}>
                      {s.active ? t('home.recentNow') : fmtPlaytime(Number(s.minutes || 0) / 60)}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Friends' sessions (cloud presence): who is playing now + recent sessions */}
      <section className="panel friends-sessions-panel">
        <div className="panel-head">
          <div>
            <h2 className="panel-title">{t('home.friendsSessionsTitle')}</h2>
          </div>
          <Link to="/amigos" className="text-link">{t('home.friendsSessionsLink')} <ArrowRight size={12} /></Link>
        </div>
        {friendSessions.linked === false ? (
          <div className="inline-empty">{t('home.friendsSessionsUnlinked')}</div>
        ) : fsActive.length + fsRecent.length === 0 ? (
          <div className="inline-empty">{t('home.friendsSessionsEmpty')}</div>
        ) : (
          <div className="fs-grid">
            <div className="fs-block">
              <div className="fs-head">
                <span className="fs-head-label"><i className="fs-live-dot" /> {t('home.friendsNow')}</span>
                <span className="mono-dim">{fsActive.length}</span>
              </div>
              {fsActive.length > 0
                ? fsActive.slice(0, 4).map((s: any) => <FriendSessionRow key={`a-${s.steamid}-${s.appid}-${s.startedAt}`} s={{ ...s, active: true }} />)
                : <div className="inline-empty small">{t('home.friendsNowEmpty')}</div>}
            </div>
            <div className="fs-block">
              <div className="fs-head">
                <span className="fs-head-label">{t('home.friendsRecent')}</span>
                <span className="mono-dim">{fsRecent.length}</span>
              </div>
              {fsRecent.length > 0
                ? fsRecent.slice(0, 5).map((s: any) => <FriendSessionRow key={`r-${s.steamid}-${s.appid}-${s.startedAt}`} s={{ ...s, active: false }} />)
                : <div className="inline-empty small">{t('home.friendsRecentEmpty')}</div>}
            </div>
          </div>
        )}
      </section>

      {/* Split spread: Playtime | Achievements by year */}
      <section className="spread split-time">
        <div className="pane">
          <div className="pane-head">
            <div>
              <div className="kicker">{t('home.activityKicker')}</div>
              <h2 className="pane-title">{t('home.timeTitle')}</h2>
            </div>
            <div className="tabs" role="tablist" aria-label={t('home.rangeAria')} onKeyDown={tabKeyNav<RangeKey>(RANGES.map((r) => r.key), range, setRange)}>
              {RANGES.map((r) => (
                <button
                  key={r.key}
                  id={`home-range-tab-${r.key}`}
                  data-tab-id={r.key}
                  type="button"
                  role="tab"
                  aria-selected={range === r.key}
                  aria-controls="home-range-panel"
                  tabIndex={range === r.key ? 0 : -1}
                  className={range === r.key ? 'on' : ''}
                  onClick={() => setRange(r.key)}
                >
                  {t(r.tabKey)}
                </button>
              ))}
            </div>
          </div>

          <div id="home-range-panel" role="tabpanel" aria-labelledby={`home-range-tab-${range}`}>
          {cur && (
            <div className="time-body">
              <div className="time-main">
                <div className="time-period">{rangeCurrentLabel(range, cur, locale, t)}</div>
                <div className="time-big">
                  {cur.hours > 0 && cur.hours < 1
                    ? <>{Math.max(1, Math.round(Number(cur.hours) * 60))}<small>min</small></>
                    : <>{fmtHours(cur.hours)}<small>h</small></>}
                </div>
                <div className="time-cap">{t('home.timeCaption')} <span>{t(rangeMeta.unitKey)}</span></div>
                {cur.daysTotal > 1 && (
                  <div className="time-progress">
                    <div className="bar-track"><i style={{ width: `${curPct}%` }} /></div>
                    <span>{t('home.daysRegistered', { n: cur.daysRegistered, m: cur.daysTotal })}</span>
                  </div>
                )}
                {cur.daysTotal > 1 && cur.partialFromStart && sinceLabel && (
                  <div className="time-since">{t('home.inGuireSince', { date: sinceLabel })}</div>
                )}
              </div>

              <div className="time-top">
                <div className="mini-head">
                  <span className="kicker">{t(rangeMeta.topKey)}</span>
                  <span className="mono-dim">{t('home.byHours')}</span>
                </div>
                {rtop.length > 0 ? (
                  <div className="rank-list">
                    {rtop.slice(0, 5).map((g: any, i: number) => (
                      <Link to={`/juegos/${g.appid}`} key={`${g.appid}-${i}`} className="rank-row" title={t('home.rankRowTitle', { name: g.name, hours: fmtPlaytime(g.hours) })}>
                        <span className="rank-idx">{String(i + 1).padStart(2, '0')}</span>
                        <Cover appid={g.appid} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="c-sm" />
                        <span className="rank-main">
                          <span className="rank-line">
                            <span className="rank-name">{g.name}</span>
                            <span className="rank-hours">{fmtPlaytime(g.hours)}</span>
                          </span>
                          <span className="rank-bar"><i style={{ width: `${Math.max(6, Math.min(100, g.pct))}%` }} /></span>
                        </span>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <div className="inline-empty">{t('home.inlineEmpty')}</div>
                )}
              </div>
            </div>
          )}

          {rangeData.hasData && st && st.best && (
            <div className="time-stats">
              <div className="ts">
                <span className="k">{t(rangeMeta.bestKey)}</span>
                <span className="v">{rangeBestLabel(range, st.best, locale, t)} <em>· {fmtPlaytime(st.best.hours)}</em></span>
              </div>
              <div className="ts">
                <span className="k">{t(rangeMeta.avgKey)}</span>
                <span className="v"><em>{fmtPlaytime(st.average)}</em></span>
              </div>
            </div>
          )}
          </div>

        </div>

        <div className="pane pane-years">
          <div className="pane-head">
            <div>
              <div className="kicker">{t('home.trajectoryKicker')}</div>
              <h2 className="pane-title">{t('home.achievementsByYear')}</h2>
            </div>
            <span className="mono-dim">{firstYear}—{data.year}</span>
          </div>
          <YearBars data={achievementsByYear} currentYear={data.year} />
        </div>
      </section>

      {/* Open ranking + Almost 100% */}
      <section className="home-bottom">
        <div className="open-section top-games">
          <div className="section-head">
            <div>
              <div className="kicker">{t('home.rankingKicker')}</div>
              <h2 className="section-title">{t('home.rankingTitle')}</h2>
            </div>
            <Link to="/juegos" className="text-link">{t('common.seeAll')} <ArrowRight size={12} /></Link>
          </div>
          <div className="top-list">
            {topGames.map((g: any, i: number) => (
              <Link to={`/juegos/${g.appid}`} key={g.appid} className="top-row">
                <span className={`rank-idx big ${i === 0 ? 'gold' : ''}`}>{String(i + 1).padStart(2, '0')}</span>
                <Cover appid={g.appid} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="c-lg" />
                <span className="top-main">
                  <span className="rank-line">
                    <span className="top-name">{g.name}</span>
                    <span className="top-hours">{fmtPlaytime(g.playtimeHours)}</span>
                  </span>
                  <span className="top-meta">{t('home.shareTotal', { pct: g.sharePct })}</span>
                  <span className="rank-bar"><i style={{ width: `${Math.max(4, Math.min(100, g.sharePct))}%` }} /></span>
                </span>
              </Link>
            ))}
            {topGames.length === 0 && <Empty title={t('home.noGamesTitle')} text={t('home.noGamesText')} />}
          </div>
        </div>

        <div className="near-card">
          {near0 && (
            <div className="near-bg-stack" aria-hidden="true">
              <NearBgLayer key={near0.appid} game={near0} />
            </div>
          )}
          <div className="near-bg-fade" />
          <div className="near-head">
            <div>
              <div className="kicker">{t('home.nearKicker')}</div>
              <h2 className="near-title">{t('home.nearTitle')}</h2>
            </div>
          </div>

          {near0 ? (
            <>
              <button type="button" className="near-arrow left" onClick={() => stepNear(-1)} aria-label={t('home.prevGame')} disabled={nearList.length < 2}><ChevronLeft size={17} /></button>
              <button type="button" className="near-arrow right" onClick={() => stepNear(1)} aria-label={t('home.nextGame')} disabled={nearList.length < 2}><ChevronRight size={17} /></button>
              <div className="near">
                <Ring pct={near0.pct} size={104} stroke={7}>
                  <b>{pctLabel(near0.pct)}</b>
                  <span>{t('home.completed')}</span>
                </Ring>
                <div className="near-game">{near0.name}</div>
                <div className="near-prog">{t('home.nearProgress', { earned: near0.earned, total: near0.total })}</div>
                {near0.nextAchievement && (
                  <div className="near-miss">
                    <span className="k">{t('home.missingKicker')}</span>
                    <span className="v">«{near0.nextAchievement.name}»{ladder && near0.nextAchievement.globalPercent != null ? <em>{t('home.missingMeta', { rarity: t(ladder.labelKey).toLowerCase(), pct: near0.nextAchievement.globalPercent })}</em> : null}</span>
                  </div>
                )}
                <Link to={`/juegos/${near0.appid}?plan=1`} className="btn btn-accent">
                  {t('home.seePlan')} <ArrowRight size={13} />
                </Link>
                {nearList.length > 1 && (
                  <div className="near-dots" role="group" aria-label={t('home.nearDotsAria')}>
                    {nearList.map((g, i) => (
                      <button type="button" key={g.appid} className={`near-dot ${i === activeIdx ? 'on' : ''}`} onClick={() => setNearIdx(i)} aria-pressed={i === activeIdx} aria-label={`${g.name} (${pctLabel(g.pct)})`} title={`${g.name} · ${pctLabel(g.pct)}`} />
                    ))}
                  </div>
                )}
                <div className="near-count">{near0.remaining === 1 ? t('home.nearCount', { m: near0.remaining }) : t('home.nearCountMany', { m: near0.remaining })}</div>
              </div>
            </>
          ) : (
            <Empty icon={<Trophy size={20} />} title={t('home.nearEmptyTitle')} text={t('home.nearEmptyText')} action={<Link to="/logros" className="btn btn-ghost btn-sm">{t('home.seeAchievements')}</Link>} />
          )}
        </div>
      </section>
    </>
  );
}
