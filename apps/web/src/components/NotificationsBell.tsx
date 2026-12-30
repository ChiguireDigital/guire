import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, Loader2, Swords, ThumbsUp } from 'lucide-react';
import { api } from '../api';
import { errorText } from '../errors';
import { useApp } from '../store';
import { useI18n } from '../i18n';
import { fmtInt, timeAgo } from '../format';
import { Avatar, Empty } from './Bits';
import { Sheet, useIsMobile } from './MobileUI';
import { isWebApp } from '../version';

const PAGE_SIZE = 30;

export default function NotificationsBell() {
  const { t, tp } = useI18n();
  const { toast } = useApp();
  const navigate = useNavigate();
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<any[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [marking, setMarking] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [errAppend, setErrAppend] = useState(false);
  const isMobile = useIsMobile();
  const wrapRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const seqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const openRef = useRef(false);
  openRef.current = open;

  // Poll the lightweight unread summary; full list is loaded only when the box is opened.
  // Web uses the single aggregated WebLive poller (guire:notifications-data); desktop keeps its timer.
  useEffect(() => {
    let alive = true;
    let inFlight = false;
    async function poll() {
      if (inFlight) return;
      inFlight = true;
      try {
        const r = await fetch('/api/notifications/summary', { cache: 'no-store' });
        if (!r.ok) return;
        const d = await r.json();
        if (alive && d && typeof d.unread === 'number') setUnread(Math.max(0, Math.trunc(d.unread)));
      } catch { /* offline or signed out */ }
      finally { inFlight = false; }
    }
    const onLive = (e: Event) => {
      const d = (e as CustomEvent).detail;
      if (alive && d && typeof d.unread === 'number') setUnread(Math.max(0, Math.trunc(d.unread)));
    };
    if (!isWebApp()) void poll();
    const id = isWebApp() ? 0 : window.setInterval(() => { if (document.visibilityState === 'visible') void poll(); }, 30000);
    const onFocus = () => { if (!isWebApp() && document.visibilityState === 'visible') void poll(); };
    const onVisible = () => { if (!isWebApp() && document.visibilityState === 'visible') void poll(); };
    const onRefresh = () => { if (!isWebApp()) void poll(); };
    window.addEventListener('guire:notifications-data', onLive);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('guire:notifications-refresh', onRefresh);
    return () => {
      alive = false;
      if (id) window.clearInterval(id);
      window.removeEventListener('guire:notifications-data', onLive);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('guire:notifications-refresh', onRefresh);
      try { abortRef.current?.abort(); } catch { /* noop */ }
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    // On phones the list is a bottom sheet (portal): outside clicks are not meaningful there.
    function onDown(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpen(false);
        btnRef.current?.focus();
      }
    }
    if (!isMobile) document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, isMobile]);

  async function loadPage(before: string | null, append: boolean) {
    const seq = ++seqRef.current;
    try { abortRef.current?.abort(); } catch { /* noop */ }
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    if (append) setLoadingMore(true); else { setLoading(true); setItems([]); setHasMore(false); }
    setErr(null);
    setErrAppend(false);
    try {
      const qs = new URLSearchParams({ limit: String(PAGE_SIZE) });
      if (before) qs.set('before', before);
      const res = await api<any>(`/api/notifications?${qs.toString()}`, { fresh: true, signal: ctrl.signal });
      if (seq !== seqRef.current || ctrl.signal.aborted) return;
      const page = Array.isArray(res?.items) ? res.items : [];
      setItems((prev) => append
        ? [...prev, ...page.filter((x: any) => !prev.some((p: any) => p.id === x.id))]
        : page);
      setHasMore(res?.hasMore === true);
      setNextBefore(res?.nextBefore ? String(res.nextBefore) : null);
      if (typeof res?.unread === 'number') setUnread(Math.max(0, Math.trunc(res.unread)));
    } catch (e: any) {
      if (seq !== seqRef.current || e?.aborted || ctrl.signal.aborted) return;
      setErr(errorText(e, t, 'notifications.loadError'));
      setErrAppend(append);
    } finally {
      if (seq === seqRef.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }

  function toggleOpen() {
    if (open) { setOpen(false); return; }
    setOpen(true);
    setItems([]);
    setErr(null);
    setLoadingMore(false);
    void loadPage(null, false);
  }

  async function markAllRead() {
    if (marking || unread <= 0) return;
    setMarking(true);
    try {
      const res = await api<any>('/api/notifications/seen', { method: 'POST', body: { all: true } });
      setItems((prev) => prev.map((n) => ({ ...n, read: true })));
      setUnread(typeof res?.unread === 'number' ? Math.max(0, Math.trunc(res.unread)) : 0);
      window.dispatchEvent(new CustomEvent('guire:challenges-refresh'));
    } catch (e: any) {
      toast(errorText(e, t, 'notifications.markError'), 'err');
    } finally {
      setMarking(false);
    }
  }

  function openItem(n: any) {
    const wasUnread = !n.read;
    if (wasUnread) {
      setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, read: true } : x)));
      setUnread((u) => Math.max(0, u - 1));
      void api<any>('/api/notifications/seen', { method: 'POST', body: { ids: [n.id] } })
        .then((res) => { if (typeof res?.unread === 'number') setUnread(Math.max(0, Math.trunc(res.unread))); })
        .catch(() => { /* summary poll will reconcile */ });
      if (String(n.type || '').startsWith('challenge_')) {
        window.dispatchEvent(new CustomEvent('guire:challenges-refresh'));
      }
    }
    setOpen(false);
    navigate(n.href || (String(n.type || '').startsWith('challenge_') ? '/retos' : '/resenas'));
  }

  function textFor(n: any) {
    const actor = n.actorName || 'Steam user';
    const game = n.gameName || '';
    const target = n.targetName || '';
    switch (n.type) {
      case 'challenge_new': return t('notifications.challengeNew', { actor, game, target });
      case 'challenge_reply': return t('notifications.challengeReply', { actor, game, target });
      case 'challenge_completed': return t('notifications.challengeCompleted', { actor, game, target });
      case 'challenge_declined': return t('notifications.challengeDeclined', { actor, game, target });
      case 'review_like': return t('notifications.reviewLike', { actor, game });
      default: return '';
    }
  }

  const bellLabel = unread > 0
    ? tp('notifications.bellUnreadAria', unread, { n: fmtInt(unread) })
    : t('notifications.bellAria');

  const markAllBtn = (
    <button
      type="button"
      className="notif-readall"
      disabled={marking || unread <= 0}
      onClick={() => { void markAllRead(); }}
    >
      {marking ? <Loader2 size={12} className="spin" aria-hidden="true" /> : <CheckCheck size={13} aria-hidden="true" />}
      <span>{t('notifications.markAllRead')}</span>
    </button>
  );

  const notifBody = (
    loading ? (
          <div className="notif-state"><Loader2 size={15} className="spin" aria-hidden="true" /><span>{t('common.loading')}</span></div>
        ) : err && items.length === 0 ? (
          <div className="notif-state-err">
            <div className="alert err" role="alert">
              <span>{err}</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => { void loadPage(null, false); }}>{t('common.retry')}</button>
            </div>
          </div>
        ) : items.length === 0 ? (
          <div className="notif-empty">
            <Empty icon={<Bell size={18} />} title={t('notifications.emptyTitle')} text={t('notifications.emptyText')} />
          </div>
        ) : (
          <>
            <ul className="notif-list">
              {items.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    className={`notif-item ${n.read ? '' : 'is-unread'}`}
                    onClick={() => openItem(n)}
                  >
                    <span className="notif-avatar">
                      <Avatar name={n.actorName || '?'} url={n.actorAvatar} size={32} />
                      <span className={`notif-kind ${String(n.type || '').startsWith('challenge_') ? 'is-challenge' : 'is-like'}`} aria-hidden="true">
                        {String(n.type || '').startsWith('challenge_') ? <Swords size={10} /> : <ThumbsUp size={10} />}
                      </span>
                    </span>
                    <span className="notif-body">
                      <span className="notif-text">{textFor(n)}</span>
                      {n.message && n.type !== 'review_like' && <span className="notif-msg">{n.message}</span>}
                      <span className="notif-time">{timeAgo(n.createdAt, t)}</span>
                    </span>
                    {!n.read && <span className="notif-dot" aria-label={t('notifications.unreadAria')} />}
                  </button>
                </li>
              ))}
            </ul>
            {err && (
              <div className="notif-more-err">
                <div className="alert err" role="alert">
                  <span>{err}</span>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => { void loadPage(nextBefore, errAppend); }}>{t('common.retry')}</button>
                </div>
              </div>
            )}
            {hasMore && (
              <div className="notif-more">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm notif-more-btn"
                  disabled={loadingMore}
                  onClick={() => { void loadPage(nextBefore, true); }}
                >
                  {loadingMore && <Loader2 size={12} className="spin" aria-hidden="true" />}
                  <span>{loadingMore ? t('common.loading') : t('notifications.loadMore')}</span>
                </button>
              </div>
            )}
          </>
        )
  );

  return (
    <div className="notif-wrap" ref={wrapRef}>
      <button
        ref={btnRef}
        type="button"
        className={`icon-btn tb-notif ${unread > 0 ? 'has-unread' : ''}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={bellLabel}
        title={bellLabel}
        onClick={toggleOpen}
      >
        <Bell size={16} />
        {unread > 0 && <span className="tb-notif-badge">{unread > 99 ? '99+' : fmtInt(unread)}</span>}
      </button>
      {open && !isMobile && (
        <div className="notif-panel" role="dialog" aria-label={t('notifications.title')}>
          <div className="notif-head">
            <h2 className="notif-title">{t('notifications.title')}</h2>
            {markAllBtn}
          </div>
          {notifBody}
        </div>
      )}
      {open && isMobile && (
        <Sheet
          open
          onClose={() => { setOpen(false); btnRef.current?.focus(); }}
          title={t('notifications.title')}
          titleId="notif-sheet-title"
          showClose={false}
          className="notif-sheet"
          action={markAllBtn}
        >
          {notifBody}
        </Sheet>
      )}
    </div>
  );
}
