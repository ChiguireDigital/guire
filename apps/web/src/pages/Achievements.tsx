import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Sparkles } from 'lucide-react';
import { api, peekCache } from '../api';
import { useI18n } from '../i18n';
import { fmtDate, fmtInt, pctLabel } from '../format';
import { Cover, Empty, Loader } from '../components/Bits';
import { YearBars } from '../components/Charts';

export default function AchievementsPage() {
  const { t } = useI18n();
  const [d, setD] = useState<any>(() => peekCache('/api/achievements'));
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api('/api/achievements').then((res) => { setD(res); setErr(null); }).catch((e) => setErr(e.message || t('common.error')));
  }, []);

  if (err && !d) return <div className="panel"><Empty title={t('ach.error')} text={err} /></div>;
  if (!d) return <div className="page-loader"><Loader text={t('ach.loading')} /></div>;

  const totals = d.totals;
  const byYear: any[] = d.byYear || [];
  const bestYear = byYear.length ? byYear.reduce((a, b) => (Number(b.count) > Number(a.count) ? b : a)) : null;
  const totalPlats = byYear.reduce((s, y) => s + Number(y.platinums || 0), 0);
  const yearsWithPlats = byYear.filter((y) => Number(y.platinums || 0) > 0).length;
  const avgPerYear = byYear.length ? Math.round(byYear.reduce((s, y) => s + Number(y.count || 0), 0) / byYear.length) : 0;

  return (
    <>
      <header className="masthead">
        <div>
          <div className="kicker">{t('ach.kicker')}</div>
          <h1 className="mast-title">{t('ach.title')}</h1>
          <p className="mast-sub">{t('ach.sub')}</p>
        </div>
        <div className="mast-side">
          <span className="tag">{t('ach.tagGames', { n: fmtInt(totals.gamesWithAchievements) })}</span>
        </div>
      </header>

      <div className="ledger cols-3">
        <div className="led-cell">
          <span className="k">{t('ach.kpiUnlocked')}</span>
          <span className="v">{fmtInt(totals.unlocked)}</span>
          <span className="s">{t('ach.kpiUnlockedSub', { n: fmtInt(totals.gamesWithAchievements) })}</span>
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
              <div className="kicker">{t('ach.nearKicker')}</div>
              <h2 className="panel-title">{t('ach.nearTitle')}</h2>
            </div>
            <span className="mono-dim">{t('ach.nearCount', { n: d.nearComplete.length })}</span>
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
          <span className="mono-dim">{t('ach.byYear')}</span>
        </div>
        <div className="years-layout">
          <div className="years-chart">
            <YearBars data={byYear} currentYear={new Date().getFullYear()} big />
          </div>
          <aside className="years-side">
            <div className="ys-item">
              <span className="k">{t('ach.bestYear')}</span>
              <span className="v">{bestYear ? bestYear.year : '—'}</span>
              <span className="s">{bestYear ? t('ach.bestYearSub', { n: fmtInt(bestYear.count) }) : t('ach.noData')}</span>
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
            <p className="note">{t('ach.yearsNote')}</p>
          </aside>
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
