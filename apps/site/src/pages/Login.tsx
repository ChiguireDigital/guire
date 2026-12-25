import { BookOpen, Clock3, LogIn, ShieldCheck, Sparkles } from 'lucide-react';
import type { AccessInfo } from '../api';
import { useI18n } from '../i18n';

const ERROR_KEYS: Record<string, string> = {
  steam: 'loginErrSteam',
  private: 'loginErrPrivate',
  rate: 'loginErrRate',
  steam_cancelled: 'loginErrCancelled',
  steam_unavailable: 'loginErrUnavailable',
};

export function Login({ access, errorCode }: { access: AccessInfo; errorCode: string | null }) {
  const { t, lang, setLang } = useI18n();
  const errorKey = errorCode ? ERROR_KEYS[errorCode] : null;

  return (
    <div className="login-page">
      <header className="login-top">
        <div className="brand">
          <span className="brand-mark">G</span>
          <span className="brand-text">
            <span className="brand-name">{t('brand')}</span>
            <span className="brand-sub">{t('brandSub')}</span>
          </span>
        </div>
        <div className="lang-switch" role="group" aria-label="Language">
          <button type="button" className={lang === 'es' ? 'on' : ''} onClick={() => setLang('es')}>ES</button>
          <button type="button" className={lang === 'en' ? 'on' : ''} onClick={() => setLang('en')}>EN</button>
        </div>
      </header>

      <div className="login-grid">
        <section className="login-hero">
          <p className="kicker">{t('loginKicker')}</p>
          <h1>{t('loginTitle')}</h1>
          <p className="login-lead">{t('loginLead')}</p>

          <div className="login-features">
            <div className="login-feature">
              <span className="feature-icon"><BookOpen size={18} /></span>
              <div>
                <strong>{t('loginFeat1Title')}</strong>
                <p>{t('loginFeat1Text')}</p>
              </div>
            </div>
            <div className="login-feature">
              <span className="feature-icon"><ShieldCheck size={18} /></span>
              <div>
                <strong>{t('loginFeat2Title')}</strong>
                <p>{t('loginFeat2Text')}</p>
              </div>
            </div>
            <div className="login-feature">
              <span className="feature-icon"><Sparkles size={18} /></span>
              <div>
                <strong>{t('loginFeat3Title')}</strong>
                <p>{t('loginFeat3Text')}</p>
              </div>
            </div>
          </div>

          <div className="login-hero-foot">
            <Clock3 size={14} />
            <span>{t('footerDesktop')} · <a href="https://github.com/ChiguireDigital/guire/releases/latest" target="_blank" rel="noreferrer noopener">GitHub</a></span>
          </div>
        </section>

        <section className="login-card" aria-labelledby="login-card-title">
          <div className="login-card-top">
            <span className="access-pill">
              <span className="access-dot" /> {access.privateBeta ? t('privateBadge') : t('publicBadge')}
            </span>
          </div>
          <h2 id="login-card-title">{t('loginCardTitle')}</h2>
          <p className="login-card-lead">{t('loginCardLead')}</p>

          <div className={`notice ${access.privateBeta ? 'warn' : 'info'}`}>
            {access.privateBeta ? t('loginPrivateNotice') : t('loginPublicNotice')}
          </div>

          {errorKey ? <div className="login-error" role="alert">{t(errorKey)}</div> : null}

          <a className="steam-btn" href="/api/auth/steam">
            <LogIn size={18} /> {t('loginSteam')}
          </a>
          <p className="login-note">{t('loginNote')}</p>

          <div className="login-card-foot">
            <span>{t('footer')}</span>
          </div>
        </section>
      </div>

      <footer className="login-footer">
        <span>Güire Web v0.1.0 · {t('footerData')}</span>
      </footer>
    </div>
  );
}
