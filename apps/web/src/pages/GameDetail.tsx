import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, ExternalLink } from 'lucide-react';
import { api } from '../api';
import { fmtDate, fmtHours, fmtMoney, pctLabel, timeAgo, steamCover2xUrl, steamHero2xUrl, steamHeroUrl } from '../format';
import { getLadder } from '../ladder';
import { AchMedal, Cover, Empty, Loader, Ring } from '../components/Bits';

export default function GameDetail() {
  const { appid } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const planRef = useRef<HTMLDivElement>(null);
  const wantPlan = params.get('plan') === '1';

  function load() {
    api(`/api/games/${appid}`).then((res) => {
      setD(res);
      setErr(null);
    }).catch((e) => setErr(e.message || 'Error'));
  }
  useEffect(() => { setD(null); setExpanded(false); load(); /* eslint-disable-next-line */ }, [appid]);

  useEffect(() => {
    if (d && wantPlan && planRef.current) {
      window.setTimeout(() => planRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
    }
  }, [d, wantPlan]);

  if (err) return (
    <div className="panel">
      <Empty title="No se pudo abrir este juego" text={err} action={<Link to="/juegos" className="btn btn-ghost btn-sm">Volver a Mis juegos</Link>} />
    </div>
  );
  if (!d) return <div className="page-loader"><Loader text="Abriendo el juego…" /></div>;

  const g = d.game;
  const ug = d.userGame;
  const comp = d.completion;
  const ach = d.achievements || [];
  const plan = d.plan || [];
  const visible = expanded ? ach : ach.slice(0, 10);
  const hasPlan = comp && plan.length > 0;
  const isPerfect = comp && comp.total > 0 && comp.earned === comp.total;

  const heroSources = [steamHero2xUrl(g.appid), steamHeroUrl(g.appid), g.heroImage, steamCover2xUrl(g.appid), g.headerImage].filter(Boolean) as string[];
  const heroStyle = { backgroundImage: `${heroSources.map((u) => `url("${u}")`).join(', ')}${heroSources.length ? ', ' : ''}linear-gradient(120deg, #24101A, #0E0609)` };

  return (
    <>
      <div className="crumbs">
        <button type="button" className="crumb-link" onClick={() => navigate('/juegos')}><ArrowLeft size={13} /> Mis juegos</button>
        <span className="tb-sep">/</span>
        <span className="crumb-here">{g.name}</span>
      </div>

      <section className="dossier-hero">
        <div className="hero-art" style={heroStyle} />
        <div className="hero-scrim" />
        <div className="dossier-content">
          <Cover appid={g.appid} name={g.name} iconUrl={g.iconUrl} headerImage={g.headerImage} className="dossier-cover" eager />
          <div className="dossier-main">
            <div className="dossier-tags">
              {(g.genres || []).map((x: string) => <span key={x} className="tag">{x}</span>)}
              {g.priceCents != null && <span className="tag gold">{g.priceCents === 0 ? 'GRATIS' : fmtMoney(g.priceCents, g.priceCurrency)}</span>}
            </div>
            <h1 className="dossier-title">{g.name}</h1>
            {g.shortDescription && <p className="dossier-desc">{g.shortDescription}</p>}
            <div className="dossier-meta">
              <span><b>{ug.playtimeHours > 0 ? `${fmtHours(ug.playtimeHours)} h` : '0 h'}</b> jugadas</span>
              <i />
              <span>{ug.lastPlayed ? `última vez ${timeAgo(ug.lastPlayed)}` : 'nunca jugado'}</span>
              {g.releaseDate && (<><i /><span>lanzamiento {g.releaseDate}</span></>)}
            </div>
          </div>
          <div className="dossier-comp">
            {comp ? (
              <Ring pct={comp.pct} size={104} stroke={7}>
                <b>{pctLabel(comp.pct)}</b>
                <span>{comp.earned}/{comp.total}</span>
              </Ring>
            ) : (
              <div className="no-comp"><span>—</span><small>SIN LOGROS</small></div>
            )}
          </div>
        </div>
      </section>

      <div className={`dossier-grid ${hasPlan ? '' : 'single'}`}>
        {hasPlan && (
          <aside className="panel plan-panel" ref={planRef} id="plan">
            <div className="panel-head">
              <div>
                <div className="kicker">RUTA AL 100%</div>
                <h2 className="panel-title">Plan de logros</h2>
              </div>
              <span className="tag gold">FALTAN {plan.length}</span>
            </div>
            <p className="panel-sub">Ordenados del más fácil al más raro para llegar al 100%.</p>
            <div className={`plan-list ${plan.length > 8 ? 'scroll' : ''}`}>
              {plan.map((p: any, i: number) => {
                const lad = getLadder(p.globalPercent);
                return (
                  <div className="plan-row" key={p.apiname}>
                    <span className="plan-idx">{String(i + 1).padStart(2, '0')}</span>
                    <AchMedal iconUrl={p.iconGrayUrl || p.iconUrl || null} percent={p.globalPercent} unlocked={false} size={34} />
                    <div className="plan-info">
                      <div className="plan-name">{p.name}</div>
                      <div className="plan-desc">{p.hidden ? 'Logro oculto: sigue jugando para descubrirlo.' : (p.description || 'Sin descripción')}</div>
                    </div>
                    <div className="plan-side">
                      <span className="rarity" style={{ color: lad.color }}>{p.globalPercent != null ? `${pctLabel(p.globalPercent)} · ${lad.label.toLowerCase()}` : lad.label}</span>
                      <a className="plan-link" href={`https://steamcommunity.com/app/${g.appid}/guides/?searchText=${encodeURIComponent(p.name)}`} target="_blank" rel="noreferrer" title="Buscar guía en Steam"><ExternalLink size={13} /></a>
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="note">La rareza es el porcentaje global de jugadores que tiene cada logro. El plan prioriza los más comunes para que avances rápido.{plan.length > 8 ? ' Desliza la lista para ver todos.' : ''}</p>
          </aside>
        )}

        <section className="panel ach-panel">
          <div className="panel-head">
            <div>
              <div className="kicker">COLECCIÓN</div>
              <h2 className="panel-title">Logros {ach.length > 0 ? <span className="pt-count">({ach.length})</span> : null}</h2>
            </div>
            <div className="ach-head-meta">
              {ach.length > 0 && (() => { const pend = Math.max(0, ach.length - (comp?.earned ?? 0)); return <span className="mono-dim">{comp?.earned ?? 0} DESBLOQUEADOS · {pend} {pend === 1 ? 'PENDIENTE' : 'PENDIENTES'}</span>; })()}
              {isPerfect ? <span className="tag gold">★ 100% · PLATINO</span> : comp && <span className="tag gold">{pctLabel(comp.pct)}</span>}
            </div>
          </div>

          {ach.length === 0 ? (
            <Empty title="Sin logros para mostrar" text="Este juego no tiene logros, o tu perfil no permite leerlos." />
          ) : (
            <>
              <div className="ach-grid">
                {visible.map((a: any) => {
                  const lad = getLadder(a.globalPercent);
                  return (
                    <div className={`ach-card ${a.unlocked ? '' : 'locked'}`} key={a.apiname}>
                      <AchMedal iconUrl={a.unlocked ? (a.iconUrl || null) : (a.hidden ? null : (a.iconGrayUrl || a.iconUrl || null))} percent={a.globalPercent} unlocked={a.unlocked} size={40} />
                      <div className="ach-info">
                        <div className="ach-name">{a.unlocked ? a.name : (a.hidden ? 'Logro oculto' : a.name)}</div>
                        <div className="ach-desc">{a.unlocked ? (a.description || 'Sin descripción') : (a.hidden ? 'Sigue jugando para descubrirlo.' : (a.description || 'Sin descripción'))}</div>
                        <div className="ach-meta">
                          {a.globalPercent != null && <span className="rarity" style={{ color: lad.color }}>{pctLabel(a.globalPercent)}</span>}
                          {a.unlocked
                            ? <span className="ach-when"><Check size={11} /> {a.unlockTime ? fmtDate(a.unlockTime) : 'Desbloqueado'}</span>
                            : <span className="ach-when muted">Bloqueado</span>}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              {ach.length > 10 && (
                <button className="btn btn-ghost btn-sm ach-more" onClick={() => setExpanded((v) => !v)}>
                  {expanded ? 'Ver menos' : <>Ver los {ach.length} logros <ArrowRight size={13} /></>}
                </button>
              )}
            </>
          )}
        </section>
      </div>
    </>
  );
}
