import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, ChevronLeft, ChevronRight, Lock, RefreshCw, Trophy } from 'lucide-react';
import { api } from '../api';
import { useApp } from '../store';
import {
  fmtDate, fmtHours, fmtInt, fmtMoney, pctLabel, timeAgo,
  steamCover2xUrl, steamCoverUrl, steamHero2xUrl, steamHeroUrl,
} from '../format';
import { getLadder } from '../ladder';
import { Cover, Empty, Loader, Ring } from '../components/Bits';
import { YearBars } from '../components/Charts';

type RangeKey = 'day' | 'week' | 'month' | 'year';
const RANGES: { key: RangeKey; tab: string; top: string; unit: string; bestLabel: string; avgLabel: string }[] = [
  { key: 'day', tab: 'Día', top: 'Top 5 de hoy', unit: 'hoy', bestLabel: 'Mejor día', avgLabel: 'Promedio diario' },
  { key: 'week', tab: 'Semana', top: 'Top 5 de la semana', unit: 'esta semana', bestLabel: 'Mejor semana', avgLabel: 'Promedio semanal' },
  { key: 'month', tab: 'Mes', top: 'Top 5 del mes', unit: 'este mes', bestLabel: 'Mejor mes', avgLabel: 'Promedio mensual' },
  { key: 'year', tab: 'Año', top: 'Top 5 del año', unit: 'este año', bestLabel: 'Mejor año', avgLabel: 'Promedio anual' },
];

/** Capa de fondo del carrusel «Casi 100%»: prueba fuentes de mayor a menor resolución y avisa cuando ya puede pintar. */
function NearBgLayer({ game, active, onReady }: { game: any; active: boolean; onReady: (appid: number) => void }) {
  const sources = useMemo(() => [
    steamHero2xUrl(game.appid), steamHeroUrl(game.appid), game.heroImage,
    steamCover2xUrl(game.appid), steamCoverUrl(game.appid), game.headerImage,
  ].filter(Boolean) as string[], [game.appid, game.heroImage, game.headerImage]);
  const [idx, setIdx] = useState(0);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => { setIdx(0); setLoaded(false); }, [game.appid, game.heroImage, game.headerImage]);
  const src = sources[idx] || null;
  useEffect(() => {
    if (!src) onReady(Number(game.appid));
  }, [src, game.appid, onReady]);
  const shown = active && (loaded || !src);
  return (
    <div className={`near-bg-layer ${shown ? 'on' : ''}`} data-appid={game.appid} data-src={src || ''} aria-hidden="true">
      {src ? (
        <img
          key={src}
          src={src}
          alt=""
          draggable={false}
          decoding="async"
          onLoad={() => { setLoaded(true); onReady(Number(game.appid)); }}
          onError={() => { setLoaded(false); setIdx((i) => i + 1); }}
        />
      ) : (
        <div className="near-bg-grad" />
      )}
    </div>
  );
}

