import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Check, RefreshCw, ShieldCheck } from 'lucide-react';
import { api } from '../api';
import { useApp } from '../store';
import { Logo } from '../components/Bits';

const STEPS = [
  { at: 0, label: 'Conectando con tu perfil de Steam' },
  { at: 10, label: 'Leyendo tu biblioteca y tus horas' },
  { at: 20, label: 'Recuperando insignias y amigos' },
  { at: 28, label: 'Sincronizando logros y rarezas' },
  { at: 70, label: 'Actualizando precios, géneros y portadas' },
  { at: 94, label: 'Guardando tu primer snapshot diario' },
];

export default function Onboarding() {
  const { me, refreshMe, toast } = useApp();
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
      } catch { /* reintentar */ }
      if (!stop) timer.current = window.setTimeout(tick, 1200);
    }
    tick();
    return () => { stop = true; window.clearTimeout(timer.current); };
  }, [isDemo, navigate, refreshMe, me?.user?.syncStatus]);

  async function retry() {
    setRetrying(true);
    try {
      await api('/api/sync', { method: 'POST' });
      setStatus({ status: 'running', progress: 0, message: 'Reintentando…' });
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
        } catch {}
        setRetrying(false);
      }, 600);
    } catch (e: any) {
      toast(e.message || 'No se pudo reintentar', 'err');
      setRetrying(false);
    }
  }

  const isError = status.status === 'error';
  const progress = isError ? 110 : Number(status.progress || 0);
  const pct = isError ? 0 : Math.min(100, progress);

  return (
    <div className="onboarding-page">
      <div className="ob-panel">
        <div className="ob-top">
          <Logo size={30} withText />
          <span className="tag">PRIMER SYNC</span>
        </div>

        {!isError ? (
          <>
            <div className="kicker" style={{ marginTop: 26 }}>PREPARANDO TU ARCHIVO</div>
            <h1 className="ob-title">Estamos preparando tu historia gamer</h1>
            <p className="ob-lead">Leyendo tus datos públicos de Steam. Puede tardar un par de minutos si tu biblioteca es grande: los logros y precios se sincronizan uno a uno con cuidado.</p>
            <div className="ob-progress">
              <div className="ob-track"><div className="ob-fill" style={{ width: `${Math.max(4, pct)}%` }} /></div>
              <div className="ob-progress-row">
                <span className="ob-msg">{status.message || 'Iniciando…'}</span>
                <span className="ob-pct">{pct}%</span>
              </div>
            </div>
            <div className="ob-steps">
              {STEPS.map((s, i) => {
                const done = progress > (STEPS[i + 1]?.at ?? 100);
                const current = !done && progress >= s.at;
                return (
                  <div key={i} className={`ob-step ${done ? 'done' : current ? 'cur' : ''}`}>
                    <span className="ob-step-ic">{done ? <Check size={11} /> : current ? <span className="mini-spinner" /> : String(i + 1).padStart(2, '0')}</span>
                    <span>{s.label}</span>
                  </div>
                );
              })}
            </div>
            <div className="ob-note"><ShieldCheck size={13} /> Solo leemos datos públicos con tu permiso. Tu contraseña de Steam nunca pasa por Güire.</div>
          </>
        ) : (
          <>
            <div className="ob-error-ic"><AlertTriangle size={24} /></div>
            <h1 className="ob-title">No pudimos leer tu biblioteca</h1>
            <p className="ob-lead">{status.error || 'Tu perfil de Steam está en privado. Para que Güire pueda sincronizar tus juegos y logros, necesitas hacerlos públicos.'}</p>
            <div className="ob-help">
              <div className="kicker">CÓMO PONERLO PÚBLICO EN STEAM</div>
              <ol>
                <li>Abre Steam → tu nombre → <b>Ver perfil</b> → <b>Editar perfil</b>.</li>
                <li>Entra en <b>Privacidad</b> y pon <b>Mi perfil</b> en <b>Público</b>.</li>
                <li>En esa misma página, pon <b>Detalles del juego</b> en <b>Público</b>.</li>
                <li>Guarda los cambios y pulsa «Reintentar sincronización».</li>
              </ol>
            </div>
            <div className="ob-actions">
              <button className="btn btn-primary" onClick={retry} disabled={retrying}><RefreshCw size={14} className={retrying ? 'spin' : ''} /> {retrying ? 'Reintentando…' : 'Reintentar sincronización'}</button>
              <button className="btn btn-ghost" onClick={async () => { await api('/api/auth/logout', { method: 'POST' }); await refreshMe(); navigate('/login'); }}>Usar otra cuenta</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
