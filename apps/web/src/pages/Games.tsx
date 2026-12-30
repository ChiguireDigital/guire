import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertCircle, ArrowUpDown, Check, ChevronDown, FileUp, Globe2, Library, Lock, NotebookPen, Search, Star, X } from 'lucide-react';
import { api, peekCache } from '../api';
import { friendlyError } from '../errors';
import RetryBanner from '../components/RetryBanner';
import { useI18n } from '../i18n';
import { fmtPlaytime, fmtInt, getFormatLocale, localizeGenre, pctLabel } from '../format';
import { Cover, Empty, Loader } from '../components/Bits';
import { Sheet, useIsMobile } from '../components/MobileUI';
import { isWebApp } from '../version';
import CatalogPanel from '../components/CatalogPanel';
import EntryEditor from '../components/EntryEditor';
import NotesRush from '../components/NotesRush';
import { tabKeyNav } from '../components/Tabs';
import ReviewImport from '../components/ReviewImport';
import type { EntryInitial } from '../components/EntryEditor';

type SteamReviewSummary = { score: number; label: string; pct: number; total: number };
type MyReviewsState = { status: 'loading' | 'ready' | 'unlinked' | 'error'; items: Record<string, any> };

/** Public review identity of a Mis juegos card (matches the Worker reviews / game_reviews tables). */
function gameReviewKey(g: any): string {
  if (!g.isExternal) return `appid:${Number(g.appid)}`;
  const appid = Number(g.steamAppid || 0) || (g.source === 'steam' ? Number(g.sourceId) : 0);
  if (appid > 0) return `appid:${appid}`;
  const source = g.source === 'igdb' ? 'igdb' : 'steam';
  return `gameKey:${source}:${g.sourceId}`;
}

const SORTS = ['hours', 'name', 'completion', 'recent', 'reviews_desc', 'reviews_asc'];
const SORT_KEYS: Record<string, string> = {
  hours: 'games.sortHours', name: 'games.sortName', completion: 'games.sortCompletion',
  recent: 'games.sortRecent', reviews_desc: 'games.sortReviewsDesc', reviews_asc: 'games.sortReviewsAsc',
};
const GAMES_UI_KEY = 'guire_games_ui_v2';
function loadGamesUi(): any {
  try { return JSON.parse(sessionStorage.getItem(GAMES_UI_KEY) || '{}') || {}; } catch { return {}; }
}

const FILTERS = [
  { id: 'all', key: 'games.filterAll' },
  { id: 'played', key: 'games.filterPlayed' },
  { id: 'unplayed', key: 'games.filterUnplayed' },
  { id: 'achievements', key: 'games.filterAchievements' },
  { id: 'free', key: 'games.filterFree' },
];

function isPlayedGame(g: any): boolean {
  if (g.isExternal) return true;
  if (g.customHours != null) return Number(g.customHours) > 0;
  return Number(g.playtimeHours || 0) > 0;
}
function isUnplayedGame(g: any): boolean {
  if (g.isExternal) return false;
  if (g.customHours != null) return Number(g.customHours) <= 0;
  return Number(g.playtimeHours || 0) <= 0;
}

/** Owned Steam custom hours = current Steam hours + saved extra hours (offset); external/legacy entries stay fixed. */
function effectiveCustomHours(entry: any, steamHours: number): number | null {
  if (!entry) return null;
  if (!entry.external && entry.hoursOffset != null) {
    return Math.max(0, Math.round((Number(steamHours || 0) + Number(entry.hoursOffset)) * 10) / 10);
  }
  return entry.hours != null ? Number(entry.hours) : null;
}

