import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, ExternalLink, Loader2, Lock, MessageSquare, NotebookPen, Plus, Send, Star, Swords, Trash2 } from 'lucide-react';
import { api, peekCache } from '../api';
import { openExternal } from '../external';
import { useApp } from '../store';
import { useI18n } from '../i18n';
import { fmtCompletedDate, fmtDate, fmtInt, fmtPlaytime, fmtMoney, fmtRating, initials, localizeGenre, pctLabel, timeAgo, steamHeroUrl } from '../format';
import { getLadder } from '../ladder';
import { AchMedal, Avatar, BackdropArt, Cover, Empty, Loader, Ring } from '../components/Bits';
import ChallengeModal from '../components/ChallengeModal';
import EntryEditor from '../components/EntryEditor';

function reviewErrorText(e: any, t: (key: string, vars?: Record<string, string | number>) => string): string {
  const code = String(e?.code || e?.message || '');
  if (/cloud account not linked/i.test(code)) return t('reviews.errCloud');
  if (/rating must be between/i.test(code)) return t('reviews.errRating');
  if (/game not found/i.test(code)) return t('reviews.errNotFound');
  return code || t('reviews.errSave');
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
  const { t, lang } = useI18n();
  const { toast } = useApp();
  const apiPath = `/api/games/${appid}?lang=${lang}`;
  const [d, setD] = useState<any>(() => peekCache(apiPath));
  const [err, setErr] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const planRef = useRef<HTMLDivElement>(null);
  const wantPlan = params.get('plan') === '1';
  const [reviews, setReviews] = useState<any>(() => peekCache(apiPath)?.reviews || null);
  const [reviewRating, setReviewRating] = useState<string>('8.5');
  const [reviewText, setReviewText] = useState('');
  const [reviewSaving, setReviewSaving] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const reviewDirty = useRef(false);
  const [challengeOpen, setChallengeOpen] = useState(false);
  const [collectionEntry, setCollectionEntry] = useState<any>(() => peekCache(apiPath)?.collectionEntry || null);
  const [collectionOpen, setCollectionOpen] = useState(false);
  const [cards, setCards] = useState<any>(() => peekCache(apiPath)?.tradingCards || null);
  const [cardsLoading, setCardsLoading] = useState(false);
  const cardsTried = useRef('');

  function applyReviews(rev: any) {
    setReviews(rev || null);
    if (rev?.myReview) {
      setReviewRating(String(rev.myReview.rating));
      setReviewText(rev.myReview.text || '');
      reviewDirty.current = false;
    }
  }

  function load() {
    api(apiPath).then((res) => {
      setD(res);
      setErr(null);
      setCollectionEntry(res.collectionEntry || null);
      if (res.tradingCards) setCards(res.tradingCards);
      if (res.reviews) {
        if (reviewDirty.current) setReviews(res.reviews);
        else applyReviews(res.reviews);
      }
    }).catch((e) => setErr(e.message || t('common.error')));
  }
  useEffect(() => {
    const cached = peekCache(apiPath);
    setD(cached);
    setErr(null);
    setExpanded(false);
    setChallengeOpen(false);
    setCollectionOpen(false);
    setCollectionEntry(cached?.collectionEntry || null);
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
  }, [appid, lang]);

  // Trading cards are not awaited when opening the page (the Steam Community page can take seconds);
  // they load in a second lightweight request once the detail is already visible.
  useEffect(() => {
    if (!d?.game?.hasTradingCards || cards) return;
    const key = `${appid}:${lang}`;
    if (cardsTried.current === key) return;
    cardsTried.current = key;
    let alive = true;
    setCardsLoading(true);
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
    if (!window.confirm(t('reviews.confirmDelete'))) return;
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
  const tcards = cards;
  const cardsPct = tcards && tcards.total ? Math.round((tcards.owned / tcards.total) * 100) : 0;
  const rev = reviews || d.reviews || { linked: false, demo: false, items: [], summary: { count: 0, average: 0 }, myReview: null };
  const myReview = rev.myReview || null;
  const cardsUrl = `https://steamcommunity.com/app/${g.appid}/tradingcards/`;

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
              {(g.genres || []).map((x: string) => <span key={x} className="tag">{localizeGenre(x)}</span>)}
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
            <div className="dossier-actions">
              <button type="button" className="btn btn-accent btn-sm dossier-challenge-btn" onClick={() => setChallengeOpen(true)}>
                <Swords size={13} /> {t('challenges.challengeFriend')}
              </button>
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

      {/* Steam Trading Cards: owned + missing cards, right below plan and achievements */}
      {g.hasTradingCards && (
        <section className="panel cards-panel">
          <div className="panel-head cards-head">
            <div>
              <div className="kicker">{t('cards.kicker')}</div>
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
            <div className="cards-unavailable">
              <Empty icon={<Star size={20} />} title={t('common.loading')} />
            </div>
          ) : (
            <div className="cards-unavailable">
              <Empty
                icon={<Star size={20} />}
                title={t('cards.unavailableTitle')}
                text={t('cards.unavailableText')}
                action={<a className="btn btn-ghost btn-sm" href={cardsUrl} target="_blank" rel="noreferrer" onClick={(e) => openExternal(cardsUrl, e)}>{t('cards.openSteam')} <ExternalLink size={12} /></a>}
              />
            </div>
          )}
        </section>
      )}

      {/* Personal collection note (0.14.0) */}
      <section className="panel personal-panel">
        <div className="panel-head">
          <div>
            <div className="kicker">{t('detail.personalKicker')}</div>
            <h2 className="panel-title">{t('detail.personalTitle')}</h2>
            {!collectionEntry && <p className="panel-sub">{t('detail.personalEmpty')}</p>}
          </div>
          <button type="button" className="btn btn-accent btn-sm personal-edit-btn" onClick={() => setCollectionOpen(true)}>
            {collectionEntry ? <NotebookPen size={13} /> : <Plus size={13} />}
            {collectionEntry ? t('detail.personalEdit') : t('detail.personalAdd')}
          </button>
        </div>
        {collectionEntry && (
          <div className="personal-body">
            <div className="personal-tags">
              <span className="tag gold">{t(`collection.status.${collectionEntry.status}`)}</span>
              {collectionEntry.rating != null && <span className="tag"><Star size={10} fill="currentColor" /> {fmtRating(collectionEntry.rating)} / 10</span>}
              {collectionEntry.platform && <span className="tag">{collectionEntry.platform}</span>}
              {collectionEntry.hours != null && <span className="tag">{fmtPlaytime(collectionEntry.hours)}</span>}
              {collectionEntry.completedDate && <span className="tag gold">{t('collection.completedTag', { date: fmtCompletedDate(collectionEntry.completedDate, collectionEntry.completedMonthOnly) })}</span>}
            </div>
            {collectionEntry.review && (
              <div className="personal-block">
                <span className="personal-k">{t('collection.reviewLabel')}</span>
                <p>{collectionEntry.review}</p>
              </div>
            )}
            {collectionEntry.notes && (
              <div className="personal-block">
                <span className="personal-k">{t('collection.notesLabel')}</span>
                <p>{collectionEntry.notes}</p>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Friends' reviews that use Güire */}
      <section className="panel reviews-panel">
        <div className="panel-head">
          <div>
            <div className="kicker">{t('reviews.kicker')}</div>
            <h2 className="panel-title">{t('reviews.title')}</h2>
            <p className="panel-sub">{t('reviews.sub')}</p>
          </div>
          {rev.summary?.count > 0 && (
            <span className="tag gold"><Star size={10} fill="currentColor" /> {t('reviews.summaryTag', { avg: fmtRating(rev.summary.average), n: rev.summary.count })}</span>
          )}
        </div>
        <div className="reviews-layout">
          <form className="review-form" onSubmit={saveReview}>
            <div className="review-form-head">
              <span className="kicker">{myReview ? t('reviews.yourKickerEdit') : t('reviews.yourKicker')}</span>
              <b>{t('reviews.formTitle')}</b>
            </div>
            {rev.linked === false ? (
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
                  className="review-textarea" rows={4} maxLength={1200} value={reviewText}
                  onChange={(e) => { reviewDirty.current = true; setReviewText(e.target.value); }}
                  placeholder={t('reviews.textPlaceholder')} aria-label={t('reviews.textAria')}
                />
                <div className="review-form-foot">
                  <span className="review-hint">{t('reviews.decimalHint')}</span>
                  <div className="review-actions">
                    {myReview && (
                      <button type="button" className="btn btn-ghost btn-sm review-delete" onClick={removeReview} disabled={reviewSaving}>
                        <Trash2 size={12} /> {t('reviews.delete')}
                      </button>
                    )}
                    <button type="submit" className="btn btn-accent btn-sm" disabled={reviewSaving}>
                      {reviewSaving ? <Loader2 size={13} className="spin" /> : <Send size={12} />} {myReview ? t('reviews.update') : t('reviews.publish')}
                    </button>
                  </div>
                </div>
                {reviewError && <div className="alert err" style={{ marginTop: 8 }}>{reviewError}</div>}
              </>
            )}
          </form>

          <div className="reviews-list-wrap">
            <div className="reviews-list-head">
              <span className="kicker">{t('reviews.friendsKicker')}</span>
              <span className="mono-dim">
                {rev.summary?.count > 0 ? t('reviews.summary', { avg: fmtRating(rev.summary.average), n: rev.summary.count }) : t('reviews.emptyShort')}
              </span>
            </div>
            {rev.items?.length ? (
              <div className="reviews-list">
                {rev.items.map((r: any) => (
                  <article className={`review-card ${r.isMe ? 'is-me' : ''}`} key={r.steamid}>
                    <div className="review-card-head">
                      <Avatar name={r.name} url={r.avatarUrl} size={32} />
                      <div className="review-who">
                        <b>{r.name}{r.isMe && <span className="tag gold review-you">{t('reviews.you')}</span>}</b>
                        <span>{r.updatedAt ? timeAgo(r.updatedAt, t) : ''}</span>
                      </div>
                      <span className="review-score"><Star size={11} fill="currentColor" /> {fmtRating(r.rating)}<small>/10</small></span>
                    </div>
                    {r.text && <p className="review-body">{r.text}</p>}
                  </article>
                ))}
              </div>
            ) : (
              <div className="inline-empty">{rev.linked === false ? t('reviews.unlinked') : t('reviews.empty')}</div>
            )}
          </div>
        </div>
      </section>

      {challengeOpen && <ChallengeModal game={g} achievements={ach} onClose={() => setChallengeOpen(false)} />}

      {collectionOpen && (
        <EntryEditor
          initial={{
            source: 'steam', sourceId: String(g.appid), steamAppid: Number(g.appid), igdbId: collectionEntry?.igdbId || null,
            name: g.name, coverImage: g.coverImage || collectionEntry?.coverImage || null, headerImage: g.headerImage || collectionEntry?.headerImage || null,
            iconUrl: g.iconUrl || null, releaseYear: collectionEntry?.releaseYear || null,
            genres: g.genres || collectionEntry?.genres || [], platforms: collectionEntry?.platforms || [],
            summary: g.shortDescription || collectionEntry?.summary || '',
            sourceUrl: collectionEntry?.sourceUrl || `https://store.steampowered.com/app/${g.appid}/`, owned: true,
          }}
          entry={collectionEntry}
          onClose={() => setCollectionOpen(false)}
          onSaved={(entry) => { setCollectionEntry(entry); setCollectionOpen(false); }}
          onDeleted={() => { setCollectionEntry(null); setCollectionOpen(false); }}
        />
      )}
    </>
  );
}
