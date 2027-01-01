import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, ExternalLink, Loader2, Lock, MessageSquare, Send, Star, Swords, Trash2 } from 'lucide-react';
import { api, peekCache } from '../api';
import { errorText, friendlyError } from '../errors';
import RetryBanner from '../components/RetryBanner';
import { openExternal } from '../external';
import { useApp } from '../store';
import { useI18n } from '../i18n';
import { fmtDate, fmtInt, fmtPlaytime, fmtMoney, fmtRating, initials, localizeGenre, pctLabel, timeAgo, steamHeroUrl } from '../format';
import { getLadder } from '../ladder';
import { AchMedal, BackdropArt, Cover, Empty, Ring, PageLoader } from '../components/Bits';
import ChallengeModal from '../components/ChallengeModal';
import ReviewScopeList from '../components/ReviewScopeList';
import { TopFiveButton } from '../components/TopFive';
import { AddToListButton } from '../components/AddToListButton';
import GameMapPanel from '../components/GameMapPanel';
import GameCredits from '../components/GameCredits';
const GameOstPanel = lazy(() => import('../components/GameOstPanel'));
import ConfirmDialog from '../components/ConfirmDialog';
import { tabKeyNav } from '../components/Tabs';
import { useIsMobile } from '../components/MobileUI';
import { resolveMapGenieGame } from '../mapgenie';
import { resolveSoundtrackName } from '../soundtracks';

/** Defers the 47 KB soundtrack panel until it approaches the viewport (or its phone tab becomes visible). */
function DeferredOstPanel({ steamAppid, title, className }: { steamAppid: number | string; title: string; className?: string }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [show, setShow] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || show) return;
    if (typeof IntersectionObserver === 'undefined') { setShow(true); return; }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { setShow(true); io.disconnect(); }
    }, { rootMargin: '320px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [show]);
  return (
    <div ref={ref} className={className}>
      {show ? (
        <Suspense fallback={<div className="panel ost-lazy-placeholder" aria-hidden="true" />}>
          <GameOstPanel steamAppid={steamAppid} title={title} />
        </Suspense>
      ) : null}
    </div>
  );
}

function reviewErrorText(e: any, t: (key: string, vars?: Record<string, string | number>) => string): string {
  const code = String(e?.code || '');
  const raw = String(e?.message || '');
  const both = `${code} ${raw}`;
  if (code === 'cloud_unlinked' || /cloud account not linked/i.test(both)) return t('reviews.errCloud');
  if (/rating must be between/i.test(both)) return t('reviews.errRating');
  if (code === 'not_found' || /game not found/i.test(both)) return t('reviews.errNotFound');
  return errorText(e, t, 'reviews.errSave');
}

function TradingCardTile({ card, t }: { card: any; t: (key: string, vars?: Record<string, string | number>) => string }) {
  const [failed, setFailed] = useState(false);
  const showImg = !!card.image && !failed;
  return (
    <article className={`tcard ${card.owned ? 'owned' : 'missing'}`} title={card.owned ? t('cards.ownedTitle', { name: card.name }) : t('cards.missingTitle', { name: card.name })}>
      <div className={`tcard-art ${showImg ? 'has-img' : 'no-img'}`}>
        {showImg ? (
          <img src={card.image} alt={card.name} loading="lazy" draggable={false} onError={() => setFailed(true)} />
        ) : (
          <span className="tcard-fallback" aria-hidden="true"><Star size={24} /><b>{initials(card.name || '?')}</b></span>
        )}
        <span className={`tcard-state ${card.owned ? 'is-owned' : 'is-missing'}`}>
          {card.owned ? <><Check size={11} /> {t('cards.owned')}</> : <><Lock size={10} /> {t('cards.missing')}</>}
        </span>
      </div>
      <div className="tcard-info">
        <div className="tcard-name">{card.name}</div>
        {card.position && <div className="tcard-pos">{card.position}</div>}
      </div>
    </article>
  );
}

