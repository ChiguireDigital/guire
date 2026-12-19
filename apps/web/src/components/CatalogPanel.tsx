import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowUpRight, Check, Info, Library, Pencil, Plus, Search, X } from 'lucide-react';
import { api } from '../api';
import { useI18n } from '../i18n';
import { fmtInt, localizeGenre } from '../format';
import { Cover, Empty, Loader } from './Bits';
import type { EntryInitial } from './EntryEditor';

function findEntry(result: any, entries: any[]): any | null {
  const sid = String(result.sourceId);
  if (result.source === 'igdb') {
    const exact = entries.find((e) => e.source === 'igdb' && e.sourceId === sid);
    if (exact) return exact;
    if (result.steamAppid) {
      const appid = String(result.steamAppid);
      const steamEntry = entries.find((e) => e.source === 'steam' && e.sourceId === appid);
      if (steamEntry) return steamEntry;
      return entries.find((e) => e.steamAppid === Number(result.steamAppid)) || null;
    }
    return null;
  }
  const exact = entries.find((e) => e.source === 'steam' && e.sourceId === sid);
  if (exact) return exact;
  if (result.steamAppid) return entries.find((e) => e.steamAppid === Number(result.steamAppid)) || null;
  return null;
}

function initialFromResult(r: any): EntryInitial {
  if (r.owned && r.steamAppid) {
    return {
      source: 'steam', sourceId: String(r.steamAppid), steamAppid: Number(r.steamAppid), igdbId: r.igdbId || null,
      name: r.name, coverImage: r.coverImage ?? null, headerImage: r.headerImage ?? null, iconUrl: r.iconUrl ?? null,
      releaseYear: r.releaseYear ?? null, genres: r.genres || [], platforms: r.platforms || [],
      summary: r.summary || '', sourceUrl: r.sourceUrl || `https://store.steampowered.com/app/${r.steamAppid}/`, owned: true,
    };
  }
  return {
    source: r.source === 'igdb' ? 'igdb' : 'steam', sourceId: String(r.sourceId),
    steamAppid: r.steamAppid || null, igdbId: r.igdbId || null,
    name: r.name, coverImage: r.coverImage ?? null, headerImage: r.headerImage ?? null, iconUrl: r.iconUrl ?? null,
    releaseYear: r.releaseYear ?? null, genres: r.genres || [], platforms: r.platforms || [],
    summary: r.summary || '', sourceUrl: r.sourceUrl || null, owned: !!r.owned,
  };
}

