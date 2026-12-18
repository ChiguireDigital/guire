import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, Link } from 'react-router-dom';
import {
  Home, Trophy, Users, Library, Settings as SettingsIcon,
  Search, Heart, Menu, X, ArrowUpRight, RefreshCw, Check, Download, ExternalLink, AlertCircle,
} from 'lucide-react';
import { useApp } from '../store';
import { Avatar, CountryFlag, Cover, Logo } from './Bits';
import { useUpdate, updateButtonLabel, updateStatusText } from '../update';
import { APP_VERSION, RELEASES_URL } from '../version';

const NAV_MAIN = [
  { to: '/', label: 'Inicio', icon: Home, end: true },
  { to: '/logros', label: 'Logros', icon: Trophy },
  { to: '/amigos', label: 'Amigos', icon: Users },
];
const NAV_COLLECTION = [
  { to: '/juegos', label: 'Mis juegos', icon: Library },
  { to: '/ajustes', label: 'Ajustes', icon: SettingsIcon },
];

function crumbFor(pathname: string): string {
  if (pathname === '/logros') return 'Logros';
  if (pathname === '/juegos') return 'Mis juegos';
  if (pathname.startsWith('/juegos/')) return 'Mis juegos / Detalle';
  if (pathname === '/amigos') return 'Amigos';
  if (pathname === '/ajustes') return 'Ajustes';
  return 'Inicio';
}

export default function Shell() {
  const { me } = useApp();
  const location = useLocation();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const user = me.user;
  const crumb = crumbFor(location.pathname);
  const vitrine: any[] = me.vitrine || [];

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    document.body.style.overflow = menuOpen ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [menuOpen]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
      if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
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

  return (
    <div className="app-shell">
      {menuOpen && <div className="side-overlay" onClick={() => setMenuOpen(false)} aria-hidden="true" />}
      <aside className={`sidebar ${menuOpen ? 'open' : ''}`} aria-label="Menú principal">
        <button className="icon-btn side-close" onClick={() => setMenuOpen(false)} aria-label="Cerrar menú"><X size={17} /></button>
        <Link to="/" className="side-logo" onClick={() => setMenuOpen(false)}>
          <Logo size={32} withText />
        </Link>

        <nav className="side-nav">
          <div className="nav-label">Principal</div>
          {NAV_MAIN.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end as any} onClick={() => setMenuOpen(false)} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
              <item.icon size={16} />
              <span>{item.label}</span>
            </NavLink>
          ))}
          <div className="nav-label">Colección</div>
          {NAV_COLLECTION.map((item) => (
            <NavLink key={item.to} to={item.to} onClick={() => setMenuOpen(false)} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
              <item.icon size={16} />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>

        {vitrine.length > 0 && (
          <Link to="/juegos" className="vitrine" onClick={() => setMenuOpen(false)} aria-label="Ver tu biblioteca">
            <div className="vitrine-head">
              <span className="mono-label">Vitrina</span>
              <span className="vitrine-more">Ver biblioteca <ArrowUpRight size={11} /></span>
            </div>
            <div className="vitrine-row">
              {vitrine.map((g, i) => (
                <Cover
                  key={g.appid}
                  appid={g.appid}
                  name={g.name}
                  iconUrl={g.iconUrl}
                  headerImage={g.headerImage}
                  className="vitrine-cover"
                  style={{ zIndex: 10 - i, ['--r' as any]: `${(i - (vitrine.length - 1) / 2) * 3.2}deg`, ['--lift' as any]: `${i * 2}px` }}
                />
              ))}
            </div>
          </Link>
        )}

        <div className="side-spacer" />

        <SidebarUpdate />

        <SupportMini />

        <Link to="/ajustes" className="user-chip" onClick={() => setMenuOpen(false)}>
          <Avatar name={user.personaName || '?'} url={user.avatarUrl} size={30} />
          <span className="uc-info">
            <span className="uc-name">{user.personaName || 'Steam User'}</span>
            <span className="uc-meta">
              {me.steamAgeYears ? `${Math.floor(me.steamAgeYears)} años en Steam` : 'Cuenta de Steam'}
              {user.country && <CountryFlag code={user.country} />}
            </span>
          </span>
        </Link>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="tb-left">
            <button className="icon-btn menu-btn" onClick={() => setMenuOpen(true)} aria-label="Abrir menú" aria-expanded={menuOpen}>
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
              <input ref={searchRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar juego…" aria-label="Buscar juego" />
              <kbd className="kbd">/</kbd>
            </form>
            <Link to="/ajustes" className="tb-user" aria-label="Ajustes">
              <Avatar name={user.personaName || '?'} url={user.avatarUrl} size={30} />
            </Link>
          </div>
        </header>

        <div className="page" key={location.pathname}>
          <Outlet />
        </div>
      </main>
    </div>
  );
}

function SidebarUpdate() {
  const { supported, state, busy, checkAndUpdate } = useUpdate();
  const phase = state.phase;
  const icon = phase === 'checking' || phase === 'downloading'
    ? <RefreshCw size={12} className="spin" />
    : phase === 'up-to-date'
      ? <Check size={12} />
      : phase === 'error'
        ? <AlertCircle size={12} />
        : phase === 'available' || phase === 'restarting'
          ? <RefreshCw size={12} className={phase === 'restarting' ? 'spin' : ''} />
          : <Download size={12} />;

  return (
    <div className={`side-update phase-${phase}`} aria-live="polite">
      <div className="su-head">
        <span className="mono-label">Actualizaciones</span>
        <span className="su-ver">v{APP_VERSION}</span>
      </div>
      {supported ? (
        <button type="button" className="side-update-btn" onClick={checkAndUpdate} disabled={busy}>
          {icon}
          <span>{updateButtonLabel(state)}</span>
        </button>
      ) : (
        <a className="side-update-btn" href={RELEASES_URL} target="_blank" rel="noreferrer">
          <Download size={12} />
          <span>Descargar para Windows</span>
          <ExternalLink size={10} />
        </a>
      )}
      <p className="su-detail">
        {supported ? updateStatusText(state) : 'Estás en el navegador. Descarga la app de escritorio desde GitHub Releases.'}
      </p>
      {supported && phase === 'downloading' && (
        <div className="su-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={state.progress || 0}>
          <i style={{ width: `${state.progress || 0}%` }} />
        </div>
      )}
    </div>
  );
}

function SupportMini() {
  const { me, openSupport } = useApp();
  const supporter = !!me?.user?.supporter;
  return (
    <div className={`side-support ${supporter ? 'is-on' : ''}`}>
      <div className="sm-kicker"><Heart size={10} fill="currentColor" /> {supporter ? 'GRACIAS POR APOYAR' : 'GÜIRE ES GRATIS'}</div>
      <p>{supporter ? 'Tu apoyo mantiene el proyecto vivo.' : 'Sin planes ni candados. Si te sirve, apoya al creador.'}</p>
      <button type="button" className="side-support-btn" onClick={openSupport}>
        {supporter ? 'Apoyar de nuevo' : 'Apoyar a Güire'} <ArrowUpRight size={12} />
      </button>
    </div>
  );
}
