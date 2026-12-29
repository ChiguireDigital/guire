import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Check, RefreshCw, ShieldCheck } from 'lucide-react';
import { api } from '../api';
import { errorText as apiErrorText } from '../errors';
import { useApp } from '../store';
import { useI18n } from '../i18n';
import { Logo } from '../components/Bits';
import { isWebApp } from '../version';
import WebOnboarding from './WebOnboarding';

const STEPS = [
  { at: 0, key: 'onboarding.step1' },
  { at: 10, key: 'onboarding.step2' },
  { at: 20, key: 'onboarding.step3' },
  { at: 28, key: 'onboarding.step4' },
  { at: 70, key: 'onboarding.step5' },
  { at: 94, key: 'onboarding.step6' },
];

/** Route `/onboarding`: first-run welcome guide on the web, Steam sync progress on desktop. */
export default function Onboarding() {
  return isWebApp() ? <WebOnboarding /> : <DesktopSyncOnboarding />;
}

function DesktopSyncOnboarding() {
  const { me, refreshMe, toast } = useApp();
  const { t } = useI18n();
  const navigate = useNavigate();
  const [status, setStatus] = useState<any>({ status: me?.user?.syncStatus, progress: me?.user?.syncProgress || 0, message: me?.user?.syncMessage, error: me?.user?.syncError });
  const [retrying, setRetrying] = useState(false);
  const timer = useRef<any>(null);
  const started = useRef(false);
  const isDemo = me?.user?.isDemo;

  useEffect(() => {
    if (isDemo) { navigate('/', { replace: true }); return; }
    if (!started.current) {
      started.current = true;
      if (!me?.user?.syncStatus || me?.user?.syncStatus === 'idle') {
        api('/api/sync', { method: 'POST' }).catch(() => {});
      }
    }
    let stop = false;
    async function tick() {
      try {
        const s = await api('/api/sync/status');
        if (stop) return;
        setStatus(s);
        if (s.status === 'done') {
          await refreshMe();
          if (!stop) navigate('/', { replace: true });
          return;
        }
        if (s.status === 'error') return;
      } catch { /* retry */ }
      if (!stop) timer.current = window.setTimeout(tick, 1200);
    }
    tick();
    return () => { stop = true; window.clearTimeout(timer.current); };
  }, [isDemo, navigate, refreshMe, me?.user?.syncStatus]);

  async function retry() {
    setRetrying(true);
    try {
      await api('/api/sync', { method: 'POST' });
      setStatus({ status: 'running', progress: 0, message: 'Retrying' });
      window.setTimeout(async () => {
        try {
          const s = await api('/api/sync/status');
          setStatus(s);
          if (s.status === 'running') {
            const poll = async () => {
              const st = await api('/api/sync/status');
              setStatus(st);
              if (st.status === 'running') window.setTimeout(poll, 1200);
              else if (st.status === 'done') { await refreshMe(); navigate('/', { replace: true }); }
            };
            window.setTimeout(poll, 900);
          }
        } catch { /* noop */ }
        setRetrying(false);
      }, 600);
    } catch (e: any) {
      toast(apiErrorText(e, t, 'onboarding.retryError'), 'err');
      setRetrying(false);
    }
  }

  const isError = status.status === 'error';
  const progress = isError ? 110 : Number(status.progress || 0);
  const pct = isError ? 0 : Math.min(100, progress);
  const currentStep = [...STEPS].reverse().find((s) => progress >= s.at) || STEPS[0];
  const serverError = String(status.error || '');
  const isPrivateError = status.errorCode === 'private_profile' || /privad|private/i.test(serverError);
  // The server reports sync errors in English; show the localized explanation instead of the raw message.
  const errorText = isPrivateError ? t('errors.privateProfile') : t('onboarding.errorDefault');

  return (
    <div className="onboarding-page">
      <div className="ob-panel">
        <div className="ob-top">
          <Logo size={36} withText />
          <span className="tag">{t('onboarding.tag')}</span>
        </div>

        {!isError ? (
          <>
            <div className="kicker" style={{ marginTop: 26 }}>{t('onboarding.kicker')}</div>
            <h1 className="ob-title">{t('onboarding.title')}</h1>
            <p className="ob-lead">{t('onboarding.lead')}</p>
            <div className="ob-progress">
              <div className="ob-track"><div className="ob-fill" style={{ width: `${Math.max(4, pct)}%` }} /></div>
              <div className="ob-progress-row">
                <span className="ob-msg">{retrying ? t('onboarding.retrying') : (progress > 0 ? t(currentStep.key) : t('onboarding.starting'))}</span>
                <span className="ob-pct">{pct}%</span>
              </div>
            </div>
            <div className="ob-steps">
              {STEPS.map((s, i) => {
                const done = progress > (STEPS[i + 1]?.at ?? 100);
                const current = !done && progress >= s.at;
                return (
                  <div key={s.key} className={`ob-step ${done ? 'done' : current ? 'cur' : ''}`}>
                    <span className="ob-step-ic">{done ? <Check size={11} /> : current ? <span className="mini-spinner" /> : String(i + 1).padStart(2, '0')}</span>
                    <span>{t(s.key)}</span>
                  </div>
                );
              })}
            </div>
            <div className="ob-note"><ShieldCheck size={13} /> {t('onboarding.note')}</div>
          </>
        ) : (
          <>
            <div className="ob-error-ic"><AlertTriangle size={24} /></div>
            <h1 className="ob-title">{t('onboarding.errorTitle')}</h1>
            <p className="ob-lead">{errorText}</p>
            <div className="ob-help">
              <div className="kicker">{t('onboarding.helpKicker')}</div>
              <ol>
                <li>{t('onboarding.help1')}</li>
                <li>{t('onboarding.help2')}</li>
                <li>{t('onboarding.help3')}</li>
                <li>{t('onboarding.help4')}</li>
                <li>{t('onboarding.help5')}</li>
              </ol>
            </div>
            <div className="ob-actions">
              <button className="btn btn-primary" onClick={retry} disabled={retrying}><RefreshCw size={14} className={retrying ? 'spin' : ''} /> {retrying ? t('onboarding.retrying') : t('onboarding.retry')}</button>
              <button className="btn btn-ghost" onClick={async () => { await api('/api/auth/logout', { method: 'POST' }); await refreshMe(); navigate('/login'); }}>{t('onboarding.switchAccount')}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
