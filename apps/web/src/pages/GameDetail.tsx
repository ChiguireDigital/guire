import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, ExternalLink } from 'lucide-react';
import { api, peekCache } from '../api';
import { openExternal } from '../external';
import { useI18n } from '../i18n';
import { fmtDate, fmtInt, fmtPlaytime, fmtMoney, pctLabel, timeAgo, steamHeroUrl } from '../format';
import { getLadder } from '../ladder';
import { AchMedal, BackdropArt, Cover, Empty, Loader, Ring } from '../components/Bits';

export default function GameDetail() {
  const { appid } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { t, lang } = useI18n();
  const apiPath = `/api/games/${appid}?lang=${lang}`;
  const [d, setD] = useState<any>(() => peekCache(apiPath));
  const [err, setErr] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const planRef = useRef<HTMLDivElement>(null);
  const wantPlan = params.get('plan') === '1';

  function load() {
    api(apiPath).then((res) => {
      setD(res);
      setErr(null);
    }).catch((e) => setErr(e.message || t('common.error')));
  }
  useEffect(() => { setD(peekCache(apiPath)); setErr(null); setExpanded(false); load(); /* eslint-disable-next-line */ }, [appid, lang]);

  useEffect(() => {
    if (d && wantPlan && planRef.current) {
      window.setTimeout(() => planRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
    }
  }, [d, wantPlan]);

  if (err && !d) return (
    <div className="panel">
      <Empty title={t('detail.errorTitle')} text={err} action={<Link to="/juegos" className="btn btn-ghost btn-sm">{t('detail.errorBack')}</Link>} />
    </div>
  );
  if (!d) return <div className="page-loader"><Loader text={t('detail.loading')} /></div>;

  const g = d.game;
  const ug = d.userGame;
  const comp = d.completion;
  const ach = d.achievements || [];
  const plan = d.plan || [];
  const visible = expanded ? ach : ach.slice(0, 10);
  const hasPlan = comp && plan.length > 0;
  const isPerfect = comp && comp.total > 0 && comp.earned === comp.total;
  const heroSources = [g.heroImage, steamHeroUrl(g.appid), g.coverImage, g.headerImage];
  const pending = Math.max(0, ach.length - (comp?.earned ?? 0));

  return (
    <>
      <div className="crumbs">
        <button type="button" className="crumb-link" onClick={() => navigate('/juegos')}><ArrowLeft size={13} /> {t('detail.back')}</button>
        <span className="tb-sep">/</span>
        <span className="crumb-here">{g.name}</span>
      </div>

      <section className="dossier-hero">
        <BackdropArt className="hero-art" sources={heroSources} eager />
        <div className="hero-scrim" />
        <div className="dossier-content">
          <Cover appid={g.appid} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="dossier-cover" eager />
          <div className="dossier-main">
            <div className="dossier-tags">
              {ug.isFamily && <span className="tag family" title={t('detail.familyHint')}>{t('common.family')}</span>}
              {d.reviewSummary?.score > 0 && (
                <span className="tag rating-tag" title={t('detail.steamRatingTitle', { pct: d.reviewSummary.pct, n: fmtInt(d.reviewSummary.total) })}>
                  ★ {t(`rating.${d.reviewSummary.score}`)} · {d.reviewSummary.pct}%
                </span>
              )}
              {(g.genres || []).map((x: string) => <span key={x} className="tag">{x}</span>)}
              {g.priceCents != null && <span className="tag gold">{g.priceCents === 0 ? t('detail.free') : fmtMoney(g.priceCents, g.priceCurrency)}</span>}
              {g.hasTradingCards && (
                <a className="tag gold trading-tag" href={`https://steamcommunity.com/app/${g.appid}/tradingcards/`} target="_blank" rel="noreferrer" onClick={(e) => openExternal(`https://steamcommunity.com/app/${g.appid}/tradingcards/`, e)}>
                  {t('detail.tradingCards')} <ExternalLink size={10} />
                </a>
              )}
            </div>
            <h1 className="dossier-title">{g.name}</h1>
            {g.shortDescription && <p className="dossier-desc">{g.shortDescription}</p>}
            <div className="dossier-meta">
              <span><b>{fmtPlaytime(ug.playtimeHours)}</b> {t('detail.hoursPlayedSuffix')}</span>
              <i />
              <span>{ug.lastPlayed ? t('detail.lastPlayed', { ago: timeAgo(ug.lastPlayed, t) }) : t('detail.neverPlayed')}</span>
              {g.releaseDate && (<><i /><span>{t('detail.release', { date: g.releaseDate })}</span></>)}
            </div>
          </div>
          <div className="dossier-comp">
            {comp ? (
              <Ring pct={comp.pct} size={104} stroke={7}>
                <b>{pctLabel(comp.pct)}</b>
                <span>{comp.earned}/{comp.total}</span>
              </Ring>
            ) : (
              <div className="no-comp"><span>—</span><small>{t('detail.noAchievementsShort')}</small></div>
            )}
          </div>
        </div>
      </section>

      <div className={`dossier-grid ${hasPlan ? '' : 'single'}`}>
        {hasPlan && (
          <aside className="panel plan-panel" ref={planRef} id="plan">
            <div className="panel-head">
              <div>
                <div className="kicker">{t('detail.planKicker')}</div>
                <h2 className="panel-title">{t('detail.planTitle')}</h2>
              </div>
              <span className="tag gold">{t('detail.planLeft', { n: plan.length })}</span>
            </div>
            <p className="panel-sub">{t('detail.planSub')}</p>
            <div className={`plan-list ${plan.length > 8 ? 'scroll' : ''}`}>
              {plan.map((p: any, i: number) => {
                const lad = getLadder(p.globalPercent);
                return (
                  <div className="plan-row" key={p.apiname}>
                    <span className="plan-idx">{String(i + 1).padStart(2, '0')}</span>
                    <AchMedal iconUrl={p.iconGrayUrl || p.iconUrl || null} percent={p.globalPercent} unlocked={false} size={34} />
                    <div className="plan-info">
                      <div className="plan-name">{p.name}</div>
                      <div className="plan-desc">{p.hidden ? t('detail.hiddenAchievementDesc') : (p.description || t('common.noDescription'))}</div>
                    </div>
                    <div className="plan-side">
                      <span className="rarity" style={{ color: lad.color }}>{p.globalPercent != null ? `${pctLabel(p.globalPercent)} · ${t(lad.labelKey).toLowerCase()}` : t(lad.labelKey)}</span>
                      <a className="plan-link" href={`https://steamcommunity.com/app/${g.appid}/guides/?searchText=${encodeURIComponent(p.name)}`} target="_blank" rel="noreferrer" title={t('detail.searchGuide')} onClick={(e) => openExternal(`https://steamcommunity.com/app/${g.appid}/guides/?searchText=${encodeURIComponent(p.name)}`, e)}><ExternalLink size={13} /></a>
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="note">{t('detail.planNote')}{plan.length > 8 ? t('detail.planNoteScroll') : ''}</p>
          </aside>
        )}

        <section className="panel ach-panel">
          <div className="panel-head">
            <div>
              <div className="kicker">{t('detail.collectionKicker')}</div>
              <h2 className="panel-title">{t('detail.achievementsTitle')} {ach.length > 0 ? <span className="pt-count">({ach.length})</span> : null}</h2>
            </div>
            <div className="ach-head-meta">
              {ach.length > 0 && (
                <span className="mono-dim">
                  {pending === 1
                    ? t('detail.unlockedMeta', { earned: comp?.earned ?? 0, pending })
                    : t('detail.unlockedMetaMany', { earned: comp?.earned ?? 0, pending })}
                </span>
              )}
              {isPerfect ? <span className="tag gold">{t('detail.platinumTag')}</span> : comp && <span className="tag gold">{pctLabel(comp.pct)}</span>}
            </div>
          </div>

          {ach.length === 0 ? (
            <Empty title={t('detail.noAchTitle')} text={t('detail.noAchText')} />
          ) : (
            <>
              <div className="ach-grid">
                {visible.map((a: any) => {
                  const lad = getLadder(a.globalPercent);
                  return (
                    <div className={`ach-card ${a.unlocked ? '' : 'locked'}`} key={a.apiname}>
                      <AchMedal iconUrl={a.unlocked ? (a.iconUrl || null) : (a.hidden ? null : (a.iconGrayUrl || a.iconUrl || null))} percent={a.globalPercent} unlocked={a.unlocked} size={40} />
                      <div className="ach-info">
                        <div className="ach-name">{a.unlocked ? a.name : (a.hidden ? t('detail.hiddenAchievementName') : a.name)}</div>
                        <div className="ach-desc">{a.unlocked ? (a.description || t('common.noDescription')) : (a.hidden ? t('detail.hiddenAchievementPlay') : (a.description || t('common.noDescription')))}</div>
                        <div className="ach-meta">
                          {a.globalPercent != null && <span className="rarity" style={{ color: lad.color }}>{pctLabel(a.globalPercent)}</span>}
                          {a.unlocked
                            ? <span className="ach-when"><Check size={11} /> {a.unlockTime ? fmtDate(a.unlockTime) : t('detail.unknownDate')}</span>
                            : <span className="ach-when muted">{t('detail.locked')}</span>}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              {ach.length > 10 && (
                <button className="btn btn-ghost btn-sm ach-more" onClick={() => setExpanded((v) => !v)}>
                  {expanded ? t('detail.seeLess') : <>{t('detail.seeAllAch', { n: ach.length })} <ArrowRight size={13} /></>}
                </button>
              )}
            </>
          )}
        </section>
      </div>
    </>
  );
}
