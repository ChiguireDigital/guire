import { Suspense, useEffect, useRef, useState } from 'react';
import '../styles-040.css';
import '../styles-050.css';
import '../styles-060.css';
import '../styles-070.css';
import '../styles-070-pages.css';
import '../styles-090.css';
import '../styles-095.css';
import '../styles-100.css';
import '../styles-social.css';
import '../styles-next.css';
import '../styles-mobile.css';
import { NavLink, Outlet, useLocation, useNavigate, Link } from 'react-router-dom';
import {
  Home, Trophy, Users, Library, Settings as SettingsIcon, Swords, Target, Star, ListChecks, Gamepad2, Compass,
  Search, Heart, Menu, X, ArrowUpRight, RefreshCw, Check, Download, ExternalLink, AlertCircle, UserPlus,
} from 'lucide-react';
import { useApp } from '../store';
import { useI18n } from '../i18n';
import { Avatar, Loader, Logo } from './Bits';
import ErrorBoundary from './ErrorBoundary';
import WindowControls from './WindowControls';
import InviteModal from './InviteModal';
import NotificationsBell from './NotificationsBell';
import IgdbAttribution from './IgdbAttribution';
import WebLive from './WebLive';
import OfflineBanner from './OfflineBanner';
import { LegalLink, SupportEmailLink } from './LegalLink';
import { SUPPORT_EMAIL } from '../legal';
import { useIsMobile } from './MobileUI';
import { MobileTabBar, MobileMoreSheet, MobileSearchOverlay } from './MobileNav';
import { isTauriApp, useUpdate, updateButtonLabel, updateStatusText } from '../update';
import { api } from '../api';
import { APP_VERSION, RELEASES_URL, displayVersion, isWebApp } from '../version';
import { openExternal } from '../external';
import { hasOpenModal } from './Modal';

const NAV_MAIN = [
  { to: '/', key: 'nav.home', icon: Home, end: true },
  { to: '/logros', key: 'nav.achievements', icon: Trophy },
  { to: '/amigos', key: 'nav.friends', icon: Users },
  { to: '/resenas', key: 'nav.reviews', icon: Star },
  { to: '/retos', key: 'nav.challenges', icon: Swords },
  { to: '/metas', key: 'nav.goals', icon: Target },
  { to: '/listas', key: 'nav.lists', icon: ListChecks },
  { to: '/playground', key: 'nav.playground', icon: Gamepad2 },
  { to: '/lanzamientos', key: 'nav.releases', icon: Compass },
];
const NAV_COLLECTION = [
  { to: '/juegos', key: 'nav.games', icon: Library },
  { to: '/ajustes', key: 'nav.settings', icon: SettingsIcon },
];

function crumbKey(pathname: string): string {
  if (pathname === '/logros') return 'nav.achievements';
  if (pathname === '/juegos') return 'nav.games';
  if (pathname.startsWith('/juegos/')) return 'nav.gamesDetail';
  if (pathname === '/amigos' || pathname.startsWith('/amigos/')) return 'nav.friends';
  if (pathname === '/resenas') return 'nav.reviews';
  if (pathname === '/lanzamientos') return 'nav.releases';
  if (pathname === '/perfil') return 'nav.myProfile';
  if (pathname === '/retos') return 'nav.challenges';
  if (pathname === '/metas') return 'nav.goals';
  if (pathname === '/listas') return 'nav.lists';
  if (pathname === '/playground') return 'nav.playground';
  if (pathname === '/ajustes') return 'nav.settings';
  return 'nav.home';
}

