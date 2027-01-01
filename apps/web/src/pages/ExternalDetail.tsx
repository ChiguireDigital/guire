import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ExternalLink, Library, Loader2, Lock, NotebookPen, Plus, Send, Trash2 } from 'lucide-react';
import GameCredits from '../components/GameCredits';
import { api, peekCache } from '../api';
import { errorText, friendlyError } from '../errors';
import RetryBanner from '../components/RetryBanner';
import { openExternal } from '../external';
import { useApp } from '../store';
import { useI18n } from '../i18n';
import { fmtCompletedDate, fmtPlaytime, fmtRating, localizeGenre } from '../format';
import ReviewScopeList from '../components/ReviewScopeList';
import { BackdropArt, Cover, Empty, Ring, PageLoader } from '../components/Bits';
import EntryEditor from '../components/EntryEditor';
import { TopFiveButton } from '../components/TopFive';
import { AddToListButton } from '../components/AddToListButton';
import GameMapPanel from '../components/GameMapPanel';
import GameOstPanel from '../components/GameOstPanel';
import ConfirmDialog from '../components/ConfirmDialog';
import { useIsMobile } from '../components/MobileUI';
import { resolveMapGenieGame } from '../mapgenie';
import { resolveSoundtrackName } from '../soundtracks';

function reviewErrorText(e: any, t: (key: string, vars?: Record<string, string | number>) => string): string {
  const code = String(e?.code || '');
  const raw = String(e?.message || '');
  const both = `${code} ${raw}`;
  if (code === 'cloud_unlinked' || /cloud account not linked/i.test(both)) return t('reviews.errCloud');
  if (/rating must be between/i.test(both)) return t('reviews.errRating');
  if (code === 'not_found' || /game not found|no longer in your collection/i.test(both)) return t('reviews.errNotFoundCollection');
  return errorText(e, t, 'reviews.errSave');
}

