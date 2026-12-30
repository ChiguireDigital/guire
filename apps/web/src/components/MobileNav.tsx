import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Home, Library, Users, Star, MoreHorizontal, Trophy, Swords, Target, ListChecks, Gamepad2, Compass, User,
  Settings as SettingsIcon, UserPlus, Heart, Download, Smartphone, ExternalLink, Search, X,
  ArrowRight, MessageSquare, Share,
} from 'lucide-react';
import { useI18n } from '../i18n';
import { useApp } from '../store';
import { Avatar } from './Bits';
import { Sheet } from './MobileUI';
import { usePwaInstall } from './PwaInstall';
import { useDialogA11y } from './Modal';
import { openExternal } from '../external';
import { isTauriApp } from '../update';
import { RELEASES_URL } from '../version';

/** Fixed bottom navigation for phone widths: 4 destinations + "More" bottom sheet. */
export function MobileTabBar({ unreadChallenges, moreOpen, onMore }: {
  unreadChallenges: number; moreOpen: boolean; onMore: () => void;
}) {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const moreRoutes = ['/logros', '/retos', '/metas', '/listas', '/playground', '/perfil', '/ajustes'];
  const moreActive = moreOpen || moreRoutes.some((r) => pathname === r || pathname.startsWith(r + '/'));
  const tabs = [
    { to: '/', key: 'mobile.tabHome', icon: Home, active: pathname === '/' },
    { to: '/juegos', key: 'mobile.tabGames', icon: Library, active: pathname === '/juegos' || pathname.startsWith('/juegos/') },
    { to: '/amigos', key: 'mobile.tabFriends', icon: Users, active: pathname === '/amigos' || pathname.startsWith('/amigos/') },
    { to: '/resenas', key: 'mobile.tabReviews', icon: Star, active: pathname === '/resenas' },
    { to: '/lanzamientos', key: 'mobile.tabReleases', icon: Compass, active: pathname === '/lanzamientos' },
  ];
  return (
    <nav className={`m-tabbar${tabs.length >= 5 ? ' is-six' : ''}`} aria-label={t('mobile.tabbarAria')}>
      {tabs.map((tab) => (
        <Link key={tab.to} to={tab.to} className={`m-tab ${tab.active ? 'on' : ''}`} aria-current={tab.active ? 'page' : undefined}>
          <span className="m-tab-ic"><tab.icon size={20} strokeWidth={tab.active ? 2.15 : 1.7} /></span>
          <span className="m-tab-label">{t(tab.key)}</span>
        </Link>
      ))}
      <button type="button" className={`m-tab ${moreActive ? 'on' : ''}`} onClick={onMore} aria-haspopup="dialog" aria-expanded={moreOpen}>
        <span className="m-tab-ic">
          <MoreHorizontal size={21} strokeWidth={moreActive ? 2.15 : 1.7} />
          {unreadChallenges > 0 && <span className="m-tab-badge">{unreadChallenges > 99 ? '99+' : unreadChallenges}</span>}
        </span>
        <span className="m-tab-label">{t('mobile.tabMore')}</span>
      </button>
    </nav>
  );
}

