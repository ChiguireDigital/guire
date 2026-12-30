import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, Plus, Star, X } from 'lucide-react';
import { api } from '../api';
import { errorText } from '../errors';
import { useI18n } from '../i18n';
import { useApp } from '../store';
import { Cover } from './Bits';

export const TOP_FIVE_MAX = 5;

export type TopFiveItem = {
  key?: string;
  owned: boolean;
  source: 'steam' | 'igdb';
  sourceId: string;
  name: string;
  coverImage?: string | null;
  headerImage?: string | null;
  iconUrl?: string | null;
  steamAppid?: number | null;
  igdbId?: number | null;
};

export type TopFiveDraft = Omit<TopFiveItem, 'key'>;

export type TopFiveState = {
  items: TopFiveItem[];
  favoriteKey: string | null;
  updatedAt?: number;
};

/** Same identity rule as the API/Worker: owned Steam entries and external copies have distinct keys. */
export function topFiveKey(item: { owned?: boolean; source?: string; sourceId?: string | number }): string {
  const sourceId = String(item.sourceId ?? '');
  return item.owned ? `owned:steam:${sourceId}` : `ext:${item.source || 'steam'}:${sourceId}`;
}

export function topFiveHref(item: TopFiveItem, guest = false): string {
  // On someone else's profile an `owned` Steam favorite is owned by *them*, not by the viewer, so
  // it must open the catalog/external dossier instead of the viewer's local library route.
  if (item.owned && !guest) return `/juegos/${encodeURIComponent(String(item.sourceId))}`;
  const source = item.owned ? 'steam' : (item.source === 'igdb' ? 'igdb' : 'steam');
  return `/juegos/ext/${encodeURIComponent(source)}/${encodeURIComponent(String(item.sourceId))}`;
}

