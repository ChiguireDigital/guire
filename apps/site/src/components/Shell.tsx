import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { BookOpen, ExternalLink, Home, LogOut, Users } from 'lucide-react';
import type { AccessInfo, SteamUser } from '../api';
import { api } from '../api';
import { useI18n } from '../i18n';
import { Avatar } from './Bits';

const APP_VERSION = '0.1.0';

export function Shell({ user, access }: { user: SteamUser; access: AccessInfo }) {
  const { t, lang, setLang } = useI18n();
  const [loggingOut, setLoggingOut] = useState(false);

  async function logout() {
    setLoggingOut(true);
    try { await api.logout(); } catch { /* sign out locally anyway */ }
    window.location.href = '/';
  }

  return (
    <div className="app-frame">
      <aside className="rail">
        <div className="rail-top">
          <NavLink to="/" className="brand" aria-label="Güire">
            <span className="brand-mark">G</span>
            <span className="brand-text">
              <span className="brand-name">{t('brand')}</span>
              <span className="brand-sub">{t('brandSub')}</span>
            </span>
          </NavLink>

          <nav className="rail-nav" aria-label="Principal">
            <NavLink to="/" end className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
              <Home size={16} /> <span>{t('navHome')}</span>
            </NavLink>
            <NavLink to="/biblioteca" className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
              <BookOpen size={16} /> <span>{t('navLibrary')}</span>
            </NavLink>
            <NavLink to="/amigos" className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
              <Users size={16} /> <span>{t('navFriends')}</span>
            </NavLink>
          </nav>
        </div>

        <div className="rail-bottom">
          <div className="rail-meta">
            <span className={`access-pill ${access.privateBeta ? 'private' : 'public'}`}>
              <span className="access-dot" /> {access.privateBeta ? t('privateBadge') : t('publicBadge')}
            </span>
            <div className="lang-switch" role="group" aria-label="Language">
              <button type="button" className={lang === 'es' ? 'on' : ''} onClick={() => setLang('es')}>ES</button>
              <button type="button" className={lang === 'en' ? 'on' : ''} onClick={() => setLang('en')}>EN</button>
            </div>
          </div>

          <div className="user-chip">
            <Avatar src={user.avatarUrl} name={user.personaName} size={38} />
            <div className="user-chip-info">
              <strong>{user.personaName}</strong>
              <a href={user.profileUrl} target="_blank" rel="noreferrer noopener">
                Steam <ExternalLink size={11} />
              </a>
            </div>
            <button type="button" className="logout-btn" onClick={logout} disabled={loggingOut} title={t('logout')} aria-label={t('logout')}>
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </aside>

      <div className="main-wrap">
        {access.privateBeta ? (
          <div className="private-banner" role="status">
            <span className="access-dot" /> {t('privateBanner')}
          </div>
        ) : null}
        <main className="main-content">
          <Outlet context={{ user, access }} />
          <footer className="site-footer">
            <span>{t('footer')}</span>
            <span>{t('footerData')}</span>
            <a href="https://github.com/ChiguireDigital/guire/releases/latest" target="_blank" rel="noreferrer noopener">{t('footerDesktop')}</a>
            <span className="footer-version">Güire Web v{APP_VERSION}</span>
          </footer>
        </main>
      </div>
    </div>
  );
}
