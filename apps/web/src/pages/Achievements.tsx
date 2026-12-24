import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronDown, Sparkles } from 'lucide-react';
import { api, peekCache } from '../api';
import { friendlyError } from '../errors';
import RetryBanner from '../components/RetryBanner';
import { useI18n } from '../i18n';
import { fmtDate, fmtInt, fmtPlaytime, pctLabel, currentYearInFormatTz } from '../format';
import { Cover, Empty, Loader } from '../components/Bits';
import { YearBars } from '../components/Charts';

export default function AchievementsPage() {
  const { t, tp, lang } = useI18n();
  const [d, setD] = useState<any>(() => peekCache('/api/achievements'));
  const [err, setErr] = useState<string | null>(null);
  const [openYear, setOpenYear] = useState<number | null>(null);
  const [openGames, setOpenGames] = useState<Record<string, boolean>>({});
  const [yearDetails, setYearDetails] = useState<Record<number, any>>({});
  const [yearLoading, setYearLoading] = useState<number | null>(null);
  const [yearLimits, setYearLimits] = useState<Record<number, number>>({});

  function load() {
    api('/api/achievements')
      .then((res) => { setD(res); setErr(null); })
      .catch((e) => setErr(friendlyError(e, t)));
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function toggleGame(year: number, appid: number) {
    const key = `${year}:${appid}`;
    setOpenGames((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  async function toggleYear(year: number) {
    if (openYear === year) { setOpenYear(null); return; }
    setOpenYear(year);
    setOpenGames({}); // every game starts collapsed when a year is opened
    const cached = yearDetails[year];
    if (cached && cached.language === lang) return;
    setYearLoading(year);
    try {
      const res = await api(`/api/achievements/year/${year}?lang=${lang}`);
      setYearDetails((prev) => ({ ...prev, [year]: res }));
    } catch {
      setYearDetails((prev) => ({ ...prev, [year]: { year, games: [], totalUnlocked: 0, gameCount: 0, language: lang, error: true } }));
    } finally {
      setYearLoading(null);
    }
  }

  if (err && !d) {
    return (
      <div className="panel">
        <Empty title={t('ach.error')} text={err} action={<button type="button" className="btn btn-primary" onClick={load}>{t('common.retry')}</button>} />
      </div>
    );
  }
  if (!d) return <div className="page-loader"><Loader text={t('ach.loading')} /></div>;

  const totals = d.totals;
  const byYear: any[] = d.byYear || [];
  const bestYear = byYear.length ? byYear.reduce((a, b) => (Number(b.count) > Number(a.count) ? b : a)) : null;
  const totalPlats = byYear.reduce((s, y) => s + Number(y.platinums || 0), 0);
  const yearsWithPlats = byYear.filter((y) => Number(y.platinums || 0) > 0).length;
  const avgPerYear = byYear.length ? Math.round(byYear.reduce((s, y) => s + Number(y.count || 0), 0) / byYear.length) : 0;

  return (
    <>
      {err && <RetryBanner onRetry={load} />}
      <header className="masthead">
        <div>
          <h1 className="mast-title">{t('ach.title')}</h1>
          <p className="mast-sub">{t('ach.sub')}</p>
        </div>
        <div className="mast-side">
          <span className="tag">{tp('ach.tagGames', totals.gamesWithAchievements, { n: fmtInt(totals.gamesWithAchievements) })}</span>
        </div>
      </header>

      <div className="ledger cols-3">
        <div className="led-cell">
          <span className="k">{t('ach.kpiUnlocked')}</span>
          <span className="v">{fmtInt(totals.unlocked)}</span>
          <span className="s">{tp('ach.kpiUnlockedSub', totals.gamesWithAchievements, { n: fmtInt(totals.gamesWithAchievements) })}</span>
        </div>
        <div className="led-cell">
          <span className="k">{t('ach.kpiPerfect')}</span>
          <span className="v gold">{fmtInt(totals.perfectGames)} <small>{t('ach.platinums')}</small></span>
          <span className="s">{t('ach.kpiPerfectSub')}</span>
        </div>
        <div className="led-cell">
          <span className="k">{t('ach.kpiAverage')}</span>
          <span className="v">{pctLabel(totals.averageCompletion)}</span>
          <span className="s">{t('ach.kpiAverageSub')}</span>
        </div>
      </div>

      <div className="ach-split">
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2 className="panel-title">{t('ach.nearTitle')}</h2>
            </div>
            <span className="mono-dim">{tp('ach.nearCount', d.nearComplete.length, { n: d.nearComplete.length })}</span>
          </div>
          {d.nearComplete.length === 0 ? (
            <Empty title={t('ach.nearEmptyTitle')} text={t('ach.nearEmptyText')} />
          ) : (
            <div className="near-list">
              {d.nearComplete.slice(0, 6).map((g: any) => (
                <div className="near-row" key={g.appid}>
                  <Cover appid={g.appid} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="c-md" />
                  <div className="near-info">
                    <div className="near-top">
                      <Link to={`/juegos/${g.appid}?plan=1`} className="near-name">{g.name}</Link>
                      <span className="near-pct">{pctLabel(g.pct)}</span>
                    </div>
                    <div className="bar-track"><i style={{ width: `${Math.max(3, g.pct)}%` }} /></div>
                    <div className="near-meta">
                      {g.remaining === 1
                        ? t('ach.nearMeta', { earned: g.earned, total: g.total, n: g.remaining })
                        : t('ach.nearMetaMany', { earned: g.earned, total: g.total, n: g.remaining })}
                      {g.nextAchievement ? t('ach.nextAchievement', { name: g.nextAchievement.name }) : ''}
                    </div>
                  </div>
                  <Link to={`/juegos/${g.appid}?plan=1`} className="row-arrow" aria-label={t('ach.seePlanAria', { name: g.name })}><ArrowRight size={15} /></Link>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="panel">
          <div className="panel-head">
            <div>
              <div className="kicker">{t('ach.perfectKicker')}</div>
              <h2 className="panel-title">{t('ach.perfectTitle')}</h2>
            </div>
            <span className="tag gold">★ {fmtInt(totals.perfectGames)}</span>
          </div>
          {d.perfectGames.length === 0 ? (
            <Empty title={t('ach.perfectEmptyTitle')} text={t('ach.perfectEmptyText')} />
          ) : (
            <div className="plat-list">
              {d.perfectGames.map((g: any) => (
                <Link to={`/juegos/${g.appid}`} key={g.appid} className="plat-row">
                  <Cover appid={g.appid} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="c-md" />
                  <span className="plat-info">
                    <span className="plat-name">{g.name}</span>
                    <span className="plat-meta">
                      {t('ach.platMeta', { earned: g.earned ?? g.total, total: g.total })}
                      {g.unlockTime ? ` · ${fmtDate(g.unlockTime, { month: 'short', year: 'numeric' })}` : ''}
                    </span>
                  </span>
                  <span className="plat-star" aria-hidden="true">★</span>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="panel years-panel">
        <div className="panel-head">
          <div>
            <div className="kicker">{t('ach.yearsKicker')}</div>
            <h2 className="panel-title">{t('ach.yearsTitle')}</h2>
          </div>
        </div>
        <div className="years-layout">
          <div className="years-chart">
            <YearBars data={byYear} currentYear={currentYearInFormatTz()} big />
          </div>
          <aside className="years-side">
            <div className="ys-item">
              <span className="k">{t('ach.bestYear')}</span>
              <span className="v">{bestYear ? bestYear.year : '—'}</span>
              <span className="s">{bestYear ? tp('ach.bestYearSub', bestYear.count, { n: fmtInt(bestYear.count) }) : t('ach.noData')}</span>
            </div>
            <div className="ys-item">
              <span className="k">{t('ach.platsLabel')}</span>
              <span className="v gold">{fmtInt(totalPlats)}</span>
              <span className="s">{yearsWithPlats === 1 ? t('ach.platsYears', { n: yearsWithPlats }) : t('ach.platsYearsMany', { n: yearsWithPlats })}</span>
            </div>
            <div className="ys-item">
              <span className="k">{t('ach.avgYear')}</span>
              <span className="v">{fmtInt(avgPerYear)}</span>
              <span className="s">{t('ach.avgYearSub')}</span>
            </div>
          </aside>
        </div>

        <div className="year-expander">
          <div className="year-expander-head">
            <span className="kicker">{t('ach.yearDetailKicker')}</span>
            <span className="mono-dim">{t('ach.yearDetailHint')}</span>
          </div>
          {byYear.slice().reverse().map((y: any) => {
            const isOpen = openYear === y.year;
            const yd = yearDetails[y.year];
            return (
              <div className={`year-item ${isOpen ? 'open' : ''}`} key={y.year}>
                <button type="button" className="year-toggle" onClick={() => toggleYear(y.year)} aria-expanded={isOpen}>
                  <span className="year-num">{y.year}</span>
                  <span className="year-sum">{tp('ach.yearSummary', y.count, { n: fmtInt(y.count), plats: fmtInt(y.platinums || 0) })}</span>
                  <ChevronDown size={15} className={`year-chev ${isOpen ? 'rot' : ''}`} />
                </button>
                {isOpen && (
                  <div className="year-detail">
                    {yearLoading === y.year && !yd ? (
                      <div className="inline-empty">{t('common.loading')}</div>
                    ) : !yd || yd.error ? (
                      <div className="inline-empty">{t('ach.yearEmpty')}</div>
                    ) : yd.games.length === 0 ? (
                      <div className="inline-empty">{t('ach.yearEmpty')}</div>
                    ) : (
                      <div className="year-games">
                        {yd.games.slice(0, yearLimits[y.year] || 30).map((g: any) => {
                          const gameKey = `${y.year}:${g.appid}`;
                          const gameOpen = !!openGames[gameKey];
                          const hasAch = (g.achievements?.length || 0) > 0;
                          const listId = `year-game-${y.year}-${g.appid}`;
                          return (
                            <div className={`year-game ${gameOpen ? 'open' : ''}`} key={g.appid}>
                              <div className="year-game-head">
                                <button
                                  type="button"
                                  className="year-game-toggle"
                                  onClick={() => toggleGame(y.year, Number(g.appid))}
                                  aria-expanded={hasAch ? gameOpen : undefined}
                                  aria-controls={hasAch ? listId : undefined}
                                  disabled={!hasAch}
                                >
                                  <Cover appid={g.appid} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="c-sm" />
                                  <span className="year-game-info">
                                    <span className="year-game-name">{g.name}</span>
                                    <span className="year-game-meta">
                                      {tp('ach.yearGameMeta', g.unlocked || 0, { n: fmtInt(g.unlocked || 0) })}
                                      {g.minutes > 0 ? ` · ${fmtPlaytime(Number(g.minutes) / 60)}` : ''}
                                    </span>
                                  </span>
                                  {hasAch && <ChevronDown size={15} className={`year-game-chev ${gameOpen ? 'rot' : ''}`} />}
                                </button>
                                <Link to={`/juegos/${g.appid}`} className="row-arrow year-game-link" aria-label={t('friends.viewGame', { name: g.name })} title={t('friends.viewGame', { name: g.name })}><ArrowRight size={14} /></Link>
                              </div>
                              {gameOpen && hasAch && (
                                <div className="year-ach-list" id={listId}>
                                  {g.achievements.map((a: any) => (
                                    <span className="year-ach" key={a.apiname} title={a.description || a.name}>
                                      {a.iconUrl ? <img src={a.iconUrl} alt="" loading="lazy" /> : <span className="year-ach-dot">★</span>}
                                      <span className="year-ach-name">{a.name}</span>
                                      {a.unlockTime ? <span className="year-ach-date">{fmtDate(a.unlockTime, { day: 'numeric', month: 'short' })}</span> : null}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })}
                        {yd.games.length > (yearLimits[y.year] || 30) && (
                          <div className="load-more-row">
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setYearLimits((prev) => ({ ...prev, [y.year]: (prev[y.year] || 30) + 30 }))}>
                              {t('common.loadMore')} ({fmtInt(yd.games.length - (yearLimits[y.year] || 30))})
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <div>
            <div className="kicker">{t('ach.indexKicker')}</div>
            <h2 className="panel-title">{t('ach.indexTitle')}</h2>
          </div>
          <Link to="/juegos" className="text-link">{t('common.seeAll')} <ArrowRight size={12} /></Link>
        </div>
        {d.games.length === 0 ? (
          <Empty icon={<Sparkles size={20} />} title={t('ach.indexEmptyTitle')} text={t('ach.indexEmptyText')} />
        ) : (
          <div className="index-table">
            <div className="it-head">
              <span>#</span><span>{t('ach.colGame')}</span><span className="it-barcol">{t('ach.colProgress')}</span><span className="num">{t('ach.colAchievements')}</span><span className="num">%</span>
            </div>
            {d.games.slice(0, 14).map((g: any, i: number) => (
              <Link key={g.appid} to={`/juegos/${g.appid}`} className="it-row">
                <span className="it-idx">{String(i + 1).padStart(2, '0')}</span>
                <span className="it-game">
                  <Cover appid={g.appid} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="c-xs" />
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
    </>
  );
}
