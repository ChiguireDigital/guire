import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, Check, Download, ExternalLink, Heart, LogOut, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import { api } from '../api';
import { useApp } from '../store';
import { fmtDate, fmtMoney, timeAgo } from '../format';
import { Avatar, CountryFlag, Logo } from '../components/Bits';
import { useUpdate, updateButtonLabel, updateStatusText } from '../update';
import { APP_VERSION, REPO_URL, RELEASES_URL } from '../version';

export default function SettingsPage() {
  const { me, refreshMe, toast, openSupport } = useApp();
  const navigate = useNavigate();
  const [syncing, setSyncing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const user = me.user;
  const cloud = me.cloud || {};
  const { supported: updateSupported, state: updateState, busy: updateBusy, checkAndUpdate } = useUpdate();
  const updatePhase = updateState.phase;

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
          <div className="kicker">SISTEMA · AJUSTES</div>
          <h1 className="mast-title">Ajustes</h1>
          <p className="mast-sub">Cuenta, nube, actualizaciones, apoyo al creador y privacidad</p>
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
            <div><dt>ESTADO DEL SYNC</dt><dd>{user.syncStatus === 'running' ? `Sincronizando ${user.syncProgress}%` : user.syncStatus === 'error' ? 'Error' : user.lastSyncAt ? 'Al día' : 'Pendiente'}</dd></div>
            <div><dt>SINCRONIZACIÓN EN LA NUBE</dt><dd className={cloud.linked ? 'kv-ok' : ''}>{cloudLabel}</dd></div>
            <div><dt>APOYO AL CREADOR</dt><dd>{user.supporter ? `Sí${supportTotal ? ` · ${fmtMoney(supportTotal)}` : ''}` : 'Aún no'}</dd></div>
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
                ? 'Tus horas por día se sincronizan entre tus dispositivos con Güire Cloud, sin duplicar deltas.'
                : 'Inicia sesión con Steam para vincular la sincronización en la nube entre tus dispositivos.'}
            </p>
          )}
        </section>

        <section className="panel set-panel support-panel">
          <div className="panel-head">
            <div>
              <div className="kicker gold">02 — APOYO</div>
              <h2 className="panel-title">Apoyar a Güire</h2>
            </div>
            <span className="tag gold">GRATIS PARA SIEMPRE</span>
          </div>
          {user.supporter ? (
            <>
              <div className="plan-now"><b>¡Gracias por apoyar!</b><span>{supportTotal ? `Llevas ${fmtMoney(supportTotal)} en apoyos` : 'Eres parte de Güire'}</span></div>
              <p className="set-text">Tu apoyo mantiene el proyecto vivo. Todas las funciones siguen libres para ti y para todos.</p>
              <button className="btn btn-gold" onClick={openSupport}><Heart size={13} fill="currentColor" /> Apoyar de nuevo</button>
            </>
          ) : (
            <>
              <p className="set-text">Güire es gratis y sin planes: horas por día, semana, mes y año, logros y comparación de bibliotecas están disponibles para todos. Si te sirve, puedes apoyar al creador de forma opcional.</p>
              <ul className="check-list">
                <li>Todas las funciones libres, sin candados</li>
                <li>Sin publicidad ni suscripciones</li>
                <li>Apoyo voluntario para mantener el proyecto</li>
              </ul>
              <button className="btn btn-gold" onClick={openSupport}><Heart size={13} fill="currentColor" /> Apoyar al creador</button>
            </>
          )}
          <p className="fineprint">Las donaciones son opcionales y no desbloquean nada: todo ya es tuyo. Los métodos disponibles se muestran en el modal de apoyo.</p>
        </section>

        <section className="panel set-panel update-panel">
          <div className="panel-head">
            <div>
              <div className="kicker">03 — ACTUALIZACIONES</div>
              <h2 className="panel-title">Actualizaciones y versión</h2>
            </div>
            <span className="tag">v{APP_VERSION}</span>
          </div>
          {updateSupported ? (
            <>
              <p className="set-text">Güire se actualiza desde la propia app: comprueba GitHub Releases, descarga la versión firmada, la instala y se reinicia. Tus datos y tu sesión se conservan.</p>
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
              <p className="set-text">Estás usando Güire en el navegador. La app de escritorio para Windows se actualiza sola desde la propia aplicación con descargas firmadas desde GitHub Releases.</p>
              <div className="panel-actions">
                <a className="btn btn-accent" href={RELEASES_URL} target="_blank" rel="noreferrer"><Download size={13} /> Descargar app para Windows</a>
                <a className="btn btn-ghost" href={REPO_URL} target="_blank" rel="noreferrer">Ver repositorio <ExternalLink size={12} /></a>
              </div>
            </>
          )}
          <p className="fineprint">Las actualizaciones se verifican con firma Ed25519 antes de instalarse. También puedes descargar el instalador manualmente desde GitHub Releases.</p>
        </section>

        <section className="panel set-panel">
          <div className="panel-head">
            <div>
              <div className="kicker">04 — PRIVACIDAD</div>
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
          <p className="fineprint">Güire nunca pide tu contraseña: el inicio de sesión usa Steam OpenID. La clave de API de Steam vive solo en el servidor; la app instalada no necesita configurar ninguna clave.</p>
        </section>

        <section className="panel set-panel">
          <div className="panel-head">
            <div>
              <div className="kicker">05 — SESIÓN</div>
              <h2 className="panel-title">Sesión y datos</h2>
            </div>
          </div>
          <p className="set-text">Tu sesión se guarda en una cookie segura de este equipo. Al cerrar sesión se borra de este dispositivo. Tu biblioteca local vive en tu carpeta de usuario y solo se comparten con la nube las horas por día y juego.</p>
          <div className="panel-actions">
            <button className="btn btn-ghost" onClick={logout} disabled={busy === 'logout'}><LogOut size={13} /> {busy === 'logout' ? 'Cerrando…' : 'Cerrar sesión'}</button>
            {!user.isDemo && <button className="btn btn-ghost" onClick={enterDemo} disabled={busy === 'demo'}><Sparkles size={13} /> {busy === 'demo' ? 'Entrando…' : 'Probar cuenta demo'}</button>}
          </div>
          {!user.isDemo && (
            <button className="btn-text-danger" onClick={deleteAccount} disabled={busy === 'delete'}>
              <Trash2 size={13} /> {busy === 'delete' ? 'Eliminando…' : 'Eliminar mi cuenta y datos'}
            </button>
          )}
        </section>

        <footer className="settings-about">
          <Logo size={28} withText />
          <div>
            <p className="set-text">Güire {APP_VERSION} · Steam olvida tus horas, pero no tus logros. Recuperamos lo que Steam recuerda y guardamos lo que olvida. Gratis, sin planes ni candados.</p>
            <p className="fineprint">
              Software libre bajo licencia <a className="set-link" href="https://www.gnu.org/licenses/gpl-3.0.html" target="_blank" rel="noreferrer">GNU GPL v3</a>. Código fuente en <a className="set-link" href={REPO_URL} target="_blank" rel="noreferrer">github.com/ChiguireDigital/guire</a>. Hecho por Diego Mayora (ChiguireDigital).
            </p>
            <p className="fineprint">Güire no está afiliado a Valve ni a Steam. Steam es una marca de Valve Corporation. Los datos de Steam se muestran «tal cual» según la Steam Web API.</p>
          </div>
        </footer>
      </div>
    </>
  );
}
