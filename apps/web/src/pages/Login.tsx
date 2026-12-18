import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { api } from '../api';
import { useApp } from '../store';
import { useI18n } from '../i18n';
import { Cover, Logo } from '../components/Bits';
import WindowControls from '../components/WindowControls';
import { initials } from '../format';

const SHELF = [
  { appid: 1145360, name: 'Hades' },
  { appid: 1245620, name: 'ELDEN RING' },
  { appid: 730, name: 'Counter-Strike 2' },
  { appid: 292030, name: 'The Witcher 3' },
  { appid: 413150, name: 'Stardew Valley' },
];

export default function Login() {
  const { refreshMe, toast, openFeedback } = useApp();
  const { t } = useI18n();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [busy, setBusy] = useState(false);
  const [localAccounts, setLocalAccounts] = useState<any[]>([]);
  const [showAllAccounts, setShowAllAccounts] = useState(false);
  const error = params.get('error');

  useEffect(() => {
    fetch('/api/local/steam-accounts').then((r) => r.json()).then((d) => {
      if (Array.isArray(d.accounts)) setLocalAccounts(d.accounts);
    }).catch(() => {});
  }, []);

  async function enterDemo() {
    setBusy(true);
    try {
      await api('/api/auth/demo', { method: 'POST' });
      await refreshMe();
      navigate('/');
    } catch (e: any) {
      toast(e.message || t('login.demoError'), 'err');
      setBusy(false);
    }
  }

  return (
    <div className="access-page">
      <div className="access-drag" data-tauri-drag-region="" aria-hidden="true" />
      <WindowControls className="win-controls-float" />
      <section className="login-left">
        <div className="login-brand"><Logo size={27} withText /><span className="login-brand-note">{t('login.kicker')}</span></div>

        <div className="login-art" aria-hidden="true">
          <div className="login-stage-head"><span>{t('login.shelfHead')}</span><span>{t('login.shelfPreview')}</span></div>
          <div className="login-shelf">
            {SHELF.map((g, i) => (
              <Cover key={g.appid} appid={g.appid} name={g.name} className={`login-cover lc-${i}`} eager />
            ))}
          </div>
          <div className="login-shelf-cap"><span>{t('login.shelfCount')}</span><span>STEAM</span></div>
        </div>

        <div className="login-legal">{t('login.legal')}</div>
      </section>

      <section className="login-right">
        <div className="login-panel">
          <h1 className="login-title">{t('login.title')}</h1>
          <p className="login-sub">{t('login.sub')}</p>

          {error === 'steam' && (
            <div className="alert err" style={{ marginTop: 16 }}>{t('login.steamError')}</div>
          )}

          {localAccounts.length > 0 && (
            <div className="login-accounts">
              <div className="login-label">{t('login.localAccounts')}</div>
              <div className="login-list">
                {(showAllAccounts ? localAccounts : localAccounts.slice(0, 4)).map((ac: any) => {
                  const fallback = t('shell.steamAccount');
                  const displayName = ac.personaName || ac.accountName || fallback;
                  return (
                    <a key={ac.steamid64} href="/api/auth/steam" className="login-acc" title={displayName}>
                      <span className="login-acc-avatar">
                        {initials(displayName)}
                        {ac.avatarUrl && <img src={ac.avatarUrl} alt="" loading="lazy" decoding="async" onError={(e) => { e.currentTarget.style.display = 'none'; }} />}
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
              {t('login.steamBtn')} <ArrowRight size={14} />
            </a>
            <button type="button" className="login-demo" onClick={enterDemo} disabled={busy}>
              {busy ? t('login.preparingDemo') : t('login.demoBtn')}
            </button>
          </div>

        </div>
        <div className="login-foot">
          <span>{t('login.noPassword')}</span>
          <button type="button" className="login-report" onClick={openFeedback}>{t('login.report')}</button>
        </div>
      </section>
    </div>
  );
}
