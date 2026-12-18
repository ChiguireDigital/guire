import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Sparkles } from 'lucide-react';
import { api } from '../api';
import { fmtDate, fmtInt, pctLabel } from '../format';
import { Cover, Empty, Loader } from '../components/Bits';
import { YearBars } from '../components/Charts';

export default function AchievementsPage() {
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api('/api/achievements').then(setD).catch((e) => setErr(e.message || 'Error'));
  }, []);

  if (err) return <div className="panel"><Empty title="No se pudieron cargar tus logros" text={err} /></div>;
  if (!d) return <div className="page-loader"><Loader text="Contando tus logros…" /></div>;

  const t = d.totals;
  const byYear: any[] = d.byYear || [];
  const bestYear = byYear.length ? byYear.reduce((a, b) => (Number(b.count) > Number(a.count) ? b : a)) : null;
  const totalPlats = byYear.reduce((s, y) => s + Number(y.platinums || 0), 0);
  const yearsWithPlats = byYear.filter((y) => Number(y.platinums || 0) > 0).length;
  const avgPerYear = byYear.length ? Math.round(byYear.reduce((s, y) => s + Number(y.count || 0), 0) / byYear.length) : 0;

  return (
    <>
      <header className="masthead">
        <div>
          <div className="kicker">SECCIÓN 02 · LOGROS</div>
          <h1 className="mast-title">Logros</h1>
          <p className="mast-sub">Tu cazador de logros y completados</p>
        </div>
        <div className="mast-side">
          <span className="tag">{fmtInt(t.gamesWithAchievements)} JUEGOS CON LOGROS</span>
        </div>
      </header>

      <div className="ledger cols-3">
        <div className="led-cell">
          <span className="k">LOGROS DESBLOQUEADOS</span>
          <span className="v">{fmtInt(t.unlocked)}</span>
          <span className="s">en {fmtInt(t.gamesWithAchievements)} juegos con logros</span>
        </div>
        <div className="led-cell">
          <span className="k">JUEGOS PERFECTOS</span>
          <span className="v gold">{fmtInt(t.perfectGames)} <small>platinos</small></span>
          <span className="s">100% de logros completados</span>
        </div>
        <div className="led-cell">
          <span className="k">COMPLETADO MEDIO</span>
          <span className="v">{pctLabel(t.averageCompletion)}</span>
          <span className="s">promedio entre tus juegos con logros</span>
        </div>
      </div>

      <div className="ach-split">
        <section className="panel">
          <div className="panel-head">
            <div>
              <div className="kicker">A POCOS LOGROS</div>
              <h2 className="panel-title">Casi 100%</h2>
            </div>
            <span className="mono-dim">{d.nearComplete.length} JUEGOS</span>
          </div>
          {d.nearComplete.length === 0 ? (
            <Empty title="Nada casi al 100% todavía" text="Cuando te falten pocos logros en algún juego, aparecerá aquí." />
          ) : (
            <div className="near-list">
              {d.nearComplete.slice(0, 6).map((g: any) => (
                <div className="near-row" key={g.appid}>
                  <Cover appid={g.appid} name={g.name} iconUrl={g.iconUrl} headerImage={g.headerImage} className="c-md" />
                  <div className="near-info">
                    <div className="near-top">
                      <Link to={`/juegos/${g.appid}?plan=1`} className="near-name">{g.name}</Link>
                      <span className="near-pct">{pctLabel(g.pct)}</span>
                    </div>
                    <div className="bar-track"><i style={{ width: `${Math.max(3, g.pct)}%` }} /></div>
                    <div className="near-meta">
                      {g.earned}/{g.total} logros · falta{g.remaining === 1 ? '' : 'n'} {g.remaining}
                      {g.nextAchievement ? ` · siguiente: «${g.nextAchievement.name}»` : ''}
                    </div>
                  </div>
                  <Link to={`/juegos/${g.appid}?plan=1`} className="row-arrow" aria-label={`Ver plan de ${g.name}`}><ArrowRight size={15} /></Link>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="panel">
          <div className="panel-head">
            <div>
              <div className="kicker">100% COMPLETADOS</div>
              <h2 className="panel-title">Mis platinos</h2>
            </div>
            <span className="tag gold">★ {fmtInt(t.perfectGames)}</span>
          </div>
          {d.perfectGames.length === 0 ? (
            <Empty title="Aún no tienes platinos" text="El primer juego al 100% se llevará el sitio de honor aquí." />
          ) : (
            <div className="plat-list">
              {d.perfectGames.map((g: any) => (
                <Link to={`/juegos/${g.appid}`} key={g.appid} className="plat-row">
                  <Cover appid={g.appid} name={g.name} iconUrl={g.iconUrl} headerImage={g.headerImage} className="c-md" />
                  <span className="plat-info">
                    <span className="plat-name">{g.name}</span>
                    <span className="plat-meta">
                      {(g.earned ?? g.total)}/{g.total} logros · 100%{g.unlockTime ? ` · ${fmtDate(g.unlockTime, { month: 'short', year: 'numeric' })}` : ''}
                    </span>
                  </span>
                  <span className="plat-star" aria-hidden="true">★</span>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>

      <div className="ach-bottom">
        <section className="panel years-panel">
          <div className="panel-head">
            <div>
              <div className="kicker">TRAYECTORIA</div>
              <h2 className="panel-title">Logros por año</h2>
            </div>
            <span className="mono-dim">{byYear.length ? `${byYear[0].year} — ${byYear[byYear.length - 1].year}` : 'POR AÑO'}</span>
          </div>
          <div className="years-layout">
            <div className="years-chart">
              <YearBars data={byYear} currentYear={new Date().getFullYear()} big />
            </div>
            <aside className="years-side">
              <div className="ys-item">
                <span className="k">MEJOR AÑO</span>
                <span className="v">{bestYear ? bestYear.year : '—'}</span>
                <span className="s">{bestYear ? `${fmtInt(bestYear.count)} logros` : 'Sin datos'}</span>
              </div>
              <div className="ys-item">
                <span className="k">PLATINOS</span>
                <span className="v gold">{fmtInt(totalPlats)}</span>
                <span className="s">en {yearsWithPlats} año{yearsWithPlats === 1 ? '' : 's'}</span>
              </div>
              <div className="ys-item">
                <span className="k">PROMEDIO ANUAL</span>
                <span className="v">{fmtInt(avgPerYear)}</span>
                <span className="s">logros por año</span>
              </div>
              <p className="note">Cada barra cuenta los logros desbloqueados según la fecha de Steam. Pasa el cursor sobre el medallón ★ (o tócalo en pantallas táctiles) para ver los platinos de ese año.</p>
            </aside>
          </div>
        </section>

        <section className="panel games-ach-panel">
          <div className="panel-head">
            <div>
              <div className="kicker">ÍNDICE</div>
              <h2 className="panel-title">Juegos con logros</h2>
            </div>
            <Link to="/juegos" className="text-link">Ver todos <ArrowRight size={12} /></Link>
          </div>
          {d.games.length === 0 ? (
            <Empty icon={<Sparkles size={20} />} title="Aún no hay progreso de logros" text="Sincroniza tu cuenta para empezar a medir tus juegos." />
          ) : (
            <div className="index-table">
              <div className="it-head">
                <span>#</span><span>JUEGO</span><span className="it-barcol">PROGRESO</span><span className="num">LOGROS</span><span className="num">%</span>
              </div>
              {d.games.slice(0, 6).map((g: any, i: number) => (
                <Link key={g.appid} to={`/juegos/${g.appid}`} className="it-row">
                  <span className="it-idx">{String(i + 1).padStart(2, '0')}</span>
                  <span className="it-game">
                    <Cover appid={g.appid} name={g.name} iconUrl={g.iconUrl} headerImage={g.headerImage} className="c-xs" />
                    <span className="it-name">{g.name}</span>
                  </span>
                  <span className="it-barcol"><span className="bar-track"><i style={{ width: `${Math.max(3, Number(g.pct))}%` }} /></span></span>
                  <span className="num mono">{g.earned}/{g.total}</span>
                  <span className="num strong">{pctLabel(g.pct)}</span>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>
    </>
  );
}
