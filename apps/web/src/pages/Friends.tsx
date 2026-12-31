import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import '../styles-friends.css';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, Download, Loader2, MoreVertical, Plus, RefreshCw, Scale, Search, Share2, Shield, Swords, Trophy, UserRound, Users, X } from 'lucide-react';
import { api, peekCache } from '../api';
import { errorText, friendlyError } from '../errors';
import RetryBanner from '../components/RetryBanner';
import { useApp } from '../store';
import { useI18n } from '../i18n';
import { fmtDate, fmtInt, fmtPlaytime, initials, pctLabel, steamCoverUrl, steamHeroUrl, timeAgo } from '../format';
import { Cover, Empty, Loader, steamAvatarUrl } from '../components/Bits';
import Modal from '../components/Modal';
import ChallengeModal from '../components/ChallengeModal';
import { openExternal } from '../external';
import { isWebApp } from '../version';

const STEAM_FRIENDS_URL = 'https://steamcommunity.com/my/friends/';
const STEAM_ADD_URL = 'https://steamcommunity.com/my/friends/add';

function norm(s: string): string {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

type TFn = (key: string, vars?: Record<string, string | number>) => string;
type FriendGroup = 'playing' | 'online' | 'offline';
type PresenceDot = 'playing' | 'online' | 'away' | 'busy' | 'offline';
type CompareState = { friend: any; loading: boolean; data: any | null; error: string | null };
type PopState = { id: string; anchor: HTMLElement };

/** Jugando (cualquier estado con juego activo) · En línea (ausente, ocupado, no molestar…) · Sin conexión. */
function groupOf(f: any): FriendGroup {
  if (f?.gameName) return 'playing';
  return Number(f?.personaState || 0) > 0 ? 'online' : 'offline';
}

function stateLabelKey(state: number): string {
  if (state === 2) return 'friends.presenceBusy';
  if (state === 3) return 'friends.presenceAway';
  if (state === 4) return 'friends.presenceDnd';
  if (state === 1 || state === 5 || state === 6) return 'friends.presenceOnline';
  return 'friends.presenceOffline';
}

type Presence = { group: FriendGroup; dot: PresenceDot; label: string; suffix: string; detail: string };

/** Steam personastate: 0 sin conexión · 1 en línea · 2 ocupado · 3 ausente · 4 no molestar · 5/6 en línea. */
function describePresence(f: any, t: TFn): Presence {
  const state = Number(f?.personaState || 0);
  if (f?.gameName) {
    const game = String(f.gameName);
    const away = state === 3 || state === 4;
    const suffix = state > 1 && state !== 5 && state !== 6 ? `· ${t(stateLabelKey(state))}` : '';
    const detail = away
      ? t('friends.presenceAwayPlaying', { game })
      : t('friends.presencePlaying', { game });
    return { group: 'playing', dot: 'playing', label: game, suffix, detail };
  }
  if (state > 0) {
    const dot: PresenceDot = state === 2 ? 'busy' : state === 3 || state === 4 ? 'away' : 'online';
    const label = t(stateLabelKey(state));
    return { group: 'online', dot, label, suffix: '', detail: label };
  }
  const label = f?.lastLogOff ? t('friends.lastSeen', { ago: timeAgo(f.lastLogOff, t) }) : t('friends.presenceOffline');
  return { group: 'offline', dot: 'offline', label, suffix: '', detail: label };
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => {
    try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch { return false; }
  });
  useEffect(() => {
    let mq: MediaQueryList | null = null;
    try { mq = window.matchMedia('(prefers-reduced-motion: reduce)'); } catch { return; }
    const onChange = () => setReduced(!!mq && mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq?.removeEventListener?.('change', onChange);
  }, []);
  return reduced;
}

function useSaveData(): boolean {
  const [save, setSave] = useState<boolean>(() => {
    try {
      const c = (navigator as any).connection;
      return !!(c && (c.saveData || /^(slow-2g|2g)$/.test(String(c.effectiveType || ''))));
    } catch { return false; }
  });
  useEffect(() => {
    try {
      const c = (navigator as any).connection;
      if (!c || typeof c.addEventListener !== 'function') return;
      const onChange = () => setSave(!!(c.saveData || /^(slow-2g|2g)$/.test(String(c.effectiveType || ''))));
      c.addEventListener('change', onChange);
      return () => c.removeEventListener('change', onChange);
    } catch { return; }
  }, []);
  return save;
}

/** Same-origin resized WebP proxy on the web; desktop keeps direct Steam URLs. */
function friendBgSrc(url: string | null | undefined, width = 420): string {
  if (!url) return '';
  return isWebApp() ? `/img/steam-bg?u=${encodeURIComponent(url)}&w=${width}` : url;
}

/** Tarjeta de amigo: avatar nítido, fondo de Steam (vía proxy + IntersectionObserver; vídeo en hover/foco). */
function FriendCard({ f, selected, reducedMotion, saveData, onOpen }: { f: any; selected: boolean; reducedMotion: boolean; saveData: boolean; onOpen: (f: any, el: HTMLElement) => void }) {
  const { t } = useI18n();
  const p = describePresence(f, t);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const bgRef = useRef<HTMLDivElement | null>(null);
  const [videoOn, setVideoOn] = useState(false);
  const [bgVisible, setBgVisible] = useState(false);
  const [bgErr, setBgErr] = useState(false);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const bg = f.background || null;
  const videoUrl = bg?.video || null;
  const allowVideo = !!videoUrl && !saveData && !reducedMotion;

  useEffect(() => { if (videoRef.current) videoRef.current.muted = true; }, [videoUrl]);
  useEffect(() => {
    setBgErr(false);
    if (!bg?.url || saveData) { setBgVisible(false); return; }
    const el = bgRef.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') { setBgVisible(true); return; }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { setBgVisible(true); io.disconnect(); }
    }, { rootMargin: '240px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [bg?.url, saveData]);

  // Al abrir el mini-perfil la tarjeta deja de reproducir su vídeo (solo avanza la activa).
  useEffect(() => {
    if (!selected) return;
    const v = videoRef.current;
    if (v) { try { v.pause(); v.currentTime = 0; } catch { /* noop */ } }
    setVideoOn(false);
  }, [selected]);

  function play() {
    if (selectedRef.current || reducedMotion || saveData || !allowVideo) return;
    const v = videoRef.current;
    if (!v) return;
    try { const pr = v.play(); if (pr && typeof pr.catch === 'function') pr.catch(() => {}); } catch { /* noop */ }
  }
  function stop() {
    const v = videoRef.current;
    if (!v) return;
    try { v.pause(); v.currentTime = 0; } catch { /* noop */ }
    setVideoOn(false);
  }

  const cardAvatar = steamAvatarUrl(f.avatarUrl, 64);
  const showBg = !!bg?.url && bgVisible && !bgErr;
  const avatar = cardAvatar
    ? <img className="frv-av" src={cardAvatar} alt="" width={44} height={44} loading="lazy" decoding="async" referrerPolicy="no-referrer" />
    : <span className="frv-av frv-av-ph" aria-hidden="true">{initials(f.personaName)}</span>;

  return (
    <article
      className={`frv-card${p.group === 'offline' ? ' is-offline' : ''}${selected ? ' is-selected' : ''}${videoOn ? ' is-video-on' : ''}`}
      data-frv-id={f.steamid}
      onMouseEnter={play}
      onMouseLeave={stop}
      onFocus={(e) => { const el = e.target as HTMLElement; if (el.matches && el.matches(':focus-visible')) play(); }}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) stop(); }}
    >
      <div ref={bgRef} className={`frv-bg${showBg ? '' : ' is-fallback'}`} aria-hidden="true">
        {showBg ? (
          <img className="frv-bg-img" src={friendBgSrc(bg.url, 420)} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setBgErr(true)} />
        ) : cardAvatar ? (
          <img className="frv-bg-fallback" src={cardAvatar} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
        ) : (
          <span className="frv-bg-initial">{initials(f.personaName)}</span>
        )}
        {allowVideo && showBg && (
          <video
            ref={videoRef}
            className="frv-video"
            muted
            loop
            playsInline
            preload="none"
            src={videoUrl || undefined}
            onPlaying={() => setVideoOn(true)}
            onPause={() => setVideoOn(false)}
          />
        )}
      </div>
      <div className="frv-veil" aria-hidden="true" />
      <div className="frv-wine" aria-hidden="true" />
      {avatar}
      <div className="frv-txt">
        <div className="frv-name" title={f.personaName}>{f.personaName}</div>
        <div className={`frv-act is-${p.group}${p.group === 'online' ? ` tone-${p.dot}` : ''}`}>
          {p.group !== 'offline' && <span className={`frv-dot is-${p.dot}`} aria-hidden="true" />}
          <span className="frv-act-label">{p.label}</span>
          {p.suffix && <span className="frv-away">{p.suffix}</span>}
        </div>
      </div>
      <button
        type="button"
        className="frv-more"
        aria-label={t('friends.optionsAria', { name: f.personaName })}
        onClick={(e) => onOpen(f, e.currentTarget)}
      >
        <MoreVertical size={16} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="frv-hit"
        aria-haspopup="dialog"
        aria-expanded={selected}
        aria-label={t('friends.cardAria', { name: f.personaName, detail: p.detail })}
        onClick={(e) => onOpen(f, e.currentTarget)}
      />
    </article>
  );
}