export default function Shell() {
  const { me, toast } = useApp();
  const { t, tp } = useI18n();
  const tRef = useRef(t);
  tRef.current = t;
  const location = useLocation();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [unreadChallenges, setUnreadChallenges] = useState(0);
  const narrow = useIsMobile();
  const narrowRef = useRef(narrow);
  narrowRef.current = narrow;
  const [isMobile, setIsMobile] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 1024px)').matches);
  const lastUnreadRef = useRef<number | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const menuBtnRef = useRef<HTMLButtonElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const menuWasOpenRef = useRef(false);
  const menuOpenRef = useRef(false);
  menuOpenRef.current = menuOpen;
  const user = me.user;
  const crumb = t(crumbKey(location.pathname));

  useEffect(() => {
    setMenuOpen(false);
    setMoreOpen(false);
    // Start each route at the top of the page; My games restores its own saved library position.
    if (location.pathname !== '/juegos') window.scrollTo(0, 0);
  }, [location.pathname]);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1024px)');
    const onChange = () => {
      setIsMobile(mq.matches);
      if (!mq.matches) setMenuOpen(false);
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    document.body.style.overflow = menuOpen ? 'hidden' : '';
    if (menuOpen) {
      menuWasOpenRef.current = true;
      // Move focus to the first nav link when the mobile drawer opens.
      const t = window.setTimeout(() => {
        const first = sidebarRef.current?.querySelector<HTMLElement>('.side-nav a[href], .side-nav button:not([disabled])');
        first?.focus();
      }, 0);
      return () => { window.clearTimeout(t); document.body.style.overflow = ''; };
    }
    if (menuWasOpenRef.current) {
      menuWasOpenRef.current = false;
      // Escape or closing the drawer returns focus to the menu button that opened it.
      if (isMobile) menuBtnRef.current?.focus();
    }
    return () => { document.body.style.overflow = ''; };
  }, [menuOpen, isMobile]);

  // Challenge notifications: badge in the sidebar/top bar + toast when new challenges or replies arrive.
  useEffect(() => {
    let alive = true;
    let inFlight = false;
    let abort: AbortController | null = null;
    let lastFp = '';
    function applyUnread(d: any, notify: boolean, broadcast: boolean) {
      if (!alive || !d) return;
      const fp = JSON.stringify(d?.unread || null);
      if (fp === lastFp) return; // unchanged payload: no state update, no event, no re-render
      lastFp = fp;
      const total = Number(d?.unread?.total || 0);
      setUnreadChallenges(total);
      if (broadcast) window.dispatchEvent(new CustomEvent('guire:challenges', { detail: d }));
      const prev = lastUnreadRef.current;
      // Only announce increases after the initial load (opening the app with old unread items should not toast).
      if (notify && total > 0 && prev != null && total > prev) {
        toast(tRef.current('challenges.toastNew'), 'ok');
      }
      lastUnreadRef.current = total;
    }
    async function poll(notify: boolean) {
      if (inFlight) return;
      inFlight = true;
      abort = new AbortController();
      try {
        const r = await fetch('/api/challenges/summary', { cache: 'no-store', signal: abort.signal });
        if (!r.ok) return;
        applyUnread(await r.json(), notify, true);
      } catch { /* offline or signed out (or aborted) */ }
      finally { inFlight = false; }
    }
    // Home's live snapshot already carries the unread counts; reuse it for instant badges/toast.
    const onLiveData = (e: Event) => applyUnread((e as CustomEvent).detail, true, false);
    // Web: the single aggregated WebLive poller feeds this effect (no second timer here).
    // Desktop: backed by the shared live cache on the server; 30 s is plenty.
    if (!isWebApp()) poll(true);
    const id = isWebApp() ? 0 : window.setInterval(() => { if (document.visibilityState === 'visible') poll(true); }, 30000);
    const onRefresh = () => { if (!isWebApp()) void poll(false); };
    const onWake = () => { if (!isWebApp() && document.visibilityState === 'visible') void poll(true); };
    window.addEventListener('guire:challenges-data', onLiveData);
    window.addEventListener('guire:challenges-refresh', onRefresh);
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('focus', onWake);
    return () => {
      alive = false;
      if (id) window.clearInterval(id);
      try { abort?.abort(); } catch { /* noop */ }
      window.removeEventListener('guire:challenges-data', onLiveData);
      window.removeEventListener('guire:challenges-refresh', onRefresh);
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('focus', onWake);
    };
  }, [toast]);

  // Native tray "Open and sync": show the window, start a sync and display the onboarding progress screen.
  useEffect(() => {
    if (!isTauriApp()) return;
    let alive = true;
    let unlisten: (() => void) | null = null;
    import('@tauri-apps/api/event').then(({ listen }) => listen('guire-open-sync', async () => {
      if (!alive) return;
      try { await api('/api/sync', { method: 'POST' }); } catch { /* onboarding shows the status */ }
      navigate('/onboarding');
    })).then((fn) => {
      if (alive) unlisten = fn; else { try { fn(); } catch { /* noop */ } }
    }).catch(() => {});
    return () => { alive = false; try { unlisten?.(); } catch { /* noop */ } };
  }, [navigate]);

  // Watches whether Steam has a game running and tells the pages (the Home focus card switches to
  // "Jugando ahora" while playing and back to "Último jugado" when the game closes). No top-bar chip.
  // Desktop-only: in the browser there is no local Steam, and Home already gets the live active
  // session from /api/live (this poll only wasted a request every 4 s on every web page).
  useEffect(() => {
    if (isWebApp()) return;
    let alive = true;
    let lastKey = '';
    let inFlight = false;
    let abort: AbortController | null = null;
    async function poll() {
      if (inFlight) return; // never overlap 4 s polls when a response is slow
      inFlight = true;
      abort = new AbortController();
      try {
        const r = await fetch('/api/local/now-playing', { cache: 'no-store', signal: abort.signal });
        if (!r.ok) return;
        const d = await r.json();
        if (!alive) return;
        const game = d?.game?.name ? { appid: Number(d.game.appid || 0), name: String(d.game.name) } : null;
        const key = game ? `${game.appid}|${game.name}` : '';
        if (key !== lastKey) {
          lastKey = key;
          window.dispatchEvent(new CustomEvent('guire:game-state', { detail: { playing: !!game, game } }));
        }
      } catch { /* no game or no local engine (or aborted) */ }
      finally { inFlight = false; }
    }
    poll();
    const id = window.setInterval(() => { if (document.visibilityState === 'visible') poll(); }, 4000);
    const onVisible = () => { if (document.visibilityState === 'visible') poll(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      window.clearInterval(id);
      try { abort?.abort(); } catch { /* noop */ }
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
      if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey && !hasOpenModal() && !menuOpenRef.current) {
        e.preventDefault();
        if (narrowRef.current) {
          setSearchOpen(true);
        } else {
          searchRef.current?.focus();
          searchRef.current?.select();
        }
      }
      if (e.key === 'Escape') {
        setMenuOpen(false);
        if (document.activeElement === searchRef.current) {
          setQ('');
          searchRef.current?.blur();
        }
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const ageYears = me.steamAgeYears ? Math.floor(me.steamAgeYears) : 0;
  const ageLabel = ageYears > 0
    ? tp('shell.steamYears', ageYears, { n: ageYears })
    : t('shell.steamAccount');

  return (
    <div className="app-shell">
      <WebLive />
      {menuOpen && <div className="side-overlay" onClick={() => setMenuOpen(false)} aria-hidden="true" />}
      <aside
        ref={sidebarRef}
        id="app-sidebar"
        className={`sidebar ${menuOpen ? 'open' : ''}`}
        aria-label={t('shell.sidebarAria')}
        {...(menuOpen ? { role: 'dialog', 'aria-modal': true } : {})}
        {...((isMobile && !menuOpen) ? { inert: true as any } : {})}
      >
        <button className="icon-btn side-close" onClick={() => setMenuOpen(false)} aria-label={t('shell.closeMenu')}><X size={17} /></button>
        <Link to="/" className="side-logo" onClick={() => setMenuOpen(false)}>
          <Logo size={36} withText />
        </Link>

        <nav className="side-nav">
          <div className="nav-label">{t('nav.principal')}</div>
          {NAV_MAIN.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end as any} onClick={() => setMenuOpen(false)} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
              <item.icon size={16} />
              <span>{t(item.key)}</span>
              {item.to === '/retos' && unreadChallenges > 0 && <span className="nav-badge" aria-label={tp('challenges.unreadAria', unreadChallenges)}>{unreadChallenges > 99 ? '99+' : unreadChallenges}</span>}
            </NavLink>
          ))}
          <div className="nav-label">{t('nav.collection')}</div>
          {NAV_COLLECTION.map((item) => (
            <NavLink key={item.to} to={item.to} onClick={() => setMenuOpen(false)} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
              <item.icon size={16} />
              <span>{t(item.key)}</span>
            </NavLink>
          ))}
        </nav>

        <div className="side-spacer" />

        <div className="side-invite-wrap">
          <button type="button" className="side-invite-btn" onClick={() => { setMenuOpen(false); setInviteOpen(true); }}>
            <span className="si-ic" aria-hidden="true"><UserPlus size={15} /></span>
            <span className="si-copy">
              <b>{t('nav.invite')}</b>
              <small>{t('sidebar.inviteHint')}</small>
            </span>
            <ArrowUpRight size={14} aria-hidden="true" className="si-arrow" />
          </button>
        </div>

        <SidebarUpdate />

        <SupportMini />

        <Link to="/perfil" className={`user-chip${location.pathname === '/perfil' ? ' active' : ''}`} onClick={() => setMenuOpen(false)} title={t('nav.myProfile')}>
          <Avatar name={user.personaName || '?'} url={user.avatarUrl} size={30} />
          <span className="uc-info">
            <span className="uc-name">{user.personaName || t('shell.steamUser')}</span>
            <span className="uc-meta">{ageLabel}</span>
          </span>
        </Link>
      </aside>

      <main className="main">
        <header className="topbar" data-tauri-drag-region="">
          {narrow ? (
            <>
              <div className="tb-left">
                <Link to="/" className="m-top-logo" aria-label="Güire">
                  <img src="/logo-mark.svg" alt="" width={28} height={28} draggable={false} />
                </Link>
                <span className="m-top-title">{crumb}</span>
              </div>
              <div className="tb-right">
                <button type="button" className="icon-btn m-top-search" onClick={() => setSearchOpen(true)} aria-label={t('mobile.searchAria')}>
                  <Search size={17} />
                </button>
                <NotificationsBell />
                <button
                  type="button"
                  className="m-top-avatar"
                  onClick={() => setMenuOpen(true)}
                  aria-label={t('shell.openMenu')}
                  aria-expanded={menuOpen}
                  aria-controls="app-sidebar"
                >
                  <Avatar name={user.personaName || '?'} url={user.avatarUrl} size={28} />
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="tb-left" data-tauri-drag-region="">
                <button ref={menuBtnRef} className="icon-btn menu-btn" onClick={() => setMenuOpen(true)} aria-label={t('shell.openMenu')} aria-expanded={menuOpen} aria-controls="app-sidebar">
                  <Menu size={17} />
                </button>
                <div className="tb-crumb">
                  <span className="tb-brand">GÜIRE</span>
                  <span className="tb-sep">/</span>
                  <span className="tb-here">{crumb}</span>
                </div>
              </div>
              <div className="tb-right">
                <form className="search" onSubmit={(e) => { e.preventDefault(); navigate(`/juegos${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`); }}>
                  <Search size={14} />
                  <input ref={searchRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('shell.searchPlaceholder')} aria-label={t('shell.searchAria')} />
                  <kbd className="kbd">/</kbd>
                </form>
                <NotificationsBell />
                <Link to="/ajustes" className="tb-user" aria-label={t('shell.settingsAria')}>
                  <Avatar name={user.personaName || '?'} url={user.avatarUrl} size={30} />
                </Link>
                <WindowControls />
              </div>
            </>
          )}
        </header>

        <OfflineBanner />

        <div className="page" key={location.pathname} data-route={location.pathname}>
          <ErrorBoundary resetKey={location.pathname} compact>
            <Suspense fallback={<div className="page-loader"><Loader text={t('common.loading')} /></div>}>
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </div>

        <footer className="app-foot">
          <div className="app-foot-inner">
            <nav className="app-foot-links" aria-label={t('legal.navAria')}>
              <LegalLink doc="privacy">{t('legal.privacy')}</LegalLink>
              <LegalLink doc="terms">{t('legal.terms')}</LegalLink>
              <LegalLink doc="claims">{t('legal.claims')}</LegalLink>
              <LegalLink doc="support">{t('legal.support')}</LegalLink>
              <SupportEmailLink className="app-foot-mail">{SUPPORT_EMAIL}</SupportEmailLink>
            </nav>
            <IgdbAttribution />
          </div>
        </footer>
      </main>
      {narrow && <MobileTabBar unreadChallenges={unreadChallenges} moreOpen={moreOpen} onMore={() => setMoreOpen(true)} />}
      {narrow && (
        <MobileMoreSheet
          open={moreOpen}
          onClose={() => setMoreOpen(false)}
          unreadChallenges={unreadChallenges}
          onInvite={() => setInviteOpen(true)}
        />
      )}
      {narrow && <MobileSearchOverlay open={searchOpen} onClose={() => setSearchOpen(false)} />}
      {inviteOpen && <InviteModal onClose={() => setInviteOpen(false)} />}
    </div>
  );
}

