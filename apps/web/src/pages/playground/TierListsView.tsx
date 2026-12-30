import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, CSSProperties, FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle, ArrowLeft, BookOpen, CalendarHeart, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Clock, Copy, Crown, Disc3, Download, ExternalLink, Gamepad2,
  GripVertical, Image as ImageIcon, ImagePlus, KeyRound, LayoutGrid, ListOrdered, Loader2, Maximize2, Music2, Palette, Pencil, Play,
  Plus, RotateCcw, Share2, Shuffle, Star, Swords, Trash2, Trophy, X,
} from 'lucide-react';
import { api, peekCache } from '../../api';
import { errorText, friendlyError } from '../../errors';
import { openExternal } from '../../external';
import RetryBanner from '../../components/RetryBanner';
import { useApp } from '../../store';
import { useI18n } from '../../i18n';
import { fmtInt, timeAgo } from '../../format';
import { Cover, Empty, Loader } from '../../components/Bits';
import ConfirmDialog from '../../components/ConfirmDialog';
import Modal from '../../components/Modal';
import PlaygroundPicker, { toPlaygroundGame } from '../../components/PlaygroundPicker';
import type { PlaygroundGame } from '../../components/PlaygroundPicker';
import { downloadTierListImage } from '../../tierlistImage';
import { copyToClipboard, GOTY_CATEGORIES, GOTY_CAT_ICONS, VERSUS_FILTERS, VERSUS_FILTER_ICONS, VERSUS_SIZES, isAutoVersusFilter, OST_FILTERS, OST_FILTER_ICONS, OST_SAGAS, ostSagaById, ostModeLabel, useSagaCoverPicks, SagaVault, MIN_YEAR, OST_MAX_SAVED, TIER_MAX, TIER_MIN, TIER_MAX_GAMES, TIER_MAX_CUSTOM, TIERLIST_MAX_SAVED, TIER_PALETTE, normalizeTierOrder, tierGamesInOrder, isCustomTierItem, newCustomTierId, compressTierPhoto, defaultTiers, randomTierListId, tierInk, tierCompactFont, nextTierId, firstPlayableMatch, maxAllowedYear, clampYear, gameHref, gameSourceLabel, versusFilterLabel, useVersusSagas, randomTournamentId, seededShuffle, versusRoundsCount, matchId, matchesInRound, roundLabel, computeBracket, applyPick, randomOstId, formatOstDuration, ostEmbedUrl, computeOstBracket, firstOstPlayableMatch, applyOstPick, YearStepper } from './common';
import type { RetoKey, GotyCategory, VersusFilter, VersusAutoFilter, VersusSize, GotyBallot, YearFavorite, VersusTournament, TierListTier, TierList, TierDraft, TierPhase, OstFilter, OstSaga, OstSong, OstTournament, OstBracketMatch, OstBracket, BracketMatch, Bracket, PlaygroundShot, VersusSaga } from './common';

type TierSavedCard = {
  list: TierList;
  onOpen: (list: TierList) => void;
  onShare: (list: TierList) => void;
  onDelete: (list: TierList) => void;
  t: (key: string, vars?: Record<string, string>) => string;
  tp: (key: string, n: number, vars?: Record<string, string>) => string;
};

function TierSavedListCard({ list, onOpen, onShare, onDelete, t, tp }: TierSavedCard) {
  const placed = list.tiers.map((tier) => ({
    tier,
    games: tierGamesInOrder(list, tier.id),
  }));
  const preview = placed.slice(0, 3);
  return (
    <article className="pg-tier-card">
      <button
        type="button" className="pg-tier-card-open" onClick={() => onOpen(list)}
        aria-label={t('playground.tierlists.openAria', { name: list.name })}
      >
        <div className="pg-tier-card-preview" aria-hidden="true">
          {preview.map(({ tier, games }) => (
            <div className="pg-tier-mini-row" key={tier.id}>
              <span className="pg-tier-mini-label" style={{ background: tier.color, color: tierInk(tier.color), fontSize: `${tierCompactFont(tier.name, 13)}px` }}>{tier.name}</span>
              <span className="pg-tier-mini-games">
                {games.length > 0 ? games.slice(0, 4).map((g) => (
                  <Cover key={g.key} appid={g.steamAppid || 0} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="pg-tier-mini-cover" />
                )) : <span className="pg-tier-mini-empty" />}
                {games.length > 4 && <span className="pg-tier-mini-more">+{games.length - 4}</span>}
              </span>
            </div>
          ))}
        </div>
        <div className="pg-tier-card-body">
          <h3 className="pg-tier-card-title">{list.name}</h3>
          <span className="pg-tier-card-meta">
            {list.games.some(isCustomTierItem)
              ? tp('playground.tierlists.itemsCount', list.games.length, { n: fmtInt(list.games.length) })
              : tp('playground.tierlists.gamesCount', list.games.length, { n: fmtInt(list.games.length) })}
            {' · '}{tp('playground.tierlists.tiersCount', list.tiers.length, { n: fmtInt(list.tiers.length) })}
          </span>
          <small className="pg-tier-card-when">{t('playground.tierlists.updated', { ago: timeAgo(list.updatedAt, t) })}</small>
        </div>
      </button>
      <button
        type="button" className="icon-btn pg-tier-card-share" onClick={() => onShare(list)}
        aria-label={t('playground.tierlists.shareAria', { name: list.name })} title={t('playground.tierlists.share')}
      ><Share2 size={13} /></button>
      <button
        type="button" className="icon-btn pg-tier-card-del" onClick={() => onDelete(list)}
        aria-label={t('playground.tierlists.deleteAria', { name: list.name })} title={t('playground.tierlists.delete')}
      ><Trash2 size={13} /></button>
    </article>
  );
}

