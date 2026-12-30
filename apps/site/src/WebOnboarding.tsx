import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, Check, Compass, Download, ExternalLink, Gamepad2, Home, Library, MessageSquare,
  ShieldCheck, Smartphone, Sparkles, Star, Swords, Trophy, Users, X,
} from 'lucide-react';
import '@app/styles-onboarding.css';
import { api } from '@app/api';
import { useApp } from '@app/store';
import { useI18n } from '@app/i18n';
import { Logo } from '@app/components/Bits';
import { LegalLink } from '@app/components/LegalLink';
import { usePwaInstall } from '@app/components/PwaInstall';
import { openExternal } from '@app/external';
import { RELEASES_URL } from '@app/version';

const TOTAL = 4;

const FEATURES = [
  { key: 'webF1', icon: Home },
  { key: 'webF2', icon: Library },
  { key: 'webF3', icon: Star },
  { key: 'webF4', icon: Swords },
  { key: 'webF5', icon: Compass },
  { key: 'webF6', icon: Gamepad2 },
] as const;

/**
 * First-run welcome guide for Güire Web (guire.app). Shown once after the first web sign-in
 * (Home redirects here while `webOnboardingDone` is false) and replayable from Ajustes.
 * The desktop app keeps its Steam-sync onboarding in `Onboarding.tsx`.
 */
