import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, BookOpen, Bug, Check, Download, ExternalLink, FileDown, FolderOpen, Gamepad2, Heart, Languages, LogOut, Mail, RefreshCw, Share, Smartphone, Sparkles, Trash2, Upload } from 'lucide-react';
import { invoke } from '@tauri-apps/api/core';
import { api } from '../api';
import { errorText } from '../errors';
import { openExternal } from '../external';
import { useApp } from '../store';
import { useI18n, LANGS } from '../i18n';
import type { Lang } from '../i18n';
import { fmtDate, fmtMoney, timeAgo } from '../format';
import { Avatar, CountryFlag, Logo } from '../components/Bits';
import { isTauriApp, useUpdate, updateButtonLabel, updateStatusText } from '../update';
import { APP_VERSION, WEB_VERSION, displayVersion, REPO_URL, RELEASES_URL, isWebApp } from '../version';
import ImportModal from '../components/ImportModal';
import ConfirmDialog from '../components/ConfirmDialog';
import { LegalLink, SupportEmailLink } from '../components/LegalLink';
import { SUPPORT_EMAIL } from '../legal';
import { usePwaInstall } from '../components/PwaInstall';

const GUIDE_URL = `${REPO_URL}/blob/main/docs/GUIA.md`;

export default function SettingsPage() {
  const { me, refreshMe, toast, openSupport, openFeedback } = useApp();
  const { t, lang, setLang, langLabel, timezone, systemTimezone, timezoneCustom, setTimezone } = useI18n();
  const navigate = useNavigate();
  const [syncing, setSyncing] = useState(false);
  const [timezoneSaving, setTimezoneSaving] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [supportInfo, setSupportInfo] = useState<any>(null);
  const [widgetEnabled, setWidgetEnabled] = useState(true);
  const [widgetSaving, setWidgetSaving] = useState(false);
  const [autostartEnabled, setAutostartEnabled] = useState(true);
  const [autostartSaving, setAutostartSaving] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const pwa = usePwaInstall();
  const [pwaIosHelp, setPwaIosHelp] = useState(false);
  const showPwaCard = isWebApp() && !pwa.standalone && (pwa.canInstall || pwa.ios);
  const [exporting, setExporting] = useState<string | null>(null);
  const [backups, setBackups] = useState<any | null>(null);
  const [backupsLoading, setBackupsLoading] = useState(false);
  const [backupRestoreTarget, setBackupRestoreTarget] = useState<any | null>(null);
  const [restoringBackup, setRestoringBackup] = useState(false);
  const tauri = isTauriApp();
  const user = me.user;
  const cloud = me.cloud || {};
  const { supported: updateSupported, state: updateState, busy: updateBusy, checkAndUpdate } = useUpdate();
  const updatePhase = updateState.phase;
  const timezones = useMemo(() => {
    let list: string[] = [];
    try {
      const anyIntl: any = Intl as any;
      if (typeof anyIntl.supportedValuesOf === 'function') list = anyIntl.supportedValuesOf('timeZone') as string[];
    } catch { /* fall back to the common list below */ }
    if (!list.length) {
      list = [
        'America/Lima', 'America/Bogota', 'America/Caracas', 'America/Santiago', 'America/Buenos_Aires',
        'America/Sao_Paulo', 'America/Mexico_City', 'America/New_York', 'America/Chicago', 'America/Los_Angeles',
        'Europe/London', 'Europe/Madrid', 'Europe/Paris', 'Europe/Berlin', 'Asia/Kolkata', 'Asia/Shanghai',
        'Asia/Tokyo', 'Australia/Sydney', 'UTC',
      ];
    }
    const set = new Set(list);
    for (const extra of [systemTimezone, timezone]) if (extra) set.add(extra);
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [systemTimezone, timezone]);

  async function changeTimezone(value: string) {
    if (timezoneSaving) return;
    setTimezoneSaving(true);
    try {
      await setTimezone(value === '__system__' ? '' : value);
      toast(t('settings.timezoneSaved'), 'ok');
    } catch {
      toast(t('settings.timezoneError'), 'err');
    } finally {
      setTimezoneSaving(false);
    }
  }

  const loadBackups = useCallback(async () => {
    setBackupsLoading(true);
    try {
      const res = await api('/api/backups', { fresh: true });
      setBackups(res);
    } catch { /* keep the previous list */ }
    finally { setBackupsLoading(false); }
  }, []);

  useEffect(() => { void loadBackups(); }, [loadBackups]);

  async function restoreBackupNow(backup: any) {
    if (!backup || restoringBackup) return;
    setRestoringBackup(true);
    try {
      await api('/api/backups/restore', { method: 'POST', body: { name: backup.name, confirm: backup.name } });
      setBackupRestoreTarget(null);
      toast(t('settings.backupRestored'), 'ok');
      window.setTimeout(() => window.location.reload(), 500);
    } catch (e: any) {
      toast(errorText(e, t, 'settings.backupRestoreError'), 'err');
      setRestoringBackup(false);
      setBackupRestoreTarget(null);
      void loadBackups();
    }
  }

  useEffect(() => {
    let alive = true;
    api('/api/support/info').then((d) => { if (alive) setSupportInfo(d); }).catch(() => { if (alive) setSupportInfo({ configured: false }); });
    fetch('/api/prefs', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (alive && typeof d?.widgetEnabled === 'boolean') setWidgetEnabled(d.widgetEnabled); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!tauri) return;
    let alive = true;
    invoke<boolean>('get_autostart')
      .then((v) => { if (alive) setAutostartEnabled(!!v); })
      .catch(() => { /* keep the default (enabled) */ });
    return () => { alive = false; };
  }, [tauri]);

  async function toggleWidget() {
    if (widgetSaving) return;
    const next = !widgetEnabled;
    setWidgetEnabled(next);
    setWidgetSaving(true);
    try {
      const res = await api('/api/prefs', { method: 'POST', body: { widgetEnabled: next }, fresh: true });
      if (typeof res?.widgetEnabled === 'boolean') setWidgetEnabled(res.widgetEnabled);
    } catch (e: any) {
      setWidgetEnabled(!next);
      toast(errorText(e, t, 'common.error'), 'err');
    } finally {
      setWidgetSaving(false);
    }
  }

  async function toggleAutostart() {
    if (autostartSaving) return;
    const next = !autostartEnabled;
    setAutostartEnabled(next);
    setAutostartSaving(true);
    try {
      const res = await invoke<boolean>('set_autostart', { enabled: next });
      setAutostartEnabled(!!res);
    } catch {
      setAutostartEnabled(!next);
      toast(t('settings.startupError'), 'err');
    } finally {
      setAutostartSaving(false);
    }
  }

  async function syncNow() {
    if (user.isDemo) { toast(t('settings.demoToast')); return; }
    setSyncing(true);
    try {
      await api('/api/sync', { method: 'POST' });
      await refreshMe();
      navigate('/onboarding');
    } catch (e: any) {
      toast(errorText(e, t, 'settings.toastSyncError'), 'err');
      setSyncing(false);
    }
  }

  async function logout() {
    setBusy('logout');
    try { await api('/api/auth/logout', { method: 'POST' }); await refreshMe(); navigate('/login'); } catch { setBusy(null); }
  }

  async function exportData(format: 'csv' | 'json') {
    if (exporting) return;
    setExporting(format);
    try {
      const res = await fetch(`/api/export?format=${format}`, { credentials: 'include', cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const cd = res.headers.get('content-disposition') || '';
      const m = cd.match(/filename="([^"]+)"/);
      const filename = m ? m[1] : `guire-export.${format}`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      toast(t('settings.exportedToast', { name: filename }), 'ok');
    } catch {
      toast(t('settings.exportError'), 'err');
    } finally {
      setExporting(null);
    }
  }

  async function openDataFolder() {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('open_data_folder');
    } catch {
      toast(t('common.error'), 'err');
    }
  }

  async function deleteAccount() {
    setBusy('delete');
    try {
      await api('/api/account', { method: 'DELETE' });
      setConfirmDeleteOpen(false);
      await refreshMe();
      navigate('/login');
      toast(t('settings.deletedToast'));
    } catch (e: any) { toast(errorText(e, t, 'common.error'), 'err'); setBusy(null); }
  }

  const supportTotal = Number(me.supportTotalCents || 0);
  const cloudLabel = user.isDemo ? '—' : cloud.linked ? t('settings.cloudActive') : cloud.enabled ? t('settings.cloudUnlinked') : t('settings.cloudUnavailable');
  const supportMethods = supportInfo?.kofi ? ['Ko-fi'] : [];
  const supportConfigured = supportMethods.length > 0;

  const updateIcon = updatePhase === 'checking' || updatePhase === 'downloading'
    ? <RefreshCw size={13} className="spin" />
    : updatePhase === 'up-to-date'
      ? <Check size={13} />
      : updatePhase === 'error'
        ? <AlertCircle size={13} />
        : updatePhase === 'available' || updatePhase === 'restarting'
          ? <RefreshCw size={13} className={updatePhase === 'restarting' ? 'spin' : ''} />
          : <Download size={13} />;

  return (
    <>
      <header className="masthead">
        <div>
          <div className="kicker">{t('settings.kicker')}</div>
          <h1 className="mast-title">{t('settings.title')}</h1>
          <p className="mast-sub">{t('settings.sub')}</p>
        </div>
        <div className="mast-side">
          <span className="tag">{isWebApp() ? `WEB · v${WEB_VERSION}` : t('settings.tagVersion', { version: APP_VERSION })}</span>
        </div>
      </header>

      <div className="settings-layout">
        <section className="panel set-panel lang-panel">
          <div className="panel-head">
            <div>
              <div className="kicker">{t('settings.langKicker')}</div>
              <h2 className="panel-title">{t('settings.langTitle')}</h2>
            </div>
          </div>
          <div className="lang-row">
            <div className="lang-current">
              <b>{langLabel}</b>
              <span>{t('settings.langHint')}</span>
            </div>
            <label className="lang-select-wrap">
              <Languages size={14} />
              <select
                className="lang-select"
                value={lang}
                onChange={(e) => setLang(e.target.value as Lang)}
                aria-label={t('settings.langSelect')}
              >
                {LANGS.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
              </select>
            </label>
          </div>
          <div className="lang-row timezone-row">
            <div className="lang-current">
              <b>{t('settings.timezoneTitle')}</b>
              <span>{t('settings.timezoneHint')}</span>
            </div>
            <label className="lang-select-wrap">
              <Languages size={14} />
              <select
                className="lang-select"
                value={timezoneCustom ? timezone : '__system__'}
                onChange={(e) => { void changeTimezone(e.target.value); }}
                disabled={timezoneSaving}
                aria-label={t('settings.timezoneSelect')}
              >
                <option value="__system__">{t('settings.timezoneSystem', { tz: systemTimezone })}</option>
                {timezones.map((tz) => <option key={tz} value={tz}>{tz}</option>)}
              </select>
            </label>
          </div>
        </section>

        {showPwaCard && (
          <section className="panel set-panel pwa-panel">
            <div className="panel-head">
              <div>
                <div className="kicker">{t('mobile.installApp')}</div>
                <h2 className="panel-title">{t('mobile.installApp')}</h2>
              </div>
              <span className="tag gold"><Smartphone size={12} /> PWA</span>
            </div>
            <p className="set-text">{t('mobile.installHint')}</p>
            {pwa.ios && pwaIosHelp && (
              <ol className="steps pwa-ios-steps">
                <li><span>01</span><p><Share size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />{t('mobile.iosInstallStep1')}</p></li>
                <li><span>02</span><p>{t('mobile.iosInstallStep2')}</p></li>
                <li><span>03</span><p>{t('mobile.iosInstallStep3')}</p></li>
              </ol>
            )}
            <div className="panel-actions">
              <button
                type="button"
                className="btn btn-accent"
                onClick={() => { if (pwa.canInstall) { void pwa.promptInstall(); } else { setPwaIosHelp((v) => !v); } }}
                aria-expanded={pwa.ios ? pwaIosHelp : undefined}
              >
                <Smartphone size={13} /> {t('mobile.installApp')}
              </button>
            </div>
          </section>
        )}

        {tauri && (
        <section className="panel set-panel widget-panel">
          <div className="panel-head">
            <div>
              <div className="kicker">{t('widget.kicker')}</div>
              <h2 className="panel-title">{t('widget.title')}</h2>
            </div>
            <span className="tag gold"><Gamepad2 size={12} /> Alt+A</span>
          </div>
          <div className="lang-row">
            <div className="lang-current">
              <b>{t('widget.toggleLabel')}</b>
              <span>{t('widget.hint')}</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={widgetEnabled}
              aria-label={t('widget.toggleLabel')}
              className={`pref-switch ${widgetEnabled ? 'on' : ''}`}
              onClick={toggleWidget}
              disabled={widgetSaving}
            >
              <span className="pref-switch-knob" aria-hidden="true" />
              <span>{widgetEnabled ? t('widget.on') : t('widget.off')}</span>
            </button>
          </div>
        </section>

        )}

        {tauri && (
          <section className="panel set-panel startup-panel">
            <div className="panel-head">
              <div>
                <div className="kicker">{t('settings.startupKicker')}</div>
                <h2 className="panel-title">{t('settings.startupTitle')}</h2>
              </div>
            </div>
            <div className="lang-row">
              <div className="lang-current">
                <b>{t('settings.startupLabel')}</b>
                <span>{t('settings.startupHint')}</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={autostartEnabled}
                aria-label={t('settings.startupLabel')}
                className={`pref-switch ${autostartEnabled ? 'on' : ''}`}
                onClick={toggleAutostart}
                disabled={autostartSaving}
              >
                <span className="pref-switch-knob" aria-hidden="true" />
                <span>{autostartEnabled ? t('settings.startupOn') : t('settings.startupOff')}</span>
              </button>
            </div>
          </section>
        )}

        <section className="panel set-panel">
          <div className="panel-head">
            <div>
              <div className="kicker">{t('settings.accountKicker')}</div>
              <h2 className="panel-title">{t('settings.accountTitle')}</h2>
            </div>
            <span className="tag">{user.isDemo ? t('settings.tagDemo') : t('settings.tagConnected')}</span>
          </div>
          <div className="account-id">
            <Avatar name={user.personaName || '?'} url={user.avatarUrl} size={54} />
            <div style={{ minWidth: 0 }}>
              <div className="account-name">{user.personaName || t('shell.steamUser')}</div>
              <div className="account-sub">{user.isDemo ? t('settings.demoSub') : t('settings.connectedSub')}</div>
            </div>
          </div>
          <dl className="kv">
            <div><dt>{t('settings.steamId')}</dt><dd><code>{user.steamid64}</code></dd></div>
            <div><dt>{t('settings.country')}</dt><dd>{user.country ? <CountryFlag code={user.country} showName /> : '—'}</dd></div>
            <div><dt>{t('settings.created')}</dt><dd>{user.accountCreated ? fmtDate(user.accountCreated) : '—'}</dd></div>
            <div><dt>{t('settings.level')}</dt><dd>{user.steamLevel ?? '—'}</dd></div>
            <div><dt>{t('settings.lastSync')}</dt><dd>{user.lastSyncAt ? timeAgo(user.lastSyncAt, t) : '—'}</dd></div>
            <div><dt>{t('settings.syncState')}</dt><dd>{user.syncStatus === 'running' ? t('settings.syncingPct', { pct: user.syncProgress }) : user.syncStatus === 'error' ? t('settings.syncError') : user.lastSyncAt ? t('settings.syncUpToDate') : t('settings.syncPending')}</dd></div>
            <div><dt>{t('settings.cloudSync')}</dt><dd className={cloud.linked ? 'kv-ok' : ''}>{cloudLabel}</dd></div>
            <div><dt>{t('settings.supportStatus')}</dt><dd>{user.supporter ? `${t('settings.supportYes')}${supportTotal ? ` · ${fmtMoney(supportTotal)}` : ''}` : t('settings.supportNo')}</dd></div>
          </dl>
          {user.syncError && <div className="alert warn" style={{ marginTop: 12 }} title={user.syncError}>{user.isPrivate ? t('errors.privateProfile') : t('settings.syncError')}</div>}
          <div className="panel-actions">
            <button className="btn btn-accent" onClick={syncNow} disabled={syncing || user.isDemo}>
              <RefreshCw size={13} className={syncing ? 'spin' : ''} /> {syncing ? t('settings.syncing') : t('settings.syncNow')}
            </button>
            {user.profileUrl && <a className="btn btn-ghost" href={user.profileUrl} target="_blank" rel="noreferrer" onClick={(e) => openExternal(user.profileUrl, e)}>{t('settings.viewSteamProfile')} <ExternalLink size={12} /></a>}
          </div>
          {user.isDemo ? (
            <p className="fineprint">{t('settings.demoFineprint')}</p>
          ) : (
            <p className="fineprint">
              {cloud.linked ? t('settings.cloudLinkedFineprint') : t('settings.cloudUnlinkedFineprint')}
            </p>
          )}
        </section>

        <section className="panel set-panel support-panel">
          <div className="panel-head">
            <div>
              <div className="kicker gold">{t('settings.supportKicker')}</div>
              <h2 className="panel-title">{t('settings.supportTitle')}</h2>
            </div>
            <span className="tag gold">{t('settings.supportTag')}</span>
          </div>
          {user.supporter ? (
            <>
              <div className="plan-now"><b>{t('settings.supportThanks')}</b><span>{supportTotal ? t('settings.supportTotal', { amount: fmtMoney(supportTotal) }) : t('settings.supportHelps')}</span></div>
              <p className="set-text">{t('settings.supportTextThanks')}</p>
              <button className="btn btn-gold support-cta" onClick={openSupport} disabled={supportInfo ? !supportConfigured : false}><Heart size={15} fill="currentColor" /> {t('settings.supportAgain')}</button>
            </>
          ) : (
            <>
              <p className="set-text">{t('settings.supportText')}</p>
              <div className="support-mini-list">
                {supportConfigured ? (
                  supportMethods.map((m) => <span key={m} className="support-chip">{m}</span>)
                ) : (
                  <span className="fineprint">{supportInfo ? t('settings.supportSoon') : t('settings.supportLoading')}</span>
                )}
              </div>
              <button className="btn btn-gold support-cta" onClick={openSupport} disabled={supportInfo ? !supportConfigured : false}><Heart size={15} fill="currentColor" /> {t('settings.supportBtn')}</button>
            </>
          )}
          <p className="fineprint">{t('settings.supportFineprint')}</p>
        </section>

        <section className="panel set-panel update-panel">
          <div className="panel-head">
            <div>
              <div className="kicker">{t('settings.updateKicker')}</div>
              <h2 className="panel-title">{t('settings.updateTitle')}</h2>
            </div>
            <span className="tag">{isWebApp() ? `WEB · v${WEB_VERSION}` : `v${APP_VERSION}`}</span>
          </div>
          {updateSupported ? (
            <>
              <p className="set-text">{t('settings.updateText')}</p>
              <div className={`update-state phase-${updatePhase}`} aria-live="polite">
                <div className="us-head">
                  <span className="mono-label">{t('settings.stableChannel')}</span>
                  <span className="us-version">{t('settings.installedVersion', { version: displayVersion() })}</span>
                </div>
                <p className="us-detail">{updateStatusText(updateState, t)}</p>
                {(updatePhase === 'downloading' || updatePhase === 'restarting') && (
                  <div className="us-progress">
                    <div className="update-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={updatePhase === 'restarting' ? 100 : (updateState.progress || 0)}>
                      <i style={{ width: `${updatePhase === 'restarting' ? 100 : (updateState.progress || 0)}%` }} />
                    </div>
                    <span className="update-pct">{updatePhase === 'restarting' ? 100 : Math.round(updateState.progress || 0)}%</span>
                  </div>
                )}
                {updateState.notes && (updatePhase === 'update-available' || updatePhase === 'available') && (
                  <div className="update-notes">
                    <b>{t('update.notesTitle')}</b>
                    <p>{updateState.notes.replace(/^#+\s*/gm, '').trim().slice(0, 900)}</p>
                  </div>
                )}
              </div>
              <div className="panel-actions">
                <button className="btn btn-accent" onClick={checkAndUpdate} disabled={updateBusy}>
                  {updateIcon} {updateButtonLabel(updateState, t)}
                </button>
                <a className="btn btn-ghost" href={RELEASES_URL} target="_blank" rel="noreferrer" onClick={(e) => openExternal(RELEASES_URL, e)}>{t('settings.releaseNotes')} <ExternalLink size={12} /></a>
              </div>
            </>
          ) : (
            <>
              <p className="set-text">{t(isWebApp() ? 'settings.webUpdateText' : 'settings.desktopUpdateText')}</p>
              <div className="panel-actions">
                <a className="btn btn-accent" href={RELEASES_URL} target="_blank" rel="noreferrer" onClick={(e) => openExternal(RELEASES_URL, e)}><Download size={13} /> {t('settings.downloadWindows')}</a>
                <a className="btn btn-ghost" href={REPO_URL} target="_blank" rel="noreferrer" onClick={(e) => openExternal(REPO_URL, e)}>{t('settings.viewRepo')} <ExternalLink size={12} /></a>
              </div>
            </>
          )}
          <p className="fineprint">{t('settings.updateFineprint')}</p>
        </section>

        <section className="panel set-panel">
          <div className="panel-head">
            <div>
              <div className="kicker">{t('settings.privacyKicker')}</div>
              <h2 className="panel-title">{t('settings.privacyTitle')}</h2>
            </div>
          </div>
          <p className="set-text">{t('settings.privacyText')}</p>
          <ol className="steps">
            <li><span>01</span><p>{t('settings.privacyStep1')}</p></li>
            <li><span>02</span><p>{t('settings.privacyStep2')}</p></li>
            <li><span>03</span><p>{t('settings.privacyStep3')}</p></li>
            <li><span>04</span><p>{t('settings.privacyStep4')}</p></li>
          </ol>
          <div className="panel-actions">
            <a className="btn btn-ghost" href="https://steamcommunity.com/my/edit/settings" target="_blank" rel="noreferrer" onClick={(e) => openExternal('https://steamcommunity.com/my/edit/settings', e)}>{t('settings.openSteamPrivacy')} <ExternalLink size={12} /></a>
            <LegalLink doc="privacy" className="btn btn-ghost">{t('settings.privacyPolicy')} <ExternalLink size={12} /></LegalLink>
          </div>
          <p className="fineprint">{t('settings.privacyFineprint')}</p>
        </section>

        <section className="panel set-panel help-panel">
          <div className="panel-head">
            <div>
              <div className="kicker">{t('settings.helpKicker')}</div>
              <h2 className="panel-title">{t('settings.helpTitle')}</h2>
            </div>
          </div>
          <p className="set-text">{t('settings.helpText')}</p>
          <div className="panel-actions">
            <button className="btn btn-accent" onClick={openFeedback}><Bug size={13} /> {t('settings.reportProblem')}</button>
            <SupportEmailLink className="btn btn-ghost"><Mail size={13} /> {SUPPORT_EMAIL}</SupportEmailLink>
            {isWebApp() && (
              <button type="button" className="btn btn-ghost" onClick={() => navigate('/onboarding?replay=1')}><Sparkles size={13} /> {t('onboarding.webReplay')}</button>
            )}
            <a className="btn btn-ghost" href={GUIDE_URL} target="_blank" rel="noreferrer" onClick={(e) => openExternal(GUIDE_URL, e)}><BookOpen size={13} /> {t('settings.guide')} <ExternalLink size={12} /></a>
          </div>
          <p className="fineprint">{t('settings.helpFineprint')}</p>
          <div className="settings-legal-links">
            <LegalLink doc="privacy">{t('legal.privacy')}</LegalLink>
            <LegalLink doc="terms">{t('legal.terms')}</LegalLink>
            <LegalLink doc="claims">{t('legal.claims')}</LegalLink>
            <LegalLink doc="support">{t('legal.support')}</LegalLink>
          </div>
        </section>

        <section className="panel set-panel set-panel-wide">
          <div className="panel-head">
            <div>
              <div className="kicker">{t('settings.sessionKicker')}</div>
              <h2 className="panel-title">{t('settings.sessionTitle')}</h2>
            </div>
          </div>
          <p className="set-text">{t(isWebApp() ? 'settings.sessionTextWeb' : 'settings.sessionText')}</p>
          <div className="panel-actions">
            <button className="btn btn-ghost" onClick={logout} disabled={busy === 'logout'}><LogOut size={13} /> {busy === 'logout' ? t('settings.loggingOut') : t('settings.logout')}</button>
            {!user.isDemo && tauri && (
              <button className="btn btn-danger" onClick={() => setConfirmDeleteOpen(true)} disabled={busy === 'delete'}>
                <Trash2 size={13} /> {busy === 'delete' ? t('settings.deleting') : t('settings.deleteAccount')}
              </button>
            )}
          </div>
          <p className="fineprint">{t(isWebApp() ? 'settings.sessionFineprintWeb' : 'settings.sessionFineprint')}</p>
        </section>

        <section className="panel set-panel set-panel-wide data-panel">
          <div className="panel-head">
            <div>
              <div className="kicker">{t('settings.dataKicker')}</div>
              <h2 className="panel-title">{t('settings.dataTitle')}</h2>
            </div>
          </div>
          <p className="set-text">{t('settings.dataSub')}</p>
          <div className="panel-actions data-actions">
            <button type="button" className="btn btn-ghost" onClick={() => exportData('csv')} disabled={!!exporting}>
              <FileDown size={13} /> {exporting === 'csv' ? t('settings.exporting') : t('settings.exportCsv')}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => exportData('json')} disabled={!!exporting}>
              <FileDown size={13} /> {exporting === 'json' ? t('settings.exporting') : t('settings.exportJson')}
            </button>
            {tauri && (
              <button type="button" className="btn btn-accent" onClick={() => setImportOpen(true)}>
                <Upload size={13} /> {t('settings.importBtn')}
              </button>
            )}
            {tauri && (
              <button type="button" className="btn btn-ghost" onClick={openDataFolder}>
                <FolderOpen size={13} /> {t('settings.openDataFolder')}
              </button>
            )}
          </div>
          <p className="fineprint">{t('settings.dataHint')}</p>
          {tauri && (
          <div className="backups-block">
            <div className="backups-head">
              <div>
                <b>{t('settings.backupsTitle')}</b>
                <span className="fineprint">{t('settings.backupsHint')}</span>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => { void loadBackups(); }} disabled={backupsLoading}>
                {backupsLoading ? t('settings.backupsLoading') : t('settings.backupsRefresh')}
              </button>
            </div>
            {backups?.dir && <p className="fineprint mono-inline">{t('settings.backupsDir', { dir: backups.dir })}</p>}
            {backups?.items?.length ? (
              <>
                <p className="fineprint">{t('settings.backupsCount', { count: backups.items.length, date: fmtDate(backups.items[0].modifiedAt, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) })}</p>
                <ul className="backups-list">
                  {backups.items.map((b: any) => (
                    <li key={b.name} className="backup-row">
                      <span className={`tag${b.kind === 'auto' ? ' gold' : ''}`}>{t(`settings.backupKind.${b.kind}`)}</span>
                      <span className="backup-name" title={b.name}>
                        {fmtDate(b.modifiedAt, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })} · {Math.max(1, Math.round(Number(b.size || 0) / 1024))} KB
                      </span>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setBackupRestoreTarget(b)} disabled={!!user.isDemo}>
                        {t('settings.backupsRestore')}
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="fineprint">{backupsLoading ? t('settings.backupsLoading') : t('settings.backupsEmpty')}</p>
            )}
          </div>
          )}
        </section>

        <footer className="settings-about">
          <Logo size={34} withText />
          <div>
            <p className="set-text">{t(isWebApp() ? 'settings.aboutTextWeb' : 'settings.aboutText', { version: displayVersion() })}</p>
            <p className="fineprint">
              {t('settings.aboutLicensePrefix')} <a className="set-link" href="https://www.gnu.org/licenses/gpl-3.0.html" target="_blank" rel="noreferrer" onClick={(e) => openExternal('https://www.gnu.org/licenses/gpl-3.0.html', e)}>GNU GPL v3</a>. {t('settings.aboutSourcePrefix')} <a className="set-link" href={REPO_URL} target="_blank" rel="noreferrer" onClick={(e) => openExternal(REPO_URL, e)}>github.com/ChiguireDigital/guire</a>. <LegalLink doc="privacy" className="set-link">{t('settings.privacyPolicy')}</LegalLink>. {t('settings.aboutMadeBy')}
            </p>
            <p className="fineprint">{t('settings.aboutLegal')}</p>
          </div>
        </footer>
      </div>
      {importOpen && <ImportModal onClose={() => setImportOpen(false)} onImported={() => { void loadBackups(); }} />}
      {backupRestoreTarget && (
        <ConfirmDialog
          title={t('settings.backupRestoreTitle')}
          message={t('settings.backupRestoreMsg', {
            name: backupRestoreTarget.name,
            date: fmtDate(backupRestoreTarget.modifiedAt, { day: 'numeric', month: 'short', year: 'numeric' }),
          })}
          confirmLabel={t('settings.backupsRestore')}
          requireText={backupRestoreTarget.name}
          danger
          busy={restoringBackup}
          onConfirm={() => restoreBackupNow(backupRestoreTarget)}
          onCancel={() => setBackupRestoreTarget(null)}
        />
      )}
      {confirmDeleteOpen && (
        <ConfirmDialog
          title={t('settings.deleteAccount')}
          message={t('settings.confirmDelete')}
          confirmLabel={t('settings.deleteAccount')}
          danger
          requireText={t('settings.deleteConfirmWord')}
          busy={busy === 'delete'}
          onConfirm={deleteAccount}
          onCancel={() => setConfirmDeleteOpen(false)}
        />
      )}
    </>
  );
}
