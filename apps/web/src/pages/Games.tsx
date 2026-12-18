import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, Search, X } from 'lucide-react';
import { api } from '../api';
import { fmtHours, fmtInt, fmtMoney, pctLabel, timeAgo } from '../format';
import { Cover, Empty, Loader } from '../components/Bits';

const FILTERS = [
  { id: 'all', label: 'Todos' },
  { id: 'played', label: 'Jugados' },
  { id: 'unplayed', label: 'Sin jugar' },
  { id: 'achievements', label: 'Con logros' },
  { id: 'free', label: 'Gratis' },
];

export default function GamesPage() {
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState(params.get('q') || '');
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState('hours');

  useEffect(() => {
    api('/api/games').then(setData).catch((e) => setErr(e.message || 'Error'));
  }, []);

  useEffect(() => {
    setQ(params.get('q') || '');
  }, [params]);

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
    else if (sort === 'name') cp.sort((a, b) => String(a.name).localeCompare(String(b.name), 'es'));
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

  if (err) return <div className="panel"><Empty title="No se pudo cargar tu biblioteca" text={err} /></div>;
  if (!data) return <div className="page-loader"><Loader text="Abriendo tu biblioteca…" /></div>;

  const playedCount = games.filter((g) => g.playtimeHours > 0).length;
  const meta = data.meta || { total: games.length, ownedCount: games.length, freeCount: 0 };

  return (
    <>
      <header className="masthead">
        <div>
          <div className="kicker">COLECCIÓN · BIBLIOTECA</div>
          <h1 className="mast-title">Mis juegos</h1>
          <p className="mast-sub">Toda tu biblioteca de Steam en un solo lugar</p>
        </div>
        <div className="mast-side">
          <span className="tag">{fmtInt(games.length)} JUEGOS</span>
        </div>
      </header>

      <div className="library-bar">
        <div className="lib-search">
          <Search size={15} />
          <input
            value={q}
            onChange={(e) => updateQuery(e.target.value)}
            placeholder="Buscar por nombre…"
            aria-label="Buscar en la biblioteca"
          />
          {q && <button type="button" className="icon-clear" onClick={() => updateQuery('')} aria-label="Limpiar búsqueda"><X size={13} /></button>}
        </div>
        <div className="filter-tabs" role="tablist" aria-label="Filtrar biblioteca">
          {FILTERS.map((f) => (
            <button type="button" key={f.id} role="tab" aria-selected={filter === f.id} className={filter === f.id ? 'on' : ''} onClick={() => setFilter(f.id)}>
              {f.label}
            </button>
          ))}
        </div>
        <label className="sort-box">
          <span className="k">ORDEN</span>
          <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Ordenar">
            <option value="hours">Más horas</option>
            <option value="name">Nombre (A-Z)</option>
            <option value="completion">Más completados</option>
            <option value="recent">Jugados recientemente</option>
          </select>
        </label>
      </div>

      <div className="lib-summary">
        <span><b>{fmtInt(filtered.length)}</b> de {fmtInt(games.length)} juegos</span>
        <span><b>{fmtInt(meta.ownedCount)}</b> de tu cuenta{meta.freeCount > 0 ? <> · +<b>{fmtInt(meta.freeCount)}</b> gratis jugados</> : ''}</span>
        <span><b>{fmtInt(playedCount)}</b> jugados</span>
        <span><b>{fmtInt(games.length - playedCount)}</b> sin estrenar</span>
      </div>

      {filtered.length === 0 ? (
        <div className="panel">
          <Empty
            icon={<Search size={20} />}
            title="Sin resultados"
            text="Prueba con otro nombre o quita los filtros."
            action={<button className="btn btn-ghost btn-sm" onClick={() => { updateQuery(''); setFilter('all'); }}>Limpiar filtros</button>}
          />
        </div>
      ) : (
        <div className="panel lib-panel">
          <div className="lib-head">
            <span className="lh-idx">#</span>
            <span />
            <span>JUEGO</span>
            <span className="num">HORAS</span>
            <span className="lh-comp">LOGROS</span>
            <span className="num lh-price">VALOR</span>
            <span />
          </div>
          {filtered.map((g, i) => (
            <Link to={`/juegos/${g.appid}`} key={g.appid} className="lib-row">
              <span className="lib-idx">{String(i + 1).padStart(2, '0')}</span>
              <Cover appid={g.appid} name={g.name} iconUrl={g.iconUrl} headerImage={g.headerImage} className="c-sm" />
              <div className="lib-info">
                <div className="lib-name">
                  {g.name}
                  {g.isFree && <span className="tag tag-free">GRATIS</span>}
                </div>
                <div className="lib-genres">
                  {(g.genres || []).slice(0, 3).join(' · ') || 'Sin género'}{g.discountPercent > 0 ? ` · −${g.discountPercent}%` : ''}
                </div>
              </div>
              <div className="lib-hours">
                <b>{g.playtimeHours > 0 ? `${fmtHours(g.playtimeHours)} h` : '—'}</b>
                <span>{g.lastPlayed ? timeAgo(g.lastPlayed) : g.playtimeHours === 0 ? 'sin jugar' : '—'}</span>
              </div>
              <div className="lib-comp">
                {g.completion ? (
                  <>
                    <div className="lc-line"><span>{g.completion.earned}/{g.completion.total}</span><b>{pctLabel(g.completion.pct)}</b></div>
                    <div className="bar-track"><i style={{ width: `${Math.max(3, g.completion.pct)}%` }} /></div>
                  </>
                ) : (
                  <span className="lib-nocomp">—</span>
                )}
              </div>
              <div className="lib-price">{g.priceCents != null ? fmtMoney(g.priceCents, g.priceCurrency) : '—'}</div>
              <ArrowRight size={14} className="lib-arrow" />
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