export default function WebOnboarding() {
  const { refreshMe } = useApp();
  const { t } = useI18n();
  const pwa = usePwaInstall();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const replay = params.get('replay') === '1';
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const busyRef = useRef(false);

  useEffect(() => {
    document.title = `Güire · ${t('onboarding.webWelcomeKicker')}`;
    return () => { document.title = 'Güire'; };
  }, [t]);

  useEffect(() => {
    // Move focus to the step heading so keyboard/screen-reader users land on the new content.
    headingRef.current?.focus();
  }, [step]);

  async function finish(dest: string) {
    if (busy || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      await api('/api/prefs', { method: 'POST', body: { webOnboardingDone: true } });
      await refreshMe(true).catch(() => null);
      navigate(dest, { replace: true });
    } catch {
      setError(t('onboarding.webSaveError'));
      busyRef.current = false;
      setBusy(false);
    }
  }

  function next() {
    if (step < TOTAL - 1) setStep((s) => Math.min(TOTAL - 1, s + 1));
    else void finish('/');
  }

  const stepLabel = t('onboarding.webStep', { n: step + 1, total: TOTAL });

  return (
    <div className="wob-page">
      <div className="wob-shell">
        <header className="wob-top">
          <Logo size={34} withText />
          <div className="wob-top-right">
            <span className="wob-count" aria-live="polite">{stepLabel}</span>
            <button type="button" className="wob-skip" onClick={() => void finish('/')} disabled={busy}>
              {t('onboarding.webSkip')} <X size={13} aria-hidden="true" />
            </button>
          </div>
        </header>

        <div className="wob-progress" aria-hidden="true">
          <div className="wob-progress-fill" style={{ width: `${((step + 1) / TOTAL) * 100}%` }} />
        </div>

        <main className="wob-main">
          {step === 0 && (
            <section className="wob-step wob-welcome" aria-labelledby="wob-title">
              <div className="kicker wob-kicker"><Sparkles size={12} aria-hidden="true" /> {t('onboarding.webWelcomeKicker')}</div>
              <h1 id="wob-title" tabIndex={-1} ref={headingRef} className="wob-title">{t('onboarding.webWelcomeTitle')}</h1>
              <p className="wob-lead">{t('onboarding.webWelcomeLead')}</p>
              <div className="wob-points">
                <div className="wob-point"><span className="wob-point-ic"><ShieldCheck size={16} /></span><p>{t('onboarding.webPoint1')}</p></div>
                <div className="wob-point"><span className="wob-point-ic"><Trophy size={16} /></span><p>{t('onboarding.webPoint2')}</p></div>
                <div className="wob-point"><span className="wob-point-ic"><Users size={16} /></span><p>{t('onboarding.webPoint3')}</p></div>
              </div>
            </section>
          )}

          {step === 1 && (
            <section className="wob-step" aria-labelledby="wob-title">
              <h1 id="wob-title" tabIndex={-1} ref={headingRef} className="wob-title">{t('onboarding.webStep1Title')}</h1>
              <p className="wob-lead">{t('onboarding.webStep1Lead')}</p>
              <div className="wob-features">
                {FEATURES.map((f) => {
                  const Icon = f.icon;
                  return (
                    <div key={f.key} className="wob-feature">
                      <span className="wob-feature-ic"><Icon size={17} /></span>
                      <b>{t(`onboarding.${f.key}Title`)}</b>
                      <p>{t(`onboarding.${f.key}Text`)}</p>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {step === 2 && (
            <section className="wob-step" aria-labelledby="wob-title">
              <h1 id="wob-title" tabIndex={-1} ref={headingRef} className="wob-title">{t('onboarding.webStep2Title')}</h1>
              <p className="wob-lead">{t('onboarding.webStep2Lead')}</p>
              <div className="wob-two">
                <div className="wob-card">
                  <span className="wob-card-ic"><Compass size={18} /></span>
                  <h2>{t('onboarding.webWebTitle')}</h2>
                  <p>{t('onboarding.webWebText')}</p>
                </div>
                <div className="wob-card wob-card-accent">
                  <span className="wob-card-ic"><Download size={18} /></span>
                  <h2>{t('onboarding.webDeskTitle')}</h2>
                  <p>{t('onboarding.webDeskText')}</p>
                  <a
                    className="btn btn-primary btn-sm wob-download"
                    href={RELEASES_URL}
                    target="_blank"
                    rel="noreferrer"
                    onClick={(e) => openExternal(RELEASES_URL, e)}
                  >
                    <Download size={13} /> {t('onboarding.webDownload')} <ExternalLink size={12} />
                  </a>
                </div>
              </div>
              <div className="wob-pwa" role="note">
                <span className="wob-pwa-ic" aria-hidden="true"><Smartphone size={16} /></span>
                <div className="wob-pwa-copy">
                  <b>{t('onboarding.webPwaTitle')}</b>
                  <p>{t('onboarding.webPwaText')}</p>
                </div>
                {pwa.canInstall && !pwa.standalone && (
                  <button type="button" className="btn btn-ghost btn-sm wob-pwa-btn" onClick={() => { void pwa.promptInstall(); }}>
                    <Smartphone size={13} /> {t('onboarding.webPwaBtn')}
                  </button>
                )}
              </div>
              <p className="wob-note">{t('onboarding.webSyncNote')}</p>
            </section>
          )}

          {step === 3 && (
            <section className="wob-step" aria-labelledby="wob-title">
              <h1 id="wob-title" tabIndex={-1} ref={headingRef} className="wob-title">{t('onboarding.webStep3Title')}</h1>
              <p className="wob-lead">{t('onboarding.webStep3Lead')}</p>
              <ul className="wob-privacy">
                <li><Check size={14} aria-hidden="true" /><span>{t('onboarding.webPriv1')}</span></li>
                <li><Check size={14} aria-hidden="true" /><span>{t('onboarding.webPriv2')}</span></li>
                <li><Check size={14} aria-hidden="true" /><span>{t('onboarding.webPriv3')}</span></li>
                <li><Check size={14} aria-hidden="true" /><span>{t('onboarding.webPriv4')}</span></li>
              </ul>
              <div className="wob-legals">
                <LegalLink doc="privacy">{t('legal.privacy')}</LegalLink>
                <span aria-hidden="true">·</span>
                <LegalLink doc="terms">{t('legal.terms')}</LegalLink>
                <span aria-hidden="true">·</span>
                <LegalLink doc="claims">{t('legal.claims')}</LegalLink>
                <span aria-hidden="true">·</span>
                <LegalLink doc="support">{t('legal.support')}</LegalLink>
              </div>
              <div className="wob-quick">
                <span className="wob-quick-label">{t('onboarding.webQuick')}</span>
                <div className="wob-quick-links">
                  <button type="button" className="wob-chip" onClick={() => void finish('/lanzamientos')} disabled={busy}><Compass size={13} /> {t('onboarding.webGoReleases')}</button>
                  <button type="button" className="wob-chip" onClick={() => void finish('/playground')} disabled={busy}><Gamepad2 size={13} /> {t('onboarding.webGoPlayground')}</button>
                  <button type="button" className="wob-chip" onClick={() => void finish('/resenas')} disabled={busy}><MessageSquare size={13} /> {t('onboarding.webGoReviews')}</button>
                </div>
              </div>
            </section>
          )}

          {error && <div className="wob-error" role="alert">{error}</div>}
        </main>

        <footer className="wob-foot">
          <button
            type="button"
            className="btn btn-ghost wob-back"
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            disabled={step === 0 || busy}
          >
            <ArrowLeft size={14} /> {t('onboarding.webBack')}
          </button>
          <div className="wob-dots" aria-hidden="true">
            {Array.from({ length: TOTAL }).map((_, i) => <span key={i} className={`wob-dot${i === step ? ' is-on' : i < step ? ' is-done' : ''}`} />)}
          </div>
          <button type="button" className="btn btn-primary wob-next" onClick={next} disabled={busy}>
            {step === 0 ? t('onboarding.webStart') : step === TOTAL - 1 ? t('onboarding.webFinish') : t('onboarding.webNext')}
            <ArrowRight size={14} />
          </button>
        </footer>
        {replay && <p className="wob-replay-note">{t('onboarding.webReplayNote')}</p>}
      </div>
    </div>
  );
}
