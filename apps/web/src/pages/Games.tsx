import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, X } from 'lucide-react';
import { api, peekCache } from '../api';
import { useI18n } from '../i18n';
import { fmtPlaytime, fmtInt, getFormatLocale, pctLabel } from '../format';
import { Cover, Empty, Loader } from '../components/Bits';

const GAMES_UI_KEY = 'guire_games_ui_v1';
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

export default function GamesPage() {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<any>(() => peekCache('/api/games'));
  const [err, setErr] = useState<string | null>(null);
  const initialUi = useRef(loadGamesUi());
  const [q, setQ] = useState(params.get('q') || initialUi.current.q || '');
  const [filter, setFilter] = useState(initialUi.current.filter || 'all');
  const [sort, setSort] = useState(initialUi.current.sort || 'hours');
  const restoredScroll = useRef(false);
  const scrollRef = useRef(Number(initialUi.current.scrollY || 0));

  useEffect(() => {
    api('/api/games').then((res) => { setData(res); setErr(null); }).catch((e) => setErr(e.message || t('common.error')));
  }, []);

  useEffect(() => {
    if (params.get('q') != null) setQ(params.get('q') || '');
  }, [params]);

  function persistUi(scrollY?: number) {
    try {
      if (scrollY !== undefined) scrollRef.current = scrollY;
      sessionStorage.setItem(GAMES_UI_KEY, JSON.stringify({
        q, filter, sort,
        scrollY: scrollRef.current,
      }));
    } catch { /* noop */ }
  }

  useEffect(() => {
    persistUi(scrollRef.current);
    const onScroll = () => persistUi(window.scrollY);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      persistUi(scrollRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, filter, sort]);

  useEffect(() => {
    if (!data || restoredScroll.current) return;
    restoredScroll.current = true;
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
  }, [data]);

  const games: any[] = data?.games || [];
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = games.filter((g) => {
      if (needle && !String(g.name).toLowerCase().includes(needle)) return false;
      if (filter === 'played' && g.playtimeHours <= 0) return false;
      if (filter === 'unplayed' && g.playtimeHours > 0) return false;
      if (filter === 'achievements' && !g.completion) return false;
      if (filter === 'free' && !g.isFree) return false;
      return true;
    });
    const cp = [...list];
    if (sort === 'hours') cp.sort((a, b) => b.playtimeHours - a.playtimeHours);
    else if (sort === 'name') cp.sort((a, b) => String(a.name).localeCompare(String(b.name), getFormatLocale()));
    else if (sort === 'completion') cp.sort((a, b) => (b.completion?.pct || 0) - (a.completion?.pct || 0));
    else if (sort === 'recent') cp.sort((a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0));
    return cp;
  }, [games, q, filter, sort]);

  function updateQuery(value: string) {
    setQ(value);
    const next = new URLSearchParams(params);
    if (value) next.set('q', value); else next.delete('q');
    setParams(next, { replace: true });
  }

  if (err) return <div className="panel"><Empty title={t('games.error')} text={err} /></div>;
  if (!data) return <div className="page-loader"><Loader text={t('games.loading')} /></div>;

  const playedCount = games.filter((g) => g.playtimeHours > 0).length;
  const meta = data.meta || { total: games.length, ownedCount: games.length, freeCount: 0, familyCount: 0 };

  return (
    <>
      <header className="masthead">
        <div>
          <div className="kicker">{t('games.kicker')}</div>
          <h1 className="mast-title">{t('games.title')}</h1>
          <p className="mast-sub">{t('games.sub')}</p>
        </div>
        <div className="mast-side">
          <span className="tag">{t('games.tag', { n: fmtInt(games.length) })}</span>
        </div>
      </header>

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
        <div className="filter-tabs" role="tablist" aria-label={t('games.filterAria')}>
          {FILTERS.map((f) => (
            <button type="button" key={f.id} role="tab" aria-selected={filter === f.id} className={filter === f.id ? 'on' : ''} onClick={() => setFilter(f.id)}>
              {t(f.key)}
            </button>
          ))}
        </div>
        <label className="sort-box">
          <span className="k">{t('games.sortLabel')}</span>
          <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label={t('games.sortAria')}>
            <option value="hours">{t('games.sortHours')}</option>
            <option value="name">{t('games.sortName')}</option>
            <option value="completion">{t('games.sortCompletion')}</option>
            <option value="recent">{t('games.sortRecent')}</option>
          </select>
        </label>
      </div>

      <div className="lib-summary">
        <span>{t('games.summaryCount', { shown: fmtInt(filtered.length), total: fmtInt(games.length) })}</span>
        <span>
          {t('games.summaryOwned', { owned: fmtInt(meta.ownedCount) })}
          {meta.familyCount > 0 ? t('games.summaryFamily', { n: fmtInt(meta.familyCount) }) : ''}
          {meta.freeCount > 0 ? t('games.summaryFree', { n: fmtInt(meta.freeCount) }) : ''}
        </span>
        <span>{t('games.summaryPlayed', { n: fmtInt(playedCount) })}</span>
        <span>{t('games.summaryUnplayed', { n: fmtInt(games.length - playedCount) })}</span>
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
          {filtered.map((g, i) => (
            <Link to={`/juegos/${g.appid}`} key={g.appid} className={`gcell ${i === 0 ? 'active' : ''}`} onClick={() => persistUi(window.scrollY)}>
              <div className="gcover-wrap">
                <Cover appid={g.appid} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="gcover" eager={i < 6} />
                {g.isFamily && <span className="family-pill" title={t('detail.familyHint')}>{t('common.family')}</span>}
              </div>
              <div className="gc-title">{g.name}</div>
              <div className="gc-sub">{(g.genres || []).slice(0, 2).join(' · ') || t('common.sinGenero')}</div>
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
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
