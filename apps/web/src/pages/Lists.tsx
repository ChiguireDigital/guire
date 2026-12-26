import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle, ArrowLeft, ArrowRightLeft, Check, Edit3, Globe2, Library, ListChecks, Loader2, Plus, Search, Trash2, X,
} from 'lucide-react';
import { api, peekCache } from '../api';
import { errorText, friendlyError } from '../errors';
import RetryBanner from '../components/RetryBanner';
import { useApp } from '../store';
import { useI18n } from '../i18n';
import { fmtInt, timeAgo } from '../format';
import { Cover, Empty, Loader } from '../components/Bits';
import Modal from '../components/Modal';
import ConfirmDialog from '../components/ConfirmDialog';
import { tabKeyNav } from '../components/Tabs';

function itemKey(item: any): string {
  return item?.external === false || item?.external === 0
    ? `owned:steam:${item?.sourceId ?? item?.source_id}`
    : `ext:${item?.source}:${item?.sourceId ?? item?.source_id}`;
}

function itemHref(item: any): string {
  if (!item.external && item.source === 'steam') return `/juegos/${encodeURIComponent(String(item.sourceId))}`;
  return `/juegos/ext/${encodeURIComponent(String(item.source))}/${encodeURIComponent(String(item.sourceId))}`;
}

function externalCatalogItem(r: any): any {
  const steamAppid = r?.steamAppid ? Number(r.steamAppid) : (r?.source === 'steam' ? Number(r.sourceId) : null);
  const ownedSteam = !!r?.owned && !!steamAppid;
  if (ownedSteam) {
    return {
      source: 'steam', sourceId: String(steamAppid), external: false,
      steamAppid, igdbId: null, name: r.name,
      coverImage: r.coverImage || null, headerImage: r.headerImage || null, iconUrl: r.iconUrl || null,
    };
  }
  const source = r?.source === 'igdb' ? 'igdb' : 'steam';
  const sourceId = String(r?.sourceId ?? '');
  return {
    source, sourceId, external: true,
    steamAppid: steamAppid || null,
    igdbId: source === 'igdb' ? Number(sourceId) : null,
    name: r?.name || '',
    coverImage: r?.coverImage || null, headerImage: r?.headerImage || null, iconUrl: r?.iconUrl || null,
  };
}

