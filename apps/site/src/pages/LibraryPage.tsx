import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import { api } from '../api';
import type { Game, LibraryPayload } from '../api';
import { useI18n } from '../i18n';
import { formatDate, formatHours, formatNumber } from '../format';
import { EmptyPanel, ErrorPanel, GameCover, Spinner } from '../components/Bits';

type Filter = 'all' | 'played' | 'unplayed';
type Sort = 'hours' | 'recent' | 'name';
const PAGE_SIZE = 48;

export function LibraryPage() {
  const { t, lang } = useI18n();
  const [data, setData] = useState<LibraryPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('hours');
  const [visible, setVisible] = useState(PAGE_SIZE);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await api.library());
    } catch (e: any) {
      setError(e?.message || 'error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setVisible(PAGE_SIZE); }, [query, filter, sort]);

  const games = data?.games || [];
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let out = games.filter((g) => {
      if (q && !g.name.toLowerCase().includes(q)) return false;
      if (filter === 'played') return g.playtimeMinutes > 0;
      if (filter === 'unplayed') return g.playtimeMinutes <= 0;
      return true;
    });
    out = out.slice().sort((a, b) => {
      if (sort === 'hours') return b.playtimeMinutes - a.playtimeMinutes || a.name.localeCompare(b.name, lang);
      if (sort === 'recent') return b.lastPlayed - a.lastPlayed || b.playtimeMinutes - a.playtimeMinutes;
      return a.name.localeCompare(b.name, lang, { sensitivity: 'base' });
    });
    return out;
  }, [games, query, filter, sort, lang]);

  const shown = filtered.slice(0, visible);

  if (loading && !data) return <div className="page-pad"><Spinner label={t('loading')} /></div>;
  if (error && !data) return <div className="page-pad"><ErrorPanel title={t('errorGeneric')} text={error === 'network_error' ? t('steamUnavailable') : error} onRetry={load} /></div>;
  if (!data) return null;

  return (
    <div className="page library-page">
      <header className="page-head">
        <p className="kicker">{t('libraryKicker')}</p>
        <h1>{t('libraryTitle')}</h1>
        <p className="page-sub">{t('librarySub', { games: formatNumber(data.totalGames, lang), hours: formatHours(data.totalMinutes, lang) })}</p>
      </header>

      <div className="library-toolbar">
        <label className="search-box">
          <Search size={16} />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('librarySearch')}
            aria-label={t('librarySearch')}
          />
          {query ? <button type="button" className="clear-btn" onClick={() => setQuery('')} aria-label={t('close')}><X size={14} /></button> : null}
        </label>

        <div className="seg-control" role="group">
          {(['all', 'played', 'unplayed'] as Filter[]).map((f) => (
            <button key={f} type="button" className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>
              {f === 'all' ? t('libraryFilterAll') : f === 'played' ? t('libraryFilterPlayed') : t('libraryFilterUnplayed')}
            </button>
          ))}
        </div>

        <label className="sort-box">
          <SlidersHorizontal size={15} />
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort">
            <option value="hours">{t('librarySortHours')}</option>
            <option value="recent">{t('librarySortRecent')}</option>
            <option value="name">{t('librarySortName')}</option>
          </select>
        </label>
      </div>

      <p className="library-showing">{t('libraryShowing', { shown: formatNumber(shown.length, lang), total: formatNumber(filtered.length, lang) })}</p>

      {filtered.length === 0 ? (
        <EmptyPanel title={t('libraryEmptyTitle')} text={t('libraryEmptyText')} />
      ) : (
        <>
          <div className="game-grid">
            {shown.map((g) => <LibraryCard key={g.appid} game={g} />)}
          </div>
          {visible < filtered.length ? (
            <div className="load-more-wrap">
              <button type="button" className="btn btn-ghost" onClick={() => setVisible((v) => v + PAGE_SIZE)}>
                {t('libraryLoadMore')} ({formatNumber(filtered.length - visible, lang)})
              </button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

function LibraryCard({ game }: { game: Game }) {
  const { t, lang } = useI18n();
  return (
    <Link to={`/juegos/${game.appid}`} className="game-card" title={game.name}>
      <div className="game-card-art">
        <GameCover coverUrl={game.coverUrl} headerUrl={game.cardUrl} name={game.name} />
        <span className={`game-card-hours${game.playtimeMinutes > 0 ? '' : ' empty'}`}>
          {game.playtimeMinutes > 0 ? formatHours(game.playtimeMinutes, lang) : t('libraryNoHours')}
        </span>
        {typeof game.reviewPct === 'number' ? (
          <span className="game-card-review">{game.reviewPct}%</span>
        ) : null}
      </div>
      <div className="game-card-body">
        <strong>{game.name}</strong>
        <span>{game.lastPlayed > 0 ? t('libraryLastPlayed', { date: formatDate(game.lastPlayed, lang) }) : t('libraryNoHours')}</span>
      </div>
    </Link>
  );
}