/** Pequeño selector de juego para lanzar un reto desde Amigos (reutiliza el ChallengeModal existente). */
function ChallengePickModal({ friend, onClose, onPicked }: { friend: any; onClose: () => void; onPicked: (game: any, achievements: any[]) => void }) {
  const { t } = useI18n();
  const [games, setGames] = useState<any[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api('/api/games').then((res) => {
      if (!alive) return;
      const list = (Array.isArray(res?.games) ? res.games : []).filter((g: any) => g.completion && Number(g.completion.total) > 0);
      setGames(list);
    }).catch((e) => { if (alive) setErr(friendlyError(e, t)); });
    return () => { alive = false; };
  }, [t]);

  const filtered = useMemo(() => {
    const list = games || [];
    const qn = norm(q.trim());
    const out = qn ? list.filter((g) => norm(g.name).includes(qn)) : list;
    return out.slice(0, 80);
  }, [games, q]);

  async function pick(g: any) {
    if (busyId) return;
    setBusyId(String(g.appid));
    setErr(null);
    try {
      const detail = await api(`/api/games/${g.appid}`);
      const achievements = Array.isArray(detail?.achievements) ? detail.achievements : [];
      if (!achievements.length) {
        setErr(t('friends.challengeNoAch'));
        setBusyId(null);
        return;
      }
      onPicked(detail?.game || g, achievements);
      setBusyId(null);
    } catch (e) {
      setErr(friendlyError(e, t));
      setBusyId(null);
    }
  }

  return (
    <Modal className="frv-chpick-modal" labelledBy="frv-chpick-title" onClose={onClose}>
      <button type="button" className="icon-btn modal-close" onClick={onClose} aria-label={t('common.close')}><X size={17} /></button>
      <div className="kicker gold"><Swords size={11} aria-hidden="true" /> {t('friends.challengePickKicker')}</div>
      <h2 id="frv-chpick-title" className="modal-title">{t('friends.challengePickTitle', { name: friend.personaName })}</h2>
      <p className="modal-lead">{t('friends.challengePickLead')}</p>
      <div className="frv-chpick-search">
        <Search size={14} aria-hidden="true" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t('friends.challengeSearch')}
          aria-label={t('friends.challengeSearch')}
          data-autofocus
          autoComplete="off"
          spellCheck={false}
        />
        {q && <button type="button" className="icon-clear" onClick={() => setQ('')} aria-label={t('common.clearSearch')}><X size={13} /></button>}
      </div>
      {err && <div className="alert err" role="alert" style={{ marginTop: 12 }}>{err}</div>}
      {!games && !err && (
        <div className="cmp-loading"><Loader2 size={18} className="spin" /><div><b>{t('common.loading')}</b></div></div>
      )}
      {games && filtered.length === 0 && (
        <div className="inline-empty small frv-chpick-empty">
          {games.length === 0 ? t('friends.challengeNoGames') : t('friends.emptyText', { q: q.trim() })}
        </div>
      )}
      {games && filtered.length > 0 && (
        <div className="frv-chpick-list">
          {filtered.map((g: any) => (
            <button type="button" key={g.appid} className="frv-chpick-row" disabled={!!busyId} onClick={() => pick(g)}>
              <Cover appid={g.appid} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="c-xxs" />
              <span className="frv-chpick-name">{g.name}</span>
              <span className="frv-chpick-meta">{g.completion ? `${g.completion.earned}/${g.completion.total}` : ''}</span>
              {busyId === String(g.appid) ? <Loader2 size={14} className="spin" aria-hidden="true" /> : <ArrowRight size={14} aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
    </Modal>
  );
}

export default function FriendsPage() {
  const { t, tp, locale } = useI18n();
  const { toast } = useApp();
  const [d, setD] = useState<any>(() => peekCache('/api/friends'));
  const [err, setErr] = useState<string | null>(null);
  const [fq, setFq] = useState('');
  const [status, setStatus] = useState<'all' | FriendGroup>('all');
  const [refreshing, setRefreshing] = useState(false);
  const [modal, setModal] = useState<CompareState | null>(null);
  const [cq, setCq] = useState('');
  const [sel, setSel] = useState<PopState | null>(null);
  const [popPos, setPopPos] = useState<{ top: number; left: number; side: 'above' | 'below' } | null>(null);
  const [challengePick, setChallengePick] = useState<any | null>(null);
  const [challengeRun, setChallengeRun] = useState<{ friend: any; game: any; achievements: any[] } | null>(null);
  const [params, setParams] = useSearchParams();
  const popRef = useRef<HTMLDivElement | null>(null);
  const focusedPopRef = useRef<string | null>(null);
  const bgAttemptsRef = useRef(0);
  const compareOpenedRef = useRef<string | null>(null);
  const reducedMotion = useReducedMotion();
  const saveData = useSaveData();

  const allFriends: any[] = useMemo(() => (Array.isArray(d?.friends) ? d.friends : []), [d]);
  const playingCount = Number(d?.playing ?? allFriends.filter((f) => groupOf(f) === 'playing').length);
  const onlineCount = Number(d?.online ?? allFriends.filter((f) => groupOf(f) === 'online').length);
  const offlineCount = Number(d?.offline ?? Math.max(0, allFriends.length - playingCount - onlineCount));
  const selFriend = sel ? allFriends.find((f) => f.steamid === sel.id) || null : null;

  const groups = useMemo(() => {
    const qn = norm(fq.trim());
    const defs: { key: FriendGroup; title: string; total: number }[] = [
      { key: 'playing', title: t('friends.groupPlaying'), total: playingCount },
      { key: 'online', title: t('friends.groupOnline'), total: onlineCount },
      { key: 'offline', title: t('friends.groupOffline'), total: offlineCount },
    ];
    return defs
      .filter((g) => status === 'all' || g.key === status)
      .map((g) => {
        let list = allFriends.filter((f) => groupOf(f) === g.key);
        if (qn) list = list.filter((f) => norm(f.personaName).includes(qn) || (f.gameName && norm(f.gameName).includes(qn)));
        // Fixed order: groups are always Jugando → En línea → Sin conexión (defs above) and names A–Z
        // inside each group; there is no user-selectable sort.
        list = [...list].sort((a, b) =>
          String(a.personaName || '').localeCompare(String(b.personaName || ''), locale || 'es', { sensitivity: 'base' })
          || String(a.steamid || '').localeCompare(String(b.steamid || '')));
        return { ...g, list };
      })
      .filter((g) => !qn || g.list.length > 0);
  }, [allFriends, fq, status, locale, t, playingCount, onlineCount, offlineCount]);
  const totalShown = groups.reduce((n, g) => n + g.list.length, 0);

  const load = useCallback(async (opts: { force?: boolean; warm?: boolean; silent?: boolean } = {}) => {
    try {
      const qs = opts.force ? '?fresh=1' : opts.warm ? '?warm=1' : '';
      const res = await api('/api/friends' + qs, { fresh: true });
      setD(res);
      setErr(null);
      return res;
    } catch (e: any) {
      if (!opts.silent) setErr(friendlyError(e, t));
      return null;
    }
  }, [t]);

  const closePop = useCallback((restoreFocus = false) => {
    if (restoreFocus && sel) {
      const hit = document.querySelector<HTMLElement>(`.frv-card[data-frv-id="${sel.id}"] .frv-hit`);
      if (hit) hit.focus({ preventScroll: true });
    }
    focusedPopRef.current = null;
    setSel(null);
    setPopPos(null);
  }, [sel]);

  function openPop(f: any, el: HTMLElement) {
    if (sel && sel.id === f.steamid) { closePop(true); return; }
    const card = el.closest<HTMLElement>('.frv-card') || el;
    focusedPopRef.current = null;
    setPopPos(null);
    setSel({ id: f.steamid, anchor: card });
  }

  async function refreshFriendsList() {
    if (refreshing) return;
    setRefreshing(true);
    bgAttemptsRef.current = 0;
    const res = await load({ force: true });
    setRefreshing(false);
    if (res) toast(t('friends.refreshed'), 'ok');
  }

  async function openCompare(friend: any) {
    setCq('');
    setModal({ friend, loading: true, data: null, error: null });
    try {
      const res = await api(`/api/friends/${friend.steamid}/compare`, { method: 'POST' });
      setModal((m) => (m && m.friend.steamid === friend.steamid ? { ...m, loading: false, data: res } : m));
    } catch (e: any) {
      const msg = e?.code === 'private_profile' || e?.status === 422 ? t('friends.comparePrivate') : errorText(e, t, 'friends.compareError');
      setModal((m) => (m && m.friend.steamid === friend.steamid ? { ...m, loading: false, error: msg } : m));
    }
  }

  // Carga inicial (el roster cacheado pinta al instante; luego llega la presencia en vivo).
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fondos de Steam: el servidor calienta un lote pequeño por petición y aquí se revalida mientras
  // falten. Si Steam bloquea temporalmente la lectura de perfiles (bgPaused) se detiene el sondeo.
  useEffect(() => {
    const pending = Number(d?.bgPending || 0);
    const paused = !!d?.bgPaused;
    if (pending <= 0 || paused) { bgAttemptsRef.current = 0; return; }
    if (bgAttemptsRef.current >= 20) return;
    bgAttemptsRef.current += 1;
    const timer = window.setTimeout(() => { void load({ warm: true, silent: true }); }, 700);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d]);

  // Presencia en vivo: una revalidación silenciosa por minuto mientras la pestaña esté visible.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      void load({ silent: true });
    }, 60000);
    return () => window.clearInterval(timer);
  }, [load]);

  // Enlace profundo /amigos?compare=<steamid> desde el perfil de un amigo.
  useEffect(() => {
    const target = params.get('compare');
    if (!target || !allFriends.length || compareOpenedRef.current === target) return;
    const f = allFriends.find((x) => x.steamid === target);
    if (!f) return;
    compareOpenedRef.current = target;
    void openCompare(f);
    const next = new URLSearchParams(params);
    next.delete('compare');
    setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, allFriends]);

  // Popover anclado a la tarjeta (fixed, se coloca bajo la tarjeta o encima si no cabe).
  useLayoutEffect(() => {
    if (!sel || !popRef.current) return;
    if (!sel.anchor.isConnected) { setSel(null); return; }
    const r = sel.anchor.getBoundingClientRect();
    const w = popRef.current.offsetWidth || 306;
    const h = popRef.current.offsetHeight || 300;
    const pad = 10, gap = 8;
    const left = Math.max(pad, Math.min(r.left, window.innerWidth - w - pad));
    let top = r.bottom + gap;
    let side: 'above' | 'below' = 'below';
    if (top + h > window.innerHeight - pad && r.top - gap - h >= pad) { top = r.top - gap - h; side = 'above'; }
    top = Math.max(pad, Math.min(top, window.innerHeight - h - pad));
    setPopPos({ top, left, side });
  }, [sel, selFriend]);

  // Al abrir el popover, el foco va a la acción principal (Ver perfil) sin robar scroll.
  useEffect(() => {
    if (!sel || !popPos) return;
    if (focusedPopRef.current === sel.id) return;
    focusedPopRef.current = sel.id;
    popRef.current?.querySelector<HTMLElement>('.frv-pop-act.primary')?.focus({ preventScroll: true });
  }, [sel, popPos]);

  // Esc, clic fuera, scroll o resize cierran el popover.
  useEffect(() => {
    if (!sel) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); closePop(true); } };
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (popRef.current && popRef.current.contains(target)) return;
      if ((target as HTMLElement).closest && (target as HTMLElement).closest('.frv-card')) return;
      closePop(false);
    };
    const onScroll = () => closePop(false);
    const onResize = () => closePop(false);
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [sel, closePop]);

  // Si un filtro o la búsqueda ocultan a la persona seleccionada, su popover se cierra.
  useEffect(() => {
    if (!sel) return;
    const visible = groups.some((g) => g.list.some((f: any) => f.steamid === sel.id));
    if (!visible) closePop(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groups, sel]);

  if (err && !d) {
    return (
      <div className="panel">
        <Empty title={t('friends.error')} text={err} action={<button type="button" className="btn btn-primary" onClick={refreshFriendsList} disabled={refreshing}>{t('common.retry')}</button>} />
      </div>
    );
  }
  if (!d) {
    return (
      <div className="friends-v2 frv-page frv-skeleton" aria-busy="true">
        <span className="sr-only">{t('friends.loading')}</span>
        <div className="frv-head">
          <div className="frv-head-l">
            <span className="frv-sk frv-sk-kicker" />
            <span className="frv-sk frv-sk-title" />
            <span className="frv-sk frv-sk-sub" />
          </div>
        </div>
        <div className="frv-bar">
          <span className="frv-sk frv-sk-input" />
          <span className="frv-sk frv-sk-sel" />
          <span className="frv-sk frv-sk-sel" />
          <span className="frv-sk frv-sk-btn" />
        </div>
        <div className="frv-sk-group">
          <span className="frv-sk frv-sk-h2" />
          <div className="frv-sk-grid">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="frv-sk-card">
                <span className="frv-sk frv-sk-av" />
                <div className="frv-sk-lines"><span className="frv-sk frv-sk-line" /><span className="frv-sk frv-sk-line short" /></div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  const showPrivate = allFriends.length === 0 && !!d.private;
  const showEmptyRoster = allFriends.length === 0 && !d.private;
  const hasQuery = fq.trim().length > 0;
  const sp = selFriend ? describePresence(selFriend, t) : null;
  const popBg = selFriend?.background || null;

  return (
    <>
      {err && <RetryBanner onRetry={refreshFriendsList} busy={refreshing} />}
      <div className="friends-v2 frv-page">
        <header className="frv-head">
          <div className="frv-head-l">
            <div className="frv-kicker">{t('friends.kicker')}</div>
            <div className="frv-title-row">
              <h1 className="frv-title">{t('friends.title')}</h1>
              <p className="frv-sum">
                <b>{tp('friends.count', Number(d.count || 0), { n: fmtInt(d.count || 0) })}</b>
                <span className="frv-sum-sep" aria-hidden="true">·</span>
                <span className="frv-sum-on">{t('friends.playingNow', { n: fmtInt(playingCount) })}</span>
              </p>
            </div>
          </div>
          <div className="frv-head-r">
            <a className="btn frv-btn" href={STEAM_FRIENDS_URL} target="_blank" rel="noreferrer" onClick={(e) => openExternal(STEAM_FRIENDS_URL, e)}>
              <Users size={15} aria-hidden="true" />
              <span className="frv-lbl-long">{t('friends.manageFriends')}</span>
              <span className="frv-lbl-short">{t('friends.manageFriendsShort')}</span>
            </a>
            <a className="btn frv-btn frv-btn-accent" href={STEAM_ADD_URL} target="_blank" rel="noreferrer" onClick={(e) => openExternal(STEAM_ADD_URL, e)}>
              <Plus size={15} aria-hidden="true" />
              <span>{t('friends.addFriend')}</span>
            </a>
          </div>
        </header>

        <div className="frv-bar" role="search">
          <div className="frv-search">
            <Search size={15} aria-hidden="true" />
            <input
              value={fq}
              onChange={(e) => setFq(e.target.value)}
              placeholder={t('friends.searchFriendPlaceholder')}
              aria-label={t('friends.searchFriendAria')}
              autoComplete="off"
              spellCheck={false}
            />
            {fq && <button type="button" className="frv-clear" onClick={() => setFq('')} aria-label={t('common.clearSearch')}><X size={14} /></button>}
          </div>
          <select className="frv-sel" value={status} onChange={(e) => setStatus(e.target.value as any)} aria-label={t('friends.filterAria')}>
            <option value="all">{t('friends.filterAll')}</option>
            <option value="playing">{t('friends.filterPlaying')}</option>
            <option value="online">{t('friends.filterOnline')}</option>
            <option value="offline">{t('friends.filterOffline')}</option>
          </select>
          <button
            type="button"
            className="frv-icon-btn"
            onClick={refreshFriendsList}
            disabled={refreshing}
            aria-label={t('friends.refresh')}
            title={t('friends.refreshHint')}
          >
            <RefreshCw size={16} className={refreshing ? 'spin' : ''} aria-hidden="true" />
          </button>
        </div>

        <div className="frv-groups" aria-live="polite">
          {showPrivate ? (
            <div className="frv-blank">
              <span className="frv-blank-ic"><Shield size={18} aria-hidden="true" /></span>
              <h2>{t('friends.privateTitle')}</h2>
              <p>{t('friends.privateText')}</p>
              <a className="btn frv-btn-accent frv-blank-btn" href={STEAM_FRIENDS_URL} target="_blank" rel="noreferrer" onClick={(e) => openExternal(STEAM_FRIENDS_URL, e)}>
                <span>{t('friends.openSteam')}</span>
              </a>
            </div>
          ) : showEmptyRoster ? (
            <div className="frv-blank">
              <span className="frv-blank-ic"><Users size={18} aria-hidden="true" /></span>
              <h2>{t('friends.emptyRosterTitle')}</h2>
              <p>{t('friends.emptyRosterText')}</p>
              <button type="button" className="btn frv-btn-accent frv-blank-btn" onClick={refreshFriendsList} disabled={refreshing}>{t('friends.refresh')}</button>
            </div>
          ) : totalShown === 0 ? (
            <div className="frv-blank">
              <span className="frv-blank-ic"><Search size={18} aria-hidden="true" /></span>
              <h2>{t('friends.emptyTitle')}</h2>
              <p>{hasQuery ? t('friends.emptyText', { q: fq.trim() }) : t('friends.statusEmpty')}</p>
              <button
                type="button"
                className="btn frv-btn-accent frv-blank-btn"
                onClick={() => { if (hasQuery) setFq(''); else setStatus('all'); }}
              >
                {hasQuery ? t('common.clearSearch') : t('friends.filterAll')}
              </button>
            </div>
          ) : groups.map((g) => (
            g.list.length === 0 ? null : (
              <section className="frv-group" key={g.key} aria-labelledby={`frv-g-${g.key}`}>
                <div className="frv-ghead">
                  <h2 id={`frv-g-${g.key}`}>{g.title}</h2>
                  <span className="frv-gcount">{hasQuery ? t('friends.countOf', { shown: g.list.length, total: g.total }) : fmtInt(g.total)}</span>
                  <span className="frv-gsep" aria-hidden="true" />
                </div>
                <div className="frv-grid">
                  {g.list.map((f: any) => (
                    <FriendCard key={f.steamid} f={f} selected={sel?.id === f.steamid} reducedMotion={reducedMotion} saveData={saveData} onOpen={openPop} />
                  ))}
                </div>
              </section>
            )
          ))}
        </div>
      </div>

      {sel && selFriend && sp && (
        <div
          ref={popRef}
          className="frv-pop"
          role="dialog"
          aria-label={selFriend.personaName}
          style={{ left: popPos?.left ?? 0, top: popPos?.top ?? 0, visibility: popPos ? 'visible' : 'hidden' }}
        >
          <div className="frv-pop-hero">
            <div className={`frv-bg${popBg?.url && !saveData ? '' : ' is-fallback'}`} aria-hidden="true">
              {popBg?.url && !saveData
                ? <img className="frv-bg-img" src={friendBgSrc(popBg.url, 640)} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
                : selFriend.avatarUrl
                  ? <img className="frv-bg-fallback" src={steamAvatarUrl(selFriend.avatarUrl, 64) || ''} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
                  : <span className="frv-bg-initial">{initials(selFriend.personaName)}</span>}
            </div>
            <button type="button" className="frv-pop-x" onClick={() => closePop(true)} aria-label={t('common.close')}><X size={14} /></button>
          </div>
          <div className="frv-pop-body">
            <div className="frv-pop-id">
              {selFriend.avatarUrl
                ? <img className="frv-pop-av" src={steamAvatarUrl(selFriend.avatarUrl, 64) || ''} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
                : <span className="frv-pop-av frv-pop-av-ph" aria-hidden="true">{initials(selFriend.personaName)}</span>}
              <div className="frv-pop-idtxt">
                <b>{selFriend.personaName}</b>
                <div className={`frv-act is-${sp.group}${sp.group === 'online' ? ` tone-${sp.dot}` : ''}`}>
                  {sp.group !== 'offline' && <span className={`frv-dot is-${sp.dot}`} aria-hidden="true" />}
                  <span className="frv-act-label">{sp.detail}</span>
                </div>
              </div>
            </div>
            {selFriend.friendSince ? (
              <p className="frv-pop-since">{t('friends.friendSince', { date: fmtDate(selFriend.friendSince, { month: 'long', year: 'numeric' }) })}</p>
            ) : null}
            <div className="frv-pop-actions">
              <Link to={`/amigos/${selFriend.steamid}`} className="frv-pop-act primary" onClick={() => closePop(false)}>
                <UserRound size={16} aria-hidden="true" />
                <span>{t('friends.actionProfile')}</span>
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
              <button type="button" className="frv-pop-act" onClick={() => { const f = selFriend; closePop(false); void openCompare(f); }}>
                <Scale size={16} aria-hidden="true" />
                <span>{t('friends.compareBtn')}</span>
              </button>
              <button type="button" className="frv-pop-act" onClick={() => { const f = selFriend; closePop(false); setChallengePick(f); }}>
                <Swords size={16} aria-hidden="true" />
                <span>{t('friends.actionChallenge')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {modal && <CompareModal state={modal} q={cq} setQ={setCq} onClose={() => setModal(null)} />}
      {challengePick && !challengeRun && (
        <ChallengePickModal
          friend={challengePick}
          onClose={() => setChallengePick(null)}
          onPicked={(game, achievements) => {
            const friend = challengePick;
            setChallengePick(null);
            setChallengeRun({ friend, game, achievements });
          }}
        />
      )}
      {challengeRun && (
        <ChallengeModal
          game={challengeRun.game}
          achievements={challengeRun.achievements}
          defaultFriend={challengeRun.friend}
          onClose={() => setChallengeRun(null)}
        />
      )}
    </>
  );
}

function TrophyCell({ t: trophy }: { t: any }) {
  const { t } = useI18n();
  const perfect = trophy.total > 0 && trophy.earned === trophy.total;
  return (
    <span className={`trophy-cell ${perfect ? 'perfect' : ''}`} title={t('friends.trophyTitle', { earned: trophy.earned, total: trophy.total, pct: trophy.pct })}>
      <Trophy size={11} />
      <b>{trophy.earned}/{trophy.total}</b>
      <small>{trophy.pct}%</small>
    </span>
  );
}

function CompareModal({ state, q, setQ, onClose }: { state: CompareState; q: string; setQ: (v: string) => void; onClose: () => void }) {
  const { t } = useI18n();
  const D = state.data;
  const friendName = state.friend.personaName;
  const [shareGame, setShareGame] = useState<any>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [cmpLimit, setCmpLimit] = useState(40);
  useEffect(() => { setCmpLimit(40); }, [D, q]);
  const list = useMemo(() => {
    const games: any[] = D?.games || [];
    const qn = norm(q);
    return qn ? games.filter((g) => norm(g.name).includes(qn)) : games;
  }, [D, q]);

  return (
    <>
    <Modal className="compare-modal" label={t('friends.compareAria', { name: friendName })} onClose={onClose}>
        <div className="cmp-top">
          <div>
            <div className="kicker">{t('friends.compareKicker')}</div>
            <h2 className="cmp-title">{t('friends.compareTitle', { name: friendName })}</h2>
          </div>
          <button type="button" className="icon-btn modal-close" onClick={onClose} aria-label={t('common.close')}><X size={17} /></button>
        </div>

        {state.loading && (
          <div className="cmp-loading">
            <Loader2 size={18} className="spin" />
            <div><b>{t('friends.compareLoadingTitle')}</b><span>{t('friends.compareLoadingText')}</span></div>
          </div>
        )}
        {state.error && <div className="alert err" role="alert" style={{ margin: '0 22px 16px' }}>{state.error}</div>}

        {D && (
          <>
            <div className="cmp-summary">
              <div><span className="k">{t('friends.commonGames')}</span><b>{D.commonCount}</b><small>{t('friends.gamesUnit')}</small></div>
              <div><span className="k">{t('friends.commonHours')}</span><b>{fmtPlaytime(D.commonHours)}</b></div>
              <div><span className="k">{t('friends.youOnly')}</span><b>{D.youOnly}</b><small>{t('friends.gamesUnit')}</small></div>
              <div><span className="k">{t('friends.onlyFriend', { name: String(D.friendName).toUpperCase() })}</span><b>{D.friendOnly}</b><small>{t('friends.gamesUnit')}</small></div>
            </div>

            <div className="cmp-toolbar">
              <div className="cmp-search">
                <Search size={14} />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('friends.searchCommon')} aria-label={t('friends.searchCommonAria')} data-autofocus />
                {q && <button type="button" className="icon-clear" onClick={() => setQ('')} aria-label={t('common.clearSearch')}><X size={13} /></button>}
              </div>
              <span className="cmp-count">{list.length} / {D.commonCount}</span>
            </div>

            <div className="cmp-table">
              <div className="cmp-row cmp-header">
                <span className="cmp-game">{t('friends.colGame')}</span>
                <span className="cmp-num">{t('friends.colHoursYou')}</span>
                <span className="cmp-num">{t('friends.colHoursFriend', { name: D.friendName })}</span>
                <span className="cmp-tro">{t('friends.colTrophiesYou')}</span>
                <span className="cmp-tro">{t('friends.colTrophiesFriend', { name: D.friendName })}</span>
                <span />
              </div>
              <div className="cmp-body">
                {list.length === 0 ? (
                  <div className="cmp-empty">{D.games?.length ? t('friends.noMatchCommon', { q }) : t('friends.noCommon')}</div>
                ) : (
                  list.slice(0, cmpLimit).map((g: any) => (
                    <div key={g.appid} className="cmp-row cmp-item">
                      <Link to={`/juegos/${g.appid}`} className="cmp-game" onClick={onClose} title={t('friends.viewGame', { name: g.name })}>
                        <Cover appid={g.appid} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="c-xxs" />
                        <span className="cmp-name">{g.name}</span>
                      </Link>
                      <span className="cmp-num" data-label={t('friends.hoursYouLabel')}><b>{fmtPlaytime(g.yourHours)}</b></span>
                      <span className="cmp-num" data-label={t('friends.hoursFriendLabel', { name: D.friendName })}><b>{fmtPlaytime(g.friendHours)}</b></span>
                      <span className="cmp-tro" data-label={t('friends.trophiesYouLabel')}>{g.your ? <TrophyCell t={g.your} /> : <span className="cmp-dash">—</span>}</span>
                      <span className="cmp-tro" data-label={t('friends.trophiesFriendLabel', { name: D.friendName })}>{g.friend ? <TrophyCell t={g.friend} /> : <span className="cmp-dash" title={t('friends.noTrophyData')}>—</span>}</span>
                      <button
                        type="button"
                        className="cmp-share-btn"
                        title={t('friends.shareCard')}
                        aria-label={t('friends.shareCardAria', { name: g.name })}
                        onClick={() => { setShareGame(g); setShareOpen(true); }}
                      >
                        <Share2 size={13} />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
            {list.length > cmpLimit && (
              <div className="load-more-row">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCmpLimit((n) => n + 40)}>
                  {t('common.loadMore')} ({list.length - cmpLimit})
                </button>
              </div>
            )}
            <p className="fineprint cmp-fine">
              {t('friends.finePrint')}{state.data.demo ? t('friends.demoSuffix') : t('friends.cacheSuffix')}
            </p>
          </>
        )}
    </Modal>
    {shareOpen && shareGame && (
      <ShareCardModal
        game={shareGame}
        friendName={friendName}
        friendAvatar={state.friend.avatarUrl}
        onClose={() => setShareOpen(false)}
      />
    )}
    </>
  );
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) { resolve(null); return; }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function ShareCardModal({ game, friendName, friendAvatar, onClose }: { game: any; friendName: string; friendAvatar?: string | null; onClose: () => void }) {
  const { t } = useI18n();
  const { me } = useApp();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const yourName = me?.user?.personaName || t('friends.youLabel');
  const yourAvatar = me?.user?.avatarUrl || null;

  useEffect(() => {
    let cancelled = false;
    async function draw() {
      const canvas = canvasRef.current;
      if (!canvas) return;
      // Logical 1200x760 layout rendered at 2x (2400x1520) so the logo, text and artwork stay crisp.
      const W = 1200, H = 760, SCALE = 2;
      canvas.width = W * SCALE; canvas.height = H * SCALE;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      const coverUrl = game.coverImage || steamCoverUrl(game.appid) || '';
      // Background uses the game's wide artwork (hero/header), never the cover.
      const loadFirst = async (urls: string[]) => {
        for (const u of urls) { const img = await loadImage(u); if (img) return img; }
        return null;
      };
      const heroCandidates = [game.heroImage, steamHeroUrl(game.appid), game.headerImage].filter(Boolean) as string[];
      const [cover, logo, av1, av2, hero] = await Promise.all([
        loadImage(coverUrl),
        loadImage('/logo-mark.png'),
        loadImage(yourAvatar || ''),
        loadImage(friendAvatar || ''),
        loadFirst(heroCandidates),
      ]);
      if (cancelled) return;
      ctx.textBaseline = 'middle';

      // Dark base + wide game artwork at low opacity for the background.
      ctx.fillStyle = '#0C0709'; ctx.fillRect(0, 0, W, H);
      if (hero) {
        ctx.save();
        ctx.globalAlpha = 0.52;
        const s = Math.max(W / hero.width, H / hero.height);
        const dw = hero.width * s, dh = hero.height * s;
        ctx.drawImage(hero, (W - dw) / 2, (H - dh) / 2 - 10, dw, dh);
        ctx.restore();
      }
      // Readability wash over the artwork.
      const wash = ctx.createLinearGradient(0, 0, W, 0);
      wash.addColorStop(0, 'rgba(9,4,6,.72)');
      wash.addColorStop(0.28, 'rgba(9,4,6,.46)');
      wash.addColorStop(0.55, 'rgba(9,4,6,.20)');
      wash.addColorStop(1, 'rgba(9,4,6,.34)');
      ctx.fillStyle = wash; ctx.fillRect(0, 0, W, H);
      const vshade = ctx.createLinearGradient(0, 0, 0, H);
      vshade.addColorStop(0, 'rgba(9,4,6,.34)');
      vshade.addColorStop(0.35, 'rgba(9,4,6,0)');
      vshade.addColorStop(0.72, 'rgba(9,4,6,.10)');
      vshade.addColorStop(1, 'rgba(9,4,6,.58)');
      ctx.fillStyle = vshade; ctx.fillRect(0, 0, W, H);

      // Square double frame (gold outer + subtle inner).
      ctx.strokeStyle = 'rgba(217,179,108,.78)'; ctx.lineWidth = 2.5;
      ctx.strokeRect(24, 24, W - 48, H - 48);
      ctx.strokeStyle = 'rgba(243,234,226,.10)'; ctx.lineWidth = 1.5;
      ctx.strokeRect(36, 36, W - 72, H - 72);

      // Header: brand only at the top-left. The logo is drawn crisp without shadow.
      if (logo) {
        ctx.save();
        ctx.drawImage(logo, 62, 52, 52, 52);
        ctx.restore();
      }
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,.50)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 2;
      ctx.fillStyle = '#F3EAE2'; ctx.font = '700 30px "Bricolage Grotesque Variable", "Segoe UI", sans-serif';
      ctx.fillText('Güire', 126, 79);
      ctx.restore();

      // Cover, unchanged.
      const cx = 62, cy = 164, cw = 272, ch = 408;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,.65)'; ctx.shadowBlur = 36; ctx.shadowOffsetY = 16;
      ctx.beginPath(); ctx.roundRect(cx, cy, cw, ch, 16);
      ctx.fillStyle = '#201014'; ctx.fill(); ctx.restore();
      ctx.save();
      ctx.beginPath(); ctx.roundRect(cx, cy, cw, ch, 16); ctx.clip();
      if (cover) {
        const scale = Math.max(cw / cover.width, ch / cover.height);
        const dw = cover.width * scale, dh = cover.height * scale;
        ctx.drawImage(cover, cx + (cw - dw) / 2, cy + (ch - dh) / 2, dw, dh);
      } else {
        const g = ctx.createLinearGradient(cx, cy, cx + cw, cy + ch);
        g.addColorStop(0, '#6E1428'); g.addColorStop(1, '#1A0D12');
        ctx.fillStyle = g; ctx.fillRect(cx, cy, cw, ch);
        ctx.fillStyle = 'rgba(243,234,226,.5)'; ctx.font = '700 44px "Segoe UI", sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(String(game.name || '?').slice(0, 2).toUpperCase(), cx + cw / 2, cy + ch / 2); ctx.textAlign = 'left';
      }
      const fade = ctx.createLinearGradient(0, cy + ch - 150, 0, cy + ch);
      fade.addColorStop(0, 'rgba(9,4,5,0)'); fade.addColorStop(1, 'rgba(9,4,5,.78)');
      ctx.fillStyle = fade; ctx.fillRect(cx, cy + ch - 150, cw, 150);
      ctx.restore();
      ctx.strokeStyle = 'rgba(243,234,226,.18)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.roundRect(cx, cy, cw, ch, 16); ctx.stroke();

      // Game title (max two lines); no Steam/date line.
      let titleSize = 42;
      ctx.font = `700 ${titleSize}px "Bricolage Grotesque Variable", "Segoe UI", sans-serif`;
      const titleMax = 744;
      const title = String(game.name || '');
      if (ctx.measureText(title).width > titleMax) titleSize = 34;
      ctx.font = `700 ${titleSize}px "Bricolage Grotesque Variable", "Segoe UI", sans-serif`;
      const cutTitle = (s: string) => {
        let cut = s.length;
        while (cut > 4 && ctx.measureText(s.slice(0, cut)).width > titleMax) cut--;
        return cut;
      };
      let titleLines: string[] = [];
      if (ctx.measureText(title).width <= titleMax) titleLines = [title];
      else {
        const firstCut = cutTitle(title);
        titleLines.push(title.slice(0, firstCut).trim());
        let rest = title.slice(firstCut).trim();
        if (ctx.measureText(rest).width > titleMax) {
          let cut = rest.length; while (cut > 1 && ctx.measureText(rest.slice(0, cut) + '…').width > titleMax) cut--;
          rest = rest.slice(0, cut).trim() + '…';
        }
        titleLines.push(rest);
      }
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,.50)'; ctx.shadowBlur = 12; ctx.shadowOffsetY = 2;
      ctx.fillStyle = '#FBF4EE';
      titleLines.forEach((ln, i) => ctx.fillText(ln, 374, 194 + i * 44));
      ctx.restore();

      // Player panels: completely square corners.
      const cardH = 312, cardW = 360;
      const cardY = titleLines.length > 1 ? 300 : 260;
      const panels = [
        { name: yourName, avatar: av1, hours: game.yourHours, tro: game.your, x: 374, accent: '#E8C17A', soft: 'rgba(232,193,122,.12)', label: '1' },
        { name: friendName, avatar: av2, hours: game.friendHours, tro: game.friend, x: 782, accent: '#E0526C', soft: 'rgba(224,82,108,.12)', label: '2' },
      ];
      for (const p of panels) {
        const pg = ctx.createLinearGradient(p.x, cardY, p.x + cardW, cardY + cardH);
        pg.addColorStop(0, 'rgba(16,9,12,.72)'); pg.addColorStop(1, 'rgba(16,9,12,.42)');
        ctx.fillStyle = pg;
        ctx.fillRect(p.x, cardY, cardW, cardH);
        ctx.strokeStyle = 'rgba(243,234,226,.18)'; ctx.lineWidth = 1.5;
        ctx.strokeRect(p.x, cardY, cardW, cardH);
        // Accent top bar.
        ctx.fillStyle = p.accent;
        ctx.fillRect(p.x + 22, cardY + 18, 46, 4);

        // Avatar
        const avX = p.x + 22, avY = cardY + 42, avS = 48;
        ctx.save();
        ctx.beginPath(); ctx.arc(avX + avS / 2, avY + avS / 2, avS / 2, 0, Math.PI * 2); ctx.clip();
        ctx.fillStyle = p.soft; ctx.fillRect(avX, avY, avS, avS);
        if (p.avatar) ctx.drawImage(p.avatar, avX, avY, avS, avS);
        else {
          ctx.fillStyle = p.accent; ctx.font = '700 19px "Segoe UI", sans-serif'; ctx.textAlign = 'center';
          ctx.fillText(String(p.name || '?').slice(0, 1).toUpperCase(), avX + avS / 2, avY + avS / 2 + 1);
          ctx.textAlign = 'left';
        }
        ctx.restore();
        ctx.strokeStyle = 'rgba(243,234,226,.22)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(avX + avS / 2, avY + avS / 2, avS / 2, 0, Math.PI * 2); ctx.stroke();

        ctx.fillStyle = p.accent; ctx.font = '600 11px "Plus Jakarta Sans Variable", "Plus Jakarta Sans", sans-serif';
        ctx.fillText(`${t('friends.shareCardPlayer').toUpperCase()} ${p.label}`, p.x + 84, cardY + 54);
        ctx.fillStyle = '#F3EAE2'; ctx.font = '700 25px "Instrument Sans Variable", "Segoe UI", sans-serif';
        let nm = String(p.name); if (ctx.measureText(nm).width > 250) nm = nm.slice(0, 18) + '…';
        ctx.fillText(nm, p.x + 84, cardY + 80);

        // Hours
        ctx.fillStyle = 'rgba(243,234,226,.55)'; ctx.font = '600 11px "Plus Jakarta Sans Variable", "Plus Jakarta Sans", sans-serif';
        ctx.fillText(t('friends.shareCardHours').toUpperCase(), p.x + 22, cardY + 128);
        ctx.fillStyle = '#FFFFFF'; ctx.font = '700 39px "Bricolage Grotesque Variable", "Segoe UI", sans-serif';
        ctx.fillText(fmtPlaytime(p.hours), p.x + 22, cardY + 168);

        // Divider
        ctx.fillStyle = 'rgba(243,234,226,.12)'; ctx.fillRect(p.x + 22, cardY + 205, cardW - 44, 1);

        // Trophies
        ctx.fillStyle = 'rgba(243,234,226,.55)'; ctx.font = '600 11px "Plus Jakarta Sans Variable", "Plus Jakarta Sans", sans-serif';
        ctx.fillText(t('friends.shareCardTrophies').toUpperCase(), p.x + 22, cardY + 226);
        if (p.tro) {
          ctx.fillStyle = '#FFFFFF'; ctx.font = '700 33px "Bricolage Grotesque Variable", "Segoe UI", sans-serif';
          ctx.fillText(`${p.tro.earned}/${p.tro.total}`, p.x + 22, cardY + 262);
          ctx.fillStyle = p.accent; ctx.font = '700 19px "Plus Jakarta Sans Variable", "Plus Jakarta Sans", sans-serif'; ctx.textAlign = 'right';
          ctx.fillText(pctLabel(p.tro.pct), p.x + cardW - 22, cardY + 262); ctx.textAlign = 'left';
          const bx = p.x + 22, by = cardY + 286, bw = cardW - 44;
          ctx.fillStyle = 'rgba(243,234,226,.14)';
          ctx.fillRect(bx, by, bw, 6);
          ctx.fillStyle = p.accent;
          ctx.fillRect(bx, by, Math.max(4, Math.min(bw, bw * Number(p.tro.pct || 0) / 100)), 6);
        } else {
          ctx.fillStyle = 'rgba(243,234,226,.35)'; ctx.font = '600 18px "Instrument Sans Variable", "Segoe UI", sans-serif';
          ctx.fillText(t('friends.noTrophyData'), p.x + 22, cardY + 262);
        }
      }

      // Square VS badge between panels.
      const vx = 758, vy = cardY + 156;
      ctx.fillStyle = 'rgba(14,7,9,.94)'; ctx.fillRect(vx - 22, vy - 22, 44, 44);
      ctx.strokeStyle = 'rgba(217,179,108,.75)'; ctx.lineWidth = 2; ctx.strokeRect(vx - 22, vy - 22, 44, 44);
      ctx.fillStyle = '#F0D49A'; ctx.font = '700 14px "Plus Jakarta Sans Variable", "Plus Jakarta Sans", sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('VS', vx, vy + 1); ctx.textAlign = 'left';

      // Brand stays only at the top — no footer (logo, GitHub link or extra text).
      setReady(true);
    }
    draw();
    return () => { cancelled = true; };
  }, [game, friendName, friendAvatar, yourName, yourAvatar, t]);

  function download() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `guire-comparison-${game.appid}.png`;
      document.body.appendChild(a); a.click(); a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    }, 'image/png');
  }

  return (
    <Modal className="share-card-modal" overlayClassName="share-overlay" labelledBy="share-card-title" onClose={onClose}>
        <button type="button" className="icon-btn modal-close" onClick={onClose} aria-label={t('common.close')}><X size={17} /></button>
        <div className="kicker gold">{t('friends.shareCard')}</div>
        <h2 id="share-card-title" className="modal-title">{game.name}</h2>
        <div className="share-canvas-wrap">
          <canvas ref={canvasRef} className="share-canvas" aria-label={t('friends.shareCardAria', { name: game.name })} />
        </div>
        <div className="panel-actions">
          <button type="button" className="btn btn-accent" onClick={download} disabled={!ready}><Download size={14} /> {t('friends.shareDownload')}</button>
          <button type="button" className="btn btn-ghost" onClick={onClose}>{t('common.close')}</button>
        </div>
    </Modal>
  );
}