function ListFormModal({ list, onClose, onSaved }: { list?: any | null; onClose: () => void; onSaved: (list: any, lists: any[]) => void }) {
  const { t } = useI18n();
  const { toast } = useApp();
  const fid = useId();
  const [name, setName] = useState(list?.name || '');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    const clean = name.trim();
    if (!clean) { setErr(t('lists.errorName')); return; }
    setSaving(true); setErr(null);
    try {
      const body = { name: clean };
      const res = list
        ? await api<any>(`/api/lists/${list.id}`, { method: 'PUT', body })
        : await api<any>('/api/lists', { method: 'POST', body });
      toast(list ? t('lists.renamedToast') : t('lists.createdToast'), 'ok');
      onSaved(res.list, res.lists || []);
    } catch (e: any) {
      setErr(errorText(e, t, 'lists.errorSave'));
    } finally { setSaving(false); }
  }

  return (
    <Modal className="list-form-modal" labelledBy="list-form-title" onClose={saving ? undefined : onClose} closeOnOverlay={!saving} closeOnEscape={!saving}>
      <button type="button" className="icon-btn modal-close" onClick={onClose} disabled={saving} aria-label={t('common.close')}><X size={17} /></button>
      <div className="kicker gold">{list ? t('lists.formKickerEdit') : t('lists.formKickerNew')}</div>
      <h2 id="list-form-title" className="modal-title">{list ? t('lists.formTitleEdit') : t('lists.formTitleNew')}</h2>
      <p className="modal-lead">{t('lists.formLead')}</p>
      <form className="goal-form" onSubmit={save}>
        <label className="entry-field" htmlFor={`${fid}-name`}>
          <span>{t('lists.nameLabel')}</span>
          <input
            id={`${fid}-name`} className="entry-input" type="text" maxLength={80}
            placeholder={t('lists.namePlaceholder')} value={name}
            onChange={(e) => setName(e.target.value)} disabled={saving} data-autofocus
          />
        </label>
        {err && <div className="alert err entry-error" role="alert"><AlertCircle size={14} /><span>{err}</span></div>}
        <div className="entry-actions">
          <div className="entry-actions-right">
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={saving}>{t('common.cancel')}</button>
            <button type="submit" className="btn btn-accent entry-save" disabled={saving || !name.trim()}>
              {saving ? <Loader2 size={13} className="spin" /> : <Check size={13} />}
              {saving ? t('lists.saving') : t('lists.save')}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

function AddGamesModal({ list, lang, onClose, onListChange }: {
  list: any;
  lang: string;
  onClose: () => void;
  onListChange: (list: any) => void;
}) {
  const { t, tp } = useI18n();
  const { toast } = useApp();
  const TABS = ['library', 'external'] as const;
  type Tab = typeof TABS[number];
  const [tab, setTab] = useState<Tab>('library');
  const [items, setItems] = useState<any[]>(() => Array.isArray(list?.items) ? list.items : []);
  const [adding, setAdding] = useState<string | null>(null);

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
  const extSeq = useRef(0);
  const extAbort = useRef<AbortController | null>(null);
  const [extTick, setExtTick] = useState(0);

  const present = useMemo(() => new Set(items.map((x: any) => x.key || itemKey(x))), [items]);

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
        const res = await api<any>(`/api/lists/picker?q=${encodeURIComponent(libQ.trim())}`, { fresh: true, signal: ctrl.signal });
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
  }, [tab, libQ, libTick]);

  useEffect(() => {
    if (tab !== 'external') return;
    const id = ++extSeq.current;
    const timer = window.setTimeout(async () => {
      try { extAbort.current?.abort(); } catch { /* noop */ }
      const ctrl = new AbortController();
      extAbort.current = ctrl;
      setExtLoading(true); setExtErr(null);
      try {
        const res = await api<any>(`/api/catalog/search?q=${encodeURIComponent(extQ.trim())}&lang=${encodeURIComponent(lang)}`, { signal: ctrl.signal });
        if (id !== extSeq.current || ctrl.signal.aborted) return;
        setExtData(res);
      } catch (e: any) {
        if (id !== extSeq.current || e?.aborted || ctrl.signal.aborted) return;
        setExtErr(errorText(e, t, 'catalog.error'));
      } finally {
        if (id === extSeq.current) setExtLoading(false);
      }
    }, extQ.trim() ? 420 : 0);
    return () => { window.clearTimeout(timer); try { extAbort.current?.abort(); } catch { /* noop */ } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, extQ, extTick, lang]);

  async function addGame(item: any) {
    const key = item.key || itemKey(item);
    if (adding || present.has(key)) return;
    setAdding(key);
    try {
      const res = await api<any>(`/api/lists/${list.id}/items`, { method: 'POST', body: item });
      const nextItems = Array.isArray(res?.list?.items) ? res.list.items : items;
      setItems(nextItems);
      if (res?.list) onListChange(res.list);
      toast(res?.added === false ? t('lists.alreadyAddedToast') : t('lists.addedToast', { name: item.name }), 'ok', { id: 'list-add-game' });
    } catch (e: any) {
      toast(errorText(e, t, 'lists.errorAdd'), 'err');
    } finally {
      setAdding(null);
    }
  }

  const nativeTabKey = tabKeyNav(TABS, tab, (next) => setTab(next));
  const extGames: any[] = Array.isArray(extData?.games) ? extData.games : [];
  const extSources = extData?.sources || {};

  return (
    <Modal className="add-games-modal" labelledBy="add-games-title" onClose={onClose}>
      <button type="button" className="icon-btn modal-close" onClick={onClose} aria-label={t('common.close')}><X size={17} /></button>
      <div className="kicker gold"><ListChecks size={11} aria-hidden="true" /> {t('lists.addKicker')}</div>
      <h2 id="add-games-title" className="modal-title">{t('lists.addTitle', { name: list.name })}</h2>

      <div className="add-games-tabs" role="tablist" aria-label={t('lists.addTabsAria')} onKeyDown={nativeTabKey}>
        <button
          type="button" role="tab" id="add-tab-library" data-tab-id="library"
          aria-selected={tab === 'library'} aria-controls="add-games-panel" tabIndex={tab === 'library' ? 0 : -1}
          className={`col-tab ${tab === 'library' ? 'on' : ''}`} onClick={() => setTab('library')}
        >
          <Library size={14} aria-hidden="true" /> <span>{t('lists.tabLibrary')}</span>
        </button>
        <button
          type="button" role="tab" id="add-tab-external" data-tab-id="external"
          aria-selected={tab === 'external'} aria-controls="add-games-panel" tabIndex={tab === 'external' ? 0 : -1}
          className={`col-tab ${tab === 'external' ? 'on' : ''}`} onClick={() => setTab('external')}
        >
          <Globe2 size={14} aria-hidden="true" /> <span>{t('lists.tabExternal')}</span>
        </button>
      </div>

      <div id="add-games-panel" role="tabpanel" aria-labelledby={`add-tab-${tab}`} className="add-games-panel">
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
              <span>{libLoading && !libData ? t('common.loading') : tp('lists.pickerCount', libData?.total || 0, { n: fmtInt(libData?.total || 0) })}</span>
            </div>
            {libErr ? (
              <div className="alert err" role="alert">
                <span>{libErr}</span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setLibTick((n) => n + 1)}>{t('common.retry')}</button>
              </div>
            ) : libLoading && !libData ? (
              <div className="add-games-state"><Loader text={t('common.loading')} /></div>
            ) : (libData?.games || []).length === 0 ? (
              <div className="add-games-state"><Empty icon={<Search size={20} />} title={t('lists.pickerEmptyTitle')} text={libQ.trim() ? t('lists.pickerEmptySearch', { q: libQ.trim() }) : t('lists.pickerEmptyLibrary')} /></div>
            ) : (
              <div className={`add-games-grid ${libLoading ? 'is-loading' : ''}`}>
                {(libData?.games || []).map((g: any) => {
                  const key = g.key || itemKey(g);
                  const already = present.has(key);
                  return (
                    <article className={`add-game-row ${already ? 'is-added' : ''}`} key={key}>
                      <Cover appid={g.steamAppid || 0} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="add-game-cover" />
                      <div className="add-game-info">
                        <b title={g.name}>{g.name}</b>
                        <span>{g.external ? t('lists.externalTag') : t('lists.libraryTag')}</span>
                      </div>
                      <button
                        type="button"
                        className={`btn btn-sm ${already ? 'btn-ghost' : 'btn-accent'}`}
                        disabled={already || adding === key}
                        onClick={() => { void addGame(g); }}
                        aria-label={already ? t('lists.alreadyInListAria', { name: g.name }) : t('lists.addGameAria', { name: g.name })}
                      >
                        {adding === key ? <Loader2 size={12} className="spin" /> : already ? <Check size={12} /> : <Plus size={12} />}
                        <span>{already ? t('lists.added') : t('lists.add')}</span>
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
              <div className="add-games-state"><Empty icon={<Search size={20} />} title={t('catalog.emptyTitle')} text={extQ.trim() ? t('catalog.emptyText') : t('lists.externalHint')} /></div>
            ) : (
              <div className={`add-games-grid ${extLoading ? 'is-loading' : ''}`}>
                {extGames.map((r: any) => {
                  const g = externalCatalogItem(r);
                  const key = itemKey(g);
                  const already = present.has(key);
                  const sourceLabel = t(r.source === 'igdb' ? 'games.externalPillIgdb' : 'games.externalPillSteam');
                  const metaBits = [r.releaseYear ? String(r.releaseYear) : '', r.owned ? t('lists.ownedTag') : '', sourceLabel].filter(Boolean).join(' · ');
                  return (
                    <article className={`add-game-row ${already ? 'is-added' : ''}`} key={`${r.source}-${r.sourceId}`}>
                      <Cover appid={r.steamAppid || 0} name={r.name || ''} iconUrl={r.iconUrl} coverUrl={r.coverImage} headerImage={r.headerImage} className="add-game-cover" />
                      <div className="add-game-info">
                        <b title={r.name}>{r.name}</b>
                        <span>{metaBits}</span>
                      </div>
                      <button
                        type="button"
                        className={`btn btn-sm ${already ? 'btn-ghost' : 'btn-accent'}`}
                        disabled={already || adding === key}
                        onClick={() => { void addGame(g); }}
                        aria-label={already ? t('lists.alreadyInListAria', { name: r.name }) : t('lists.addGameAria', { name: r.name })}
                      >
                        {adding === key ? <Loader2 size={12} className="spin" /> : already ? <Check size={12} /> : <Plus size={12} />}
                        <span>{already ? t('lists.added') : t('lists.add')}</span>
                      </button>
                    </article>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

function MoveGameModal({ list, item, lists, onClose, onMoved }: {
  list: any;
  item: any;
  lists: any[];
  onClose: () => void;
  onMoved: (res: any) => void;
}) {
  const { t, tp } = useI18n();
  const { toast } = useApp();
  const [movingId, setMovingId] = useState<string | null>(null);
  // List ids are auto-increment integers on the desktop SQLite and hex strings on Güire Web:
  // always compare them as strings so opening, moving and deleting work in both apps.
  const destinations = lists.filter((l: any) => String(l.id) !== String(list.id));

  async function move(target: any) {
    if (movingId != null) return;
    const id = String(target.id);
    setMovingId(id);
    try {
      const res = await api<any>(`/api/lists/${list.id}/move`, {
        method: 'POST',
        body: { key: item.key || itemKey(item), targetListId: target.id },
      });
      toast(res?.alreadyInTarget
        ? t('lists.movedAlreadyToast', { name: item.name, list: target.name })
        : t('lists.movedToast', { name: item.name, list: target.name }), 'ok');
      onMoved(res);
    } catch (e: any) {
      toast(errorText(e, t, 'lists.moveError'), 'err');
      setMovingId(null);
    }
  }

  return (
    <Modal className="move-game-modal" labelledBy="move-game-title" onClose={movingId != null ? undefined : onClose} closeOnOverlay={movingId == null} closeOnEscape={movingId == null}>
      <button type="button" className="icon-btn modal-close" onClick={onClose} disabled={movingId != null} aria-label={t('common.close')}><X size={17} /></button>
      <div className="kicker gold"><ArrowRightLeft size={11} aria-hidden="true" /> {t('lists.moveKicker')}</div>
      <h2 id="move-game-title" className="modal-title">{t('lists.moveTitle', { name: item.name })}</h2>
      <p className="modal-lead">{t('lists.moveLead')}</p>
      {destinations.length === 0 ? (
        <div className="move-game-empty">{t('lists.moveEmpty')}</div>
      ) : (
        <div className="move-game-list">
          {destinations.map((l: any) => {
            const count = Array.isArray(l.items) ? l.items.length : 0;
            const full = count >= 300;
            return (
              <button
                key={l.id}
                type="button"
                className="move-game-option"
                disabled={movingId != null || full}
                title={full ? t('lists.moveFull') : l.name}
                onClick={() => { void move(l); }}
              >
                <span className="move-game-option-name">{l.name}</span>
                <span className="move-game-option-count">
                  {String(movingId) === String(l.id) ? <Loader2 size={12} className="spin" /> : tp('lists.gamesCount', count, { n: fmtInt(count) })}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </Modal>
  );
}

export default function ListsPage() {
  const { t, tp, lang } = useI18n();
  const { toast } = useApp();
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('list') || null;
  const [data, setData] = useState<any>(() => peekCache('/api/lists'));
  const [err, setErr] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [modal, setModal] = useState<{ list: any | null } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [removingKey, setRemovingKey] = useState<string | null>(null);
  const [moveTarget, setMoveTarget] = useState<{ list: any; item: any } | null>(null);

  useEffect(() => {
    let alive = true;
    let tries = 0;
    let timer: number | undefined;
    const ctrl = new AbortController();
    const load = () => {
      // Local-first: cached lists paint immediately; a stale cloud pull revalidates shortly after.
      api('/api/lists?fresh=1', { fresh: true, signal: ctrl.signal }).then((res) => {
        if (!alive) return;
        setData(res);
        setErr(null);
        if (res?.syncing && tries < 5) {
          tries += 1;
          timer = window.setTimeout(load, 550);
        }
      }).catch((e: any) => {
        if (!alive || e?.aborted || ctrl.signal.aborted) return;
        setErr(friendlyError(e, t, 'lists.errorLoad'));
      });
    };
    load();
    return () => { alive = false; if (timer) window.clearTimeout(timer); try { ctrl.abort(); } catch { /* noop */ } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadTick]);

  function selectList(id: string | number | null) {
    const p = new URLSearchParams(params);
    if (id != null && id !== '') p.set('list', String(id)); else p.delete('list');
    setParams(p, { replace: true });
  }

  function applyLists(lists: any[], keepSelected?: string | number | null) {
    setData((prev: any) => ({ ...(prev || {}), lists, syncing: false }));
    if (keepSelected === null) selectList(null);
  }

  async function removeGame(list: any, item: any) {
    const key = item.key || itemKey(item);
    if (removingKey) return;
    setRemovingKey(key);
    try {
      const res = await api<any>(`/api/lists/${list.id}/items/${encodeURIComponent(key)}`, { method: 'DELETE' });
      setData((prev: any) => ({
        ...(prev || {}),
        lists: (prev?.lists || []).map((l: any) => (String(l.id) === String(list.id) ? res.list : l)),
      }));
      toast(t('lists.removedToast', { name: item.name }), 'ok');
    } catch (e: any) {
      toast(errorText(e, t, 'lists.errorRemove'), 'err');
    } finally {
      setRemovingKey(null);
    }
  }

  async function removeList(list: any) {
    if (deleting) return;
    setDeleting(true);
    try {
      const res = await api<any>(`/api/lists/${list.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      applyLists(res.lists || [], null);
      toast(t('lists.deletedToast'), 'ok');
    } catch (e: any) {
      toast(errorText(e, t, 'lists.errorDelete'), 'err');
    } finally { setDeleting(false); }
  }

  if (err && !data) {
    return (
      <div className="panel">
        <Empty title={t('common.error')} text={err} action={<button type="button" className="btn btn-primary btn-sm" onClick={() => setReloadTick((n) => n + 1)}>{t('common.retry')}</button>} />
      </div>
    );
  }
  if (!data) return <div className="page-loader"><Loader text={t('common.loading')} /></div>;

  const lists: any[] = data.lists || [];
  const active = selectedId ? lists.find((l: any) => String(l.id) === String(selectedId)) || null : null;

  return (
    <>
      {err && <RetryBanner onRetry={() => setReloadTick((n) => n + 1)} />}
      <header className="masthead">
        <div>
          <h1 className="mast-title">{t('lists.title')}</h1>
        </div>
        <div className="mast-side lists-mast-side">
          <span className="tag">{tp('lists.tag', lists.length, { n: fmtInt(lists.length) })}</span>
          <button type="button" className="btn btn-accent btn-sm" onClick={() => setModal({ list: null })}>
            <Plus size={13} /> {t('lists.new')}
          </button>
        </div>
      </header>

      {!active ? (
        lists.length === 0 ? (
          <div className="panel lists-empty">
            <Empty
              icon={<ListChecks size={20} />}
              title={t('lists.emptyTitle')}
              text={t('lists.emptyText')}
              action={<button type="button" className="btn btn-accent btn-sm" onClick={() => setModal({ list: null })}><Plus size={13} /> {t('lists.emptyCta')}</button>}
            />
          </div>
        ) : (
          <div className="lists-grid">
            {lists.map((l: any) => (
              <article className="list-card" key={l.id}>
                <button type="button" className="list-card-open" onClick={() => selectList(l.id)}>
                  <div className="list-card-covers">
                    {(l.items || []).slice(0, 4).map((it: any) => (
                      <Cover
                        key={it.key || itemKey(it)}
                        appid={it.steamAppid || 0} name={it.name} iconUrl={it.iconUrl}
                        coverUrl={it.coverImage} headerImage={it.headerImage} className="list-card-cover"
                      />
                    ))}
                    {(!l.items || l.items.length === 0) && <span className="list-card-empty-ic" aria-hidden="true"><ListChecks size={22} /></span>}
                    {l.items?.length > 4 && (
                      <span
                        className="list-card-more"
                        title={tp('lists.gamesCount', (l.items || []).length, { n: fmtInt((l.items || []).length) })}
                      >{fmtInt((l.items || []).length)}</span>
                    )}
                  </div>
                  <div className="list-card-body">
                    <h2 className="list-card-title">{l.name}</h2>
                    <span className="list-card-count">{tp('lists.gamesCount', (l.items || []).length, { n: fmtInt((l.items || []).length) })}</span>
                    {l.updatedAt ? <small className="list-card-when">{t('lists.updated', { ago: timeAgo(l.updatedAt, t) })}</small> : null}
                  </div>
                </button>
              </article>
            ))}
          </div>
        )
      ) : (
        <div className="lists-detail">
          <div className="lists-detail-head">
            <button type="button" className="btn btn-ghost btn-sm lists-back" onClick={() => selectList(null)}>
              <ArrowLeft size={12} /> {t('lists.back')}
            </button>
            <div className="lists-detail-heading">
              <h2 className="lists-detail-title">{active.name}</h2>
              <span className="mono-dim">{tp('lists.gamesCount', (active.items || []).length, { n: fmtInt((active.items || []).length) })}</span>
            </div>
            <div className="lists-detail-actions">
              <button type="button" className="btn btn-accent btn-sm" onClick={() => setPickerOpen(true)}>
                <Plus size={13} /> {t('lists.addGames')}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setModal({ list: active })}>
                <Edit3 size={12} /> {t('lists.rename')}
              </button>
              <button type="button" className="btn btn-danger btn-sm" onClick={() => setDeleteTarget(active)}>
                <Trash2 size={12} /> {t('lists.delete')}
              </button>
            </div>
          </div>

          {(active.items || []).length === 0 ? (
            <div className="panel lists-empty-list">
              <Empty
                icon={<ListChecks size={20} />}
                title={t('lists.emptyListTitle')}
              />
            </div>
          ) : (
            <div className="lists-games-grid">
              {(active.items || []).map((it: any) => {
                const key = it.key || itemKey(it);
                return (
                  <article className="list-game-card" key={key}>
                    <Link to={itemHref(it)} className="list-game-link" title={it.name}>
                      <Cover
                        appid={it.steamAppid || 0} name={it.name} iconUrl={it.iconUrl}
                        coverUrl={it.coverImage} headerImage={it.headerImage} className="list-game-cover"
                      />
                      <div className="list-game-info">
                        <b>{it.name}</b>
                        <span>{it.external ? t('lists.externalTag') : t('lists.libraryTag')}</span>
                      </div>
                    </Link>
                    <div className="list-game-actions">
                      <button
                        type="button"
                        className="icon-btn list-game-move"
                        onClick={() => setMoveTarget({ list: active, item: it })}
                        disabled={removingKey === key}
                        aria-label={t('lists.moveGameAria', { name: it.name })}
                        title={t('lists.moveGame')}
                      >
                        <ArrowRightLeft size={13} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn list-game-remove"
                        onClick={() => { void removeGame(active, it); }}
                        disabled={removingKey === key}
                        aria-label={t('lists.removeGameAria', { name: it.name })}
                        title={t('lists.removeGame')}
                      >
                        {removingKey === key ? <Loader2 size={13} className="spin" /> : <X size={14} />}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {modal && (
        <ListFormModal
          list={modal.list}
          onClose={() => setModal(null)}
          onSaved={(saved, lists) => {
            setData((prev: any) => ({ ...(prev || {}), lists, syncing: false }));
            setModal(null);
            if (saved?.id && !modal.list) selectList(saved.id);
          }}
        />
      )}
      {pickerOpen && active && (
        <AddGamesModal
          list={active}
          lang={lang}
          onClose={() => setPickerOpen(false)}
          onListChange={(updated) => {
            setData((prev: any) => ({
              ...(prev || {}),
              lists: (prev?.lists || []).map((l: any) => (l.id === updated.id ? updated : l)),
            }));
          }}
        />
      )}
      {moveTarget && (
        <MoveGameModal
          list={moveTarget.list}
          item={moveTarget.item}
          lists={lists}
          onClose={() => setMoveTarget(null)}
          onMoved={(res) => {
            setData((prev: any) => ({
              ...(prev || {}),
              syncing: false,
              lists: res.lists || (prev?.lists || []).map((l: any) => (
                String(l.id) === String(res.list?.id) ? res.list
                  : (String(l.id) === String(res.targetList?.id) ? res.targetList : l)
              )),
            }));
            setMoveTarget(null);
          }}
        />
      )}
      {deleteTarget && (
        <ConfirmDialog
          title={t('lists.delete')}
          message={t('lists.confirmDelete', { name: deleteTarget.name })}
          confirmLabel={t('lists.delete')}
          danger
          busy={deleting}
          onConfirm={() => removeList(deleteTarget)}
          onCancel={() => { if (!deleting) setDeleteTarget(null); }}
        />
      )}
    </>
  );
}
