import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, BookOpen, Bug, Check, Download, ExternalLink, Heart, LogOut, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import { api } from '../api';
import { useApp } from '../store';
import { fmtDate, fmtMoney, timeAgo } from '../format';
import { Avatar, CountryFlag, Logo } from '../components/Bits';
import { useUpdate, updateButtonLabel, updateStatusText } from '../update';
import { APP_VERSION, REPO_URL, RELEASES_URL } from '../version';

const GUIDE_URL = `${REPO_URL}/blob/main/docs/GUIA.md`;
const fmtInt = (n: number) => new Intl.NumberFormat('es-PE').format(Math.max(0, Math.round(Number(n) || 0)));
function limaTime(iso?: string): string {
  if (!iso) return '19:00';
  try {
    return new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
  } catch { return '19:00'; }
}

export default function SettingsPage() {
  const { me, refreshMe, toast, openSupport, openFeedback } = useApp();
  const navigate = useNavigate();
  const [syncing, setSyncing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [supportInfo, setSupportInfo] = useState<any>(null);
  const [usage, setUsage] = useState<any>(null);
  const [usageLoading, setUsageLoading] = useState(false);
  const [usageError, setUsageError] = useState<string | null>(null);
  const user = me.user;
  const cloud = me.cloud || {};
  const { supported: updateSupported, state: updateState, busy: updateBusy, checkAndUpdate } = useUpdate();
  const updatePhase = updateState.phase;

  useEffect(() => {
    let alive = true;
    api('/api/support/info').then((d) => { if (alive) setSupportInfo(d); }).catch(() => { if (alive) setSupportInfo({ configured: false }); });
    return () => { alive = false; };
  }, []);

  const loadUsage = useCallback(async () => {
    setUsageLoading(true);
    setUsageError(null);
    try {
      const d = await api('/api/usage');
      if (d?.ok) setUsage(d);
      else { setUsage(null); setUsageError(d?.error || 'No se pudo consultar el uso del servicio.'); }
    } catch (e: any) {
      setUsageError(e.message || 'No se pudo consultar el uso del servicio.');
    } finally {
      setUsageLoading(false);
    }
  }, []);

  useEffect(() => { loadUsage(); }, [loadUsage]);

  async function syncNow() {
    if (user.isDemo) { toast('La cuenta demo no se sincroniza con Steam'); return; }
    setSyncing(true);
    try {
      await api('/api/sync', { method: 'POST' });
      await refreshMe();
      navigate('/onboarding');
    } catch (e: any) {
      toast(e.message || 'No se pudo sincronizar', 'err');
      setSyncing(false);
    }
  }

  async function logout() {
    setBusy('logout');
    try { await api('/api/auth/logout', { method: 'POST' }); await refreshMe(); navigate('/login'); } catch { setBusy(null); }
  }

  async function enterDemo() {
    setBusy('demo');
    try {
      await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
      await api('/api/auth/demo', { method: 'POST' });
      await refreshMe();
      navigate('/');
      toast('Estás en la cuenta demo');
    } catch (e: any) { toast(e.message || 'Error', 'err'); setBusy(null); }
  }

  async function deleteAccount() {
    if (!window.confirm('¿Seguro que quieres eliminar tu cuenta de Güire y todos tus datos guardados? Esta acción no se puede deshacer.')) return;
    setBusy('delete');
    try {
      await api('/api/account', { method: 'DELETE' });
      await refreshMe();
      navigate('/login');
      toast('Cuenta y datos eliminados');
    } catch (e: any) { toast(e.message || 'Error', 'err'); setBusy(null); }
  }

  const supportTotal = Number(me.supportTotalCents || 0);
  const cloudLabel = user.isDemo ? '—' : cloud.linked ? 'Activa' : cloud.enabled ? 'No vinculada' : 'No disponible';
  const supportMethods = supportInfo ? [
    supportInfo.yape && 'Yape', supportInfo.plin && 'Plin', supportInfo.paypal && 'PayPal', supportInfo.kofi && 'Ko-fi',
  ].filter(Boolean) as string[] : [];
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

  const usageLimit = Number(usage?.limit || 100000);
  const usageUsed = Number(usage?.used || 0);
  const usageRemaining = Math.max(0, usageLimit - usageUsed);
  const usageUsedPct = Math.min(100, (usageUsed / usageLimit) * 100);
  const usageRemainingPct = Math.max(0, 100 - usageUsedPct);
  const usagePctLabel = usageRemainingPct >= 99.95 ? '100%' : `${usageRemainingPct < 10 ? usageRemainingPct.toFixed(1) : Math.round(usageRemainingPct)}%`;

  return (
    <>
      <header className="masthead">
        <div>
          <div className="kicker">SISTEMA · AJUSTES</div>
          <h1 className="mast-title">Ajustes</h1>
          <p className="mast-sub">Cuenta, aplicación, uso del servicio y soporte</p>
        </div>
        <div className="mast-side">
          <span className="tag">GÜIRE {APP_VERSION}</span>
        </div>
      </header>

      <div className="settings-layout">
        <section className="panel set-panel">
          <div className="panel-head">
            <div>
              <div className="kicker">01 — CUENTA</div>
              <h2 className="panel-title">Cuenta de Steam</h2>
            </div>
            <span className="tag">{user.isDemo ? 'DEMO' : 'CONECTADA'}</span>
          </div>
          <div className="account-id">
            <Avatar name={user.personaName || '?'} url={user.avatarUrl} size={54} />
            <div style={{ minWidth: 0 }}>
              <div className="account-name">{user.personaName || 'Steam User'}</div>
              <div className="account-sub">{user.isDemo ? 'Cuenta de demostración con datos de ejemplo' : 'Cuenta de Steam conectada'}</div>
            </div>
          </div>
          <dl className="kv">
            <div><dt>STEAMID64</dt><dd><code>{user.steamid64}</code></dd></div>
            <div><dt>PAÍS</dt><dd>{user.country ? <CountryFlag code={user.country} showName /> : '—'}</dd></div>
            <div><dt>CUENTA CREADA</dt><dd>{user.accountCreated ? fmtDate(user.accountCreated) : '—'}</dd></div>
            <div><dt>NIVEL DE STEAM</dt><dd>{user.steamLevel ?? '—'}</dd></div>
            <div><dt>ÚLTIMA SINCRONIZACIÓN</dt><dd>{user.lastSyncAt ? timeAgo(user.lastSyncAt) : '—'}</dd></div>
            <div><dt>ESTADO DE SINCRONIZACIÓN</dt><dd>{user.syncStatus === 'running' ? `Sincronizando ${user.syncProgress}%` : user.syncStatus === 'error' ? 'Error' : user.lastSyncAt ? 'Al día' : 'Pendiente'}</dd></div>
            <div><dt>SINCRONIZACIÓN EN LA NUBE</dt><dd className={cloud.linked ? 'kv-ok' : ''}>{cloudLabel}</dd></div>
            <div><dt>APOYO AL PROYECTO</dt><dd>{user.supporter ? `Sí${supportTotal ? ` · ${fmtMoney(supportTotal)}` : ''}` : 'No'}</dd></div>
          </dl>
          {user.syncError && <div className="alert warn" style={{ marginTop: 12 }}>{user.syncError}</div>}
          <div className="panel-actions">
            <button className="btn btn-accent" onClick={syncNow} disabled={syncing || user.isDemo}>
              <RefreshCw size={13} className={syncing ? 'spin' : ''} /> {syncing ? 'Sincronizando…' : 'Sincronizar ahora'}
            </button>
            {user.profileUrl && <a className="btn btn-ghost" href={user.profileUrl} target="_blank" rel="noreferrer">Ver perfil en Steam <ExternalLink size={12} /></a>}
          </div>
          {user.isDemo ? (
            <p className="fineprint">La cuenta demo no se sincroniza con Steam: sus datos son de ejemplo para probar todas las funciones.</p>
          ) : (
            <p className="fineprint">
              {cloud.linked
                ? 'Tus horas por día y juego se sincronizan entre tus dispositivos.'
                : 'Inicia sesión con Steam para activar la sincronización entre tus dispositivos.'}
            </p>
          )}
        </section>

        <section className="panel set-panel support-panel">
          <div className="panel-head">
            <div>
              <div className="kicker gold">02 — APOYO</div>
              <h2 className="panel-title">Apoyar a Güire</h2>
            </div>
            <span className="tag gold">OPCIONAL</span>
          </div>
          {user.supporter ? (
            <>
              <div className="plan-now"><b>Gracias por tu apoyo.</b><span>{supportTotal ? `Llevas ${fmtMoney(supportTotal)} en aportes` : 'Tu apoyo ayuda a mantener Güire'}</span></div>
              <p className="set-text">Todas las funciones siguen disponibles para todos. Tu aporte ayuda a mantener el proyecto.</p>
              <button className="btn btn-gold" onClick={openSupport} disabled={supportInfo ? !supportConfigured : false}><Heart size={13} fill="currentColor" /> Apoyar de nuevo</button>
            </>
          ) : (
            <>
              <p className="set-text">Güire es gratuito y todas las funciones están disponibles. Si quieres apoyar el proyecto, puedes hacerlo mediante los medios publicados.</p>
              <div className="support-mini-list">
                {supportConfigured ? (
                  supportMethods.map((m) => <span key={m} className="support-chip">{m}</span>)
                ) : (
                  <span className="fineprint">{supportInfo ? 'Medios de apoyo: próximamente.' : 'Consultando medios de apoyo…'}</span>
                )}
              </div>
              <button className="btn btn-gold" onClick={openSupport} disabled={supportInfo ? !supportConfigured : false}><Heart size={13} fill="currentColor" /> Apoyar al proyecto</button>
            </>
          )}
          <p className="fineprint">El apoyo es opcional y no desbloquea funciones.</p>
        </section>

        <section className="panel set-panel update-panel">
          <div className="panel-head">
            <div>
              <div className="kicker">03 — ACTUALIZACIONES</div>
              <h2 className="panel-title">Versión y actualizaciones</h2>
            </div>
            <span className="tag">v{APP_VERSION}</span>
          </div>
          {updateSupported ? (
            <>
              <p className="set-text">Güire comprueba si hay una versión nueva, la descarga firmada desde GitHub Releases, la instala y se reinicia. Tus datos y tu sesión se conservan.</p>
              <div className={`update-state phase-${updatePhase}`} aria-live="polite">
                <div className="us-head">
                  <span className="mono-label">Canal estable</span>
                  <span className="us-version">v{APP_VERSION} instalada</span>
                </div>
                <p className="us-detail">{updateStatusText(updateState)}</p>
                {updatePhase === 'downloading' && (
                  <div className="update-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={updateState.progress || 0}>
                    <i style={{ width: `${updateState.progress || 0}%` }} />
                  </div>
                )}
              </div>
              <div className="panel-actions">
                <button className="btn btn-accent" onClick={checkAndUpdate} disabled={updateBusy}>
                  {updateIcon} {updateButtonLabel(updateState)}
                </button>
                <a className="btn btn-ghost" href={RELEASES_URL} target="_blank" rel="noreferrer">Notas de versión <ExternalLink size={12} /></a>
              </div>
            </>
          ) : (
            <>
              <p className="set-text">La app de escritorio para Windows se actualiza desde la propia aplicación con descargas firmadas desde GitHub Releases.</p>
              <div className="panel-actions">
                <a className="btn btn-accent" href={RELEASES_URL} target="_blank" rel="noreferrer"><Download size={13} /> Descargar app para Windows</a>
                <a className="btn btn-ghost" href={REPO_URL} target="_blank" rel="noreferrer">Ver repositorio <ExternalLink size={12} /></a>
              </div>
            </>
          )}
          <p className="fineprint">Las actualizaciones se verifican con firma Ed25519 antes de instalarse.</p>
        </section>

        <section className="panel set-panel usage-panel" aria-live="polite">
          <div className="panel-head">
            <div>
              <div className="kicker">04 — USO DEL SERVICIO</div>
              <h2 className="panel-title">Solicitudes diarias</h2>
            </div>
            <span className="tag">PLAN GRATUITO</span>
          </div>
          <p className="set-text">Güire funciona con el plan gratuito de Cloudflare, que permite hasta 100 000 solicitudes al día. El contador se reinicia a medianoche UTC (19:00 en Perú).</p>
          <div className="usage-box">
            {usage ? (
              <>
                <div className="usage-top">
                  <div className="usage-big">
                    <span className="usage-pct">{usagePctLabel}</span>
                    <span className="usage-cap">disponible hoy</span>
                  </div>
                  <div className="usage-numbers">
                    <span><b>{fmtInt(usageUsed)}</b> usadas de {fmtInt(usageLimit)}</span>
                    <span>Quedan <b>{fmtInt(usageRemaining)}</b> solicitudes</span>
                  </div>
                </div>
                <div className={`usage-bar ${usageRemainingPct < 15 ? 'is-low' : ''}`} role="progressbar" aria-label="Solicitudes disponibles hoy" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(usageRemainingPct)}>
                  <i style={{ width: `${usageRemainingPct}%` }} />
                </div>
                <div className="usage-foot">
                  <span>Se reinicia a las {limaTime(usage.resetAt)} (hora Perú)</span>
                  <span className="mono-dim">{usage.day} UTC</span>
                </div>
              </>
            ) : usageError ? (
              <div className="usage-error"><AlertCircle size={15} /><span>{usageError}</span></div>
            ) : (
              <div className="usage-loading"><span className="mini-spinner" /> Consultando uso…</div>
            )}
          </div>
          <div className="panel-actions">
            <button className="btn btn-ghost" onClick={loadUsage} disabled={usageLoading}>
              <RefreshCw size={13} className={usageLoading ? 'spin' : ''} /> {usageLoading ? 'Actualizando…' : 'Actualizar uso'}
            </button>
          </div>
        </section>

        <section className="panel set-panel">
          <div className="panel-head">
            <div>
              <div className="kicker">05 — PRIVACIDAD</div>
              <h2 className="panel-title">Privacidad en Steam</h2>
            </div>
          </div>
          <p className="set-text">Güire solo lee datos públicos de Steam. Para que la sincronización funcione, tu perfil debe estar público:</p>
          <ol className="steps">
            <li><span>01</span><p>Steam → tu nombre → <b>Ver perfil</b> → <b>Editar perfil</b>.</p></li>
            <li><span>02</span><p>En <b>Privacidad</b>, pon <b>Mi perfil</b> en <b>Público</b>.</p></li>
            <li><span>03</span><p>En la misma página, pon <b>Detalles del juego</b> en <b>Público</b>.</p></li>
          </ol>
          <div className="panel-actions">
            <a className="btn btn-ghost" href="https://steamcommunity.com/my/edit/settings" target="_blank" rel="noreferrer">Abrir ajustes de privacidad de Steam <ExternalLink size={12} /></a>
          </div>
          <p className="fineprint">Güire nunca pide tu contraseña: el inicio de sesión usa Steam OpenID y solo se leen datos públicos de tu perfil.</p>
        </section>

        <section className="panel set-panel help-panel">
          <div className="panel-head">
            <div>
              <div className="kicker">06 — AYUDA</div>
              <h2 className="panel-title">Ayuda y comentarios</h2>
            </div>
          </div>
          <p className="set-text">Si algo no funciona como esperabas o tienes una sugerencia, envíanos un reporte. Puedes describir el problema y adjuntar una captura de pantalla.</p>
          <div className="panel-actions">
            <button className="btn btn-accent" onClick={openFeedback}><Bug size={13} /> Reportar un problema</button>
            <a className="btn btn-ghost" href={GUIDE_URL} target="_blank" rel="noreferrer"><BookOpen size={13} /> Guía de uso <ExternalLink size={12} /></a>
          </div>
          <p className="fineprint">Los reportes se envían junto con la versión de la app y tu SteamID si tienes sesión iniciada.</p>
        </section>

        <section className="panel set-panel set-panel-wide">
          <div className="panel-head">
            <div>
              <div className="kicker">07 — SESIÓN</div>
              <h2 className="panel-title">Sesión y datos</h2>
            </div>
          </div>
          <p className="set-text">Tu sesión se guarda en este equipo y se borra al cerrar sesión. La biblioteca se guarda localmente; solo las horas por día y juego se sincronizan entre tus dispositivos.</p>
          <div className="panel-actions">
            <button className="btn btn-ghost" onClick={logout} disabled={busy === 'logout'}><LogOut size={13} /> {busy === 'logout' ? 'Cerrando…' : 'Cerrar sesión'}</button>
            {!user.isDemo && <button className="btn btn-ghost" onClick={enterDemo} disabled={busy === 'demo'}><Sparkles size={13} /> {busy === 'demo' ? 'Entrando…' : 'Probar cuenta demo'}</button>}
            {!user.isDemo && (
              <button className="btn btn-danger" onClick={deleteAccount} disabled={busy === 'delete'}>
                <Trash2 size={13} /> {busy === 'delete' ? 'Eliminando…' : 'Eliminar mi cuenta y datos'}
              </button>
            )}
          </div>
          <p className="fineprint">Al eliminar la cuenta se borran los datos locales y los de sincronización en la nube.</p>
        </section>

        <footer className="settings-about">
          <Logo size={28} withText />
          <div>
            <p className="set-text">Güire {APP_VERSION} · Aplicación de escritorio para tu biblioteca de Steam.</p>
            <p className="fineprint">
              Software libre bajo licencia <a className="set-link" href="https://www.gnu.org/licenses/gpl-3.0.html" target="_blank" rel="noreferrer">GNU GPL v3</a>. Código fuente en <a className="set-link" href={REPO_URL} target="_blank" rel="noreferrer">github.com/ChiguireDigital/guire</a>. Hecho por Chigüire.
            </p>
            <p className="fineprint">Güire no está afiliado a Valve ni a Steam. Steam es una marca de Valve Corporation.</p>
          </div>
        </footer>
      </div>
    </>
  );
}
