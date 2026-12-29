import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, ChevronDown, Globe2, Library, Loader2, Search, X } from 'lucide-react';
import { api } from '../api';
import { errorText } from '../errors';
import { useI18n } from '../i18n';
import { fmtInt } from '../format';
import { Cover, Empty, Loader } from './Bits';
import Modal from './Modal';
import { tabKeyNav } from './Tabs';

/** Canonical Playground game snapshot (same shape stored in cloud/local ballot, favorite and versus rows). */
export type PlaygroundGame = {
  key: string;
  owned: boolean;
  source: 'steam' | 'igdb' | 'custom';
  sourceId: string;
  name: string;
  coverImage: string | null;
  headerImage: string | null;
  iconUrl: string | null;
  steamAppid: number | null;
  igdbId: number | null;
};

/**
 * Converts a library picker item (external:false for owned Steam games) or a global catalog result
 * (owned:true when it belongs to the Steam library) into the canonical Playground game snapshot.
 */
export function toPlaygroundGame(raw: any): PlaygroundGame | null {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.source === 'custom') {
    const sid = String(raw.sourceId ?? raw.source_id ?? '').trim();
    if (!/^[a-z0-9_]{4,24}$/.test(sid)) return null;
    const name = String(raw.name ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!name) return null;
    const img = typeof raw.coverImage === 'string' && raw.coverImage.length <= 20000
      && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(raw.coverImage) ? raw.coverImage : null;
    return {
      key: `custom:${sid}`, owned: false, source: 'custom', sourceId: sid, name,
      coverImage: img, headerImage: null, iconUrl: null, steamAppid: null, igdbId: null,
    };
  }
  const source = raw.source === 'igdb' ? 'igdb' : (raw.source === 'steam' ? 'steam' : null);
  if (!source) return null;
  const sourceId = String(raw.sourceId ?? raw.source_id ?? '').trim();
  if (!/^[1-9]\d{0,8}$/.test(sourceId) || Number(sourceId) >= 900000000) return null;
  const name = String(raw.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!name) return null;
  const rawSteam = raw.steamAppid ?? raw.steam_appid;
  let steamAppid: number | null = rawSteam != null && rawSteam !== '' ? Number(rawSteam) : (source === 'steam' ? Number(sourceId) : null);
  if (steamAppid != null && (!Number.isInteger(steamAppid) || steamAppid <= 0 || steamAppid >= 900000000)) steamAppid = null;
  const ownedFlag = raw.owned === true || raw.owned === 1 || raw.external === false || raw.external === 0;
  const str = (v: any) => (typeof v === 'string' && v ? v : null);
  if (ownedFlag && steamAppid) {
    return {
      key: `owned:steam:${steamAppid}`, owned: true, source: 'steam', sourceId: String(steamAppid), name,
      coverImage: str(raw.coverImage), headerImage: str(raw.headerImage), iconUrl: str(raw.iconUrl),
      steamAppid, igdbId: null,
    };
  }
  const rawIgdb = raw.igdbId ?? raw.igdb_id;
  const igdbNum = source === 'igdb' ? Number(sourceId) : (rawIgdb != null && rawIgdb !== '' ? Number(rawIgdb) : null);
  const igdbId = igdbNum != null && Number.isInteger(igdbNum) && igdbNum > 0 && igdbNum < 900000000 ? igdbNum : null;
  return {
    key: `ext:${source}:${sourceId}`, owned: false, source, sourceId, name,
    coverImage: str(raw.coverImage), headerImage: str(raw.headerImage), iconUrl: str(raw.iconUrl),
    steamAppid, igdbId,
  };
}

/**
 * Game picker: searches the user's whole repertoire (library + external) or the global catalog.
 * Single-select by default (Playground ballots, favorites, year picks); pass `multi` to add several games
 * without closing the modal (Tier Lists step 1).
 * The picker starts on the IGDB catalog tab when a release year is required (GOTYS by year), so games
 * released that year from IGDB are listed right away; the library tab still shows the repertoire.
 */