export default function TierListsView({ tierlists, onTierListSaved, onTierListDeleted, onBack, lang, toast }: {
  tierlists: TierList[];
  onTierListSaved: (tierlist: TierList) => void;
  onTierListDeleted: (id: string) => void;
  onBack: () => void;
  lang: string;
  toast: (msg: string, kind?: 'ok' | 'err', opts?: { id?: string }) => void;
}) {
  const { t, tp } = useI18n();
  const [draft, setDraft] = useState<TierDraft | null>(null);
  const [phase, setPhase] = useState<TierPhase>('pick');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [downloadingImage, setDownloadingImage] = useState(false);
  const [savedState, setSavedState] = useState<'saved' | 'local' | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ tierId: string; index: number } | null>(null);
  const [addPickerOpen, setAddPickerOpen] = useState(false);
  const dragKeyRef = useRef<string | null>(null);
  const dropTargetRef = useRef<{ tierId: string; index: number } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TierList | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [shareTarget, setShareTarget] = useState<TierList | null>(null);
  const [shareCode, setShareCode] = useState<string | null>(null);
  const [shareLoading, setShareLoading] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const [shareCopied, setShareCopied] = useState(false);
  const [shareBusyRevoke, setShareBusyRevoke] = useState(false);
  const shareSeqRef = useRef(0);
  const [redeemOpen, setRedeemOpen] = useState(false);
  const [redeemCode, setRedeemCode] = useState('');
  const [redeemError, setRedeemError] = useState<string | null>(null);
  const [redeemBusy, setRedeemBusy] = useState(false);
  const [sagaLoadingId, setSagaLoadingId] = useState<string | null>(null);
  const [sagaNotice, setSagaNotice] = useState<string | null>(null);
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItemKey, setEditingItemKey] = useState<string | null>(null);
  const [itemName, setItemName] = useState('');
  const [itemPhoto, setItemPhoto] = useState<string | null>(null);
  const [itemPhotoBusy, setItemPhotoBusy] = useState(false);
  const [itemErr, setItemErr] = useState<string | null>(null);
  const sagaCoverPick = useSagaCoverPicks();
  const draftRef = useRef<TierDraft | null>(null);
  const savedNameRef = useRef('');
  const pendingRef = useRef<TierDraft | null>(null);
  const savingRef = useRef(false);
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  function setDraftBoth(next: TierDraft | null) {
    draftRef.current = next;
    if (aliveRef.current) setDraft(next);
  }

  /* Serialized autosave queue: one request in flight, rapid changes collapse into the latest snapshot. */
  async function flushSaves() {
    if (savingRef.current) return;
    const item = pendingRef.current;
    if (!item) return;
    pendingRef.current = null;
    savingRef.current = true;
    if (aliveRef.current) setSaving(true);
    try {
      const res = await api<any>('/api/playground/tierlists', {
        method: 'POST',
        body: { id: item.id, name: item.name, tiers: item.tiers, games: item.games, placements: item.placements, order: item.order || {} },
      });
      const saved: TierList | null = res?.tierlist || null;
      if (saved) {
        onTierListSaved(saved);
        const cur = draftRef.current;
        if (aliveRef.current) setSavedState(res?.synced === false ? 'local' : 'saved');
        if (cur && cur.id === saved.id) {
          savedNameRef.current = saved.name;
          if (!pendingRef.current) {
            setDraftBoth({ ...cur, createdAt: saved.createdAt, updatedAt: saved.updatedAt });
          }
        }
      }
    } catch (e: any) {
      if (aliveRef.current) {
        setSavedState(null);
        toast(errorText(e, t, 'playground.tierlists.errorSave'), 'err');
      }
    } finally {
      savingRef.current = false;
      if (aliveRef.current) setSaving(false);
      if (pendingRef.current) void flushSaves();
    }
  }

  function queueSave(next: TierDraft) {
    setDraftBoth(next);
    pendingRef.current = next;
    void flushSaves();
  }

  function cleanTiers(tiers: TierListTier[]): TierListTier[] {
    return tiers.map((tier, i) => ({
      ...tier,
      name: tier.name.replace(/\s+/g, ' ').trim().slice(0, 24) || `Tier ${i + 1}`,
    }));
  }

  function startNew() {
    const fresh: TierDraft = {
      id: randomTierListId(), name: t('playground.tierlists.defaultName'), tiers: defaultTiers(), games: [],
      placements: {}, order: {}, createdAt: 0, updatedAt: 0, isNew: true, custom: false,
    };
    pendingRef.current = null;
    savedNameRef.current = '';
    setDraftBoth(fresh);
    setPhase('pick');
    setSelectedKey(null);
    setPickerOpen(false);
    setAddPickerOpen(false);
    setSavedState(null);
    setSagaNotice(null);
    setItemModalOpen(false);
  }

  function startCustomNew() {
    const fresh: TierDraft = {
      id: randomTierListId(), name: t('playground.tierlists.customDefaultName'), tiers: defaultTiers(), games: [],
      placements: {}, order: {}, createdAt: 0, updatedAt: 0, isNew: true, custom: true,
    };
    pendingRef.current = null;
    savedNameRef.current = '';
    setDraftBoth(fresh);
    setPhase('pick');
    setSelectedKey(null);
    setPickerOpen(false);
    setAddPickerOpen(false);
    setSavedState(null);
    setSagaNotice(null);
    setItemModalOpen(false);
  }

  /** Preset Tier List from a saga: loads the saga's cached IGDB games and jumps to the categories step. */
  async function openSagaPreset(saga: OstSaga) {
    if (sagaLoadingId) return;
    if (tierlists.length >= TIERLIST_MAX_SAVED) {
      setSagaNotice(t('playground.tierlists.sagasLimit', { max: String(TIERLIST_MAX_SAVED) }));
      return;
    }
    setSagaLoadingId(saga.id);
    setSagaNotice(null);
    try {
      const res = await api<any>(`/api/playground/sagas/${saga.id}/games`, { timeoutMs: 30000 });
      const seen = new Set<string>();
      const games: PlaygroundGame[] = [];
      for (const raw of (Array.isArray(res?.games) ? res.games : [])) {
        const g = toPlaygroundGame(raw);
        if (!g || seen.has(g.key)) continue;
        seen.add(g.key);
        games.push(g);
        if (games.length >= TIER_MAX_GAMES) break;
      }
      if (!aliveRef.current) return;
      if (games.length < 2) { setSagaNotice(t('playground.tierlists.sagasLoadError')); return; }
      const fresh: TierDraft = {
        id: randomTierListId(), name: saga.name.slice(0, 60), tiers: defaultTiers(), games,
        placements: {}, order: {}, createdAt: 0, updatedAt: 0, isNew: true, presetSaga: saga.id,
      };
      pendingRef.current = null;
      savedNameRef.current = '';
      setDraftBoth(fresh);
      setPhase('tiers');
      setSelectedKey(null);
      setPickerOpen(false);
      setAddPickerOpen(false);
      setSavedState(null);
    } catch (e: any) {
      if (aliveRef.current) setSagaNotice(errorText(e, t, 'playground.tierlists.sagasLoadError'));
    } finally {
      if (aliveRef.current) setSagaLoadingId(null);
    }
  }

  function openExisting(list: TierList) {
    const tiers = list.tiers.map((x) => ({ ...x }));
    const games = [...list.games];
    const placements = { ...list.placements };
    pendingRef.current = null;
    savedNameRef.current = list.name;
    setDraftBoth({ ...list, tiers, games, placements, order: normalizeTierOrder(tiers, games, placements, list.order), isNew: false, custom: games.some(isCustomTierItem) });
    setPhase('board');
    setSelectedKey(null);
    setPickerOpen(false);
    setAddPickerOpen(false);
    setSavedState(null);
    setSagaNotice(null);
    setItemModalOpen(false);
  }

  function closeDraft() {
    commitName();
    setDraftBoth(null);
    setSelectedKey(null);
    setPickerOpen(false);
    setAddPickerOpen(false);
    setItemModalOpen(false);
    setEditingItemKey(null);
    setItemName('');
    setItemPhoto(null);
    setItemErr(null);
    setDragKey(null); dragKeyRef.current = null;
    setDragOver(null);
    setDropTarget(null); dropTargetRef.current = null;
    setPhase('pick');
    setSagaNotice(null);
  }

  function applyDraftChange(next: TierDraft) {
    if (next.isNew) setDraftBoth(next);
    else queueSave(next);
  }

  function togglePickGame(g: PlaygroundGame) {
    const cur = draftRef.current;
    if (!cur) return;
    if (cur.games.some((x) => x.key === g.key)) {
      const placements = { ...cur.placements };
      delete placements[g.key];
      const games = cur.games.filter((x) => x.key !== g.key);
      applyDraftChange({ ...cur, games, placements, order: normalizeTierOrder(cur.tiers, games, placements, cur.order) });
      return;
    }
    if (cur.games.length >= TIER_MAX_GAMES) {
      toast(t('playground.tierlists.maxGames', { max: String(TIER_MAX_GAMES) }), 'err');
      return;
    }
    applyDraftChange({ ...cur, games: [...cur.games, g] });
  }

  function removePickGame(key: string) {
    const cur = draftRef.current;
    if (!cur) return;
    const placements = { ...cur.placements };
    delete placements[key];
    const games = cur.games.filter((x) => x.key !== key);
    applyDraftChange({ ...cur, games, placements, order: normalizeTierOrder(cur.tiers, games, placements, cur.order) });
  }

  /* ---------- Custom tier list items (own name + optional compressed photo) ---------- */

  function openAddItem() {
    setEditingItemKey(null);
    setItemName('');
    setItemPhoto(null);
    setItemErr(null);
    setItemModalOpen(true);
  }

  function openEditItem(g: PlaygroundGame) {
    if (!isCustomTierItem(g)) return;
    setEditingItemKey(g.key);
    setItemName(g.name);
    setItemPhoto(g.coverImage || null);
    setItemErr(null);
    setItemModalOpen(true);
  }

  function closeItemModal() {
    if (itemPhotoBusy) return;
    setItemModalOpen(false);
    setEditingItemKey(null);
    setItemName('');
    setItemPhoto(null);
    setItemErr(null);
  }

  async function onPickItemPhoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    try { e.target.value = ''; } catch { /* noop */ }
    if (!file) return;
    setItemPhotoBusy(true);
    setItemErr(null);
    try {
      const data = await compressTierPhoto(file);
      if (aliveRef.current) setItemPhoto(data);
    } catch (err: any) {
      if (aliveRef.current) {
        setItemErr(String(err?.message || '') === 'too_big'
          ? t('playground.tierlists.customPhotoTooBig')
          : t('playground.tierlists.customPhotoError'));
      }
    } finally {
      if (aliveRef.current) setItemPhotoBusy(false);
    }
  }

  function saveCustomItem(e?: FormEvent) {
    e?.preventDefault();
    const cur = draftRef.current;
    if (!cur) return;
    const name = itemName.replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!name) { setItemErr(t('playground.tierlists.customNameRequired')); return; }
    if (editingItemKey) {
      const games = cur.games.map((g) => (g.key === editingItemKey ? { ...g, name, coverImage: itemPhoto } : g));
      applyDraftChange({ ...cur, custom: true, games });
    } else {
      if (cur.games.filter(isCustomTierItem).length >= TIER_MAX_CUSTOM) {
        setItemErr(t('playground.tierlists.customMaxItems', { max: String(TIER_MAX_CUSTOM) }));
        return;
      }
      if (cur.games.length >= TIER_MAX_GAMES) {
        setItemErr(t('playground.tierlists.maxGames', { max: String(TIER_MAX_GAMES) }));
        return;
      }
      const sid = newCustomTierId();
      const item: PlaygroundGame = {
        key: `custom:${sid}`, owned: false, source: 'custom', sourceId: sid, name,
        coverImage: itemPhoto, headerImage: null, iconUrl: null, steamAppid: null, igdbId: null,
      };
      applyDraftChange({ ...cur, custom: true, games: [...cur.games, item] });
    }
    setItemModalOpen(false);
    setEditingItemKey(null);
    setItemName('');
    setItemPhoto(null);
    setItemErr(null);
  }

  function updateTier(id: string, patch: Partial<TierListTier>) {
    const cur = draftRef.current;
    if (!cur) return;
    setDraftBoth({ ...cur, tiers: cur.tiers.map((x) => (x.id === id ? { ...x, ...patch } : x)) });
  }

  function addTier() {
    const cur = draftRef.current;
    if (!cur || cur.tiers.length >= TIER_MAX) return;
    const next: TierListTier = {
      id: nextTierId(cur.tiers), name: t('playground.tierlists.newTierName', { n: String(cur.tiers.length + 1) }),
      color: TIER_PALETTE[cur.tiers.length % TIER_PALETTE.length],
    };
    setDraftBoth({ ...cur, tiers: [...cur.tiers, next], order: { ...(cur.order || {}), [next.id]: [] } });
  }

  function moveTier(index: number, delta: -1 | 1) {
    const cur = draftRef.current;
    if (!cur) return;
    const target = index + delta;
    if (target < 0 || target >= cur.tiers.length) return;
    const tiers = [...cur.tiers];
    [tiers[index], tiers[target]] = [tiers[target], tiers[index]];
    setDraftBoth({ ...cur, tiers });
  }

  function removeTier(id: string) {
    const cur = draftRef.current;
    if (!cur || cur.tiers.length <= TIER_MIN) return;
    const tiers = cur.tiers.filter((x) => x.id !== id);
    const placements: Record<string, string> = {};
    for (const [k, v] of Object.entries(cur.placements)) if (v !== id) placements[k] = v;
    setDraftBoth({ ...cur, tiers, placements, order: normalizeTierOrder(tiers, cur.games, placements, cur.order) });
  }

  async function createTierList() {
    const cur = draftRef.current;
    if (!cur || savingRef.current) return;
    const now = Math.floor(Date.now() / 1000);
    const cleanTiersList = cleanTiers(cur.tiers);
    const clean: TierDraft = {
      ...cur, name: cur.name.replace(/\s+/g, ' ').trim().slice(0, 60) || 'Tier List', tiers: cleanTiersList, isNew: false,
      order: normalizeTierOrder(cleanTiersList, cur.games, cur.placements, cur.order),
    };
    savingRef.current = true;
    setSaving(true);
    try {
      const res = await api<any>('/api/playground/tierlists', {
        method: 'POST',
        body: { id: clean.id, name: clean.name, tiers: clean.tiers, games: clean.games, placements: clean.placements, order: clean.order },
      });
      const saved: TierList | null = res?.tierlist || null;
      const next: TierDraft = saved
        ? { ...clean, ...saved, isNew: false }
        : { ...clean, createdAt: now, updatedAt: now };
      setDraftBoth(next);
      savedNameRef.current = next.name;
      onTierListSaved(saved || { id: next.id, name: next.name, tiers: next.tiers, games: next.games, placements: next.placements, order: next.order, createdAt: next.createdAt, updatedAt: next.updatedAt });
      setSavedState(res?.synced === false ? 'local' : 'saved');
      setPhase('board');
      setSelectedKey(null);
    } catch (e: any) {
      toast(errorText(e, t, 'playground.tierlists.errorSave'), 'err');
    } finally {
      savingRef.current = false;
      setSaving(false);
      if (pendingRef.current) void flushSaves();
    }
  }

  function leaveTiersToBoard() {
    const cur = draftRef.current;
    if (!cur) return;
    if (cur.isNew || !cur.createdAt) { setPhase('pick'); return; }
    const next = { ...cur, tiers: cleanTiers(cur.tiers) };
    setPhase('board');
    setSelectedKey(null);
    queueSave(next);
  }

  function handleTiersDone() {
    const cur = draftRef.current;
    if (!cur) return;
    if (cur.isNew) { void createTierList(); return; }
    leaveTiersToBoard();
  }

  function commitName() {
    const cur = draftRef.current;
    if (!cur || cur.isNew) return;
    const name = cur.name.replace(/\s+/g, ' ').trim().slice(0, 60) || 'Tier List';
    const next = cur.name === name ? cur : { ...cur, name };
    if (cur.name !== name) setDraftBoth(next);
    if (name !== savedNameRef.current) queueSave(next);
  }

  /** Moves a game to a tier (appending when index is null) or to the pool, keeping in-tier order. */
  function moveGameToTier(gameKey: string | null | undefined, tierId: string | null, index?: number | null) {
    const cur = draftRef.current;
    if (!cur || !gameKey) return;
    if (!cur.games.some((g) => g.key === gameKey)) return;
    if (tierId && !cur.tiers.some((x) => x.id === tierId)) return;
    const prevTier = cur.placements[gameKey] || null;
    if (prevTier === (tierId || null) && (index == null || !tierId)) { setSelectedKey(null); return; }
    const order = normalizeTierOrder(cur.tiers, cur.games, cur.placements, cur.order);
    let fromIndex = -1;
    for (const tier of cur.tiers) {
      const arr = order[tier.id];
      const at = arr.indexOf(gameKey);
      if (at >= 0) { if (tier.id === tierId) fromIndex = at; arr.splice(at, 1); }
    }
    const placements = { ...cur.placements };
    if (tierId) {
      placements[gameKey] = tierId;
      const arr = order[tierId];
      let at = index == null ? arr.length : Math.max(0, Math.min(arr.length, index));
      if (prevTier === tierId && fromIndex >= 0 && fromIndex < at) at = Math.max(0, at - 1);
      arr.splice(at, 0, gameKey);
    } else {
      delete placements[gameKey];
    }
    setSelectedKey(null);
    queueSave({ ...cur, placements, order: normalizeTierOrder(cur.tiers, cur.games, placements, order) });
  }

  function clearResetPlacements() {
    const cur = draftRef.current;
    if (!cur) return;
    setResetOpen(false);
    setSelectedKey(null);
    queueSave({ ...cur, placements: {}, order: normalizeTierOrder(cur.tiers, cur.games, {}, {}) });
  }

  async function confirmDelete() {
    const target = deleteTarget;
    if (!target || deleting) return;
    setDeleting(true);
    try {
      await api('/api/playground/tierlists/delete', { method: 'POST', body: { id: target.id } });
      onTierListDeleted(target.id);
      setDeleteTarget(null);
      toast(t('playground.tierlists.deletedToast'), 'ok', { id: 'pg-tier-delete' });
    } catch (e: any) {
      toast(errorText(e, t, 'playground.tierlists.errorDelete'), 'err');
    } finally {
      setDeleting(false);
    }
  }

  /* ---------- Tier list sharing (unlisted 8-char code) ---------- */

  async function openShare(list: TierList) {
    const seq = ++shareSeqRef.current;
    setShareTarget(list); setShareCode(null); setShareError(null); setShareLoading(true); setShareCopied(false);
    try {
      const res = await api<any>('/api/playground/tierlists/share', { method: 'POST', body: { id: list.id } });
      if (!res?.code) throw new Error('no code');
      if (seq === shareSeqRef.current && aliveRef.current) setShareCode(String(res.code));
    } catch (e: any) {
      if (seq === shareSeqRef.current && aliveRef.current) setShareError(errorText(e, t, 'playground.tierlists.shareError'));
    } finally {
      if (seq === shareSeqRef.current && aliveRef.current) setShareLoading(false);
    }
  }

  function closeShare() {
    shareSeqRef.current++;
    setShareTarget(null); setShareCode(null); setShareError(null); setShareLoading(false); setShareCopied(false); setShareBusyRevoke(false);
  }

  async function copyShareCode() {
    if (!shareCode) return;
    const ok = await copyToClipboard(shareCode);
    if (ok) {
      setShareCopied(true);
      toast(t('playground.tierlists.shareCopiedToast'), 'ok', { id: 'pg-share-copy' });
    } else {
      toast(t('playground.tierlists.shareCopyFail'), 'err', { id: 'pg-share-copy' });
    }
  }

  async function revokeShare() {
    const target = shareTarget;
    if (!target || shareBusyRevoke) return;
    setShareBusyRevoke(true);
    try {
      await api('/api/playground/tierlists/share/delete', { method: 'POST', body: { id: target.id } });
      closeShare();
      toast(t('playground.tierlists.shareRevokedToast'), 'ok', { id: 'pg-share-revoke' });
    } catch (e: any) {
      toast(errorText(e, t, 'playground.tierlists.shareRevokeError'), 'err', { id: 'pg-share-revoke' });
    } finally {
      if (aliveRef.current) setShareBusyRevoke(false);
    }
  }

  async function shareCurrentDraft() {
    const cur = draftRef.current;
    if (!cur || cur.isNew || !cur.createdAt) return;
    commitName();
    const started = Date.now();
    while ((savingRef.current || pendingRef.current) && Date.now() - started < 5000) {
      await new Promise((r) => setTimeout(r, 80));
    }
    await openShare(cur);
  }

  function openRedeem() {
    setRedeemOpen(true); setRedeemCode(''); setRedeemError(null);
  }

  function closeRedeem() {
    if (redeemBusy) return;
    setRedeemOpen(false); setRedeemCode(''); setRedeemError(null);
  }

  async function submitRedeem(e?: FormEvent) {
    e?.preventDefault();
    if (redeemBusy) return;
    const raw = redeemCode.trim();
    const norm = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (norm.length !== 8) { setRedeemError(t('playground.tierlists.redeemInvalid')); return; }
    setRedeemBusy(true); setRedeemError(null);
    try {
      const res = await api<any>('/api/playground/tierlists/redeem', { method: 'POST', body: { code: raw } });
      const saved = (res?.tierlist || null) as TierList | null;
      if (!saved) throw new Error('empty');
      onTierListSaved(saved);
      setRedeemOpen(false); setRedeemCode(''); setRedeemError(null);
      toast(t('playground.tierlists.redeemToast', { name: saved.name }), 'ok', { id: 'pg-tier-redeem' });
      openExisting(saved);
    } catch (err: any) {
      if (String(err?.message || '').includes('limit reached')) setRedeemError(t('playground.tierlists.limitReached', { max: '40' }));
      else setRedeemError(errorText(err, t, 'playground.tierlists.redeemError'));
    } finally {
      if (aliveRef.current) setRedeemBusy(false);
    }
  }

  async function downloadImage() {
    const cur = draftRef.current;
    if (!cur || downloadingImage) return;
    setDownloadingImage(true);
    try {
      await downloadTierListImage({
        name: cur.name.replace(/\s+/g, ' ').trim().slice(0, 60) || 'Tier List',
        tiers: cur.tiers.map((tier, i) => ({
          id: tier.id,
          name: tier.name.trim() || t('playground.tierlists.newTierName', { n: String(i + 1) }),
          color: tier.color,
          games: tierGamesInOrder(cur, tier.id),
        })),
      });
      if (aliveRef.current) toast(t('playground.tierlists.imageSaved'), 'ok', { id: 'pg-tier-image' });
    } catch {
      if (aliveRef.current) toast(t('playground.tierlists.imageError'), 'err', { id: 'pg-tier-image' });
    } finally {
      if (aliveRef.current) setDownloadingImage(false);
    }
  }

  const shareModals = (
    <>
      {shareTarget && (
        <Modal className="pg-share-modal" labelledBy="pg-share-title" onClose={closeShare}>
          <button type="button" className="icon-btn modal-close" onClick={closeShare} aria-label={t('common.close')}><X size={17} /></button>
          <div className="kicker gold"><Share2 size={11} aria-hidden="true" /> {t('playground.tierlists.shareKicker')}</div>
          <h2 id="pg-share-title" className="modal-title">{t('playground.tierlists.shareTitle')}</h2>
          <p className="modal-lead">{t('playground.tierlists.shareLead')}</p>
          {shareLoading ? (
            <div className="add-games-state"><Loader text={t('common.loading')} /></div>
          ) : shareError ? (
            <div className="alert err" role="alert">
              <span>{shareError}</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => { void openShare(shareTarget); }}>{t('common.retry')}</button>
            </div>
          ) : (
            <>
              <div className="pg-share-box">
                <span className="pg-share-list-name">{shareTarget.name}</span>
                <code className="pg-share-code" aria-label={t('playground.tierlists.shareCodeAria')}>{shareCode}</code>
                <button type="button" className="btn btn-accent btn-sm pg-share-copy" onClick={() => { void copyShareCode(); }}>
                  {shareCopied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />} {shareCopied ? t('playground.tierlists.shareCopied') : t('playground.tierlists.shareCopy')}
                </button>
              </div>
              <p className="pg-share-hint">{t('playground.tierlists.shareHint')}</p>
            </>
          )}
          <div className="pg-share-foot">
            <button type="button" className="btn btn-ghost btn-sm" onClick={closeShare}>{t('common.close')}</button>
            {shareCode && !shareLoading && (
              <button type="button" className="btn btn-ghost btn-sm pg-share-revoke" onClick={() => { void revokeShare(); }} disabled={shareBusyRevoke}>
                {shareBusyRevoke ? <Loader2 size={12} className="spin" aria-hidden="true" /> : <RotateCcw size={12} aria-hidden="true" />} {t('playground.tierlists.shareRevoke')}
              </button>
            )}
          </div>
        </Modal>
      )}
      {redeemOpen && (
        <Modal className="pg-share-modal" labelledBy="pg-redeem-title" onClose={closeRedeem}>
          <button type="button" className="icon-btn modal-close" onClick={closeRedeem} aria-label={t('common.close')}><X size={17} /></button>
          <div className="kicker gold"><KeyRound size={11} aria-hidden="true" /> {t('playground.tierlists.redeemKicker')}</div>
          <h2 id="pg-redeem-title" className="modal-title">{t('playground.tierlists.redeemTitle')}</h2>
          <p className="modal-lead">{t('playground.tierlists.redeemLead')}</p>
          <form className="pg-redeem-form" onSubmit={(e) => { void submitRedeem(e); }}>
            <input
              className="entry-input pg-redeem-input"
              value={redeemCode}
              onChange={(e) => { setRedeemCode(e.target.value.toUpperCase()); if (redeemError) setRedeemError(null); }}
              placeholder="ABCD-EFGH"
              maxLength={20}
              autoComplete="off" autoCapitalize="characters" spellCheck={false}
              aria-label={t('playground.tierlists.redeemInputAria')}
              disabled={redeemBusy}
              data-autofocus
            />
            {redeemError && <div className="alert err" role="alert"><span>{redeemError}</span></div>}
            <button type="submit" className="btn btn-accent pg-redeem-submit" disabled={redeemBusy || !redeemCode.trim()}>
              {redeemBusy ? <Loader2 size={14} className="spin" aria-hidden="true" /> : <KeyRound size={14} aria-hidden="true" />} {t('playground.tierlists.redeemSubmit')}
            </button>
          </form>
        </Modal>
      )}
    </>
  );

  const itemModal = itemModalOpen ? (
    <Modal className="pg-share-modal pg-tier-item-modal" labelledBy="pg-tier-item-title" onClose={closeItemModal}>
      <button type="button" className="icon-btn modal-close" onClick={closeItemModal} aria-label={t('common.close')}><X size={17} /></button>
      <div className="kicker gold"><ImagePlus size={11} aria-hidden="true" /> {t('playground.tierlists.customKicker')}</div>
      <h2 id="pg-tier-item-title" className="modal-title">{editingItemKey ? t('playground.tierlists.customEditItemTitle') : t('playground.tierlists.customAddItemTitle')}</h2>
      <form className="pg-tier-item-form" onSubmit={saveCustomItem}>
        <div className="pg-tier-item-fields">
          <div className="pg-tier-item-photo">
            {itemPhoto
              ? <img src={itemPhoto} alt="" />
              : <span className="pg-tier-item-ph" aria-hidden="true">{itemName.trim() ? itemName.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() : '?'}</span>}
          </div>
          <div className="pg-tier-item-inputs">
            <label className="pg-tier-item-label" htmlFor="pg-tier-item-name">{t('playground.tierlists.customNameLabel')}</label>
            <input
              id="pg-tier-item-name" className="entry-input pg-tier-item-name" value={itemName} maxLength={60}
              onChange={(e) => { setItemName(e.target.value); if (itemErr) setItemErr(null); }}
              placeholder={t('playground.tierlists.customNamePlaceholder')} aria-label={t('playground.tierlists.customNameAria')}
              autoComplete="off" spellCheck={false} disabled={itemPhotoBusy} data-autofocus
            />
            <span className="pg-tier-item-label">{t('playground.tierlists.customPhotoLabel')}</span>
            <div className="pg-tier-item-photo-actions">
              <label className={`btn btn-ghost btn-sm pg-tier-item-pick${itemPhotoBusy ? ' is-busy' : ''}`}>
                {itemPhotoBusy ? <Loader2 size={13} className="spin" aria-hidden="true" /> : <ImagePlus size={13} aria-hidden="true" />}
                {itemPhoto ? t('playground.tierlists.customPhotoChange') : t('playground.tierlists.customPhotoChoose')}
                <input type="file" accept="image/*" onChange={(e) => { void onPickItemPhoto(e); }} disabled={itemPhotoBusy} />
              </label>
              {itemPhoto && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setItemPhoto(null)} disabled={itemPhotoBusy}>
                  <Trash2 size={13} aria-hidden="true" /> {t('playground.tierlists.customPhotoRemove')}
                </button>
              )}
            </div>
            <span className="pg-tier-item-hint">{t('playground.tierlists.customPhotoHint')}</span>
          </div>
        </div>
        {itemErr && <div className="alert err" role="alert"><span>{itemErr}</span></div>}
        <div className="pg-share-foot">
          <button type="button" className="btn btn-ghost btn-sm" onClick={closeItemModal} disabled={itemPhotoBusy}>{t('playground.tierlists.cancel')}</button>
          <button type="submit" className="btn btn-accent btn-sm" disabled={itemPhotoBusy || !itemName.trim()}>
            {editingItemKey ? t('playground.tierlists.customSave') : t('playground.tierlists.customAdd')}
          </button>
        </div>
      </form>
    </Modal>
  ) : null;

  /* ---------- List mode (no draft open) ---------- */

  if (!draft) {
    return (
      <div className="pg-sub">
        <div className="pg-sub-head">
          <button type="button" className="btn btn-ghost btn-sm pg-back" onClick={onBack}>
            <ArrowLeft size={12} /> {t('playground.back')}
          </button>
          <div className="pg-sub-heading">
            <h2 className="pg-sub-title">{t('playground.tierlists.title')}</h2>
          </div>
        </div>

        <section className="panel pg-tier-hero">
          <div className="pg-tier-hero-copy">
            <span className="kicker gold"><ListOrdered size={11} aria-hidden="true" /> {t('playground.tierlists.kicker')}</span>
            <h3 className="panel-title">{t('playground.tierlists.heroTitle')}</h3>
          </div>
          <div className="pg-tier-hero-actions">
            <button type="button" className="btn btn-ghost pg-tier-redeem" onClick={openRedeem}>
              <KeyRound size={14} aria-hidden="true" /> {t('playground.tierlists.redeemOpen')}
            </button>
            <button type="button" className="btn btn-ghost pg-tier-custom-new" onClick={startCustomNew}>
              <ImagePlus size={14} aria-hidden="true" /> {t('playground.tierlists.customNew')}
            </button>
            <button type="button" className="btn btn-accent pg-tier-new" onClick={startNew}>
              <Plus size={14} aria-hidden="true" /> {t('playground.tierlists.new')}
            </button>
          </div>
        </section>

        <SagaVault
          kicker={t('playground.tierlists.sagasKicker')}
          countLabel={tp('playground.tierlists.sagasCount', OST_SAGAS.length, { n: fmtInt(OST_SAGAS.length) })}
          title={t('playground.tierlists.sagasTitle')}
          goLabel={t('playground.tierlists.sagasGo')}
          coverPick={sagaCoverPick}
          onPick={(s) => { void openSagaPreset(s); }}
          loadingId={sagaLoadingId}
        />

        {sagaNotice && (
          <div className="alert err" role="alert"><AlertCircle size={14} aria-hidden="true" /><span>{sagaNotice}</span></div>
        )}

        {tierlists.length === 0 ? (
          <div className="panel pg-empty-panel">
            <Empty icon={<ListOrdered size={20} />} title={t('playground.tierlists.emptyTitle')} text={t('playground.tierlists.emptyText')} />
          </div>
        ) : (
          <>
            <div className="pg-tier-saved-head">
              <span className="kicker">{t('playground.tierlists.savedKicker')}</span>
              <span className="tag">{tp('playground.tierlists.count', tierlists.length, { n: fmtInt(tierlists.length) })}</span>
            </div>
            <div className="pg-tier-cards">
              {tierlists.map((list) => (
                <TierSavedListCard key={list.id} list={list} onOpen={openExisting} onShare={(l) => { void openShare(l); }} onDelete={setDeleteTarget} t={t} tp={tp} />
              ))}
            </div>
          </>
        )}

        {deleteTarget && (
          <ConfirmDialog
            title={t('playground.tierlists.delete')}
            message={t('playground.tierlists.confirmDelete', { name: deleteTarget.name })}
            confirmLabel={t('playground.tierlists.delete')}
            danger
            busy={deleting}
            onConfirm={() => { void confirmDelete(); }}
            onCancel={() => setDeleteTarget(null)}
          />
        )}
        {shareModals}
      </div>
    );
  }

  /* ---------- Draft mode: step 1 pick, step 2 tiers, step 3 board ---------- */

  const customMode = !!draft.custom || draft.games.some(isCustomTierItem);
  const customCount = draft.games.filter(isCustomTierItem).length;
  const steps: { key: TierPhase; label: string }[] = [
    { key: 'pick', label: t(customMode ? 'playground.tierlists.customStepPick' : 'playground.tierlists.step.pick') },
    { key: 'tiers', label: t('playground.tierlists.step.tiers') },
    { key: 'board', label: t('playground.tierlists.step.board') },
  ];
  const stepIndex = phase === 'pick' ? 0 : phase === 'tiers' ? 1 : 2;
  const tiersValid = draft.tiers.length >= TIER_MIN && draft.tiers.length <= TIER_MAX && draft.tiers.every((x) => x.name.trim().length > 0);
  const selectedGame = selectedKey ? draft.games.find((g) => g.key === selectedKey) || null : null;
  const unplaced = draft.games.filter((g) => !draft.placements[g.key]);
  const placedCount = draft.games.length - unplaced.length;
  const statusNode = saving
    ? <span className="pg-save-state is-saving"><Loader2 size={12} className="spin" /> {t('playground.goty.saving')}</span>
    : savedState === 'local'
      ? <span className="pg-save-state">{t('playground.syncOffline')}</span>
      : savedState === 'saved'
        ? <span className="pg-save-state"><Check size={12} /> {t('playground.goty.saved')}</span>
        : null;

  function handleHeaderBack() {
    if (phase === 'pick') { closeDraft(); return; }
    if (phase === 'tiers') {
      if (draft!.isNew) setPhase('pick'); else leaveTiersToBoard();
      return;
    }
    closeDraft();
  }

  function renderTierGame(g: PlaygroundGame, tierId: string | null, idx: number, count: number) {
    const selected = selectedKey === g.key;
    const activeKey = dragKey || dragKeyRef.current;
    const isTierTile = tierId != null;
    const dt = dropTarget;
    const dropBefore = isTierTile && dt != null && dt.tierId === tierId && dt.index === idx && activeKey !== g.key;
    const dropAfter = isTierTile && dt != null && dt.tierId === tierId && idx === count - 1 && dt.index === count && activeKey !== g.key;
    return (
      <button
        type="button" key={g.key}
        draggable
        onDragStart={(e) => {
          e.stopPropagation();
          try { e.dataTransfer.setData('text/plain', g.key); e.dataTransfer.effectAllowed = 'move'; } catch { /* noop */ }
          dragKeyRef.current = g.key;
          setDragKey(g.key);
          dropTargetRef.current = null;
          setDropTarget(null);
        }}
        onDragEnd={() => {
          dragKeyRef.current = null;
          setDragKey(null);
          setDragOver(null);
          dropTargetRef.current = null;
          setDropTarget(null);
        }}
        onDragOver={isTierTile ? (e) => {
          if (!dragKey && !dragKeyRef.current) return;
          e.preventDefault();
          e.stopPropagation();
          try { e.dataTransfer.dropEffect = 'move'; } catch { /* noop */ }
          const rect = e.currentTarget.getBoundingClientRect();
          const after = e.clientX > rect.left + rect.width / 2;
          const next = { tierId, index: idx + (after ? 1 : 0) };
          if (!dropTargetRef.current || dropTargetRef.current.tierId !== next.tierId || dropTargetRef.current.index !== next.index) {
            dropTargetRef.current = next;
            setDropTarget(next);
          }
          if (dragOver !== tierId) setDragOver(tierId);
        } : undefined}
        onDrop={isTierTile ? (e) => {
          e.preventDefault();
          e.stopPropagation();
          const key = e.dataTransfer.getData('text/plain') || dragKeyRef.current || dragKey;
          const rect = e.currentTarget.getBoundingClientRect();
          const after = e.clientX > rect.left + rect.width / 2;
          const index = idx + (after ? 1 : 0);
          dragKeyRef.current = null;
          dropTargetRef.current = null;
          setDropTarget(null);
          setDragKey(null);
          setDragOver(null);
          moveGameToTier(key, tierId, index);
        } : undefined}
        onClick={(e) => { e.stopPropagation(); setSelectedKey((prev) => (prev === g.key ? null : g.key)); }}
        className={`pg-tier-game ${selected ? 'is-selected' : ''} ${dragKey === g.key ? 'is-dragging' : ''} ${dropBefore ? 'is-drop-before' : ''} ${dropAfter ? 'is-drop-after' : ''}`}
        aria-pressed={selected}
        aria-label={t('playground.tierlists.gameTileAria', { name: g.name })}
        title={g.name}
      >
        <span className="pg-tier-game-art">
          <Cover appid={g.steamAppid || 0} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="pg-tier-game-cover" />
          {selected && <span className="pg-tier-game-check" aria-hidden="true"><Check size={11} /></span>}
        </span>
        <span className="pg-tier-game-name">{g.name}</span>
      </button>
    );
  }

  return (
    <div className="pg-sub">
      <div className="pg-sub-head">
        <button type="button" className="btn btn-ghost btn-sm pg-back" onClick={handleHeaderBack} disabled={phase === 'tiers' && saving}>
          <ArrowLeft size={12} /> {phase === 'pick'
            ? t('playground.tierlists.backToList')
            : phase === 'tiers'
              ? (draft.isNew ? t('playground.tierlists.backToPick') : t('playground.tierlists.backToBoard'))
              : t('playground.tierlists.backToList')}
        </button>
        {phase === 'board' ? (
          <div className="pg-sub-heading pg-tier-board-heading">
            <span className="kicker gold">{t('playground.tierlists.kicker')}</span>
            <input
              className="pg-tier-title-input"
              value={draft.name}
              maxLength={60}
              onChange={(e) => { const cur = draftRef.current; if (cur) setDraftBoth({ ...cur, name: e.target.value }); }}
              onBlur={commitName}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); }
                if (e.key === 'Escape') {
                  const cur = draftRef.current;
                  if (cur) setDraftBoth({ ...cur, name: savedNameRef.current || 'Tier List' });
                  e.currentTarget.blur();
                }
              }}
              aria-label={t('playground.tierlists.nameAria')}
              placeholder={t('playground.tierlists.defaultName')}
              spellCheck={false}
            />
          </div>
        ) : (
          <div className="pg-sub-heading">
            <h2 className="pg-sub-title">{draft.presetSaga && draft.isNew ? draft.name : phase === 'pick' ? t(customMode ? 'playground.tierlists.customPickTitle' : 'playground.tierlists.stepPickTitle') : t('playground.tierlists.stepTiersTitle')}</h2>
          </div>
        )}
        {phase === 'board' && (
          <div className="pg-versus-head-actions">
            <div className="pg-save-slot" role="status" aria-live="polite">{statusNode}</div>
            <button
              type="button" className="btn btn-ghost btn-sm pg-tier-download-btn"
              onClick={() => { void downloadImage(); }} disabled={downloadingImage}
            >
              {downloadingImage ? <Loader2 size={13} className="spin" aria-hidden="true" /> : <Download size={13} aria-hidden="true" />} {downloadingImage ? t('playground.tierlists.downloadingImage') : t('playground.tierlists.downloadImage')}
            </button>
            <button
              type="button" className="btn btn-ghost btn-sm pg-tier-share-btn"
              onClick={() => { void shareCurrentDraft(); }} disabled={saving || draft.isNew}
            >
              <Share2 size={13} aria-hidden="true" /> {t('playground.tierlists.share')}
            </button>
            <button
              type="button" className="btn btn-ghost btn-sm pg-tier-add-toggle"
              onClick={() => { commitName(); setSelectedKey(null); if (customMode) openAddItem(); else setAddPickerOpen(true); }}
            >
              <Plus size={13} aria-hidden="true" /> {t(customMode ? 'playground.tierlists.customAdd' : 'playground.tierlists.addGames')}
            </button>
            <button
              type="button" className="btn btn-ghost btn-sm pg-tier-edit-toggle"
              onClick={() => { commitName(); setSelectedKey(null); setPhase('tiers'); }}
            >
              <Pencil size={13} aria-hidden="true" /> {t('playground.tierlists.editTiers')}
            </button>
          </div>
        )}
      </div>

      <ol className="pg-tier-steps" aria-label={t('playground.tierlists.stepsAria')}>
        {steps.map((s, i) => (
          <li
            key={s.key}
            className={`pg-tier-step ${i === stepIndex ? 'is-current' : ''} ${i < stepIndex ? 'is-done' : ''}`}
            aria-current={i === stepIndex ? 'step' : undefined}
          >
            <span className="pg-tier-step-num" aria-hidden="true">{i < stepIndex ? <Check size={12} /> : i + 1}</span>
            <span className="pg-tier-step-label">{s.label}</span>
          </li>
        ))}
      </ol>

      {phase === 'pick' && (
        <section className="panel pg-tier-pick">
          <div className="pg-tier-name-row">
            <label className="kicker gold" htmlFor="pg-tier-name-input">{t('playground.tierlists.nameLabel')}</label>
            <input
              id="pg-tier-name-input"
              className="pg-tier-name-input"
              value={draft.name}
              maxLength={60}
              placeholder={t('playground.tierlists.defaultName')}
              aria-label={t('playground.tierlists.nameAria')}
              spellCheck={false}
              onChange={(e) => { const cur = draftRef.current; if (cur) setDraftBoth({ ...cur, name: e.target.value }); }}
            />
          </div>
          <div className="pg-tier-pick-head">
            <div>
              <h3 className="panel-title">{t(customMode ? 'playground.tierlists.customPickHead' : 'playground.tierlists.pickTitle')}</h3>
              <p className="panel-sub">{t(customMode ? 'playground.tierlists.customPickLead' : 'playground.tierlists.pickLead')}</p>
            </div>
            <div className="pg-tier-pick-actions">
              <span className="tag gold">{customMode
                ? tp('playground.tierlists.itemsSelected', draft.games.length, { n: fmtInt(draft.games.length) })
                : tp('playground.tierlists.gamesSelected', draft.games.length, { n: fmtInt(draft.games.length) })}</span>
              <button
                type="button" className="btn btn-accent btn-sm"
                onClick={() => { if (customMode) openAddItem(); else setPickerOpen(true); }}
              >
                <Plus size={13} aria-hidden="true" /> {t(customMode ? 'playground.tierlists.customAdd' : 'playground.tierlists.addGames')}
              </button>
            </div>
          </div>
          {draft.games.length === 0 ? (
            <div className="pg-tier-pick-empty">
              <Empty
                icon={customMode ? <ImagePlus size={20} /> : <ListOrdered size={20} />}
                title={t(customMode ? 'playground.tierlists.customEmptyTitle' : 'playground.tierlists.pickEmptyTitle')}
                text={t(customMode ? 'playground.tierlists.customEmptyText' : 'playground.tierlists.pickEmptyText')}
                action={(
                  <button
                    type="button" className="btn btn-accent btn-sm"
                    onClick={() => { if (customMode) openAddItem(); else setPickerOpen(true); }}
                  >
                    <Plus size={13} aria-hidden="true" /> {t(customMode ? 'playground.tierlists.customAdd' : 'playground.tierlists.addGames')}
                  </button>
                )}
              />
            </div>
          ) : (
            <div className="pg-tier-pick-grid">
              {draft.games.map((g) => (
                <article className="pg-tier-picked" key={g.key}>
                  <div className="pg-tier-picked-art">
                    <Cover appid={g.steamAppid || 0} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="pg-tier-picked-cover" />
                    {isCustomTierItem(g) && (
                      <button
                        type="button" className="pg-tier-picked-edit" onClick={() => openEditItem(g)}
                        aria-label={t('playground.tierlists.customEditAria', { name: g.name })} title={t('playground.tierlists.customEdit')}
                      ><Pencil size={11} /></button>
                    )}
                    <button
                      type="button" className="pg-tier-picked-remove" onClick={() => removePickGame(g.key)}
                      aria-label={t('playground.tierlists.removeGameAria', { name: g.name })} title={t('playground.goty.remove')}
                    ><X size={12} /></button>
                  </div>
                  <b title={g.name}>{g.name}</b>
                </article>
              ))}
            </div>
          )}
          <div className="pg-tier-foot">
            <span className="pg-tier-foot-note">
              {customMode
                ? (draft.games.length === 0
                  ? t('playground.tierlists.customPickHintEmpty')
                  : draft.games.length < 2
                    ? t('playground.tierlists.customPickHintMin')
                    : customCount >= TIER_MAX_CUSTOM
                      ? t('playground.tierlists.customMaxItems', { max: String(TIER_MAX_CUSTOM) })
                      : t('playground.tierlists.customPickHintReady', { n: fmtInt(draft.games.length) }))
                : (draft.games.length === 0
                  ? t('playground.tierlists.pickHintEmpty')
                  : draft.games.length < 2
                    ? t('playground.tierlists.pickHintMin')
                    : draft.games.length > TIER_MAX_GAMES
                      ? t('playground.tierlists.maxGames', { max: String(TIER_MAX_GAMES) })
                      : t('playground.tierlists.pickHintReady', { n: fmtInt(draft.games.length) }))}
            </span>
            <button
              type="button" className="btn btn-accent" onClick={() => setPhase('tiers')}
              disabled={draft.games.length < 2 || draft.games.length > TIER_MAX_GAMES || (customMode && customCount > TIER_MAX_CUSTOM)}
            >
              {t('playground.tierlists.ready')} <ChevronRight size={14} aria-hidden="true" />
            </button>
          </div>
        </section>
      )}

      {phase === 'tiers' && (
        <section className="panel pg-tier-editor">
          <div className="pg-tier-editor-head">
            <div>
              <h3 className="panel-title">{t('playground.tierlists.tiersTitle')}</h3>
              <p className="panel-sub">{t('playground.tierlists.tiersLead')}</p>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={addTier} disabled={draft.tiers.length >= TIER_MAX || saving}>
              <Plus size={13} aria-hidden="true" /> {t('playground.tierlists.addTier')}
            </button>
          </div>
          <div className="pg-tier-edit-list">
            {draft.tiers.map((tier, i) => {
              const displayName = tier.name.trim() || t('playground.tierlists.newTierName', { n: String(i + 1) });
              return (
                <div className="pg-tier-edit-row" key={tier.id}>
                  <span className="pg-tier-edit-grip" aria-hidden="true"><GripVertical size={15} /></span>
                  <span className="pg-tier-edit-badge" style={{ background: tier.color, color: tierInk(tier.color), fontSize: `${tierCompactFont(displayName, 16)}px` }}>{tier.name.trim() || String(i + 1)}</span>
                  <input
                    className="pg-tier-edit-name" value={tier.name} maxLength={24}
                    placeholder={t('playground.tierlists.tierNamePlaceholder', { n: String(i + 1) })}
                    aria-label={t('playground.tierlists.tierNameAria', { n: String(i + 1) })}
                    onChange={(e) => updateTier(tier.id, { name: e.target.value })}
                  />
                  <label className="pg-tier-edit-color" style={{ background: tier.color }} title={t('playground.tierlists.tierColor')}>
                    <input
                      type="color" value={/^#[0-9a-f]{6}$/i.test(tier.color) ? tier.color : '#6E1428'}
                      onChange={(e) => updateTier(tier.id, { color: e.target.value.toUpperCase() })}
                      aria-label={t('playground.tierlists.tierColorAria', { name: displayName })}
                    />
                  </label>
                  <div className="pg-tier-edit-btns">
                    <button
                      type="button" className="icon-btn pg-tier-icon-btn" onClick={() => moveTier(i, -1)}
                      disabled={i === 0 || saving} aria-label={t('playground.tierlists.moveUp', { name: displayName })} title={t('playground.tierlists.moveUp', { name: displayName })}
                    ><ChevronUp size={15} /></button>
                    <button
                      type="button" className="icon-btn pg-tier-icon-btn" onClick={() => moveTier(i, 1)}
                      disabled={i === draft.tiers.length - 1 || saving} aria-label={t('playground.tierlists.moveDown', { name: displayName })} title={t('playground.tierlists.moveDown', { name: displayName })}
                    ><ChevronDown size={15} /></button>
                    <button
                      type="button" className="icon-btn pg-tier-icon-btn is-danger" onClick={() => removeTier(tier.id)}
                      disabled={draft.tiers.length <= TIER_MIN || saving} aria-label={t('playground.tierlists.removeTierAria', { name: displayName })} title={t('playground.tierlists.removeTierAria', { name: displayName })}
                    ><Trash2 size={14} /></button>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="pg-tier-foot">
            <span className="pg-tier-foot-note">
              {draft.tiers.length <= TIER_MIN
                ? t('playground.tierlists.tiersMinNote', { min: String(TIER_MIN) })
                : draft.tiers.length >= TIER_MAX
                  ? t('playground.tierlists.tiersMaxNote', { max: String(TIER_MAX) })
                  : t('playground.tierlists.tiersHint', { n: String(draft.tiers.length) })}
              {!draft.tiers.every((x) => x.name.trim().length > 0) && <> {t('playground.tierlists.tiersNamesRequired')}</>}
            </span>
            <div className="pg-tier-foot-actions">
              <button
                type="button" className="btn btn-ghost"
                onClick={() => { if (draft.isNew) setPhase('pick'); else leaveTiersToBoard(); }}
                disabled={saving}
              >{draft.isNew ? t('playground.tierlists.backToPick') : t('playground.tierlists.backToBoard')}</button>
              <button type="button" className="btn btn-accent" onClick={handleTiersDone} disabled={!tiersValid || saving}>
                {saving ? <Loader2 size={14} className="spin" aria-hidden="true" /> : draft.isNew ? <ListOrdered size={14} aria-hidden="true" /> : <Check size={14} aria-hidden="true" />}
                {saving ? t('playground.tierlists.saving') : draft.isNew ? t('playground.tierlists.generate') : t('playground.tierlists.tiersDone')}
              </button>
            </div>
          </div>
        </section>
      )}

      {phase === 'board' && (
        <>
          <div className={`pg-tier-selbar ${selectedGame ? 'is-on' : ''}`} role="status" aria-live="polite">
            {selectedGame ? (
              <>
                <span className="pg-tier-selbar-txt">
                  <span className="pg-tier-selbar-ic" aria-hidden="true"><Check size={13} /></span>
                  {t('playground.tierlists.selectedHint', { name: selectedGame.name })}
                </span>

                <div className="pg-tier-selbar-actions">
                  {isCustomTierItem(selectedGame) && (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => openEditItem(selectedGame)}>
                      <Pencil size={12} aria-hidden="true" /> {t('playground.tierlists.customEdit')}
                    </button>
                  )}
                  <button
                    type="button" className="btn btn-ghost btn-sm" onClick={() => moveGameToTier(selectedGame.key, null)}
                    disabled={!draft.placements[selectedGame.key]}
                  ><RotateCcw size={12} aria-hidden="true" /> {t('playground.tierlists.moveToPool')}</button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelectedKey(null)}>
                    <X size={12} aria-hidden="true" /> {t('playground.tierlists.cancel')}
                  </button>
                </div>
              </>
            ) : (
              <span className="pg-tier-selbar-hint"><GripVertical size={13} aria-hidden="true" /> {t(customMode ? 'playground.tierlists.customBoardHint' : 'playground.tierlists.boardHint')}</span>
            )}
          </div>

          <div className="pg-tier-board" role="list" aria-label={t('playground.tierlists.boardAria')}>
            {draft.tiers.map((tier) => {
              const games = tierGamesInOrder(draft, tier.id);
              return (
                <div
                  key={tier.id} role="listitem"
                  className={`pg-tier-row ${dragOver === tier.id ? 'is-over' : ''} ${selectedGame ? 'is-target' : ''}`}
                  onDragOver={(e) => {
                    if (!dragKey && !dragKeyRef.current) return;
                    e.preventDefault();
                    try { e.dataTransfer.dropEffect = 'move'; } catch { /* noop */ }
                    const next = { tierId: tier.id, index: games.length };
                    if (!dropTargetRef.current || dropTargetRef.current.tierId !== tier.id || dropTargetRef.current.index !== next.index) {
                      dropTargetRef.current = next;
                      setDropTarget(next);
                    }
                    if (dragOver !== tier.id) setDragOver(tier.id);
                  }}
                  onDragLeave={(e) => {
                    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                    if (dragOver === tier.id) setDragOver(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const key = e.dataTransfer.getData('text/plain') || dragKeyRef.current || dragKey;
                    const dt = dropTargetRef.current;
                    const index = dt && dt.tierId === tier.id ? dt.index : games.length;
                    dragKeyRef.current = null;
                    dropTargetRef.current = null;
                    setDropTarget(null);
                    setDragOver(null);
                    setDragKey(null);
                    moveGameToTier(key, tier.id, index);
                  }}
                  onClick={() => { if (selectedGame) moveGameToTier(selectedGame.key, tier.id); }}
                >
                  <div className="pg-tier-label" style={{ background: tier.color, color: tierInk(tier.color) }}>
                    <span className="pg-tier-label-name">{tier.name}</span>
                    <span className="pg-tier-label-count">{games.length}</span>
                  </div>
                  <div className="pg-tier-drop">
                    {games.length === 0 ? (
                      <span className="pg-tier-drop-hint">{selectedGame ? t('playground.tierlists.placeHere') : t(customMode ? 'playground.tierlists.customDropHere' : 'playground.tierlists.dropHere')}</span>
                    ) : games.map((g, i) => renderTierGame(g, tier.id, i, games.length))}
                  </div>
                </div>
              );
            })}
          </div>

          <section
            className={`panel pg-tier-pool ${dragOver === 'pool' ? 'is-over' : ''} ${selectedGame ? 'is-target' : ''}`}
            onDragOver={(e) => {
              if (!dragKey && !dragKeyRef.current) return;
              e.preventDefault();
              try { e.dataTransfer.dropEffect = 'move'; } catch { /* noop */ }
              if (dragOver !== 'pool') setDragOver('pool');
            }}
            onDragLeave={(e) => {
              if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
              if (dragOver === 'pool') setDragOver(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              const key = e.dataTransfer.getData('text/plain') || dragKeyRef.current || dragKey;
              dragKeyRef.current = null;
              dropTargetRef.current = null;
              setDropTarget(null);
              setDragOver(null);
              setDragKey(null);
              moveGameToTier(key, null);
            }}
            onClick={() => { if (selectedGame) moveGameToTier(selectedGame.key, null); }}
          >
            <div className="pg-tier-pool-head">
              <div>
                <span className="kicker gold">{t('playground.tierlists.poolKicker')}</span>
                <h3 className="panel-title">{t(customMode ? 'playground.tierlists.customPoolTitle' : 'playground.tierlists.poolTitle')}</h3>
              </div>
              <div className="pg-tier-pool-side">
                <span className="tag">{t('playground.tierlists.poolCount', { n: String(unplaced.length), total: String(draft.games.length) })}</span>
                {placedCount > 0 && (
                  <button
                    type="button" className="btn btn-ghost btn-sm"
                    onClick={(e) => { e.stopPropagation(); setResetOpen(true); }}
                    disabled={saving}
                  ><RotateCcw size={12} aria-hidden="true" /> {t('playground.tierlists.resetPlaces')}</button>
                )}
              </div>
            </div>
            {unplaced.length === 0 ? (
              <div className="pg-tier-pool-empty">
                {selectedGame ? (
                  <span>{t(customMode ? 'playground.tierlists.customPoolSelectedHint' : 'playground.tierlists.poolSelectedHint')}</span>
                ) : (
                  <><span className="pg-tier-pool-done" aria-hidden="true"><Check size={15} /></span><span>{t(customMode ? 'playground.tierlists.customPoolAll' : 'playground.tierlists.poolAllPlaced')}</span></>
                )}
              </div>
            ) : (
              <div className="pg-tier-pool-grid">
                {unplaced.map((g, i) => renderTierGame(g, null, i, unplaced.length))}
              </div>
            )}
          </section>

          {resetOpen && (
            <ConfirmDialog
              title={t('playground.tierlists.resetPlaces')}
              message={t('playground.tierlists.confirmReset')}
              confirmLabel={t('playground.tierlists.resetPlaces')}
              danger
              busy={saving}
              onConfirm={clearResetPlacements}
              onCancel={() => setResetOpen(false)}
            />
          )}
        </>
      )}

      {pickerOpen && phase === 'pick' && !customMode && (
        <PlaygroundPicker
          title={t('playground.tierlists.pickerTitle')}
          lang={lang}
          selectedKey={null}
          multi={{
            selectedKeys: draft.games.map((g) => g.key),
            onToggle: togglePickGame,
            onDone: () => setPickerOpen(false),
            max: TIER_MAX_GAMES,
          }}
          onClose={() => setPickerOpen(false)}
        />
      )}
      {addPickerOpen && phase === 'board' && !customMode && (
        <PlaygroundPicker
          title={t('playground.tierlists.pickerTitle')}
          lang={lang}
          selectedKey={null}
          multi={{
            selectedKeys: draft.games.map((g) => g.key),
            onToggle: togglePickGame,
            onDone: () => { setAddPickerOpen(false); commitName(); },
            max: TIER_MAX_GAMES,
          }}
          onClose={() => { setAddPickerOpen(false); commitName(); }}
        />
      )}
      {itemModal}
      {shareModals}
    </div>
  );
}
