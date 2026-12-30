import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowRight, Compass, Download, Library, Lock, Smartphone, Trophy } from 'lucide-react';
import { useApp } from '../store';
import { useI18n } from '../i18n';
import { Logo } from '../components/Bits';
import { LegalLink, SupportEmailLink } from '../components/LegalLink';
import WindowControls from '../components/WindowControls';
import { usePwaInstall } from '../components/PwaInstall';
import { openExternal } from '../external';
import { SUPPORT_EMAIL } from '../legal';
import { initials } from '../format';
import { isWebApp, RELEASES_URL } from '../version';

const SHELF = [
  { appid: 1145360, name: 'Hades' },
  { appid: 1245620, name: 'ELDEN RING' },
  { appid: 730, name: 'Counter-Strike 2' },
  { appid: 292030, name: 'The Witcher 3' },
  { appid: 413150, name: 'Stardew Valley' },
];

export default function Login() {
  const { openFeedback } = useApp();
  const { t, lang } = useI18n();
  const pwa = usePwaInstall();
  const web = isWebApp();
  const [params] = useSearchParams();
  const [localAccounts, setLocalAccounts] = useState<any[]>([]);
  const [showAllAccounts, setShowAllAccounts] = useState(false);
  const [privateBeta, setPrivateBeta] = useState(false);
  const [publicMode, setPublicMode] = useState(false);
  // The Steam cover shelf is desktop-only (CSS hides it ≤900 px). Mount it only when it can be seen
  // so phones never download the login artwork at all.
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 901px)').matches);
  const error = params.get('error');
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 901px)');
    const onChange = () => setWide(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  useEffect(() => {
    if (!web) return;
    let alive = true;
    fetch('/api/health', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        if (!alive) return;
        if (d?.access?.mode === 'public') setPublicMode(true);
        else setPrivateBeta(true);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [web]);
  // Web sign-in (Steam OpenID through the web Worker) can redirect back with extra error codes.
  const WEB_ERRORS: Record<string, { es: string; en: string }> = {
    steam: { es: 'No se pudo completar el inicio de sesión con Steam. Inténtalo de nuevo.', en: 'We could not complete Steam sign-in. Please try again.' },
    steam_cancelled: { es: 'Cancelaste el inicio de sesión en Steam.', en: 'You cancelled the Steam sign-in.' },
    steam_unavailable: { es: 'Steam no respondió a tiempo. Inténtalo de nuevo en unos segundos.', en: 'Steam did not answer in time. Please try again in a few seconds.' },
    private: { es: 'Güire Web está en acceso privado. Esta cuenta de Steam todavía no tiene acceso.', en: 'Güire Web is in private access. This Steam account does not have access yet.' },
    rate: { es: 'Demasiados intentos seguidos. Espera unos minutos y vuelve a probar.', en: 'Too many attempts in a row. Please wait a few minutes and try again.' },
  };
  const errorText = error && WEB_ERRORS[error]
    ? (error === 'steam' ? t('login.steamError') : error === 'private' ? t('login.privateError') : WEB_ERRORS[error][lang === 'es' ? 'es' : 'en'])
    : null;

  useEffect(() => {
    fetch('/api/local/steam-accounts').then((r) => r.json()).then((d) => {
      if (Array.isArray(d.accounts)) setLocalAccounts(d.accounts);
    }).catch(() => {});
  }, []);

  return (
    <div className={`access-page${publicMode ? ' is-public' : ''}`}>
      <div className="access-drag" data-tauri-drag-region="" aria-hidden="true" />
      <WindowControls className="win-controls-float" />
      <header className="login-left">
        <div className="login-brand"><Logo size={36} withText /></div>

        {wide && (
          <div className="login-art" aria-hidden="true">
            <div className="login-stage-head"><span>{t('login.shelfHead')}</span><span>{t('login.shelfPreview')}</span></div>
            <div className="login-shelf">
              {SHELF.map((g, i) => {
                const priority = i === 2;
                return (
                  <img
                    key={g.appid}
                    className={`login-cover lc-${i}`}
                    src={`/login-covers/login-${g.appid}.webp`}
                    width={200}
                    height={300}
                    alt=""
                    loading={priority ? 'eager' : 'lazy'}
                    decoding="async"
                    fetchPriority={priority ? 'high' : 'low'}
                    draggable={false}
                  />
                );
              })}
            </div>
            <div className="login-shelf-cap"><span>{t('login.shelfCount')}</span><span>STEAM</span></div>
          </div>
        )}

        <div className="login-legal">{t('login.legal')}</div>
      </header>

      <main className="login-right" aria-labelledby="login-title">
        <div className="login-panel">
          {privateBeta && (
            <div className="login-private" role="status">
              <span className="login-private-badge"><Lock size={11} aria-hidden="true" /> {t('login.privateBadge')}</span>
              <p>{t('login.privateNotice')}</p>
            </div>
          )}
          <h1 id="login-title" className="login-title">{t('login.title')}</h1>
          <p className="login-sub">{t('login.sub')}</p>

          <div className="login-hook">
            <div className="login-hook-title">{t('login.hook')}</div>
            <ul>
              <li><Trophy size={14} aria-hidden="true" /><span>{t('login.value1')}</span></li>
              <li><Library size={14} aria-hidden="true" /><span>{t('login.value2')}</span></li>
              <li><Compass size={14} aria-hidden="true" /><span>{t('login.value3')}</span></li>
            </ul>
          </div>

          {errorText && (
            <div className="alert err login-web-error" role="alert">{errorText}</div>
          )}

          {localAccounts.length > 0 && (
            <div className="login-accounts">
              <div className="login-label">{t('login.localAccounts')}</div>
              <div className="login-list">
                {(showAllAccounts ? localAccounts : localAccounts.slice(0, 4)).map((ac: any) => {
                  const fallback = t('shell.steamAccount');
                  const displayName = ac.personaName || fallback;
                  return (
                    <a key={ac.steamid64} href="/api/auth/steam" className="login-acc" title={displayName}>
                      <span className="login-acc-avatar">
                        {initials(displayName)}
                        {ac.avatarUrl && <img src={ac.avatarUrl} alt="" width={28} height={28} loading="lazy" decoding="async" onError={(e) => { e.currentTarget.style.display = 'none'; }} />}
                      </span>
                      <span className="login-acc-name">{displayName}</span>
                      {ac.active && <span className="login-acc-live">{t('login.online')}</span>}
                    </a>
                  );
                })}
              </div>
              {localAccounts.length > 4 && (
                <button type="button" className="login-more" onClick={() => setShowAllAccounts((v) => !v)}>
                  {showAllAccounts ? t('common.less') : t('login.seeAll', { n: localAccounts.length })}
                </button>
              )}
            </div>
          )}

          <div className="login-actions">
            <a href="/api/auth/steam" className="btn btn-primary login-steam">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="1.6" /><circle cx="15.5" cy="8.5" r="2.4" stroke="currentColor" strokeWidth="1.6" /><path d="M4.5 14.5l6 2.5" stroke="currentColor" strokeWidth="1.6" /><circle cx="12.5" cy="17.5" r="2.2" stroke="currentColor" strokeWidth="1.6" /><path d="M13.8 10.5l-2.6 4.6" stroke="currentColor" strokeWidth="1.6" /></svg>
              {t('login.steamBtn')} <ArrowRight size={14} aria-hidden="true" />
            </a>
            {web && (
              <div className="login-web-extra">
                {pwa.canInstall && !pwa.standalone && (
                  <button type="button" className="login-install" onClick={() => { void pwa.promptInstall(); }}>
                    <Smartphone size={14} aria-hidden="true" /> {t('login.installApp')}
                  </button>
                )}
                <a className="login-download" href={RELEASES_URL} target="_blank" rel="noreferrer" onClick={(e) => openExternal(RELEASES_URL, e)}>
                  <Download size={14} aria-hidden="true" /> {t('settings.downloadWindows')}
                </a>
              </div>
            )}
          </div>
        </div>

        <footer className="login-foot-wrap">
          <div className="login-foot">
            <span>{t('login.noPassword')}</span>
            <button type="button" className="login-report" onClick={openFeedback}>{t('login.report')}</button>
          </div>
          <nav className="login-legal-links" aria-label={t('legal.navAria')}>
            <SupportEmailLink>{SUPPORT_EMAIL}</SupportEmailLink>
            <LegalLink doc="privacy">{t('legal.privacy')}</LegalLink>
            <LegalLink doc="terms">{t('legal.terms')}</LegalLink>
            <LegalLink doc="claims">{t('legal.claims')}</LegalLink>
            <LegalLink doc="support">{t('legal.support')}</LegalLink>
          </nav>
          <span className="login-copy">© 2026 Güire · GPL-3.0-only</span>
        </footer>
      </main>
    </div>
  );
}