function SidebarUpdate() {
  const { t } = useI18n();
  const { supported, state, busy, checkAndUpdate } = useUpdate();
  const phase = state.phase;
  const installing = phase === 'downloading' || phase === 'restarting';
  const pct = phase === 'restarting' ? 100 : Math.max(0, Math.min(100, Math.round(state.progress || 0)));
  const ready = phase === 'update-available' || phase === 'available';
  const icon = phase === 'checking' || phase === 'downloading'
    ? <RefreshCw size={15} className="spin" />
    : phase === 'up-to-date'
      ? <Check size={15} />
      : phase === 'error'
        ? <AlertCircle size={15} />
        : phase === 'available' || phase === 'restarting'
          ? <RefreshCw size={15} className={phase === 'restarting' ? 'spin' : ''} />
          : <Download size={15} />;
  const hint = (() => {
    switch (phase) {
      case 'checking': return t('update.statusChecking');
      case 'up-to-date': return t('update.statusUpToDate', { version: state.version || displayVersion() });
      case 'available':
      case 'update-available': return t('update.available', { version: state.version || '' });
      case 'downloading': return t('update.statusDownloading', { version: state.version || '' });
      case 'restarting': return t('update.statusRestarting');
      case 'error': return t('update.errDefault');
      default: return t('update.statusIdle');
    }
  })();

  return (
    <div className={`side-update phase-${phase}`} aria-live="polite">
      <div className="su-head">
        <span className="mono-label">{t('sidebar.updates')}</span>
        <span className="su-ver" title={isWebApp() ? `Güire Web ${displayVersion()}` : `Güire ${displayVersion()}`}>v{displayVersion()}</span>
      </div>
      {supported ? (
        <>
          <button
            type="button"
            className={`side-update-btn${ready ? ' is-ready' : ''}${installing ? ' is-installing' : ''}`}
            onClick={checkAndUpdate}
            disabled={busy}
            title={phase === 'error' ? (state.error || hint) : undefined}
          >
            <span className="su-ic" aria-hidden="true">{icon}</span>
            <span className="su-copy">
              <b>{updateButtonLabel(state, t)}</b>
              <small>{hint}</small>
            </span>
            {installing
              ? <span className="su-pct" aria-hidden="true">{pct}%</span>
              : phase === 'checking' || phase === 'up-to-date'
                ? null
                : <ArrowUpRight size={14} aria-hidden="true" className="su-arrow" />}
          </button>
          {installing && (
            <div className={`su-progress${pct > 0 ? '' : ' is-indeterminate'}`}>
              <div className="su-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={updateButtonLabel(state, t)}>
                <i style={{ width: `${pct}%` }} />
              </div>
            </div>
          )}
          {phase === 'error' && <p className="su-detail">{updateStatusText(state, t)}</p>}
        </>
      ) : (
        <a className="side-update-btn is-download" href={RELEASES_URL} target="_blank" rel="noreferrer" onClick={(e) => openExternal(RELEASES_URL, e)}>
          <span className="su-ic" aria-hidden="true"><Download size={15} /></span>
          <span className="su-copy">
            <b>{t('sidebar.downloadApp')}</b>
            <small>{t('sidebar.desktopOnly')}</small>
          </span>
          <ExternalLink size={13} aria-hidden="true" className="su-arrow" />
        </a>
      )}
    </div>
  );
}

function SupportMini() {
  const { me, openSupport } = useApp();
  const { t } = useI18n();
  const supporter = !!me?.user?.supporter;
  return (
    <div className={`side-support ${supporter ? 'is-on' : ''}`}>
      <button type="button" className="side-support-btn" onClick={openSupport}>
        <span className="ss-ic" aria-hidden="true"><Heart size={15} fill="currentColor" /></span>
        <span className="ss-copy">
          <b>{supporter ? t('sidebar.supportAgain') : t('sidebar.supportProjectBtn')}</b>
          <small>{supporter ? t('settings.supportThanks') : t('sidebar.supportHint')}</small>
        </span>
        <ArrowUpRight size={14} aria-hidden="true" className="ss-arrow" />
      </button>
    </div>
  );
}