function coverAppid(item: TopFiveItem): number {
  const n = Number(item.steamAppid ?? (item.source === 'steam' ? item.sourceId : 0));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function normalizeState(raw: any): TopFiveState {
  return {
    items: raw && Array.isArray(raw.items) ? raw.items : [],
    favoriteKey: raw?.favoriteKey ?? null,
    updatedAt: Number(raw?.updatedAt || 0),
  };
}

/** Top 5 showcase shown on the own profile (editable) and friend profiles (read-only).
 *  The all-time favorite card gets a golden frame and a small star perched on its top edge. */
export function TopFiveShowcase({
  favorites,
  editable = false,
  guestView = false,
  mobileHidden = false,
  busyKey = null,
  onRemove,
  onSetFavorite,
}: {
  favorites: TopFiveState | null | undefined;
  editable?: boolean;
  /** True when rendering another user's profile: owned Steam favorites open the catalog dossier. */
  guestView?: boolean;
  /** Phone-only tabs can hide the showcase without affecting the desktop layout. */
  mobileHidden?: boolean;
  busyKey?: string | null;
  onRemove?: (item: TopFiveItem) => void | Promise<void>;
  onSetFavorite?: (item: TopFiveItem, nextFavoriteKey: string | null) => void | Promise<void>;
}) {
  const { t } = useI18n();
  const state = normalizeState(favorites);
  const items = state.items;
  if (!editable && items.length === 0) return null;
  const favoriteKey = state.favoriteKey;
  const emptyCount = editable ? Math.max(0, TOP_FIVE_MAX - items.length) : 0;
  const busy = !!busyKey;
  const compactEmpty = editable && items.length === 0;

  return (
    <section className={`panel pf-top5 ${editable ? 'is-editable' : 'is-readonly'}${compactEmpty ? ' is-empty-compact' : ''}`} data-testid="top5-showcase" data-mobile-hidden={mobileHidden ? 'true' : undefined}>
      <div className="pf-top5-head">
        <h2 className="panel-title">{t('favorites.title')}</h2>
      </div>

      {compactEmpty ? (
        <div className="pf-top5-empty-row" data-testid="top5-empty-compact">
          <span className="pf-top5-empty-ic" aria-hidden="true"><Star size={18} /></span>
          <div className="pf-top5-empty-copy">
            <b>{t('favorites.emptyTitle')}</b>
            <span>{t('favorites.emptyCta')}</span>
          </div>
          <Link to="/juegos" className="btn btn-ghost btn-sm pf-top5-empty-cta">{t('favorites.emptySlotHint')}</Link>
        </div>
      ) : (
      <div className="pf-top5-grid" role="list" aria-label={t('favorites.title')}>
        {items.map((item) => {
          const key = item.key || topFiveKey(item);
          const isFav = !!favoriteKey && (favoriteKey === item.key || favoriteKey === key);
          const itemBusy = busyKey === key;
          return (
            <article
              key={key}
              role="listitem"
              className={`pf-top5-card ${isFav ? 'is-favorite' : ''}`}
              data-top5-key={key}
              data-favorite={isFav ? 'true' : 'false'}
            >
              {isFav && (
                <span className="pf-top5-star" aria-hidden="true">
                  <Star size={13} fill="currentColor" strokeWidth={1.6} />
                </span>
              )}
              <Link to={topFiveHref(item, guestView)} className="pf-top5-link" title={item.name}>
                <span className="pf-top5-art">
                  <Cover
                    appid={coverAppid(item)}
                    name={item.name}
                    coverUrl={item.coverImage}
                    headerImage={item.headerImage}
                    iconUrl={item.iconUrl}
                    className="pf-top5-cover"
                  />
                </span>
                <span className="pf-top5-name">{item.name}</span>
              </Link>
              {editable && (
                <div className="pf-top5-actions">
                  <button
                    type="button"
                    className={`pf-top5-fav-btn ${isFav ? 'on' : ''}`}
                    onClick={() => onSetFavorite?.(item, isFav ? null : key)}
                    disabled={busy}
                    aria-pressed={isFav}
                    title={isFav ? t('favorites.favOnTitle') : t('favorites.favOffTitle')}
                    data-testid={`top5-fav-${key}`}
                  >
                    <Star size={11} fill={isFav ? 'currentColor' : 'none'} />
                    <span>{isFav ? t('favorites.allTime') : t('favorites.setAllTime')}</span>
                  </button>
                  <button
                    type="button"
                    className="pf-top5-remove"
                    onClick={() => onRemove?.(item)}
                    disabled={busy}
                    aria-label={t('favorites.removeAria', { name: item.name })}
                    title={t('favorites.removeTitle')}
                    data-testid={`top5-remove-${key}`}
                  >
                    {itemBusy ? <Loader2 size={12} className="spin" /> : <X size={13} />}
                  </button>
                </div>
              )}
            </article>
          );
        })}

        {Array.from({ length: emptyCount }).map((_, i) => (
          <Link
            key={`empty-${i}`}
            to="/juegos"
            className="pf-top5-card pf-top5-empty"
            role="listitem"
            data-top5-empty="true"
            title={t('favorites.emptySlotHint')}
          >
            <span className="pf-top5-empty-art">
              <Plus size={20} />
              <span>{t('favorites.emptySlot')}</span>
            </span>
            <span className="pf-top5-empty-text">{t('favorites.emptySlotHint')}</span>
          </Link>
        ))}
      </div>
      )}
    </section>
  );
}

/** Add/remove toggle for Steam and external game detail pages.
 *  While loading (or on error) it renders nothing so an add button never flashes when the Top 5 is full.
 *  When the Top 5 is already full and the game is not in it, only a passive link to the profile is shown. */
export function TopFiveButton({ item }: { item: TopFiveDraft }) {
  const { t } = useI18n();
  const { toast } = useApp();
  const [state, setState] = useState<TopFiveState | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const key = topFiveKey(item);

  useEffect(() => {
    let alive = true;
    setState(null);
    setUnavailable(false);
    setBusy(false);
    api<TopFiveState>('/api/favorites', { fresh: true })
      .then((res) => { if (alive) setState(normalizeState(res)); })
      .catch(() => { if (alive) setUnavailable(true); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (unavailable || !state) return null;
  const current = state.items.find((x) => topFiveKey(x) === key) || null;
  const inTop5 = !!current;
  const full = !inTop5 && state.items.length >= TOP_FIVE_MAX;
  const currentKey = current ? (current.key || topFiveKey(current)) : key;
  const currentIsFavorite = inTop5 && !!state.favoriteKey && (state.favoriteKey === currentKey || state.favoriteKey === key);

  async function persist(items: TopFiveItem[], favoriteKey: string | null): Promise<boolean> {
    if (busy) return false;
    setBusy(true);
    try {
      const res = await api<TopFiveState>('/api/favorites', { method: 'PUT', body: { items, favoriteKey } });
      setState(normalizeState(res));
      return true;
    } catch (e: any) {
      toast(errorText(e, t, 'favorites.errorToast'), 'err');
      // Re-sync in case another device filled the list in the meantime.
      try {
        const fresh = await api<TopFiveState>('/api/favorites', { fresh: true });
        setState(normalizeState(fresh));
      } catch { /* keep the last known state */ }
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add() {
    if (busy || full || inTop5) return;
    const ok = await persist([...state!.items, item], state!.favoriteKey);
    if (ok) toast(t('favorites.addedToast'), 'ok');
  }

  async function remove() {
    if (busy || !inTop5) return;
    const items = state!.items.filter((x) => topFiveKey(x) !== key);
    const ok = await persist(items, currentIsFavorite ? null : state!.favoriteKey);
    if (ok) toast(t('favorites.removedToast'), 'ok');
  }

  if (inTop5) {
    return (
      <button
        type="button"
        className="btn btn-ghost btn-sm top5-btn is-in"
        onClick={remove}
        disabled={busy}
        title={t('favorites.removeTitle')}
        data-testid="top5-remove-btn"
      >
        {busy ? <Loader2 size={13} className="spin" /> : <Star size={13} fill="currentColor" />}
        {t('favorites.removeFromTop5')}
      </button>
    );
  }

  if (full) {
    return (
      <Link to="/perfil" className="top5-full-link" title={t('favorites.fullTitle')} data-testid="top5-full-hint">
        <Star size={12} /> {t('favorites.fullHint')}
      </Link>
    );
  }

  return (
    <button
      type="button"
      className="btn btn-ghost btn-sm top5-btn"
      onClick={add}
      disabled={busy}
      data-testid="top5-add-btn"
    >
      {busy ? <Loader2 size={13} className="spin" /> : <Star size={13} />}
      {t('favorites.addToTop5')}
    </button>
  );
}

export default TopFiveShowcase;