export default function GamesPage() {
  const { t, tp, lang } = useI18n();
  const isMobile = useIsMobile();
  const [sortOpen, setSortOpen] = useState(false);
  const [params, setParams] = useSearchParams();
  const rawTab = params.get('tab');
  const tab: 'mine' | 'externos' | 'rush' | 'export' = rawTab === 'externos' ? 'externos' : rawTab === 'rush' ? 'rush' : (rawTab === 'export' || rawTab === 'import') ? 'export' : 'mine';
  const [data, setData] = useState<any>(() => peekCache('/api/games'));
  const [col, setCol] = useState<any>(() => peekCache('/api/collection'));
  const [colReady, setColReady] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const reload = () => { setErr(null); setReloadTick((n) => n + 1); };
  const [myReviews, setMyReviews] = useState<MyReviewsState>({ status: 'loading', items: {} });
  const reviewLoadSeq = useRef(0);
  const loadMyReviews = useCallback(async () => {
    const seq = ++reviewLoadSeq.current;
    setMyReviews({ status: 'loading', items: {} });
    try {
      // One compact cached call returns every game I already reviewed (previously this paged the
      // whole cloud feed 50 reviews at a time: 6 sequential Worker round-trips for a full library).
      const res = await api<any>('/api/reviews/mine/keys', { fresh: true });
      if (seq !== reviewLoadSeq.current) return;
      if (res?.linked === false) {
        setMyReviews({ status: 'unlinked', items: {} });
        return;
      }
      const items: Record<string, any> = {};
      for (const key of res?.keys || []) items[String(key)] = { key: String(key) };
      setMyReviews({ status: 'ready', items });
    } catch {
      if (seq === reviewLoadSeq.current) setMyReviews({ status: 'error', items: {} });
    }
  }, []);
  const markReviewSaved = useCallback((reviewKey: string, review: { rating: number; text: string }) => {
    setMyReviews((s) => (s.status === 'ready' ? { ...s, items: { ...s.items, [reviewKey]: review } } : s));
  }, []);
  useEffect(() => { void loadMyReviews(); }, [loadMyReviews]);
  const initialUi = useRef(loadGamesUi());
  const [q, setQ] = useState(params.get('q') || initialUi.current.q || '');
  const [filter, setFilter] = useState(initialUi.current.filter || 'all');
  const [sort, setSort] = useState(SORTS.includes(initialUi.current.sort) ? initialUi.current.sort : 'hours');
  const [visibleCount, setVisibleCount] = useState(60);
  useEffect(() => { setVisibleCount(60); }, [tab, q, filter, sort, lang]);
  const [reviews, setReviews] = useState<Record<string, SteamReviewSummary> | null>(null);
  const [reviewsLoading, setReviewsLoading] = useState(false);
  const [reviewsError, setReviewsError] = useState(false);
  const [reviewTick, setReviewTick] = useState(0);
  const [editor, setEditor] = useState<{ initial: EntryInitial; entry: any | null } | null>(null);
  const restoredScroll = useRef(false);
  const scrollRef = useRef(Number(initialUi.current.scrollY || 0));

  useEffect(() => {
    let alive = true;
    let tries = 0;
    let timer: number | undefined;
    const load = () => {
      // fresh=1 asks the server to revalidate with Güire Cloud in the background while still
      // answering instantly from local SQLite. fresh:true bypasses the 15 s client-side cache.
      const opts = { fresh: true };
      const gamesReq = api('/api/games?fresh=1', opts)
        .then((res) => { if (alive) { setData(res); setErr(null); } return res; })
        .catch((e) => { if (alive) setErr(friendlyError(e, t, 'games.error')); return null; });
      const colReq = api('/api/collection?fresh=1', opts)
        .then((res) => { if (alive) { setCol(res); setColReady(true); } return res; })
        .catch(() => { if (alive) { setCol((c: any) => c || { entries: [], externalCount: 0 }); setColReady(true); } return null; });
      // Local-first responses carry syncing=true when a cloud refresh started in the background;
      // revalidate shortly after (max 5 tries) so cross-device changes appear without a reload.
      void Promise.all([gamesReq, colReq]).then(([g, c]) => {
        if (!alive) return;
        if ((g?.syncing || c?.syncing) && tries < 5) {
          tries += 1;
          timer = window.setTimeout(() => { if (alive) load(); }, 550);
        }
      });
    };
    load();
    return () => { alive = false; if (timer) window.clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadTick]);

  useEffect(() => {
    if (params.get('q') != null) setQ(params.get('q') || '');
  }, [params]);

  const reviewsWanted = sort === 'reviews_desc' || sort === 'reviews_asc';
  useEffect(() => {
    if (!reviewsWanted) return;
    if (reviews && !reviewsError) return;
    let cancelled = false;
    setReviewsLoading(true);
    setReviewsError(false);
    api('/api/games/reviews').then((res) => {
      if (cancelled) return;
      setReviews(res?.reviews || {});
      setReviewsError(!!res?.unavailable);
      setReviewsLoading(false);
    }).catch(() => {
      if (cancelled) return;
      setReviewsError(true);
      setReviewsLoading(false);
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewsWanted, reviewTick]);

  function persistUi(scrollY?: number) {
    try {
      if (scrollY !== undefined) scrollRef.current = scrollY;
      sessionStorage.setItem(GAMES_UI_KEY, JSON.stringify({
        q, filter, sort,
        scrollY: scrollRef.current,
      }));
    } catch { /* noop */ }
  }

  const persistTimer = useRef<number | null>(null);
  useEffect(() => {
    persistUi(scrollRef.current);
    // Throttle storage writes while scrolling (previously every scroll event did a synchronous JSON write).
    const onScroll = () => {
      scrollRef.current = window.scrollY;
      if (persistTimer.current) return;
      persistTimer.current = window.setTimeout(() => {
        persistTimer.current = null;
        try {
          sessionStorage.setItem(GAMES_UI_KEY, JSON.stringify({ q, filter, sort, scrollY: scrollRef.current }));
        } catch { /* noop */ }
      }, 220);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (persistTimer.current) { window.clearTimeout(persistTimer.current); persistTimer.current = null; }
      persistUi(scrollRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, filter, sort]);

  useEffect(() => {
    if (!data || restoredScroll.current) return;
    restoredScroll.current = true;
    if (tab !== 'mine') return;
    const y = Number(initialUi.current.scrollY || 0);
    if (y <= 0) return;
    let cancelled = false;
    const started = performance.now();
    let frames = 0;
    const restore = () => {
      if (cancelled) return;
      if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y);
      frames++;
      // Layout/images can settle after mount; keep the saved position for a short window.
      if (performance.now() - started > 2200 || frames > 160) return;
      requestAnimationFrame(restore);
    };
    requestAnimationFrame(restore);
    const timers = [60, 160, 320, 600, 900, 1300, 1800].map((ms) => window.setTimeout(() => {
      if (!cancelled && Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y);
    }, ms));
    const cancel = () => { cancelled = true; };
    const onKey = (e: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(e.key)) cancel();
    };
    // Stop re-applying the saved position as soon as the user starts navigating the restored list.
    window.addEventListener('wheel', cancel, { passive: true, once: true });
    window.addEventListener('touchstart', cancel, { passive: true, once: true });
    window.addEventListener('pointerdown', cancel, { passive: true, once: true });
    window.addEventListener('keydown', onKey);
    return () => {
      cancelled = true;
      timers.forEach((t) => window.clearTimeout(t));
      window.removeEventListener('wheel', cancel);
      window.removeEventListener('touchstart', cancel);
      window.removeEventListener('pointerdown', cancel);
      window.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const entries: any[] = col?.entries || [];
  const steamEntryByAppid = useMemo(() => {
    const m = new Map<number, any>();
    for (const e of entries) {
      if (e.source === 'steam' && !e.external) m.set(Number(e.sourceId), e);
    }
    return m;
  }, [entries]);

  const steamGames = useMemo(() => (data?.games || []).map((g: any) => {
    const entry = steamEntryByAppid.get(Number(g.appid)) || g.entry || null;
    // Owned Steam games use Steam hours by default; custom hours store extra hours that grow with Steam.
    const steamHours = Number(g.playtimeHours || 0);
    const customHours = effectiveCustomHours(entry, steamHours);
    return {
      ...g,
      source: 'steam', sourceId: String(g.appid), steamAppid: Number(g.appid),
      igdbId: entry?.igdbId || null,
      owned: true,
      isExternal: false,
      entry,
      customHours,
      steamHours,
      playtimeHours: customHours != null ? customHours : steamHours,
    };
  }), [data, steamEntryByAppid]);

  const externalEntries = useMemo(() => entries.filter((e) => e.external).map((e) => ({
    ...e,
    appid: 0,
    steamGameAppid: e.steamAppid || null,
    isExternal: true,
    isFree: false,
    isFamily: false,
    genres: e.genres || [],
    platforms: e.platforms || [],
    playtimeHours: e.hours != null ? Number(e.hours) : 0,
    completion: null,
    lastPlayed: null,
    entry: e,
  })), [entries]);

  const allGames = useMemo(() => [...steamGames, ...externalEntries], [steamGames, externalEntries]);

  const pendingGames = useMemo(() => {
    if (myReviews.status !== 'ready') return [];
    const seen = new Set<string>();
    const out: any[] = [];
    for (const g of allGames) {
      const reviewKey = gameReviewKey(g);
      if (seen.has(reviewKey)) continue;
      seen.add(reviewKey);
      if (!myReviews.items[reviewKey]) out.push({ ...g, reviewKey });
    }
    return out;
  }, [allGames, myReviews]);

  const filtered = useMemo(() => {
    const searchNorm = (s: any) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
    const needle = searchNorm(q);
    const list = allGames.filter((g: any) => {
      if (needle && !searchNorm(g.name).includes(needle)) return false;
      if (filter === 'played' && !isPlayedGame(g)) return false;
      if (filter === 'unplayed' && !isUnplayedGame(g)) return false;
      if (filter === 'achievements' && (g.isExternal || !g.completion)) return false;
      if (filter === 'free' && (g.isExternal || !g.isFree)) return false;
      return true;
    });
    const cp = [...list];
    const nameCmp = (a: any, b: any) => String(a.name).localeCompare(String(b.name), getFormatLocale());
    if (sort === 'hours') cp.sort((a, b) => Number(b.playtimeHours || 0) - Number(a.playtimeHours || 0));
    else if (sort === 'name') cp.sort(nameCmp);
    else if (sort === 'completion') cp.sort((a, b) => (b.completion?.pct || 0) - (a.completion?.pct || 0));
    else if (sort === 'recent') {
      cp.sort((a, b) => {
        const ta = a.isExternal ? Number(a.updatedAt || 0) : Number(a.lastPlayed || 0);
        const tb = b.isExternal ? Number(b.updatedAt || 0) : Number(b.lastPlayed || 0);
        return tb - ta;
      });
    } else if (sort === 'reviews_desc' || sort === 'reviews_asc') {
      const dir = sort === 'reviews_desc' ? -1 : 1;
      const summaryOf = (g: any): SteamReviewSummary | null => {
        const id = g.isExternal ? Number(g.steamAppid || 0) : Number(g.appid || 0);
        return reviews && id > 0 ? reviews[String(id)] || null : null;
      };
      cp.sort((a: any, b: any) => {
        const ra = summaryOf(a);
        const rb = summaryOf(b);
        if (!ra && !rb) return nameCmp(a, b);
        if (!ra) return 1;
        if (!rb) return -1;
        if (ra.score !== rb.score) return (ra.score - rb.score) * dir;
        if (ra.pct !== rb.pct) return (ra.pct - rb.pct) * dir;
        return nameCmp(a, b);
      });
    }
    return cp;
  }, [allGames, q, filter, sort, reviews]);

  function updateQuery(value: string) {
    setQ(value);
    const next = new URLSearchParams(params);
    if (value) next.set('q', value); else next.delete('q');
    setParams(next, { replace: true });
  }

  function setTab(next: 'mine' | 'externos' | 'rush' | 'export') {
    if (next === tab) return;
    persistUi(window.scrollY);
    const p = new URLSearchParams(params);
    if (next === 'mine') p.delete('tab'); else p.set('tab', next);
    setParams(p, { replace: true });
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function applyEntries(nextEntries: any[]) {
    setCol({ entries: nextEntries, externalCount: nextEntries.filter((e: any) => e.external).length });
  }

  function openSteamEditor(g: any) {
    const entry = g.entry || null;
    // Show the current effective custom hours (Steam + extra) in the editor, not the stored snapshot.
    const editorEntry = entry && g.customHours != null ? { ...entry, hours: g.customHours } : entry;
    setEditor({
      initial: {
        source: 'steam', sourceId: String(g.appid), steamAppid: Number(g.appid), igdbId: entry?.igdbId || null,
        name: g.name, coverImage: g.coverImage ?? null, headerImage: g.headerImage ?? null, iconUrl: g.iconUrl ?? null,
        releaseYear: entry?.releaseYear ?? null, genres: g.genres || [], platforms: entry?.platforms || [],
        summary: entry?.summary || '', sourceUrl: entry?.sourceUrl || `https://store.steampowered.com/app/${g.appid}/`, owned: true,
      },
      entry: editorEntry,
    });
  }

  function openExternalEditor(g: any) {
    const entry = g.entry || null;
    setEditor({
      initial: {
        source: g.source === 'igdb' ? 'igdb' : 'steam', sourceId: String(g.sourceId),
        steamAppid: g.steamAppid || null, igdbId: g.igdbId || null,
        name: g.name, coverImage: g.coverImage ?? null, headerImage: g.headerImage ?? null, iconUrl: g.iconUrl ?? null,
        releaseYear: g.releaseYear ?? null, genres: g.genres || [], platforms: g.platforms || [],
        summary: g.summary || '', sourceUrl: g.sourceUrl || null, owned: false,
      },
      entry,
    });
  }

  function renderSteamReviewBadge(g: any) {
    if (!reviewsWanted || !reviews) return null;
    const id = g.isExternal ? Number(g.steamAppid || 0) : Number(g.appid || 0);
    const summary = id > 0 ? reviews[String(id)] : null;
    if (!summary) return null;
    const label = summary.score >= 1 && summary.score <= 9 ? t('rating.' + summary.score) : summary.label;
    const tone = summary.score <= 4 ? 'neg' : (summary.score === 5 ? 'mix' : 'pos');
    return (
      <span className={'steam-review-pill rev-' + tone} title={label + ' · ' + t('detail.steamRatingTitle', { pct: summary.pct, n: fmtInt(summary.total) })}>
        <Star size={8} fill="currentColor" /> {summary.pct}%
      </span>
    );
  }

  if (err && !data) {
    return (
      <div className="panel">
        <Empty title={t('games.error')} text={err} action={<button type="button" className="btn btn-primary" onClick={reload}>{t('common.retry')}</button>} />
      </div>
    );
  }
  if (!data) return <div className="page-loader"><Loader text={t('games.loading')} /></div>;

  const playedCount = allGames.filter(isPlayedGame).length;
  const unplayedCount = allGames.filter(isUnplayedGame).length;
  const meta = data.meta || { total: steamGames.length, ownedCount: steamGames.length, freeCount: 0, familyCount: 0 };
  const totalAll = allGames.length;
  const rushTag = tab === 'rush' && myReviews.status === 'ready' ? tp('rush.left', pendingGames.length, { n: fmtInt(pendingGames.length) }) : null;
  const mastTag = tab === 'externos' ? 'IGDB · STEAM' : tab === 'rush' ? rushTag : tab === 'export' ? t('games.tagExport') : tp('games.tag', totalAll, { n: fmtInt(totalAll) });

  return (
    <>
      {err && <RetryBanner onRetry={reload} />}
      <header className="masthead">
        <div>
          <div className="kicker">{tab === 'externos' ? t('games.kickerExternal') : tab === 'rush' ? t('rush.kicker') : tab === 'export' ? t('export.kicker') : t('games.kicker')}</div>
          <h1 className="mast-title">{tab === 'externos' ? t('games.titleExternal') : tab === 'rush' ? t('rush.title') : tab === 'export' ? t('export.title') : t('games.title')}</h1>
          <p className="mast-sub">{tab === 'externos' ? t('games.subExternal') : tab === 'rush' ? t('rush.sub') : tab === 'export' ? t('export.sub') : t('games.sub')}</p>
        </div>
        <div className="mast-side">
          {mastTag && <span className="tag">{mastTag}</span>}
        </div>
      </header>

      <div className="collection-tabs" role="tablist" aria-label={t('games.tabsAria')} onKeyDown={tabKeyNav(['mine', 'externos', 'rush', 'export'] as const, tab, setTab)}>
        <button type="button" role="tab" id="games-tab-mine" data-tab-id="mine" aria-selected={tab === 'mine'} aria-controls="games-tabpanel" tabIndex={tab === 'mine' ? 0 : -1} className={`col-tab ${tab === 'mine' ? 'on' : ''}`} onClick={() => setTab('mine')}>
          <Library size={14} /> <span>{t('games.tabMine')}</span>
          <span className="col-tab-count">{fmtInt(totalAll)}</span>
        </button>
        <button type="button" role="tab" id="games-tab-externos" data-tab-id="externos" aria-selected={tab === 'externos'} aria-controls="games-tabpanel" tabIndex={tab === 'externos' ? 0 : -1} className={`col-tab ${tab === 'externos' ? 'on' : ''}`} onClick={() => setTab('externos')}>
          <Globe2 size={14} /> <span>{t('games.tabExternal')}</span>
        </button>
        <button type="button" role="tab" id="games-tab-rush" data-tab-id="rush" aria-selected={tab === 'rush'} aria-controls="games-tabpanel" tabIndex={tab === 'rush' ? 0 : -1} className={`col-tab ${tab === 'rush' ? 'on' : ''}`} onClick={() => setTab('rush')}>
          <NotebookPen size={14} /> <span>{t('games.tabRush')}</span>
          {myReviews.status === 'ready' && <span className="col-tab-count">{fmtInt(pendingGames.length)}</span>}
        </button>
        <button type="button" role="tab" id="games-tab-export" data-tab-id="export" aria-selected={tab === 'export'} aria-controls="games-tabpanel" tabIndex={tab === 'export' ? 0 : -1} className={`col-tab ${tab === 'export' ? 'on' : ''}`} onClick={() => setTab('export')}>
          <FileUp size={14} /> <span>{t('games.tabExport')}</span>
        </button>
      </div>

      <div id="games-tabpanel" role="tabpanel" aria-labelledby={`games-tab-${tab}`}>
      {tab === 'export' ? (
        <ReviewImport onEntries={applyEntries} onApplied={() => { void loadMyReviews(); }} onLeave={() => setTab('mine')} />
      ) : tab === 'rush' ? (
        myReviews.status === 'loading' || !colReady ? (
          <div className="panel rush-state"><Loader text={t('common.loading')} /></div>
        ) : myReviews.status === 'unlinked' ? (
          <div className="panel rush-state"><div className="reviews-note"><Lock size={15} /><span>{t('reviews.unlinked')}</span></div></div>
        ) : myReviews.status === 'error' ? (
          <div className="panel rush-state">
            <Empty
              icon={<AlertCircle size={20} />}
              title={t('common.error')}
              text={t('rush.loadError')}
              action={<button type="button" className="btn btn-ghost btn-sm" onClick={() => { void loadMyReviews(); }}>{t('common.retry')}</button>}
            />
          </div>
        ) : (
          <NotesRush initialQueue={pendingGames} onEntries={applyEntries} onReviewSaved={markReviewSaved} onLeave={() => setTab('mine')} />
        )
      ) : tab === 'externos' ? (
        <CatalogPanel entries={entries} lang={lang} onEdit={(initial, entry) => setEditor({ initial, entry })} />
      ) : (
        <>
          {externalEntries.length === 0 && (
            <div className="collection-hint">
              <Globe2 size={15} />
              <span>{t('games.repertoireHint')}</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setTab('externos')}>{t('games.repertoireCta')}</button>
            </div>
          )}

          <div className="library-bar">
            <div className="lib-search">
              <Search size={14} />
              <input
                value={q}
                onChange={(e) => updateQuery(e.target.value)}
                placeholder={t('games.searchPlaceholder')}
                aria-label={t('games.searchAria')}
              />
              {q && <button type="button" className="icon-clear" onClick={() => updateQuery('')} aria-label={t('common.clearSearch')}><X size={13} /></button>}
            </div>
            <div className="filter-tabs" role="group" aria-label={t('games.filterAria')}>
              {FILTERS.map((f) => (
                <button type="button" key={f.id} aria-pressed={filter === f.id} className={filter === f.id ? 'on' : ''} onClick={() => setFilter(f.id)}>
                  {t(f.key)}
                </button>
              ))}
            </div>
            <label className="sort-box desktop-sort">
              <span className="k">{t('games.sortLabel')}</span>
              <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label={t('games.sortAria')}>
                <option value="hours">{t('games.sortHours')}</option>
                <option value="name">{t('games.sortName')}</option>
                <option value="completion">{t('games.sortCompletion')}</option>
                <option value="recent">{t('games.sortRecent')}</option>
                <option value="reviews_desc">{t('games.sortReviewsDesc')}</option>
                <option value="reviews_asc">{t('games.sortReviewsAsc')}</option>
              </select>
            </label>
            {isMobile && (
              <button type="button" className="m-sort-btn" onClick={() => setSortOpen(true)} aria-haspopup="dialog" aria-label={t('mobile.sortOpen')}>
                <ArrowUpDown size={13} aria-hidden="true" />
                <span>{t(SORT_KEYS[sort] || 'games.sortHours')}</span>
                <ChevronDown size={13} aria-hidden="true" />
              </button>
            )}
          </div>

          {isMobile && (
            <Sheet open={sortOpen} onClose={() => setSortOpen(false)} title={t('mobile.sortTitle')} className="sort-sheet">
              <div className="m-option-list" role="listbox" aria-label={t('mobile.sortTitle')}>
                {SORTS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    role="option"
                    aria-selected={sort === s}
                    className={`m-option ${sort === s ? 'on' : ''}`}
                    onClick={() => { setSort(s); setSortOpen(false); }}
                  >
                    <span>{t(SORT_KEYS[s])}</span>
                    {sort === s && <Check size={16} aria-hidden="true" />}
                  </button>
                ))}
              </div>
            </Sheet>
          )}

          <div className="lib-summary" tabIndex={0} role="region" aria-label={t('games.summaryAria')}>
            <span>{t('games.summaryCount', { shown: fmtInt(filtered.length), total: fmtInt(totalAll) })}</span>
            <span>
              {t('games.summaryOwned', { owned: fmtInt(meta.ownedCount) })}
              {meta.familyCount > 0 ? t('games.summaryFamily', { n: fmtInt(meta.familyCount) }) : ''}
              {meta.freeCount > 0 ? t('games.summaryFree', { n: fmtInt(meta.freeCount) }) : ''}
            </span>
            <span>{t('games.summaryExternal', { n: fmtInt(externalEntries.length) })}</span>
            <span>{t('games.summaryPlayed', { n: fmtInt(playedCount) })}</span>
            <span>{t('games.summaryUnplayed', { n: fmtInt(unplayedCount) })}</span>
            {reviewsWanted && !reviews && reviewsLoading && (
              <span className="lib-reviews-note" role="status">{t('games.reviewsLoading')}</span>
            )}
            {reviewsWanted && reviewsError && !reviewsLoading && (
              <span className="lib-reviews-note err" role="alert">
                {t('games.reviewsError')}
                <button type="button" onClick={() => setReviewTick((n) => n + 1)}>{t('common.retry')}</button>
              </span>
            )}
          </div>

          {filtered.length === 0 ? (
            <div className="panel game-empty">
              <Empty
                icon={<Search size={20} />}
                title={t('games.emptyTitle')}
                text={t('games.emptyText')}
                action={<button className="btn btn-ghost btn-sm" onClick={() => { updateQuery(''); setFilter('all'); }}>{t('common.clearFilters')}</button>}
              />
            </div>
          ) : (
            <div className="game-grid">
              {filtered.slice(0, visibleCount).map((g: any, i: number) => g.isExternal ? (
                <div key={`e-${g.source}-${g.sourceId}`} className={`gcell gcell-ext ${i === 0 ? 'active' : ''}`}>
                  <Link to={`/juegos/ext/${encodeURIComponent(g.source)}/${encodeURIComponent(g.sourceId)}`} className="gcell-link" onClick={() => persistUi(window.scrollY)}>
                    <div className="gcover-wrap">
                      <Cover appid={g.steamAppid || 0} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="gcover" eager={i < 6} />
                      <span className={`ext-pill src-${g.source}`}>{t(g.source === 'igdb' ? 'games.externalPillIgdb' : 'games.externalPillSteam')}</span>
                      {renderSteamReviewBadge(g)}
                    </div>
                    <div className="gc-title">{g.name}</div>
                    <div className="gc-sub">{(g.genres || []).slice(0, 2).map(localizeGenre).join(' · ') || (g.platforms || []).slice(0, 2).join(' · ') || (isWebApp() ? '' : t('common.sinGenero'))}</div>
                    <div className="gc-meta">
                      <b>{g.hours != null ? fmtPlaytime(g.hours) : '—'}</b>
                    </div>
                    {g.platform && (
                      <div className="gc-personal">
                        <span className="gp-platform">{g.platform}</span>
                      </div>
                    )}
                  </Link>
                  <button
                    type="button"
                    className={`gcell-note-btn ${g.entry ? 'has-entry' : ''}`}
                    onClick={(e) => { e.preventDefault(); e.stopPropagation(); openExternalEditor(g); }}
                    title={t('games.noteBtn')}
                    aria-label={t('games.noteBtnAria', { name: g.name })}
                  >
                    <NotebookPen size={13} />
                  </button>
                </div>
              ) : (
                <div key={`s-${g.appid}`} className={`gcell ${i === 0 ? 'active' : ''}`}>
                  <Link to={`/juegos/${g.appid}`} className="gcell-link" onClick={() => persistUi(window.scrollY)}>
                    <div className="gcover-wrap">
                      <Cover appid={g.appid} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="gcover" eager={i < 6} />
                      {g.isFamily && <span className="family-pill" title={t('detail.familyHint')}>{t('common.family')}</span>}
                      {renderSteamReviewBadge(g)}
                    </div>
                    <div className="gc-title">{g.name}</div>
                    <div className="gc-sub">{(g.genres || []).slice(0, 2).map(localizeGenre).join(' · ') || (isWebApp() ? '' : t('common.sinGenero'))}</div>
                    {g.customHours != null ? (
                      <div className="gc-meta" title={t('collection.hoursModeCustom')}>
                        <b>{fmtPlaytime(g.customHours)}</b>
                      </div>
                    ) : (
                      <div className="gc-meta">
                        <b>{fmtPlaytime(g.playtimeHours)}</b>
                        {g.completion ? (
                          <>
                            <span className="minitrack"><i style={{ width: `${Math.max(3, g.completion.pct)}%` }} /></span>
                            <span className="pct">{pctLabel(g.completion.pct)}</span>
                          </>
                        ) : (
                          <span className="pct">{t('common.sinLogros')}</span>
                        )}
                      </div>
                    )}
                  </Link>
                  <button
                    type="button"
                    className={`gcell-note-btn ${g.entry ? 'has-entry' : ''}`}
                    onClick={(e) => { e.preventDefault(); e.stopPropagation(); openSteamEditor(g); }}
                    title={t('games.noteBtn')}
                    aria-label={t('games.noteBtnAria', { name: g.name })}
                  >
                    <NotebookPen size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}
          {filtered.length > visibleCount && (
            <div className="load-more-row">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setVisibleCount((n) => n + 60)}>
                {t('common.loadMore')} ({fmtInt(filtered.length - visibleCount)})
              </button>
            </div>
          )}
        </>
      )}
      </div>

      {editor && (
        <EntryEditor
          key={`${editor.entry?.source || editor.initial.source}-${editor.entry?.sourceId || editor.initial.sourceId}`}
          initial={editor.initial}
          entry={editor.entry}
          onClose={() => setEditor(null)}
          onSaved={(entry, nextEntries) => {
            if (Array.isArray(nextEntries)) applyEntries(nextEntries);
            else if (entry) applyEntries([entry, ...entries.filter((e: any) => !(e.source === entry.source && e.sourceId === entry.sourceId))]);
            setEditor(null);
          }}
          onDeleted={(nextEntries) => {
            if (Array.isArray(nextEntries)) applyEntries(nextEntries);
            setEditor(null);
          }}
        />
      )}
    </>
  );
}
