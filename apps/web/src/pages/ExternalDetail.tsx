import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ExternalLink, Library, Loader2, Lock, NotebookPen, Plus, Send, Star, Trash2 } from 'lucide-react';
import { api, peekCache } from '../api';
import { errorText, friendlyError } from '../errors';
import RetryBanner from '../components/RetryBanner';
import { openExternal } from '../external';
import { useApp } from '../store';
import { useI18n } from '../i18n';
import { fmtCompletedDate, fmtPlaytime, fmtRating, localizeGenre, timeAgo } from '../format';
import ReviewText from '../components/ReviewText';
import { Avatar, BackdropArt, Cover, Empty, Loader, Ring } from '../components/Bits';
import EntryEditor from '../components/EntryEditor';
import { TopFiveButton } from '../components/TopFive';
import GameMapPanel from '../components/GameMapPanel';
import ConfirmDialog from '../components/ConfirmDialog';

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
  const { t, tp, lang } = useI18n();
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
  if (!d) return <div className="page-loader"><Loader text={t('detail.loading')} /></div>;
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

  return (
    <>
      {err && <RetryBanner onRetry={() => { setErr(null); load(); }} />}
      <div className="crumbs">
        <button type="button" className="crumb-link" onClick={() => { const st: any = window.history.state; if (st && typeof st.idx === 'number' && st.idx > 0) navigate(-1); else navigate('/juegos'); }}><ArrowLeft size={13} /> {t('detail.back')}</button>
        <span className="tb-sep">/</span>
        <span className="crumb-here">{entry.name}</span>
      </div>

      <section className="dossier-hero">
        <BackdropArt className="hero-art" sources={[entry.headerImage, entry.coverImage]} eager />
        <div className="hero-scrim" />
        <div className="dossier-content">
          <Cover
            appid={entry.steamAppid || 0}
            name={entry.name}
            iconUrl={entry.iconUrl}
            coverUrl={entry.coverImage}
            headerImage={entry.headerImage}
            className="dossier-cover"
            eager
          />
          <div className="dossier-main">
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
          <div className="dossier-comp" title={t('reviews.title')}>
            {!revResolved ? (
              <div className="no-comp"><Loader2 size={18} className="spin" /><small>{t('common.loading')}</small></div>
            ) : reviewAvg != null ? (
              <Ring pct={reviewPct} size={104} stroke={7}>
                <b>{fmtRating(reviewAvg)}</b>
                <span>/ 10</span>
              </Ring>
            ) : (
              <div className="no-comp"><span>★</span><small>{t('reviews.emptyShort')}</small></div>
            )}
          </div>
        </div>
      </section>

      {/* Map Genie interactive map (full catalog: 279 games / 849 maps) */}
      <GameMapPanel steamAppid={mapAppid} igdbId={igdbId} title={entry.name} />

      {/* Friends' reviews that use Güire (shared through the cloud for external games too) */}
      <section className="panel reviews-panel">
        <div className="panel-head">
          <div>
            <h2 className="panel-title">{t('reviews.title')}</h2>
          </div>
          {rev.summary?.count > 0 && (
            <span className="tag gold"><Star size={10} fill="currentColor" /> {tp('reviews.summaryTag', rev.summary.count, { avg: fmtRating(rev.summary.average), n: rev.summary.count })}</span>
          )}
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

          <div className="reviews-list-wrap">
            <div className="reviews-list-head">
              <span className="kicker">{t('reviews.friendsKicker')}</span>
              <span className="mono-dim">
                {rev.summary?.count > 0 ? tp('reviews.summary', rev.summary.count, { avg: fmtRating(rev.summary.average), n: rev.summary.count }) : t('reviews.emptyShort')}
              </span>
            </div>
            {!revResolved ? (
              <div className="inline-empty">{t('common.loading')}</div>
            ) : rev.items?.length ? (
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
                    {r.text && <ReviewText text={r.text} className="review-body" lines={5} />}
                  </article>
                ))}
              </div>
            ) : (
              <div className="inline-empty">{rev.linked === false ? t('reviews.unlinked') : t('reviews.empty')}</div>
            )}
          </div>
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
