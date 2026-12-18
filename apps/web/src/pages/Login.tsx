import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Lock, Monitor } from 'lucide-react';
import { api } from '../api';
import { useApp } from '../store';
import { Cover, Logo } from '../components/Bits';
import { initials } from '../format';

const FEATURES = [
  ['01', 'Historia', 'Logros por año, platinos, antigüedad y amigos: lo que Steam ya recuerda de ti, ordenado y bonito.'],
  ['02', 'En vivo', 'Tiempo jugado por día, semana, mes y año, con el top 5 de juegos de cada intervalo.'],
  ['03', 'Logros', 'Casi 100%, platinos por año y plan de logros completo para llegar al 100%.'],
  ['04', 'Bibliotecas', 'Compara con tus amigos: todos los juegos en común con horas y trofeos de cada uno.'],
] as const;

const SHELF = [
  { appid: 1145360, name: 'Hades' },
  { appid: 1245620, name: 'ELDEN RING' },
  { appid: 730, name: 'Counter-Strike 2' },
  { appid: 292030, name: 'The Witcher 3' },
  { appid: 413150, name: 'Stardew Valley' },
];

export default function Login() {
  const { refreshMe, toast } = useApp();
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
      toast(e.message || 'No se pudo entrar en modo demo', 'err');
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <section className="auth-left">
        <div className="auth-brand"><Logo size={32} withText /></div>
        <div className="auth-copy">
          <div className="kicker">STEAM · LOGROS · HISTORIA</div>
          <h1 className="auth-title">Tu historia gamer,<br /><span>año a año.</span></h1>
          <p className="auth-lead">Steam olvida tus horas, pero no tus logros. <b>Güire</b> recupera lo que Steam ya recuerda de tu cuenta y guarda lo que olvida, desde hoy y para siempre.</p>
        </div>

        <div className="auth-features">
          {FEATURES.map(([n, k, t]) => (
            <div className="af" key={n}>
              <span className="af-n">{n}</span>
              <div>
                <div className="af-k">{k}</div>
                <p>{t}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="auth-shelf" aria-hidden="true">
          <div className="shelf-row">
            {SHELF.map((g, i) => (
              <Cover key={g.appid} appid={g.appid} name={g.name} className={`shelf-cover s${i}`} eager />
            ))}
          </div>
          <div className="shelf-cap"><span>214 JUEGOS</span><span>UNA SOLA HISTORIA</span></div>
        </div>

        <div className="auth-foot">Güire no está afiliado a Valve ni a Steam. Steam es una marca de Valve Corporation.</div>
      </section>

      <section className="auth-right">
        <div className="auth-panel">
          <div className="kicker">ACCESO</div>
          <h2 className="auth-h2">Empieza tu historia</h2>
          <p className="auth-p">Conecta tu cuenta de Steam o explora primero con una cuenta de demostración.</p>

          {error === 'steam' && (
            <div className="alert err">No se pudo completar el inicio de sesión con Steam. Inténtalo de nuevo.</div>
          )}

          {localAccounts.length > 0 && (
            <div className="local-accounts">
              <div className="la-title"><Monitor size={12} /> Detectamos {localAccounts.length === 1 ? 'una cuenta de Steam' : `${localAccounts.length} cuentas de Steam`} en esta PC</div>
              {(showAllAccounts ? localAccounts : localAccounts.slice(0, 4)).map((ac: any) => (
                <a key={ac.steamid64} href="/api/auth/steam" className="la-item">
                  <span className="la-avatar">{initials(ac.personaName || ac.accountName || '?')}</span>
                  <span className="la-info">
                    <b>{ac.personaName || 'Cuenta de Steam'}</b>
                    <small>{ac.active ? 'Sesión activa en Steam ahora' : ac.mostRecent ? 'Último acceso en esta PC' : 'Cuenta de Steam'}</small>
                  </span>
                  {ac.active && <span className="la-live"><span className="live-dot" /> En línea</span>}
                  <ArrowRight size={13} />
                </a>
              ))}
              {localAccounts.length > 4 && (
                <button type="button" className="link-btn la-more" onClick={() => setShowAllAccounts((v) => !v)}>
                  {showAllAccounts ? 'Ver menos cuentas' : `Ver las ${localAccounts.length} cuentas`}
                </button>
              )}
              <div className="la-note">Elige tu cuenta: Steam te pedirá confirmar con OpenID. Güire nunca ve tu contraseña.</div>
            </div>
          )}

          <a href="/api/auth/steam" className="btn btn-primary steam-btn">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="1.6" /><circle cx="15.5" cy="8.5" r="2.4" stroke="currentColor" strokeWidth="1.6" /><path d="M4.5 14.5l6 2.5" stroke="currentColor" strokeWidth="1.6" /><circle cx="12.5" cy="17.5" r="2.2" stroke="currentColor" strokeWidth="1.6" /><path d="M13.8 10.5l-2.6 4.6" stroke="currentColor" strokeWidth="1.6" /></svg>
            Iniciar sesión con Steam <ArrowRight size={15} />
          </a>
          <div className="login-or"><span>o</span></div>
          <button type="button" className="btn btn-ghost btn-block" onClick={enterDemo} disabled={busy}>
            {busy ? 'Preparando demo…' : 'Explorar con cuenta demo'}
          </button>
          <p className="fineprint">La cuenta demo trae años de historial de ejemplo, 214 juegos, logros y amigos para que pruebes todo: horas, logros y comparación de bibliotecas.</p>
          <div className="auth-trust"><Lock size={12} /> Login con Steam OpenID · Solo lectura · Nunca vemos tu contraseña</div>
          <div className="auth-card-foot">100% gratis para siempre · sin planes ni candados</div>
        </div>
      </section>
    </div>
  );
}