export default function HomePage() {
  const { me, refreshMe, toast } = useApp();
  const navigate = useNavigate();
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [range, setRange] = useState<RangeKey>('month');
  const [nearIdx, setNearIdx] = useState(0);
  const [nearReady, setNearReady] = useState<Record<number, boolean>>({});
  const [shownNearIdx, setShownNearIdx] = useState(0);
  const user = me.user;

  const markNearReady = useCallback((appid: number) => {
    setNearReady((m) => (m[appid] ? m : { ...m, [appid]: true }));
  }, []);

  function load() {
    api('/api/dashboard').then((d) => { setData(d); setErr(null); }).catch((e) => setErr(e.message || 'Error al cargar'));
  }

  useEffect(() => {
    load();
    const t = window.setInterval(() => {
      if (me?.user?.syncStatus === 'running') { load(); refreshMe(); }
    }, 5000);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.supporter, user.syncStatus]);

  // El fondo del Casi 100% solo hace crossfade cuando la imagen del juego elegido ya está lista
  useEffect(() => {
    const list: any[] = data?.nearComplete || [];
    if (!list.length) return;
    const idx = ((nearIdx % list.length) + list.length) % list.length;
    const id = Number(list[idx]?.appid);
    if (nearReady[id] && shownNearIdx !== idx) setShownNearIdx(idx);
  }, [nearIdx, nearReady, data?.nearComplete, shownNearIdx]);

  async function retrySync() {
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

  if (err && !data) {
    return (
      <div className="panel">
        <Empty icon={<Lock size={22} />} title="No se pudo cargar tu dashboard" text={err} action={<button className="btn btn-primary" onClick={load}>Reintentar</button>} />
      </div>
    );
  }
  if (!data) return <div className="page-loader"><Loader text="Cargando tu historia…" /></div>;

  const { kpis, achievementsByYear, topGames, nearComplete, ranges = {} } = data;
  const isDemoAccount = user.isDemo;
  const firstYear = achievementsByYear.length ? achievementsByYear[0].year : null;
  const bestYear = achievementsByYear.length ? achievementsByYear.reduce((a: any, b: any) => (b.count > a.count ? b : a)) : null;
  const rangeMeta = RANGES.find((r) => r.key === range)!;
  const rangeData = ranges[range] || { points: [], hasData: false, current: null, stats: null };
  const cur = rangeData.current;
  const curPct = cur && cur.daysTotal > 0 ? Math.min(100, Math.round((cur.daysRegistered / cur.daysTotal) * 100)) : 0;
  const sinceLabel = data.trackedSince ? fmtDate(data.trackedSince, { day: 'numeric', month: 'short' }) : '';
  const rtop: any[] = cur?.topGames || [];
  const st: any = rangeData.stats;
  const freeCount = Number(kpis.freeGameCount || 0);
  const dayCount = Math.max(1, Math.floor((Date.now() / 1000 - user.createdAt) / 86400) + 1);

  // Juego estrella = el de más horas; su arte hero decora el spread principal
  const starGame = topGames?.[0] || null;
  const starArt = starGame ? [
    steamHero2xUrl(starGame.appid), steamHeroUrl(starGame.appid), starGame.heroImage, starGame.headerImage,
  ].filter(Boolean) as string[] : [];
  const starBg = starArt.length ? `${starArt.map((u) => `url("${u}")`).join(', ')}, linear-gradient(120deg, #2A0C15, #12070A)` : 'linear-gradient(120deg, #2A0C15, #12070A)';
  const stackCovers = topGames ? topGames.slice(0, 3).slice().reverse() : [];

  // Casi 100%
  const nearList: any[] = nearComplete || [];
  const activeIdx = nearList.length ? ((nearIdx % nearList.length) + nearList.length) % nearList.length : 0;
  const near0 = nearList[activeIdx] || null;
  const shownIdx = nearList.length ? Math.min(shownNearIdx, nearList.length - 1) : 0;
  const shownNearId = nearList.length ? Number(nearList[shownIdx]?.appid) : null;
  function stepNear(delta: number) {
    if (nearList.length) setNearIdx((i) => (i + delta + nearList.length) % nearList.length);
  }

  const ladder = near0?.nextAchievement?.globalPercent != null ? getLadder(near0.nextAchievement.globalPercent) : null;

  return (
    <>
      {user.isPrivate && !isDemoAccount && (
        <div className="alert warn">
          <Lock size={15} />
          <div>
            <b>Tu perfil de Steam está en privado.</b> Pon «Mi perfil» y «Detalles del juego» en Público para que Güire pueda leer tu biblioteca y logros.
            <button className="btn btn-sm btn-primary" style={{ marginLeft: 10 }} onClick={retrySync} disabled={syncing}><RefreshCw size={12} /> {syncing ? 'Reintentando…' : 'Reintentar sync'}</button>
          </div>
        </div>
      )}
      {user.syncStatus === 'running' && !isDemoAccount && (
        <div className="alert info">
          <span className="mini-spinner" /> Sincronizando tu biblioteca… {user.syncProgress}% · {user.syncMessage || 'trabajando'}
          <Link to="/onboarding" className="alert-link">Ver progreso</Link>
        </div>
      )}

      {/* Masthead */}
      <header className="masthead">
        <div>
          <div className="kicker">INICIO · RESUMEN</div>
          <h1 className="mast-title">Tu historia <em>gamer</em></h1>
          <div className="mast-sub">
            {isDemoAccount
              ? <><span className="dot demo" /> Modo demo · explora todas las funciones con datos de ejemplo</>
              : <><span className="dot live" /> Conectado con Steam · Día {dayCount} de tu historial · actualizado {timeAgo(user.lastSyncAt)}</>}
          </div>
        </div>
        <div className="mast-side">
          <span className="tag">{isDemoAccount ? 'CUENTA DEMO' : 'STEAM CONECTADO'}</span>
        </div>
      </header>

      {/* Spread héroe: cifra gigante + juego estrella con arte */}
      <section className={`home-hero ${starGame ? '' : 'solo'}`}>
        <div className="hero-numbers">
          <div className="kicker">TU BIBLIOTECA EN NÚMEROS</div>
          <div className="hero-big">
            <span className="hero-big-num">{fmtInt(Math.round(kpis.totalHours))}</span>
            <span className="hero-big-unit">h</span>
          </div>
          <div className="hero-big-cap">horas registradas en tu cuenta de Steam</div>
          <div className="hero-ledger">
            <div className="hl-item">
              <span className="k">JUEGOS</span>
              <span className="v">{fmtInt(Number(kpis.ownedGameCount ?? kpis.gameCount ?? 0))}</span>
              <span className="s">{freeCount > 0 ? <>de tu cuenta · <em>+{fmtInt(freeCount)} gratis jugados</em></> : 'de tu cuenta de Steam'}</span>
            </div>
            <div className="hl-item">
              <span className="k">LOGROS</span>
              <span className="v">{fmtInt(kpis.achievementsUnlocked)}</span>
              <span className="s">{firstYear ? <>con fecha desde <em>{firstYear}</em></> : 'sincronizando…'}</span>
            </div>
            <div className="hl-item">
              <span className="k">VALOR</span>
              <span className="v">{fmtMoney(kpis.libraryValueCents)}</span>
              <span className="s">precio en tienda{kpis.costPerHourCents > 0 ? <> · <em>{fmtMoney(kpis.costPerHourCents)}/h</em></> : ''}</span>
            </div>
          </div>
        </div>

        {starGame && (
          <Link to={`/juegos/${starGame.appid}`} className="hero-game">
            <div className="hero-game-art" style={{ backgroundImage: starBg }} />
            <div className="hero-game-shade" />
            <div className="hero-game-copy">
              <div className="kicker gold">TU JUEGO ESTRELLA</div>
              <div className="hero-game-name">{starGame.name}</div>
              <div className="hero-game-meta">
                <span><b>{fmtHours(starGame.playtimeHours)} h</b> jugadas</span>
                <i />
                <span><b>{starGame.sharePct}%</b> de tu tiempo</span>
                {starGame.completion && (
                  <>
                    <i />
                    <span><b>{starGame.completion.earned}/{starGame.completion.total}</b> logros · {pctLabel(starGame.completion.pct)}</span>
                  </>
                )}
              </div>
            </div>
            <div className="hero-covers" aria-hidden="true">
              {stackCovers.map((g: any, i: number) => (
                <Cover key={g.appid} appid={g.appid} name={g.name} iconUrl={g.iconUrl} headerImage={g.headerImage} className={`hc hc-${i}`} eager />
              ))}
            </div>
          </Link>
        )}
      </section>

      {/* Spread dividido: Tiempo jugado | Logros por año */}
      <section className="spread split-time">
        <div className="pane">
          <div className="pane-head">
            <div>
              <div className="kicker">ACTIVIDAD</div>
              <h2 className="pane-title">Tiempo jugado</h2>
            </div>
            <div className="tabs" role="tablist" aria-label="Intervalo de tiempo">
              {RANGES.map((r) => (
                <button key={r.key} role="tab" aria-selected={range === r.key} className={range === r.key ? 'on' : ''} onClick={() => setRange(r.key)}>
                  {r.tab}
                </button>
              ))}
            </div>
          </div>

          {cur && (
            <div className="time-body">
              <div className="time-main">
                <div className="time-period">{cur.label}</div>
                <div className="time-big">{fmtHours(cur.hours)}<small>h</small></div>
                <div className="time-cap">horas jugadas <span>{rangeMeta.unit}</span></div>
                {cur.daysTotal > 1 && (
                  <div className="time-progress">
                    <div className="bar-track"><i style={{ width: `${curPct}%` }} /></div>
                    <span>{cur.daysRegistered} de {cur.daysTotal} días registrados</span>
                  </div>
                )}
                {cur.daysTotal > 1 && cur.partialFromStart && sinceLabel && (
                  <div className="time-since">En Güire desde el {sinceLabel}</div>
                )}
              </div>

              <div className="time-top">
                <div className="mini-head">
                  <span className="kicker">{rangeMeta.top}</span>
                  <span className="mono-dim">POR HORAS</span>
                </div>
                {rtop.length > 0 ? (
                  <div className="rank-list">
                    {rtop.slice(0, 5).map((g: any, i: number) => (
                      <Link to={`/juegos/${g.appid}`} key={`${g.appid}-${i}`} className="rank-row" title={`${g.name}: ${fmtHours(g.hours)} h en el período`}>
                        <span className="rank-idx">{String(i + 1).padStart(2, '0')}</span>
                        <Cover appid={g.appid} name={g.name} iconUrl={g.iconUrl} headerImage={g.headerImage} className="c-sm" />
                        <span className="rank-main">
                          <span className="rank-line">
                            <span className="rank-name">{g.name}</span>
                            <span className="rank-hours">{fmtHours(g.hours)} h</span>
                          </span>
                          <span className="rank-bar"><i style={{ width: `${Math.max(6, Math.min(100, g.pct))}%` }} /></span>
                        </span>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <div className="inline-empty">Sin partidas registradas en este período todavía.</div>
                )}
              </div>
            </div>
          )}

          {rangeData.hasData && st && st.best && (
            <div className="time-stats">
              <div className="ts">
                <span className="k">{rangeMeta.bestLabel}</span>
                <span className="v">{st.best.fullLabel || st.best.label} <em>· {fmtHours(st.best.hours)} h</em></span>
              </div>
              <div className="ts">
                <span className="k">{rangeMeta.avgLabel}</span>
                <span className="v"><em>{fmtHours(st.average)} h</em></span>
              </div>
            </div>
          )}

          <p className="note">
            {isDemoAccount
              ? 'Datos de ejemplo de la cuenta demo. En tu cuenta real, el historial empieza a contar desde tu primer sync.'
              : 'Steam no guarda tus horas por período. Güire las registra desde que usas la app: al jugar con Güire abierto, tus horas y juegos del día se actualizan solos en minutos.'}
          </p>
        </div>

        <div className="pane pane-years">
          <div className="pane-head">
            <div>
              <div className="kicker">TRAYECTORIA</div>
              <h2 className="pane-title">Logros por año</h2>
            </div>
            <span className="mono-dim">{firstYear}—{data.year}</span>
          </div>
          <YearBars data={achievementsByYear} currentYear={data.year} />
          <p className="note">
            {bestYear
              ? <><b>{bestYear.count} logros en {bestYear.year}</b>, tu año más fuerte. El medallón ★ indica los platinos de cada año: pasa el cursor para ver la lista.</>
              : 'Cuando sincronicemos tus logros, verás aquí tu historia año a año.'}
          </p>
        </div>
      </section>

      {/* Ranking abierto + Casi 100% */}
      <section className="home-bottom">
        <div className="open-section top-games">
          <div className="section-head">
            <div>
              <div className="kicker">RANKING</div>
              <h2 className="section-title">Top juegos de tu biblioteca</h2>
            </div>
            <Link to="/juegos" className="text-link">Ver todos <ArrowRight size={12} /></Link>
          </div>
          <div className="top-list">
            {topGames.map((g: any, i: number) => (
              <Link to={`/juegos/${g.appid}`} key={g.appid} className="top-row">
                <span className={`rank-idx big ${i === 0 ? 'gold' : ''}`}>{String(i + 1).padStart(2, '0')}</span>
                <Cover appid={g.appid} name={g.name} iconUrl={g.iconUrl} headerImage={g.headerImage} className="c-lg" />
                <span className="top-main">
                  <span className="rank-line">
                    <span className="top-name">{g.name}</span>
                    <span className="top-hours">{fmtHours(g.playtimeHours)}<small> h</small></span>
                  </span>
                  <span className="top-meta">{g.sharePct}% de tu tiempo total</span>
                  <span className="rank-bar"><i style={{ width: `${Math.max(4, Math.min(100, g.sharePct))}%` }} /></span>
                </span>
              </Link>
            ))}
            {topGames.length === 0 && <Empty title="Aún no hay juegos" text="Sincroniza tu biblioteca de Steam para verlos aquí." />}
          </div>
        </div>

        <div className="near-card">
          {nearList.length > 0 && (
            <div className="near-bg-stack" aria-hidden="true">
              {nearList.map((g: any) => (
                <NearBgLayer
                  key={g.appid}
                  game={g}
                  active={Number(g.appid) === shownNearId && !!nearReady[Number(g.appid)]}
                  onReady={markNearReady}
                />
              ))}
            </div>
          )}
          <div className="near-bg-fade" />
          <div className="near-head">
            <div>
              <div className="kicker">TOP 5 · LOS MÁS CERCA DEL PLATINO</div>
              <h2 className="near-title">Casi 100%</h2>
            </div>
            {near0 && <span className="tag gold">A {near0.remaining} LOGRO{near0.remaining === 1 ? '' : 'S'}</span>}
          </div>

          {near0 ? (
            <>
              <button type="button" className="near-arrow left" onClick={() => stepNear(-1)} aria-label="Juego anterior" disabled={nearList.length < 2}><ChevronLeft size={17} /></button>
              <button type="button" className="near-arrow right" onClick={() => stepNear(1)} aria-label="Juego siguiente" disabled={nearList.length < 2}><ChevronRight size={17} /></button>
              <div className="near">
                <Ring pct={near0.pct} size={104} stroke={7}>
                  <b>{pctLabel(near0.pct)}</b>
                  <span>COMPLETADO</span>
                </Ring>
                <div className="near-game">{near0.name}</div>
                <div className="near-prog">{near0.earned} de {near0.total} logros desbloqueados</div>
                {near0.nextAchievement && (
                  <div className="near-miss">
                    <span className="k">TE FALTA</span>
                    <span className="v">«{near0.nextAchievement.name}»{ladder && near0.nextAchievement.globalPercent != null ? <em> · {ladder.label.toLowerCase()} ({near0.nextAchievement.globalPercent}% global)</em> : null}</span>
                  </div>
                )}
                <Link to={`/juegos/${near0.appid}?plan=1`} className="btn btn-accent">
                  Ver plan de logros <ArrowRight size={13} />
                </Link>
                {nearList.length > 1 && (
                  <div className="near-dots" role="tablist" aria-label="Elegir juego casi al 100%">
                    {nearList.map((g, i) => (
                      <button type="button" key={g.appid} className={`near-dot ${i === activeIdx ? 'on' : ''}`} onClick={() => setNearIdx(i)} aria-label={`${g.name} (${pctLabel(g.pct)})`} title={`${g.name} · ${pctLabel(g.pct)}`} />
                    ))}
                  </div>
                )}
                <div className="near-count">{activeIdx + 1} de {nearList.length} · falta{near0.remaining === 1 ? '' : 'n'} {near0.remaining} logro{near0.remaining === 1 ? '' : 's'}</div>
              </div>
            </>
          ) : (
            <Empty icon={<Trophy size={20} />} title="Nada casi al 100% todavía" text="Cuando te falten pocos logros en un juego, aparecerá aquí con su plan." action={<Link to="/logros" className="btn btn-ghost btn-sm">Ver mis logros</Link>} />
          )}
        </div>
      </section>
    </>
  );
}