export default function PlaygroundPicker({ title, selectedKey, lang, onPick, onClose, multi, releaseYear }: {
  title: string;
  selectedKey?: string | null;
  lang: string;
  onPick?: (game: PlaygroundGame) => void;
  onClose: () => void;
  releaseYear?: number | null;
  multi?: {
    selectedKeys: string[];
    onToggle: (game: PlaygroundGame) => void;
    onDone: () => void;
    max?: number;
  };
}) {
  const { t, tp } = useI18n();
  const isMulti = !!multi;
  const TABS = ['library', 'external'] as const;
  type Tab = typeof TABS[number];
  const [tab, setTab] = useState<Tab>(() => (releaseYear != null ? 'external' : 'library'));

  const [libQ, setLibQ] = useState('');
  const [libData, setLibData] = useState<any>(null);
  const [libLoading, setLibLoading] = useState(true);
  const [libErr, setLibErr] = useState<string | null>(null);
  const libSeq = useRef(0);
  const libAbort = useRef<AbortController | null>(null);
  const [libTick, setLibTick] = useState(0);

  const [extQ, setExtQ] = useState('');
  const [extData, setExtData] = useState<any>(null);
  const [extLoading, setExtLoading] = useState(false);
  const [extErr, setExtErr] = useState<string | null>(null);
  const [extMoreLoading, setExtMoreLoading] = useState(false);
  const [extMoreErr, setExtMoreErr] = useState<string | null>(null);
  const extSeq = useRef(0);
  const extAbort = useRef<AbortController | null>(null);
  const [extTick, setExtTick] = useState(0);

  useEffect(() => () => {
    try { libAbort.current?.abort(); } catch { /* noop */ }
    try { extAbort.current?.abort(); } catch { /* noop */ }
  }, []);

  useEffect(() => {
    if (tab !== 'library') return;
    const id = ++libSeq.current;
    const timer = window.setTimeout(async () => {
      try { libAbort.current?.abort(); } catch { /* noop */ }
      const ctrl = new AbortController();
      libAbort.current = ctrl;
      setLibLoading(true); setLibErr(null);
      try {
        const yearQ = releaseYear != null ? `&year=${releaseYear}` : '';
        const res = await api<any>(`/api/lists/picker?q=${encodeURIComponent(libQ.trim())}${yearQ}`, { fresh: true, signal: ctrl.signal });
        if (id !== libSeq.current || ctrl.signal.aborted) return;
        setLibData(res);
      } catch (e: any) {
        if (id !== libSeq.current || e?.aborted || ctrl.signal.aborted) return;
        setLibErr(errorText(e, t, 'lists.pickerError'));
      } finally {
        if (id === libSeq.current) setLibLoading(false);
      }
    }, libQ.trim() ? 220 : 0);
    return () => { window.clearTimeout(timer); try { libAbort.current?.abort(); } catch { /* noop */ } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, libQ, libTick, releaseYear]);

  useEffect(() => {
    if (tab !== 'external') return;
    const id = ++extSeq.current;
    const timer = window.setTimeout(async () => {
      try { extAbort.current?.abort(); } catch { /* noop */ }
      const ctrl = new AbortController();
      extAbort.current = ctrl;
      setExtLoading(true); setExtErr(null);
      try {
        const yearQ = releaseYear != null ? `&year=${releaseYear}` : '';
        const res = await api<any>(`/api/catalog/search?q=${encodeURIComponent(extQ.trim())}&lang=${encodeURIComponent(lang)}${yearQ}`, { signal: ctrl.signal });
        if (id !== extSeq.current || ctrl.signal.aborted) return;
        setExtMoreLoading(false);
        setExtMoreErr(null);
        setExtData(res ? {
          ...res,
          nextOffset: Number(res.offset || 0) + (Array.isArray(res.games) ? res.games.length : 0),
        } : res);
      } catch (e: any) {
        if (id !== extSeq.current || e?.aborted || ctrl.signal.aborted) return;
        setExtErr(errorText(e, t, 'catalog.error'));
      } finally {
        if (id === extSeq.current) setExtLoading(false);
      }
    }, extQ.trim() ? 420 : 0);
    return () => { window.clearTimeout(timer); try { extAbort.current?.abort(); } catch { /* noop */ } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, extQ, extTick, lang, releaseYear]);

  const nativeTabKey = tabKeyNav(TABS, tab, (next) => setTab(next));
  const extGamesAll: any[] = Array.isArray(extData?.games) ? extData.games : [];
  const extGames: any[] = releaseYear != null ? extGamesAll.filter((r) => Number(r?.releaseYear) === releaseYear) : extGamesAll;
  const libGames: any[] = (Array.isArray(libData?.games) ? libData.games : []).filter((r: any) => releaseYear == null || Number(r?.releaseYear) === releaseYear);
  const libTotal = releaseYear != null ? libGames.length : (libData?.total || 0);
  const extSources = extData?.sources || {};
  const yearPickerLead = releaseYear != null ? t('playground.picker.yearLead', { year: String(releaseYear) }) : '';

  async function loadMoreExternal() {
    if (extLoading || extMoreLoading || !extData?.hasMore || extQ.trim()) return;
    const mySeq = extSeq.current;
    const offset = Number(extData?.nextOffset || 0);
    setExtMoreLoading(true);
    setExtMoreErr(null);
    try {
      const yearQ = releaseYear != null ? `&year=${releaseYear}` : '';
      const res = await api<any>(`/api/catalog/search?q=&lang=${encodeURIComponent(lang)}${yearQ}&offset=${offset}`);
      if (mySeq !== extSeq.current) return;
      const rawGames: any[] = Array.isArray(res?.games) ? res.games : [];
      setExtData((prev: any) => {
        if (!prev) return res;
        const seen = new Set((Array.isArray(prev.games) ? prev.games : []).map((r: any) => `${r.source}-${r.sourceId}`));
        const more = rawGames.filter((r: any) => {
          const k = `${r.source}-${r.sourceId}`;
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        });
        return {
          ...prev,
          sources: res?.sources || prev.sources,
          games: [...(Array.isArray(prev.games) ? prev.games : []), ...more],
          hasMore: !!res?.hasMore,
          nextOffset: offset + rawGames.length,
        };
      });
    } catch (e: any) {
      if (mySeq === extSeq.current) setExtMoreErr(errorText(e, t, 'catalog.error'));
    } finally {
      if (mySeq === extSeq.current) setExtMoreLoading(false);
    }
  }

  function pick(g: PlaygroundGame | null) {
    if (!g) return;
    if (multi) {
      const picked = multi.selectedKeys.includes(g.key);
      if (!picked && multi.max != null && multi.selectedKeys.length >= multi.max) return;
      multi.onToggle(g);
      return;
    }
    onPick?.(g);
  }

  function rowState(g: PlaygroundGame): { isPicked: boolean; atMax: boolean; label: string; aria: string } {
    const isPicked = isMulti ? multi!.selectedKeys.includes(g.key) : selectedKey === g.key;
    const atMax = isMulti && !isPicked && multi!.max != null && multi!.selectedKeys.length >= multi!.max;
    return {
      isPicked,
      atMax,
      label: isPicked
        ? (isMulti ? t('playground.picker.added') : t('playground.picker.picked'))
        : (isMulti ? t('playground.picker.add') : t('playground.picker.pick')),
      aria: isPicked
        ? (isMulti ? t('playground.picker.removeAria', { name: g.name }) : t('playground.picker.picked'))
        : t(isMulti ? 'playground.picker.addAria' : 'playground.picker.pickAria', { name: g.name }),
    };
  }

  return (
    <Modal className="add-games-modal pg-picker-modal" labelledBy="pg-picker-title" onClose={onClose}>
      <button type="button" className="icon-btn modal-close" onClick={onClose} aria-label={t('common.close')}><X size={17} /></button>
      <div className="kicker gold">{t('playground.picker.kicker')}</div>
      <h2 id="pg-picker-title" className="modal-title">{title}</h2>
      <p className="modal-lead">{yearPickerLead || t(isMulti ? 'playground.picker.leadMulti' : 'playground.picker.lead')}</p>

      <div className="add-games-tabs" role="tablist" aria-label={t('lists.addTabsAria')} onKeyDown={nativeTabKey}>
        <button
          type="button" role="tab" id="pg-tab-library" data-tab-id="library"
          aria-selected={tab === 'library'} aria-controls="pg-picker-panel" tabIndex={tab === 'library' ? 0 : -1}
          className={`col-tab ${tab === 'library' ? 'on' : ''}`} onClick={() => setTab('library')}
        >
          <Library size={14} aria-hidden="true" /> <span>{t('lists.tabLibrary')}</span>
        </button>
        <button
          type="button" role="tab" id="pg-tab-external" data-tab-id="external"
          aria-selected={tab === 'external'} aria-controls="pg-picker-panel" tabIndex={tab === 'external' ? 0 : -1}
          className={`col-tab ${tab === 'external' ? 'on' : ''}`} onClick={() => setTab('external')}
        >
          <Globe2 size={14} aria-hidden="true" /> <span>{t('lists.tabExternal')}</span>
        </button>
      </div>

      <div id="pg-picker-panel" role="tabpanel" aria-labelledby={`pg-tab-${tab}`} className="add-games-panel">
        {tab === 'library' ? (
          <>
            <div className="add-games-search">
              <Search size={15} aria-hidden="true" />
              <input
                value={libQ} onChange={(e) => setLibQ(e.target.value)}
                placeholder={t('lists.searchLibrary')} aria-label={t('lists.searchLibrary')}
                autoComplete="off" spellCheck={false} data-autofocus
              />
              {libQ && (
                <button type="button" className="icon-clear" onClick={() => setLibQ('')} aria-label={t('common.clearSearch')}><X size={13} /></button>
              )}
            </div>
            <div className="add-games-meta">
              <span>{libLoading && !libData ? t('common.loading') : tp('lists.pickerCount', libTotal, { n: fmtInt(libTotal) })}</span>
            </div>
            {libErr ? (
              <div className="alert err" role="alert">
                <span>{libErr}</span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setLibTick((n) => n + 1)}>{t('common.retry')}</button>
              </div>
            ) : libLoading && !libData ? (
              <div className="add-games-state"><Loader text={t('common.loading')} /></div>
            ) : libGames.length === 0 ? (
              <div className="add-games-state"><Empty icon={<Search size={20} />} title={releaseYear != null ? t('playground.picker.yearEmptyTitle', { year: String(releaseYear) }) : t('lists.pickerEmptyTitle')} text={libQ.trim() ? t('lists.pickerEmptySearch', { q: libQ.trim() }) : t('lists.pickerEmptyLibrary')} /></div>
            ) : (
              <div className={`add-games-grid ${libLoading ? 'is-loading' : ''}`}>
                {libGames.map((raw: any) => {
                  const g = toPlaygroundGame(raw);
                  if (!g) return null;
                  const st = rowState(g);
                  return (
                    <article className={`add-game-row pg-pick-row ${st.isPicked ? 'is-added' : ''}`} key={g.key}>
                      <Cover appid={g.steamAppid || 0} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="add-game-cover" />
                      <div className="add-game-info">
                        <b title={g.name}>{g.name}</b>
                        <span>{g.owned ? t('lists.libraryTag') : t('lists.externalTag')}</span>
                      </div>
                      <button
                        type="button"
                        className={`btn btn-sm ${st.isPicked ? 'btn-ghost' : 'btn-accent'}`}
                        onClick={() => pick(g)}
                        disabled={st.atMax}
                        aria-label={st.aria}
                        aria-pressed={isMulti ? st.isPicked : undefined}
                      >
                        {st.isPicked ? <Check size={12} /> : null}
                        <span>{st.label}</span>
                      </button>
                    </article>
                  );
                })}
              </div>
            )}
          </>
        ) : (
          <>
            <div className="add-games-search">
              <Search size={15} aria-hidden="true" />
              <input
                value={extQ} onChange={(e) => setExtQ(e.target.value)}
                placeholder={t('lists.searchExternal')} aria-label={t('lists.searchExternal')}
                autoComplete="off" spellCheck={false} data-autofocus
              />
              {extQ && (
                <button type="button" className="icon-clear" onClick={() => setExtQ('')} aria-label={t('common.clearSearch')}><X size={13} /></button>
              )}
            </div>
            <div className="add-games-meta">
              <span>{extLoading && !extData ? t('catalog.loading') : tp('lists.pickerCount', extGames.length, { n: fmtInt(extGames.length) })}</span>
              <small>{t('lists.externalSourceNote')}</small>
            </div>
            {extData && extSources.igdb?.configured === false && extSources.igdb?.linked !== false && (
              <div className="catalog-note info" role="status"><AlertCircle size={14} /><span>{t('catalog.igdbUnconfigured')}</span></div>
            )}
            {extData && extSources.igdb?.linked === false && (
              <div className="catalog-note info" role="status"><AlertCircle size={14} /><span>{t('catalog.igdbUnlinked')}</span></div>
            )}
            {extErr ? (
              <div className="alert err" role="alert">
                <span>{extErr}</span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setExtTick((n) => n + 1)}>{t('common.retry')}</button>
              </div>
            ) : extLoading && !extData ? (
              <div className="add-games-state"><Loader text={t('catalog.loading')} /></div>
            ) : extGames.length === 0 && !extLoading ? (
              <div className="add-games-state"><Empty icon={<Search size={20} />} title={releaseYear != null ? t('playground.picker.yearEmptyTitle', { year: String(releaseYear) }) : t('catalog.emptyTitle')} text={extQ.trim() ? t('catalog.emptyText') : t('lists.externalHint')} /></div>
            ) : (
              <div className={`add-games-grid ${extLoading ? 'is-loading' : ''}`}>
                {extGames.map((r: any) => {
                  const g = toPlaygroundGame(r);
                  if (!g) return null;
                  const st = rowState(g);
                  const sourceLabel = t(r.source === 'igdb' ? 'games.externalPillIgdb' : 'games.externalPillSteam');
                  const metaBits = [r.releaseYear ? String(r.releaseYear) : '', r.owned ? t('lists.ownedTag') : '', sourceLabel].filter(Boolean).join(' · ');
                  return (
                    <article className={`add-game-row pg-pick-row ${st.isPicked ? 'is-added' : ''}`} key={`${r.source}-${r.sourceId}`}>
                      <Cover appid={g.steamAppid || 0} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="add-game-cover" />
                      <div className="add-game-info">
                        <b title={g.name}>{g.name}</b>
                        <span>{metaBits}</span>
                      </div>
                      <button
                        type="button"
                        className={`btn btn-sm ${st.isPicked ? 'btn-ghost' : 'btn-accent'}`}
                        onClick={() => pick(g)}
                        disabled={st.atMax}
                        aria-label={st.aria}
                        aria-pressed={isMulti ? st.isPicked : undefined}
                      >
                        {st.isPicked ? <Check size={12} /> : null}
                        <span>{st.label}</span>
                      </button>
                    </article>
                  );
                })}
              </div>
            )}
            {!extLoading && extData && !extQ.trim() && extData.hasMore && (
              <div className="pg-picker-more">
                {extMoreErr && (
                  <div className="alert err" role="alert"><AlertCircle size={14} /><span>{extMoreErr}</span></div>
                )}
                <button
                  type="button" className="btn btn-ghost btn-sm"
                  onClick={() => { void loadMoreExternal(); }}
                  disabled={extMoreLoading}
                >
                  {extMoreLoading ? <Loader2 size={13} className="spin" aria-hidden="true" /> : <ChevronDown size={13} aria-hidden="true" />}
                  {extMoreLoading ? t('common.loading') : t('playground.picker.loadMore')}
                </button>
              </div>
            )}
          </>
        )}
      </div>
      {tab === 'library' && libLoading && libData && (
        <div className="pg-picker-loading" aria-hidden="true"><Loader2 size={12} className="spin" /></div>
      )}
      {multi && (
        <div className="pg-picker-foot">
          <span className="pg-picker-count" role="status" aria-live="polite">
            {tp('playground.picker.selectedCount', multi.selectedKeys.length, { n: fmtInt(multi.selectedKeys.length) })}
            {multi.max != null && <small> · {t('playground.picker.maxNote', { max: String(multi.max) })}</small>}
          </span>
          <button type="button" className="btn btn-accent btn-sm pg-picker-done" onClick={multi.onDone}>
            <Check size={13} aria-hidden="true" /> {t('playground.picker.done')}
          </button>
        </div>
      )}
    </Modal>
  );
}