export default function CatalogPanel({ entries, lang, onEdit }: {
  entries: any[];
  lang: string;
  onEdit: (initial: EntryInitial, entry: any | null) => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState<string>(() => { try { return sessionStorage.getItem('guire_catalog_q_v1') || ''; } catch { return ''; } });
  const [sourceFilter, setSourceFilter] = useState<'all' | 'igdb' | 'steam'>('all');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const seq = useRef(0);

  async function runSearch(q: string) {
    const mySeq = ++seq.current;
    setLoading(true);
    setErr(null);
    try {
      const res = await api(`/api/catalog/search?q=${encodeURIComponent(q)}&lang=${encodeURIComponent(lang)}`);
      if (seq.current !== mySeq) return;
      setData(res);
    } catch (e: any) {
      if (seq.current !== mySeq) return;
      setErr(e?.message || t('catalog.error'));
    } finally {
      if (seq.current === mySeq) setLoading(false);
    }
  }

  useEffect(() => {
    const q = query.trim();
    try { sessionStorage.setItem('guire_catalog_q_v1', query); } catch { /* noop */ }
    const timer = window.setTimeout(() => { void runSearch(q); }, q ? 420 : 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, lang]);

  const allResults: any[] = data?.games || [];
  const results: any[] = sourceFilter === 'all' ? allResults : allResults.filter((r) => r.source === sourceFilter);
  const sources = data?.sources || {};
  const igdb = sources.igdb;
  const steam = sources.steam;
  const notes: { kind: 'info' | 'warn'; text: string }[] = [];
  if (data) {
    if (igdb && igdb.configured === false && igdb.linked !== false) notes.push({ kind: 'info', text: t('catalog.igdbUnconfigured') });
    else if (igdb && igdb.linked === false) notes.push({ kind: 'info', text: t('catalog.igdbUnlinked') });
    else if (igdb && igdb.ok === false && igdb.error && igdb.error !== 'IGDB is not configured') notes.push({ kind: 'warn', text: t('catalog.igdbUnavailable') });
    if (steam && steam.ok === false) notes.push({ kind: 'warn', text: t('catalog.steamUnavailable') });
  }

  const countLabel = loading && !data
    ? t('catalog.loading')
    : data
      ? `${data.query ? t('catalog.resultsFor', { q: data.query }) : t('catalog.popular')} · ${t('catalog.results', { n: fmtInt(results.length) })}`
      : t('catalog.loading');

  return (
    <div className="catalog-panel">
      <form className="catalog-search" onSubmit={(e) => { e.preventDefault(); void runSearch(query.trim()); }}>
        <Search size={17} />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('catalog.searchPlaceholder')}
          aria-label={t('catalog.searchAria')}
          autoFocus
          spellCheck={false}
        />
        {query && <button type="button" className="icon-clear" onClick={() => setQuery('')} aria-label={t('common.clearSearch')}><X size={14} /></button>}
        <button type="submit" className="btn btn-accent btn-sm catalog-go" disabled={loading && !data}>{t('catalog.searchBtn')}</button>
      </form>

      <div className="catalog-meta">
        <span className="catalog-count">{countLabel}</span>
        <span className="catalog-credits">{t('catalog.sourceCredits')}</span>
      </div>

      {notes.map((n, i) => (
        <div key={i} className={`catalog-note ${n.kind}`} role="status">
          {n.kind === 'warn' ? <AlertCircle size={15} /> : <Info size={15} />}
          <span>{n.text}</span>
        </div>
      ))}
      {err && data && (
        <div className="catalog-note warn" role="status">
          <AlertCircle size={15} />
          <span>{t('catalog.error')}: {err}</span>
        </div>
      )}
      {data && allResults.length > 0 && (
        <div className="catalog-filters" role="tablist" aria-label={t('catalog.filterAria')}>
          {(['all', 'igdb', 'steam'] as const).map((k) => (
            <button key={k} type="button" role="tab" aria-selected={sourceFilter === k} className={sourceFilter === k ? 'on' : ''} onClick={() => setSourceFilter(k)}>
              {t(k === 'all' ? 'catalog.filterAll' : k === 'igdb' ? 'catalog.filterIgdb' : 'catalog.filterSteam')}
            </button>
          ))}
        </div>
      )}

      {loading && !data ? (
        <div className="panel catalog-state"><Loader text={t('catalog.loading')} /></div>
      ) : err && !data ? (
        <div className="panel catalog-state">
          <Empty
            icon={<AlertCircle size={20} />}
            title={t('catalog.error')}
            text={err}
            action={<button type="button" className="btn btn-ghost btn-sm" onClick={() => { void runSearch(query.trim()); }}>{t('common.retry')}</button>}
          />
        </div>
      ) : results.length === 0 && !loading ? (
        <div className="panel catalog-state">
          <Empty
            icon={<Search size={20} />}
            title={allResults.length > 0 ? t('catalog.filterEmpty') : t('catalog.emptyTitle')}
            text={allResults.length > 0 ? '' : t('catalog.emptyText')}
          />
        </div>
      ) : (
        <div className={`catalog-grid ${loading ? 'is-loading' : ''}`}>
          {results.map((r, i) => {
            const entry = findEntry(r, entries);
            const sourceLabel = t(r.source === 'igdb' ? 'games.externalPillIgdb' : 'games.externalPillSteam');
            const detailHref = (r.owned && r.steamAppid)
              ? `/juegos/${r.steamAppid}`
              : `/juegos/ext/${encodeURIComponent(r.source)}/${encodeURIComponent(r.sourceId)}`;
            const metaBits = [
              r.releaseYear ? String(r.releaseYear) : '',
              ...((r.genres || []).slice(0, 2) as string[]).map(localizeGenre),
              ...((r.genres && r.genres.length ? [] : (r.platforms || []).slice(0, 2)) as string[]),
              r.communityRating != null ? `★ ${r.communityRating}` : '',
            ].filter(Boolean);
            return (
              <article key={`${r.source}-${r.sourceId}`} className={`cat-card ${entry ? 'is-added' : ''} ${r.owned ? 'is-owned' : ''}`}>
                <Link to={detailHref} className="cat-cover-wrap cat-cover-link" aria-label={`${t('catalog.viewDetail')}: ${r.name}`}>
                  <Cover
                    appid={r.steamAppid || 0}
                    name={r.name}
                    iconUrl={r.iconUrl}
                    coverUrl={r.coverImage}
                    headerImage={r.headerImage}
                    className="cat-cover"
                    eager={i < 6}
                  />
                  <span className={`cat-source src-${r.source}`}>{sourceLabel}</span>
                  {entry
                    ? <span className="cat-state in"><Check size={10} /> {t('catalog.inCollection')}</span>
                    : r.owned
                      ? <span className="cat-state owned"><Library size={10} /> {t('catalog.inLibrary')}</span>
                      : null}
                </Link>
                <div className="cat-body">
                  <Link to={detailHref} className="cat-title-link">
                    <div className="cat-title" title={r.name}>{r.name}</div>
                  </Link>
                  <div className="cat-meta" title={metaBits.join(' · ')}>{metaBits.length ? metaBits.join(' · ') : '\u00A0'}</div>
                  <div className="cat-actions">
                    {entry ? (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => onEdit(initialFromResult(r), entry)}>
                        <Pencil size={12} /> {t('catalog.editInCollection')}
                      </button>
                    ) : r.owned ? (
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => onEdit(initialFromResult(r), null)}>
                        <Plus size={13} /> {t('catalog.addNote')}
                      </button>
                    ) : (
                      <button type="button" className="btn btn-accent btn-sm" onClick={() => onEdit(initialFromResult(r), null)}>
                        <Plus size={13} /> {t('catalog.add')}
                      </button>
                    )}
                    <Link to={detailHref} className="cat-detail-link">
                      {t('catalog.viewDetail')} <ArrowUpRight size={11} />
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
