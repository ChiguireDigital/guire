import { useEffect, useId, useState } from 'react';
import type { FormEvent } from 'react';
import { AlertCircle, Check, ListPlus, Loader2, Plus, X } from 'lucide-react';
import { api } from '../api';
import { errorText } from '../errors';
import { fmtInt } from '../format';
import { useI18n } from '../i18n';
import { useApp } from '../store';
import Modal from './Modal';

export type ListTargetItem = {
  source: 'steam' | 'igdb';
  sourceId: string;
  external: boolean;
  name: string;
  coverImage?: string | null;
  headerImage?: string | null;
  iconUrl?: string | null;
  steamAppid?: number | null;
  igdbId?: number | null;
};

/** Same identity rule as the API/Worker list items. */
export function listItemKey(item: { external?: unknown; source?: string; sourceId?: string | number }): string {
  const sourceId = String(item.sourceId ?? '');
  const external = !(item.external === false || item.external === 0 || item.external === 'false');
  return external ? `ext:${item.source || 'steam'}:${sourceId}` : `owned:steam:${sourceId}`;
}

function itemInList(list: any, key: string): boolean {
  return (Array.isArray(list?.items) ? list.items : []).some((it: any) => (it.key || listItemKey(it)) === key);
}

function AddToListModal({ item, onClose }: { item: ListTargetItem; onClose: () => void }) {
  const { t, tp } = useI18n();
  const { toast } = useApp();
  const fid = useId();
  const key = listItemKey(item);
  const [lists, setLists] = useState<any[] | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  const [createErr, setCreateErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLists(null);
    setLoadErr(null);
    api<any>('/api/lists?fresh=1', { fresh: true })
      .then((res) => { if (alive) setLists(Array.isArray(res?.lists) ? res.lists : []); })
      .catch((e: any) => { if (alive) setLoadErr(errorText(e, t, 'lists.errorLoad')); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadTick]);

  const locked = creating || !!busyId;

  async function toggle(list: any) {
    if (locked) return;
    const already = itemInList(list, key);
    setBusyId(String(list.id));
    try {
      const res = already
        ? await api<any>(`/api/lists/${encodeURIComponent(String(list.id))}/items/${encodeURIComponent(key)}`, { method: 'DELETE' })
        : await api<any>(`/api/lists/${encodeURIComponent(String(list.id))}/items`, { method: 'POST', body: item });
      if (res?.list) {
        setLists((prev) => (prev || []).map((l: any) => (String(l.id) === String(list.id) ? res.list : l)));
      }
      if (already) toast(t('lists.removedFromListToast', { list: list.name }), 'ok');
      else if (res?.added === false) toast(t('lists.alreadyAddedToast'), 'ok');
      else toast(t('lists.addedToListToast', { list: list.name }), 'ok');
    } catch (e: any) {
      toast(errorText(e, t, already ? 'lists.errorRemove' : 'lists.errorAdd'), 'err');
    } finally {
      setBusyId(null);
    }
  }

  async function createAndAdd(e: FormEvent) {
    e.preventDefault();
    if (locked) return;
    const clean = newName.trim();
    if (!clean) { setCreateErr(t('lists.errorName')); return; }
    setCreating(true);
    setCreateErr(null);
    let createdList: any = null;
    try {
      const res = await api<any>('/api/lists', { method: 'POST', body: { name: clean } });
      createdList = res?.list || null;
      if (!createdList?.id) throw new Error('missing list');
      const added = await api<any>(`/api/lists/${encodeURIComponent(String(createdList.id))}/items`, { method: 'POST', body: item });
      if (added?.list) createdList = added.list;
      setLists((prev) => [createdList, ...(prev || []).filter((l: any) => String(l.id) !== String(createdList.id))]);
      setNewName('');
      toast(t('lists.addedToListToast', { list: createdList.name || clean }), 'ok');
    } catch (err: any) {
      if (createdList?.id) {
        setLists((prev) => [createdList, ...(prev || []).filter((l: any) => String(l.id) !== String(createdList.id))]);
        setNewName('');
        setCreateErr(errorText(err, t, 'lists.errorAdd'));
      } else {
        setCreateErr(errorText(err, t, 'lists.errorSave'));
      }
    } finally {
      setCreating(false);
    }
  }

  return (
    <Modal
      className="add-to-list-modal"
      labelledBy="add-to-list-title"
      onClose={locked ? undefined : onClose}
      closeOnOverlay={!locked}
      closeOnEscape={!locked}
    >
      <button type="button" className="icon-btn modal-close" onClick={onClose} disabled={locked} aria-label={t('common.close')}><X size={17} /></button>
      <div className="kicker gold"><ListPlus size={11} aria-hidden="true" /> {t('lists.addToKicker')}</div>
      <h2 id="add-to-list-title" className="modal-title">{t('lists.addToTitle')}</h2>
      <p className="modal-lead">{t('lists.addToLead', { name: item.name })}</p>

      {!lists && !loadErr && (
        <div className="add-to-list-state"><Loader2 size={15} className="spin" aria-hidden="true" /> {t('common.loading')}</div>
      )}
      {!lists && loadErr && (
        <div className="add-to-list-state is-error" role="alert">
          <span>{loadErr}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setReloadTick((n) => n + 1)}>{t('common.retry')}</button>
        </div>
      )}

      {lists && (
        <>
          {lists.length === 0 ? (
            <div className="move-game-empty add-to-list-empty">{t('lists.emptyTitle')}</div>
          ) : (
            <div className="add-to-list-list">
              {lists.map((l: any, i: number) => {
                const active = itemInList(l, key);
                const count = Array.isArray(l.items) ? l.items.length : 0;
                const full = count >= 300 && !active;
                const busy = busyId === String(l.id);
                return (
                  <button
                    key={l.id}
                    type="button"
                    className={`add-to-list-option ${active ? 'is-in' : ''}`}
                    onClick={() => { void toggle(l); }}
                    disabled={locked || full}
                    aria-pressed={active}
                    title={full ? t('lists.moveFull') : undefined}
                    data-autofocus={i === 0 ? true : undefined}
                    data-testid={`add-to-list-option-${l.id}`}
                  >
                    <span className="add-to-list-check" aria-hidden="true">
                      {busy ? <Loader2 size={13} className="spin" /> : active ? <Check size={13} /> : <Plus size={13} />}
                    </span>
                    <span className="add-to-list-name">{l.name}</span>
                    <span className="add-to-list-count">{tp('lists.gamesCount', count, { n: fmtInt(count) })}</span>
                  </button>
                );
              })}
            </div>
          )}

          <form className="add-to-list-create" onSubmit={createAndAdd}>
            <label className="add-to-list-create-label" htmlFor={`${fid}-new`}>{t('lists.quickCreateLabel')}</label>
            <div className="add-to-list-create-row">
              <input
                id={`${fid}-new`}
                className="entry-input"
                type="text"
                maxLength={80}
                placeholder={t('lists.quickCreatePlaceholder')}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                disabled={locked}
                data-autofocus={lists.length === 0 ? true : undefined}
              />
              <button type="submit" className="btn btn-accent btn-sm" disabled={locked || !newName.trim()}>
                {creating ? <Loader2 size={13} className="spin" /> : <Plus size={13} />}
                {creating ? t('lists.saving') : t('lists.quickCreate')}
              </button>
            </div>
            {createErr && <div className="alert err entry-error" role="alert"><AlertCircle size={14} /><span>{createErr}</span></div>}
          </form>
        </>
      )}
    </Modal>
  );
}

/** "Agregar a lista" button for Steam and external game detail pages. */
export function AddToListButton({ item }: { item: ListTargetItem }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="btn btn-ghost btn-sm add-to-list-btn"
        onClick={() => setOpen(true)}
        data-testid="add-to-list-btn"
      >
        <ListPlus size={13} /> {t('lists.addTo')}
      </button>
      {open && <AddToListModal item={item} onClose={() => setOpen(false)} />}
    </>
  );
}

export default AddToListButton;