export default function GameDetail() {
  const { appid } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { t, tp, lang } = useI18n();
  const { toast } = useApp();
  const apiPath = `/api/games/${appid}?lang=${lang}&lazy=1`;
  const baseRevewsPath = `/api/games/${appid}/reviews`;
  const [d, setD] = useState<any>(() => peekCache(apiPath));
  const [err, setErr] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const reload = () => { setErr(null); setReloadTick((n) => n + 1); };
  const [expanded, setExpanded] = useState(false);
  const [achGroupSel, setAchGroupSel] = useState<string | null>(null);
  const planRef = useRef<HTMLDivElement>(null);
  const wantPlan = params.get('plan') === '1';
  const goBack = () => {
    const st: any = window.history.state;
    if (st && typeof st.idx === 'number' && st.idx > 0) navigate(-1);
    else navigate('/juegos');
  };
  const [reviews, setReviews] = useState<any>(() => peekCache(apiPath)?.reviews || null);
  const [reviewRating, setReviewRating] = useState<string>('8.5');
  const [reviewText, setReviewText] = useState('');
  const [reviewSaving, setReviewSaving] = useState(false);
  const [confirmDeleteReview, setConfirmDeleteReview] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const reviewDirty = useRef(false);
  const reviewsSeq = useRef(0);
  const [challengeOpen, setChallengeOpen] = useState(false);
  const [cards, setCards] = useState<any>(() => peekCache(apiPath)?.tradingCards || null);
  const [cardsLoading, setCardsLoading] = useState(false);
  const cardsTried = useRef('');
  const isMobile = useIsMobile();
  const [mtab, setMtab] = useState<'resumen' | 'logros' | 'resenas' | 'mapa'>('resumen');
  const [achFilter, setAchFilter] = useState<'all' | 'unlocked' | 'locked'>('all');

  function applyReviews(rev: any) {
    setReviews(rev || null);
    if (rev) setD((prev: any) => (prev ? { ...prev, reviews: rev, reviewsPending: false } : prev));
    if (rev?.myReview) {
      setReviewRating(String(rev.myReview.rating));
      setReviewText(rev.myReview.text || '');
      reviewDirty.current = false;
    }
  }

  function fetchReviews() {
    const id = ++reviewsSeq.current;
    api(baseRevewsPath).then((res: any) => {
      if (id !== reviewsSeq.current || !res?.reviews) return;
      if (reviewDirty.current) setReviews(res.reviews);
      else applyReviews(res.reviews);
    }).catch(() => { /* the dossier still works without reviews */ });
  }

  function load() {
    api(apiPath, reloadTick > 0 ? { fresh: true } : undefined).then((res) => {
      setD(res);
      setErr(null);
      if (res.tradingCards) setCards(res.tradingCards);
      if (res.reviews) {
        if (reviewDirty.current) setReviews(res.reviews);
        else applyReviews(res.reviews);
      } else if (res.reviewsPending) {
        fetchReviews();
      }
    }).catch((e) => setErr(friendlyError(e, t, 'detail.errorTitle')));
  }
  useEffect(() => {
    reviewsSeq.current += 1;
    const cached = peekCache(apiPath);
    setD(cached);
    setErr(null);
    setExpanded(false);
    setAchGroupSel(null);
    setMtab('resumen');
    setAchFilter('all');
    setChallengeOpen(false);
    setCards(cached?.tradingCards || null);
    setCardsLoading(false);
    cardsTried.current = '';
    setReviewError(null);
    setReviews(cached?.reviews || null);
    if (appid && cached?.game?.appid !== Number(appid)) {
      setReviewRating('8.5');
      setReviewText('');
      reviewDirty.current = false;
    }
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appid, lang, reloadTick]);

  // Trading cards are not awaited when opening the page (the Steam Community page can take seconds);
  // they load in a second lightweight request once the detail is already visible. The request also
  // runs when the Steam store omits the "Steam Trading Cards" category, because some games still
  // have a card set; the server caches both positive and negative results.
  useEffect(() => {
    if (!d?.game || cards) return;
    const key = `${appid}:${lang}`;
    if (cardsTried.current === key) return;
    cardsTried.current = key;
    let alive = true;
    if (d.game.hasTradingCards) setCardsLoading(true);
    api(`/api/games/${appid}/cards?lang=${lang}`, { fresh: true })
      .then((res: any) => { if (alive && res?.cards) setCards(res.cards); })
      .catch(() => { /* keep the unavailable state */ })
      .finally(() => { if (alive) setCardsLoading(false); });
    return () => { alive = false; };
  }, [d, cards, appid, lang]);

  async function saveReview(e: FormEvent) {
    e.preventDefault();
    const r = Number(reviewRating);
    if (!Number.isFinite(r) || r < 1 || r > 10) { setReviewError(t('reviews.errRating')); return; }
    setReviewSaving(true);
    setReviewError(null);
    try {
      const res = await api(`/api/games/${appid}/reviews`, {
        method: 'POST',
        body: { rating: Math.round(r * 10) / 10, text: reviewText.trim() },
      });
      applyReviews(res.reviews);
      toast(t('reviews.savedToast'), 'ok');
    } catch (e: any) {
      setReviewError(reviewErrorText(e, t));
    } finally { setReviewSaving(false); }
  }

  async function removeReview() {
    setConfirmDeleteReview(false);
    setReviewSaving(true);
    setReviewError(null);
    try {
      const res = await api(`/api/games/${appid}/reviews`, { method: 'DELETE' });
      applyReviews(res.reviews);
      setReviewRating('8.5');
      setReviewText('');
      reviewDirty.current = false;
      toast(t('reviews.deletedToast'), 'ok');
    } catch (e: any) {
      setReviewError(reviewErrorText(e, t));
    } finally { setReviewSaving(false); }
  }

  useEffect(() => {
    if (d && wantPlan && planRef.current) {
      window.setTimeout(() => planRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
    }
  }, [d, wantPlan]);

  if (err && !d) return (
    <div className="panel">
      <Empty
        title={t('detail.errorTitle')}
        text={err}
        action={(
          <>
            <button type="button" className="btn btn-primary btn-sm" onClick={reload}>{t('common.retry')}</button>
            <Link to="/juegos" className="btn btn-ghost btn-sm">{t('detail.errorBack')}</Link>
          </>
        )}
      />
    </div>
  );
  if (!d) return <PageLoader label={t('detail.loading')} />;

  const g = d.game;
  const ug = d.userGame;
  const entry = d.collectionEntry;
  // Owned Steam custom hours = current Steam hours + saved extra hours (offset); legacy/external stay fixed.
  const customHours = entry && entry.hoursOffset != null
    ? Math.max(0, Math.round((Number(ug.playtimeHours || 0) + Number(entry.hoursOffset)) * 10) / 10)
    : (entry?.hours != null ? Number(entry.hours) : null);
  const comp = d.completion;
  const achPrivate = !!d.achievementsPrivate;
  const ach = d.achievements || [];
  const groups: any[] = (d.achievementGroups || []).filter((gr: any) => Number(gr.total || 0) > 0);
  const isGrouped = groups.length > 1;
  const validGroupKeys = new Set(groups.map((gr: any) => String(gr.id)));
  const activeGroupKey = isGrouped
    ? (achGroupSel && (achGroupSel === 'all' || validGroupKeys.has(achGroupSel)) ? achGroupSel : String(groups[0].id))
    : 'all';
  const scopedAch = activeGroupKey === 'all' ? ach : ach.filter((a: any) => Number(a.groupId || 0) === Number(activeGroupKey));
  const scopedEarned = scopedAch.filter((a: any) => a.unlocked).length;
  const scopedPct = scopedAch.length > 0 ? Math.round((scopedEarned / scopedAch.length) * 1000) / 10 : 0;
  const pending = Math.max(0, scopedAch.length - scopedEarned);
  const filteredAch = achFilter === 'all' ? scopedAch : scopedAch.filter((a: any) => (achFilter === 'unlocked' ? a.unlocked : !a.unlocked));
  const visible = expanded ? filteredAch : filteredAch.slice(0, 10);
  const plan = d.plan || [];
  const hasPlan = !achPrivate && comp && plan.length > 0;
  const isPerfect = comp && comp.total > 0 && comp.earned === comp.total;
  const heroSources = [g.heroImage, steamHeroUrl(g.appid), g.coverImage, g.headerImage];
  const groupLabel = (gr: any) => gr.id === 0 && !gr.isDlc ? t('detail.baseGame') : (gr.name || t('detail.dlcTag'));
  const tcards = cards;
  const cardsPct = tcards && tcards.total ? Math.round((tcards.owned / tcards.total) * 100) : 0;
  const revResolved = !!(reviews || d.reviews);
  const rev = reviews || d.reviews || { linked: false, demo: false, items: [], summary: { count: 0, average: 0 }, myReview: null };
  const myReview = rev.myReview || null;
  const cardsUrl = `https://steamcommunity.com/app/${g.appid}/tradingcards/`;
  const hasMap = !!resolveMapGenieGame({ steamAppid: g.appid, title: g.name });
  // The soundtrack panel lives in the "Mapa y OST" tab on phones; every game has soundtrack search links.
  const hasOst = !!resolveSoundtrackName({ steamAppid: g.appid, title: g.name });
  const tabClass = (id: 'resumen' | 'logros' | 'resenas' | 'mapa') => (isMobile && mtab !== id ? 'm-tab-hidden' : '');
  const gdTabs: { id: 'resumen' | 'logros' | 'resenas' | 'mapa'; label: string; badge?: string }[] = [
    { id: 'resumen', label: t('mobile.tabSummary') },
    { id: 'logros', label: t('nav.achievements'), badge: comp ? `${comp.earned}/${comp.total}` : undefined },
    { id: 'resenas', label: t('reviews.sectionTitle'), badge: rev.summary?.count ? fmtInt(rev.summary.count) : undefined },
    ...(hasMap || hasOst ? [{ id: 'mapa' as const, label: t('mobile.tabMapOst') }] : []),
  ];

  return (
    <>
      {err && <RetryBanner onRetry={() => { setErr(null); load(); }} />}
      <div className="crumbs">
        <button type="button" className="crumb-link" onClick={goBack}><ArrowLeft size={13} /> {t('detail.back')}</button>
        <span className="tb-sep">/</span>
        <span className="crumb-here">{g.name}</span>
      </div>

      <section className="dossier-hero">
        <div className="dossier-facade">
          <BackdropArt className="hero-art" sources={heroSources} eager />
          <div className="hero-scrim" />
          <Cover appid={g.appid} name={g.name} iconUrl={g.iconUrl} coverUrl={g.coverImage} headerImage={g.headerImage} className="dossier-cover" eager />
          <div className="dossier-seal">
            {achPrivate ? (
              <div className="no-comp is-private" title={t('detail.achievementsPrivateTitle')}>
                <Lock size={16} aria-hidden="true" />
                <small>{t('detail.achievementsPrivateShort')}</small>
              </div>
            ) : comp ? (
              <Ring pct={comp.pct} size={82} stroke={5}>
                <b>{pctLabel(comp.pct)}</b>
                <span>{comp.earned}/{comp.total}</span>
              </Ring>
            ) : (
              <div className="no-comp"><span>—</span><small>{t('detail.noAchievementsShort')}</small></div>
            )}
          </div>
        </div>
        <div className="dossier-body">
          <div className="dossier-tags">
            {ug.isFamily && <span className="tag family" title={t('detail.familyHint')}>{t('common.family')}</span>}
            {d.reviewSummary?.score > 0 && (
              <span className="tag rating-tag" title={t('detail.steamRatingTitle', { pct: d.reviewSummary.pct, n: fmtInt(d.reviewSummary.total) })}>
                ★ {t(`rating.${d.reviewSummary.score}`)} · {d.reviewSummary.pct}%
              </span>
            )}
            {(g.genres || []).map((x: string) => <span key={x} className="tag">{localizeGenre(x)}</span>)}
            {g.priceCents != null && <span className="tag gold">{g.priceCents === 0 ? t('detail.free') : fmtMoney(g.priceCents, g.priceCurrency)}</span>}
            {(g.hasTradingCards || tcards) && (
              <a className="tag gold trading-tag" href={`https://steamcommunity.com/app/${g.appid}/tradingcards/`} target="_blank" rel="noreferrer" onClick={(e) => openExternal(`https://steamcommunity.com/app/${g.appid}/tradingcards/`, e)}>
                {t('detail.tradingCards')} <ExternalLink size={10} />
              </a>
            )}
          </div>
          <h1 className="dossier-title">{g.name}</h1>
          {g.shortDescription && <p className="dossier-desc">{g.shortDescription}</p>}
          <GameCredits developers={g.developers} publishers={g.publishers} developerWebsite={g.developerWebsite} website={g.website} />
          <div className="dossier-rule" />
          <div className="dossier-meta">
            <span title={customHours != null ? t('collection.hoursModeCustom') : undefined}><b>{fmtPlaytime(customHours != null ? customHours : ug.playtimeHours)}</b> {t('detail.hoursPlayedSuffix')}</span>
            <i />
            <span>{ug.lastPlayed ? t('detail.lastPlayed', { ago: timeAgo(ug.lastPlayed, t) }) : t('detail.neverPlayed')}</span>
            {g.releaseDate && (<><i /><span>{t('detail.release', { date: g.releaseDate })}</span></>)}
          </div>
          <div className="dossier-actions">
            <TopFiveButton
              item={{
                owned: true, source: 'steam', sourceId: String(g.appid), name: g.name,
                coverImage: g.coverImage ?? null, headerImage: g.headerImage ?? null, iconUrl: g.iconUrl ?? null,
                steamAppid: Number(g.appid), igdbId: null,
              }}
            />
            <AddToListButton
              item={{
                source: 'steam', sourceId: String(g.appid), external: false,
                steamAppid: Number(g.appid), igdbId: null, name: g.name,
                coverImage: g.coverImage ?? null, headerImage: g.headerImage ?? null, iconUrl: g.iconUrl ?? null,
              }}
            />
            <button type="button" className="btn btn-accent btn-sm dossier-challenge-btn" onClick={() => setChallengeOpen(true)}>
              <Swords size={13} /> {t('challenges.challengeFriend')}
            </button>
          </div>
        </div>
      </section>

      {isMobile && (
        <div className="gd-tabs" role="tablist" aria-label={t('mobile.detailTabsAria')}>
          {gdTabs.map((tb) => (
            <button
              key={tb.id}
              type="button"
              role="tab"
              aria-selected={mtab === tb.id}
              className={`gd-tab ${mtab === tb.id ? 'on' : ''}`}
              onClick={() => setMtab(tb.id)}
            >
              <span>{tb.label}</span>
              {tb.badge ? <span className="gd-tab-badge">{tb.badge}</span> : null}
            </button>
          ))}
        </div>
      )}

      <div className={`dossier-grid ${hasPlan ? '' : 'single'}`}>
        {hasPlan && (
          <aside className={`panel plan-panel ${tabClass('resumen')}`} ref={planRef} id="plan">
            <div className="panel-head">
              <div>
                <h2 className="panel-title">{t('detail.planTitle')}</h2>
              </div>
              <span className="tag gold">{tp('detail.planLeft', plan.length, { n: plan.length })}</span>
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

        <section className={`panel ach-panel ${tabClass('logros')}`}>
          <div className="panel-head">
            <div>
              <div className="kicker">{t('detail.collectionKicker')}</div>
              <h2 className="panel-title">{t('detail.achievementsTitle')} {scopedAch.length > 0 ? <span className="pt-count">({scopedAch.length})</span> : null}</h2>
            </div>
            <div className="ach-head-meta">
              {achPrivate && (
                <span className="tag gold"><Lock size={10} aria-hidden="true" /> {t('detail.achievementsPrivateShort')}</span>
              )}
              {!achPrivate && scopedAch.length > 0 && (
                <span className="mono-dim">
                  {pending === 1
                    ? t('detail.unlockedMeta', { earned: scopedEarned, pending })
                    : t('detail.unlockedMetaMany', { earned: scopedEarned, pending })}
                </span>
              )}
              {!achPrivate && (isPerfect ? <span className="tag gold">{t('detail.platinumTag')}</span> : comp && <span className="tag gold">{pctLabel(scopedPct)}</span>)}
            </div>
          </div>

          {achPrivate ? (
            <div className="ach-private" role="status">
              <span className="ach-private-ic" aria-hidden="true"><Lock size={19} /></span>
              <div className="ach-private-copy">
                <b>{t('detail.achievementsPrivateTitle')}</b>
                <p>{t('detail.achievementsPrivateText')}</p>
                <div className="ach-private-actions">
                  <button
                    type="button" className="btn btn-accent btn-sm"
                    onClick={(e) => openExternal('https://steamcommunity.com/my/edit/settings', e)}
                  >
                    {t('detail.achievementsPrivateOpen')} <ExternalLink size={11} aria-hidden="true" />
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={reload}>
                    {t('detail.achievementsPrivateRetry')}
                  </button>
                </div>
              </div>
            </div>
          ) : (
          <>
          {isGrouped && (
            <div
              className="ach-group-tabs"
              role="tablist"
              aria-label={t('detail.achGroupsAria')}
              onKeyDown={tabKeyNav(['all', ...groups.map((gr: any) => String(gr.id))], activeGroupKey, (key) => { setAchGroupSel(key); setExpanded(false); })}
            >
              <button
                type="button"
                role="tab"
                id="ach-group-tab-all"
                data-tab-id="all"
                aria-selected={activeGroupKey === 'all'}
                aria-controls="ach-group-panel"
                tabIndex={activeGroupKey === 'all' ? 0 : -1}
                className={`ach-group-tab ${activeGroupKey === 'all' ? 'on' : ''}`}
                title={`${t('detail.allGroups')} · ${fmtInt(ach.length)}`}
                onClick={() => { setAchGroupSel('all'); setExpanded(false); }}
              >
                <span className="agt-name">{t('detail.allGroups')}</span>
                <span className="agt-count">{fmtInt(ach.length)}</span>
              </button>
              {groups.map((gr: any) => {
                const key = String(gr.id);
                const label = groupLabel(gr);
                const on = activeGroupKey === key;
                return (
                  <button
                    type="button"
                    role="tab"
                    id={`ach-group-tab-${key}`}
                    data-tab-id={key}
                    aria-selected={on}
                    aria-controls="ach-group-panel"
                    tabIndex={on ? 0 : -1}
                    key={key}
                    className={`ach-group-tab ${on ? 'on' : ''}`}
                    title={`${label} · ${fmtInt(gr.earned)}/${fmtInt(gr.total)} · ${pctLabel(gr.pct)}`}
                    onClick={() => { setAchGroupSel(key); setExpanded(false); }}
                  >
                    {gr.isDlc && <span className="agt-dlc">{t('detail.dlcTag')}</span>}
                    <span className="agt-name">{label}</span>
                    <span className="agt-count">{fmtInt(gr.total)}</span>
                  </button>
                );
              })}
            </div>
          )}

          {isMobile && scopedAch.length > 0 && (
            <div className="m-chips gd-ach-filter" role="group" aria-label={t('mobile.tabAchievements')}>
              {(['all', 'unlocked', 'locked'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  className={`m-chip ${achFilter === f ? 'on' : ''}`}
                  aria-pressed={achFilter === f}
                  onClick={() => { setAchFilter(f); setExpanded(false); }}
                >
                  {t(f === 'all' ? 'mobile.filterAll' : f === 'unlocked' ? 'mobile.filterUnlocked' : 'mobile.filterLocked')}
                </button>
              ))}
            </div>
          )}

          <div {...(isGrouped ? { role: 'tabpanel', id: 'ach-group-panel', 'aria-labelledby': `ach-group-tab-${activeGroupKey}` } : {})}>
          {ach.length === 0 ? (
            <Empty title={t('detail.noAchTitle')} text={t('detail.noAchText')} />
          ) : filteredAch.length === 0 ? (
            <div className="inline-empty gd-ach-empty">{t('mobile.noAchFiltered')}</div>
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
              {filteredAch.length > 10 && (
                <button className="btn btn-ghost btn-sm ach-more" onClick={() => setExpanded((v) => !v)}>
                  {expanded ? t('detail.seeLess') : <>{t('detail.seeAllAch', { n: filteredAch.length })} <ArrowRight size={13} /></>}
                </button>
              )}
            </>
          )}
          </div>
          </>
          )}
        </section>
      </div>

      {/* Map Genie interactive map (full catalog: 279 games / 849 maps) */}
      <GameMapPanel steamAppid={g.appid} title={g.name} className={tabClass('mapa')} />

      {/* Soundtrack search links (all games) - on phones it shares the "Mapa y OST" tab */}
      <DeferredOstPanel steamAppid={g.appid} title={g.name} className={tabClass('mapa')} />

      {/* Steam Trading Cards: owned + missing cards, right below plan and achievements */}
      {(g.hasTradingCards || tcards) && (
        <section className={`panel cards-panel ${tabClass('resumen')}`}>
          <div className="panel-head cards-head">
            <div>
              <h2 className="panel-title">{t('cards.title')}</h2>
              <p className="panel-sub">
                {tcards ? t('cards.sub', { owned: tcards.owned, total: tcards.total }) : t('cards.unavailableSub')}
              </p>
            </div>
            <div className="cards-head-side">
              {tcards && (
                <span className={`tag ${tcards.owned >= tcards.total && tcards.total > 0 ? 'gold' : ''}`}>
                  {t('cards.progress', { owned: tcards.owned, total: tcards.total })}
                </span>
              )}
              <a className="btn btn-ghost btn-sm" href={cardsUrl} target="_blank" rel="noreferrer" onClick={(e) => openExternal(cardsUrl, e)}>
                {t('cards.openSteam')} <ExternalLink size={12} />
              </a>
            </div>
          </div>
          {tcards ? (
            <>
              <div className="cards-progress" aria-hidden="true"><i style={{ width: `${cardsPct}%` }} /></div>
              <div className="cards-grid">
                {tcards.cards.map((c: any, i: number) => <TradingCardTile key={`${c.name}-${i}`} card={c} t={t} />)}
              </div>
            </>
          ) : cardsLoading ? (
            <div className="cards-unavailable cards-compact">
              <Loader2 size={16} className="spin" aria-hidden="true" />
              <span>{t('common.loading')}</span>
            </div>
          ) : (
            <div className="cards-unavailable cards-compact">
              <Star size={16} aria-hidden="true" />
              <span className="cards-compact-txt"><b>{t('cards.unavailableTitle')}</b> {t('cards.unavailableSub')}</span>
              <a className="btn btn-ghost btn-sm" href={cardsUrl} target="_blank" rel="noreferrer" onClick={(e) => openExternal(cardsUrl, e)}>{t('cards.openSteam')} <ExternalLink size={12} /></a>
            </div>
          )}
        </section>
      )}

      {/* Reviews: friends who use Güire + general reviews from all Güire users, with likes */}
      <section className={`panel reviews-panel ${tabClass('resenas')}`}>
        <div className="panel-head">
          <div>
            <h2 className="panel-title">{t('reviews.sectionTitle')}</h2>
          </div>
        </div>
        <div className="reviews-layout">
          <form className="review-form" onSubmit={saveReview}>
            <div className="review-form-head">
              <span className="kicker">{myReview ? t('reviews.yourKickerEdit') : t('reviews.yourKicker')}</span>
              <b>{t('reviews.formTitle')}</b>
            </div>
            {!revResolved ? (
              <div className="reviews-note"><Loader2 size={14} className="spin" /><span>{t('common.loading')}</span></div>
            ) : rev.linked === false ? (
              <div className="reviews-note"><Lock size={15} /><span>{t('reviews.unlinked')}</span></div>
            ) : (
              <>
                <div className="rating-row">
                  <div className="rating-big"><b>{fmtRating(Number(reviewRating))}</b><span>/ 10</span></div>
                  <div className="rating-control">
                    <input
                      type="range" min={1} max={10} step={0.1} value={Number(reviewRating)}
                      onChange={(e) => { reviewDirty.current = true; setReviewRating(e.target.value); }}
                      aria-label={t('reviews.ratingAria')}
                      style={{ ['--pct' as any]: `${((Number(reviewRating) - 1) / 9) * 100}%` }}
                    />
                    <div className="rating-scale"><span>1</span><span>5</span><span>10</span></div>
                  </div>
                </div>
                <textarea
                  className="review-textarea" rows={4} maxLength={4000} value={reviewText}
                  onChange={(e) => { reviewDirty.current = true; setReviewText(e.target.value); }}
                  placeholder={t('reviews.textPlaceholder')} aria-label={t('reviews.textAria')}
                />
                <div className="review-form-foot">
                  <div className="review-actions">
                    {myReview && (
                      <button type="button" className="btn btn-ghost btn-sm review-delete" onClick={() => setConfirmDeleteReview(true)} disabled={reviewSaving}>
                        <Trash2 size={12} /> {t('reviews.delete')}
                      </button>
                    )}
                    <button type="submit" className="btn btn-accent btn-sm" disabled={reviewSaving}>
                      {reviewSaving ? <Loader2 size={13} className="spin" /> : <Send size={12} />} {myReview ? t('reviews.update') : t('reviews.publish')}
                    </button>
                  </div>
                </div>
                {reviewError && <div className="alert err" role="alert" style={{ marginTop: 8 }}>{reviewError}</div>}
              </>
            )}
          </form>

          <ReviewScopeList basePath={baseRevewsPath} friendsRev={rev} resolved={revResolved} />
        </div>
      </section>

      {challengeOpen && <ChallengeModal game={g} achievements={ach} onClose={() => setChallengeOpen(false)} />}

      {confirmDeleteReview && (
        <ConfirmDialog
          title={t('reviews.delete')}
          message={t('reviews.confirmDelete')}
          confirmLabel={t('reviews.delete')}
          danger
          busy={reviewSaving}
          onConfirm={removeReview}
          onCancel={() => setConfirmDeleteReview(false)}
        />
      )}

    </>
  );
}