export default function ExternalDetail() {
  const { source = '', sourceId = '' } = useParams();
  const navigate = useNavigate();
  const { t, lang } = useI18n();
  const { toast } = useApp();
  const basePath = `/api/collection/detail/${encodeURIComponent(source)}/${encodeURIComponent(sourceId)}`;
  // lazy=1 returns the game dossier immediately with cached reviews (or none); reviews then load
  // in a second lightweight request so the page never waits on the cloud to paint.
  const apiPath = `${basePath}?lang=${lang}&lazy=1`;
  const [d, setD] = useState<any>(() => peekCache(apiPath));
  const [err, setErr] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const reload = () => { setErr(null); setReloadTick((n) => n + 1); };
  const [reviews, setReviews] = useState<any>(() => peekCache(apiPath)?.reviews || null);
  const [reviewRating, setReviewRating] = useState<string>('8.5');
  const [reviewText, setReviewText] = useState('');
  const [reviewSaving, setReviewSaving] = useState(false);
  const [confirmDeleteReview, setConfirmDeleteReview] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const reviewDirty = useRef(false);
  const reviewsSeq = useRef(0);
  const [collectionOpen, setCollectionOpen] = useState(false);
  const isMobile = useIsMobile();
  const [mtab, setMtab] = useState<'resenas' | 'mapa'>('resenas');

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
    api(`${basePath}/reviews?lang=${lang}`).then((res: any) => {
      if (id !== reviewsSeq.current || !res?.reviews) return;
      if (reviewDirty.current) setReviews(res.reviews);
      else applyReviews(res.reviews);
    }).catch(() => { /* the dossier still works without reviews */ });
  }

  function load() {
    api(apiPath).then((res) => {
      setD(res);
      setErr(null);
      if (res.reviews) {
        if (reviewDirty.current) setReviews(res.reviews);
        else applyReviews(res.reviews);
      } else if (res.reviewsPending) {
        fetchReviews();
      }
    }).catch((e: any) => setErr(friendlyError(e, t, 'detail.errorTitle')));
  }

  useEffect(() => {
    reviewsSeq.current += 1;
    const cached = peekCache(apiPath);
    setD(cached);
    setErr(null);
    setCollectionOpen(false);
    setMtab('resenas');
    setReviewError(null);
    setReviews(cached?.reviews || null);
    if (cached?.reviews?.myReview) {
      setReviewRating(String(cached.reviews.myReview.rating));
      setReviewText(cached.reviews.myReview.text || '');
    } else {
      setReviewRating('8.5');
      setReviewText('');
    }
    reviewDirty.current = false;
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, sourceId, lang, reloadTick]);

  async function saveReview(e: FormEvent) {
    e.preventDefault();
    const r = Number(reviewRating);
    if (!Number.isFinite(r) || r < 1 || r > 10) { setReviewError(t('reviews.errRating')); return; }
    setReviewSaving(true);
    setReviewError(null);
    try {
      const res = await api(`${basePath}/reviews`, {
        method: 'POST',
        body: { rating: Math.round(r * 10) / 10, text: reviewText.trim() },
      });
      applyReviews(res.reviews);
      toast(t('reviews.savedToast'), 'ok');
    } catch (e: any) {
      setReviewError(reviewErrorText(e, t));
    } finally {
      setReviewSaving(false);
    }
  }

  async function removeReview() {
    setConfirmDeleteReview(false);
    setReviewSaving(true);
    setReviewError(null);
    try {
      const res = await api(`${basePath}/reviews`, { method: 'DELETE' });
      applyReviews(res.reviews);
      setReviewRating('8.5');
      setReviewText('');
      reviewDirty.current = false;
      toast(t('reviews.deletedToast'), 'ok');
    } catch (e: any) {
      setReviewError(reviewErrorText(e, t));
    } finally {
      setReviewSaving(false);
    }
  }

  if (err && !d) {
    return (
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
  }
  if (!d) return <PageLoader label={t('detail.loading')} />;
  const entry = d.entry || d.game;
  const inCollection = !!d.entry;
  const steamOwned = !!d.steamOwned;
  const steamAppid = d.steamAppid || entry?.steamAppid || null;
  if (!entry) {
    return (
      <div className="panel">
        <Empty title={t('detail.errorTitle')} text={t('reviews.errNotFoundCollection')} action={<Link to="/juegos" className="btn btn-ghost btn-sm">{t('detail.errorBack')}</Link>} />
      </div>
    );
  }

  const sourceLabel = t(entry.source === 'igdb' ? 'games.externalPillIgdb' : 'games.externalPillSteam');
  const revResolved = !!(reviews || d.reviews);
  const rev = reviews || d.reviews || { linked: false, demo: false, items: [], summary: { count: 0, average: 0 }, myReview: null };
  const myReview = rev.myReview || null;
  const reviewAvg = rev.summary?.count > 0 ? Number(rev.summary.average) : null;
  const reviewPct = reviewAvg != null ? Math.max(0, Math.min(100, Math.round(reviewAvg * 10))) : 0;
  const hasPlatforms = !inCollection && Array.isArray(entry.platforms) && entry.platforms.length > 0;
  const hasHours = inCollection;
  const igdbId = entry.igdbId != null ? Number(entry.igdbId) : (entry.source === 'igdb' ? Number(entry.sourceId ?? sourceId) : null);
  const mapAppid = steamAppid || (entry.source === 'steam' ? entry.sourceId : null);
  const hasMap = !!resolveMapGenieGame({ steamAppid: mapAppid, igdbId, title: entry.name });
  // Same "Mapa y OST" tab as the Steam detail: soundtrack links no longer show under Reviews.
  const hasOst = !!resolveSoundtrackName({ steamAppid: mapAppid, igdbId, title: entry.name });
  const listTarget = steamOwned && steamAppid
    ? {
        source: 'steam' as const, sourceId: String(steamAppid), external: false,
        steamAppid: Number(steamAppid), igdbId: null, name: entry.name,
        coverImage: entry.coverImage ?? null, headerImage: entry.headerImage ?? null, iconUrl: entry.iconUrl ?? null,
      }
    : {
        source: entry.source === 'igdb' ? 'igdb' as const : 'steam' as const,
        sourceId: String(entry.sourceId ?? sourceId), external: true,
        steamAppid: steamAppid ? Number(steamAppid) : (entry.steamAppid ? Number(entry.steamAppid) : null),
        igdbId: entry.igdbId != null ? Number(entry.igdbId) : (entry.source === 'igdb' ? Number(entry.sourceId ?? sourceId) : null),
        name: entry.name,
        coverImage: entry.coverImage ?? null, headerImage: entry.headerImage ?? null, iconUrl: entry.iconUrl ?? null,
      };
  const tabClass = (id: 'resenas' | 'mapa') => (isMobile && mtab !== id ? 'm-tab-hidden' : '');

  return (
    <>
      {err && <RetryBanner onRetry={() => { setErr(null); load(); }} />}
      <div className="crumbs">
        <button type="button" className="crumb-link" onClick={() => { const st: any = window.history.state; if (st && typeof st.idx === 'number' && st.idx > 0) navigate(-1); else navigate('/juegos'); }}><ArrowLeft size={13} /> {t('detail.back')}</button>
        <span className="tb-sep">/</span>
        <span className="crumb-here">{entry.name}</span>
      </div>

      <section className="dossier-hero">
        <div className="dossier-facade">
          <BackdropArt className="hero-art" sources={[entry.headerImage, entry.coverImage]} eager />
          <div className="hero-scrim" />
          <Cover
            appid={entry.steamAppid || 0}
            name={entry.name}
            iconUrl={entry.iconUrl}
            coverUrl={entry.coverImage}
            headerImage={entry.headerImage}
            className="dossier-cover"
            eager
          />
          <div className="dossier-seal" title={t('reviews.title')}>
            {!revResolved ? (
              <div className="no-comp"><Loader2 size={18} className="spin" aria-hidden="true" /><small>{t('common.loading')}</small></div>
            ) : reviewAvg != null ? (
              <Ring pct={reviewPct} size={82} stroke={5}>
                <b>{fmtRating(reviewAvg)}</b>
                <span>/ 10</span>
              </Ring>
            ) : (
              <div className="no-comp"><span>★</span><small>{t('reviews.emptyShort')}</small></div>
            )}
          </div>
        </div>
        <div className="dossier-body">
          <div className="dossier-tags">
            <span className="tag">{sourceLabel}</span>
            {steamOwned && <span className="tag gold"><Library size={10} /> {t('catalog.inLibrary')}</span>}
            {!inCollection && entry.communityRating != null && (
              <span className="tag">IGDB {entry.communityRating}</span>
            )}
            {(entry.genres || []).map((x: string) => <span key={x} className="tag">{localizeGenre(x)}</span>)}
          </div>
          <h1 className="dossier-title">{entry.name}</h1>
          {entry.summary && <p className="dossier-desc">{entry.summary}</p>}
          <GameCredits
            developers={(d.game?.developers?.length ? d.game.developers : entry.developers)}
            publishers={(d.game?.publishers?.length ? d.game.publishers : entry.publishers)}
            developerWebsite={d.game?.developerWebsite || entry.developerWebsite}
            website={d.game?.website || entry.website}
          />
          <div className="dossier-rule" />
          <div className="dossier-meta">
            {hasHours && (
              <span><b>{entry.hours != null ? fmtPlaytime(entry.hours) : '—'}</b> {t('detail.hoursPlayedSuffix')}</span>
            )}
            {!inCollection && hasPlatforms && (
              <span>{(entry.platforms || []).slice(0, 2).join(' · ')}</span>
            )}
            {inCollection && entry.platform && (<><i /><span>{entry.platform}</span></>)}
            {entry.releaseYear && (
              <>
                {(hasHours || inCollection || hasPlatforms) && <i />}
                <span>{t('detail.release', { date: String(entry.releaseYear) })}</span>
              </>
            )}
          </div>
          <div className="dossier-actions">
            <button type="button" className="btn btn-accent btn-sm" onClick={() => setCollectionOpen(true)}>
              {inCollection ? <NotebookPen size={13} /> : <Plus size={13} />}
              {inCollection ? t('detail.personalEdit') : (steamOwned ? t('catalog.addExternalCopy') : t('catalog.add'))}
            </button>
            <TopFiveButton
              item={{
                owned: false,
                source: entry.source === 'igdb' ? 'igdb' : 'steam',
                sourceId: String(entry.sourceId ?? sourceId),
                name: entry.name,
                coverImage: entry.coverImage ?? null, headerImage: entry.headerImage ?? null, iconUrl: entry.iconUrl ?? null,
                steamAppid: steamAppid ? Number(steamAppid) : null,
                igdbId: entry.igdbId != null ? Number(entry.igdbId) : (entry.source === 'igdb' ? Number(entry.sourceId ?? sourceId) : null),
              }}
            />
            <AddToListButton item={listTarget} />
            {steamOwned && steamAppid && (
              <Link to={`/juegos/${steamAppid}`} className="btn btn-ghost btn-sm">
                <Library size={13} /> {t('catalog.openSteamDetail')}
              </Link>
            )}
            {entry.sourceUrl && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={(e) => openExternal(entry.sourceUrl, e)}>
                <ExternalLink size={13} /> {t('collection.openSource', { source: sourceLabel })}
              </button>
            )}
          </div>
        </div>
      </section>

      {isMobile && (hasMap || hasOst) && (
        <div className="gd-tabs" role="tablist" aria-label={t('mobile.detailTabsAria')}>
          <button type="button" role="tab" aria-selected={mtab === 'resenas'} className={`gd-tab ${mtab === 'resenas' ? 'on' : ''}`} onClick={() => setMtab('resenas')}>
            <span>{t('reviews.sectionTitle')}</span>
            {rev.summary?.count ? <span className="gd-tab-badge">{String(rev.summary.count)}</span> : null}
          </button>
          <button type="button" role="tab" aria-selected={mtab === 'mapa'} className={`gd-tab ${mtab === 'mapa' ? 'on' : ''}`} onClick={() => setMtab('mapa')}>
            <span>{t('mobile.tabMapOst')}</span>
          </button>
        </div>
      )}

      {/* Map Genie interactive map (full catalog: 279 games / 849 maps) */}
      <GameMapPanel steamAppid={mapAppid} igdbId={igdbId} title={entry.name} className={tabClass('mapa')} />

      {/* Soundtrack search links (all games) — on phones it shares the "Mapa y OST" tab */}
      <GameOstPanel steamAppid={mapAppid} igdbId={igdbId} title={entry.name} className={tabClass('mapa')} />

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

          <ReviewScopeList basePath={`${basePath}/reviews`} friendsRev={rev} resolved={revResolved} />
        </div>
      </section>

      {collectionOpen && (
        <EntryEditor
          initial={{
            source: entry.source === 'igdb' ? 'igdb' : 'steam', sourceId: String(entry.sourceId),
            steamAppid: entry.steamAppid || null, igdbId: entry.igdbId || null,
            name: entry.name, coverImage: entry.coverImage ?? null, headerImage: entry.headerImage ?? null, iconUrl: entry.iconUrl ?? null,
            releaseYear: entry.releaseYear ?? null, genres: entry.genres || [], platforms: entry.platforms || [],
            summary: entry.summary || '', sourceUrl: entry.sourceUrl || null, owned: false,
          }}
          entry={inCollection ? entry : null}
          onClose={() => setCollectionOpen(false)}
          onSaved={(nextEntry) => {
            if (nextEntry && !nextEntry.external && nextEntry.source === 'steam') {
              navigate(`/juegos/${nextEntry.sourceId}`);
              return;
            }
            const nextAppid = nextEntry?.steamAppid || null;
            const nextKey = nextAppid ? null : (nextEntry?.source === 'igdb' ? `igdb:${nextEntry.sourceId}` : `steam:${nextEntry.sourceId}`);
            setD((prev: any) => (prev ? {
              ...prev,
              entry: nextEntry, game: nextEntry, inCollection: true,
              reviewMode: nextAppid ? 'appid' : 'gameKey', reviewAppid: nextAppid, gameKey: nextKey,
            } : prev));
            setCollectionOpen(false);
          }}
          onDeleted={() => { setCollectionOpen(false); navigate('/juegos'); }}
        />
      )}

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