/** "More" bottom sheet: profile header, section tiles and secondary actions (invite, support, install, desktop app). */
export function MobileMoreSheet({ open, onClose, unreadChallenges, onInvite }: {
  open: boolean; onClose: () => void; unreadChallenges: number; onInvite: () => void;
}) {
  const { t } = useI18n();
  const { me, openSupport, openFeedback } = useApp();
  const pwa = usePwaInstall();
  const [iosHelp, setIosHelp] = useState(false);
  const user = me?.user || {};

  useEffect(() => { if (!open) setIosHelp(false); }, [open]);

  const tiles = [
    { to: '/perfil', icon: User, label: t('nav.myProfile') },
    { to: '/logros', icon: Trophy, label: t('nav.achievements') },
    { to: '/retos', icon: Swords, label: t('nav.challenges'), badge: unreadChallenges },
    { to: '/metas', icon: Target, label: t('nav.goals') },
    { to: '/listas', icon: ListChecks, label: t('nav.lists') },
    { to: '/playground', icon: Gamepad2, label: t('nav.playground') },
    { to: '/ajustes', icon: SettingsIcon, label: t('nav.settings') },
  ];

  async function install() {
    if (pwa.canInstall) {
      const result = await pwa.promptInstall();
      if (result === 'accepted') onClose();
      return;
    }
    if (pwa.ios) setIosHelp((v) => !v);
  }

  const showInstall = pwa.canInstall || (pwa.ios && !pwa.standalone);

  return (
    <Sheet open={open} onClose={onClose} title={t('mobile.moreTitle')} className="m-more-sheet">
      <Link to="/perfil" className="m-more-user" onClick={onClose}>
        <Avatar name={user.personaName || '?'} url={user.avatarUrl} size={46} />
        <span className="m-more-user-info">
          <b>{user.personaName || t('shell.steamUser')}</b>
          <span>{t('profile.openOwn')}</span>
        </span>
        <ArrowRight size={17} aria-hidden="true" />
      </Link>

      <div className="m-more-grid" role="list">
        {tiles.map((tile) => (
          <Link key={tile.to} to={tile.to} className="m-more-tile" role="listitem" onClick={onClose}>
            <span className="m-more-tile-ic">
              <tile.icon size={20} strokeWidth={1.8} />
              {!!tile.badge && tile.badge > 0 && <span className="m-tab-badge m-more-tile-badge">{tile.badge > 99 ? '99+' : tile.badge}</span>}
            </span>
            <span className="m-more-tile-label">{tile.label}</span>
          </Link>
        ))}
      </div>

      <div className="m-more-list">
        <button type="button" className="m-more-row is-invite" onClick={() => { onClose(); onInvite(); }}>
          <span className="m-more-support-ic" aria-hidden="true"><UserPlus size={16} /></span>
          <span className="m-more-row-main">
            <b>{t('nav.invite')}</b>
            <small>{t('sidebar.inviteHint')}</small>
          </span>
          <ArrowRight size={15} aria-hidden="true" className="m-more-row-side" />
        </button>
        <button type="button" className="m-more-row is-support" onClick={() => { onClose(); openSupport(); }}>
          <span className="m-more-support-ic" aria-hidden="true"><Heart size={16} fill="currentColor" /></span>
          <span className="m-more-row-main">
            <b>{t('sidebar.supportProjectBtn')}</b>
            <small>{t('sidebar.supportHint')}</small>
          </span>
          <ArrowRight size={15} aria-hidden="true" className="m-more-row-side" />
        </button>
        {showInstall && (
          <button type="button" className="m-more-row is-install" onClick={() => { void install(); }} aria-expanded={pwa.ios ? iosHelp : undefined}>
            <Smartphone size={17} aria-hidden="true" />
            <span className="m-more-row-main">
              <b>{t('mobile.installApp')}</b>
              <small>{t('mobile.installHint')}</small>
            </span>
            <span className="m-more-row-side">{pwa.ios ? (iosHelp ? '−' : '+') : <ArrowRight size={15} />}</span>
          </button>
        )}
        {pwa.ios && iosHelp && (
          <div className="m-ios-help" role="note">
            <b>{t('mobile.iosInstallTitle')}</b>
            <ol>
              <li><Share size={13} aria-hidden="true" /> {t('mobile.iosInstallStep1')}</li>
              <li><span className="m-ios-step">2</span> {t('mobile.iosInstallStep2')}</li>
              <li><span className="m-ios-step">3</span> {t('mobile.iosInstallStep3')}</li>
            </ol>
          </div>
        )}
        <button type="button" className="m-more-row" onClick={() => { onClose(); openFeedback(); }}>
          <MessageSquare size={17} aria-hidden="true" /> <span>{t('settings.reportProblem')}</span>
        </button>
        {!isTauriApp() && (
          <a className="m-more-row" href={RELEASES_URL} target="_blank" rel="noreferrer" onClick={(e) => { openExternal(RELEASES_URL, e); onClose(); }}>
            <Download size={17} aria-hidden="true" /> <span>{t('settings.downloadWindows')}</span> <ExternalLink size={13} aria-hidden="true" className="m-more-row-ext" />
          </a>
        )}
      </div>
    </Sheet>
  );
}

/** Full-screen search opened from the magnifier in the mobile top bar. */
export function MobileSearchOverlay({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return <SearchOverlay onClose={onClose} />;
}

function SearchOverlay({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const rootRef = useDialogA11y<HTMLDivElement>({ onClose, initialFocusRef: inputRef, inertRoot: false });

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  function submit(e: FormEvent) {
    e.preventDefault();
    const term = q.trim();
    navigate(term ? `/juegos?q=${encodeURIComponent(term)}` : '/juegos');
    onClose();
  }

  const links: [string, string][] = [
    ['/', 'mobile.tabHome'], ['/logros', 'nav.achievements'], ['/amigos', 'nav.friends'], ['/resenas', 'nav.reviews'], ['/lanzamientos', 'nav.releases'],
    ['/retos', 'nav.challenges'], ['/metas', 'nav.goals'], ['/listas', 'nav.lists'], ['/playground', 'nav.playground'], ['/perfil', 'nav.myProfile'],
  ];

  return (
    <div className="m-search-root" ref={rootRef} role="dialog" aria-modal="true" aria-label={t('mobile.searchTitle')} tabIndex={-1}>
      <div className="m-search-inner">
        <div className="m-search-kicker mono-label">{t('mobile.searchTitle')}</div>
        <form className="m-search-form" onSubmit={submit}>
          <label className="m-search-field">
            <Search size={18} aria-hidden="true" />
            <input
              ref={inputRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t('mobile.searchPlaceholder')}
              aria-label={t('mobile.searchAria')}
              enterKeyHint="search"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              data-autofocus
            />
            {q && (
              <button type="button" className="icon-clear" onClick={() => { setQ(''); inputRef.current?.focus(); }} aria-label={t('common.clearSearch')}>
                <X size={16} />
              </button>
            )}
          </label>
          <button type="submit" className="btn btn-accent m-search-submit">{t('mobile.searchGo')} <ArrowRight size={14} /></button>
        </form>
        <p className="m-search-hint">{t('mobile.searchHint')}</p>
        <button type="button" className="m-search-cancel" onClick={onClose}>{t('common.close')}</button>
        <div className="m-search-links">
          <div className="mono-label">{t('mobile.quickLinks')}</div>
          <div className="m-search-chips">
            {links.map(([to, key]) => (
              <Link key={to} to={to} className="m-chip" onClick={onClose}>{t(key)}</Link>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
