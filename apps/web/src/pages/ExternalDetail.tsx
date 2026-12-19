import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ExternalLink, Loader2, Lock, NotebookPen, Plus, Send, Star, Trash2 } from 'lucide-react';
import { api, peekCache } from '../api';
import { openExternal } from '../external';
import { useApp } from '../store';
import { useI18n } from '../i18n';
import { fmtCompletedDate, fmtPlaytime, fmtRating, localizeGenre, timeAgo } from '../format';
import { Avatar, BackdropArt, Cover, Empty, Loader, Ring } from '../components/Bits';
import EntryEditor from '../components/EntryEditor';

function reviewErrorText(e: any, t: (key: string, vars?: Record<string, string | number>) => string): string {
  const code = String(e?.code || e?.message || '');
  if (/cloud account not linked/i.test(code)) return t('reviews.errCloud');
  if (/rating must be between/i.test(code)) return t('reviews.errRating');
  if (/game not found/i.test(code) || /no longer in your collection/i.test(code)) return t('reviews.errNotFoundCollection');
  return code || t('reviews.errSave');
}

export default function ExternalDetail() {
  const { source = '', sourceId = '' } = useParams();
  const navigate = useNavigate();
  const { t, lang } = useI18n();
  const { toast } = useApp();
  const basePath = `/api/collection/detail/${encodeURIComponent(source)}/${encodeURIComponent(sourceId)}`;
  const apiPath = `${basePath}?lang=${lang}`;
  const [d, setD] = useState<any>(() => peekCache(apiPath));
  const [err, setErr] = useState<string | null>(null);
  const [reviews, setReviews] = useState<any>(() => peekCache(apiPath)?.reviews || null);
  const [reviewRating, setReviewRating] = useState<string>('8.5');
  const [reviewText, setReviewText] = useState('');
  const [reviewSaving, setReviewSaving] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const reviewDirty = useRef(false);
  const [collectionOpen, setCollectionOpen] = useState(false);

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
      if (res.reviews) {
        if (reviewDirty.current) setReviews(res.reviews);
        else applyReviews(res.reviews);
      }
    }).catch((e: any) => setErr(e.message || t('common.error')));
  }

  useEffect(() => {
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
  }, [source, sourceId, lang]);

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
    if (!window.confirm(t('reviews.confirmDelete'))) return;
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
        <Empty title={t('detail.errorTitle')} text={err} action={<Link to="/juegos" className="btn btn-ghost btn-sm">{t('detail.errorBack')}</Link>} />
      </div>
    );
  }
  if (!d) return <div className="page-loader"><Loader text={t('detail.loading')} /></div>;
  // Owned Steam games use the full Steam detail page (achievements, trading cards, etc.).
  if (d.owned) return <Navigate to={`/juegos/${d.redirectAppid || sourceId}`} replace />;
  const entry = d.entry || d.game;
  const inCollection = !!d.entry;
  if (!entry) {
    return (
      <div className="panel">
        <Empty title={t('detail.errorTitle')} text={t('reviews.errNotFoundCollection')} action={<Link to="/juegos" className="btn btn-ghost btn-sm">{t('detail.errorBack')}</Link>} />
      </div>
    );
  }
  if (inCollection && !entry.external && entry.source === 'steam') return <Navigate to={`/juegos/${entry.sourceId}`} replace />;

  const sourceLabel = t(entry.source === 'igdb' ? 'games.externalPillIgdb' : 'games.externalPillSteam');
  const rev = reviews || d.reviews || { linked: false, demo: false, items: [], summary: { count: 0, average: 0 }, myReview: null };
  const myReview = rev.myReview || null;
  const ratingPct = inCollection && entry.rating != null ? Math.max(0, Math.min(100, Math.round(Number(entry.rating) * 10))) : 0;
  const hasPlatforms = !inCollection && Array.isArray(entry.platforms) && entry.platforms.length > 0;
  const hasHours = inCollection;

  return (
    <>
      <div className="crumbs">
        <button type="button" className="crumb-link" onClick={() => navigate('/juegos')}><ArrowLeft size={13} /> {t('detail.back')}</button>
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
              {inCollection && <span className="tag gold">{t(`collection.status.${entry.status}`)}</span>}
              {inCollection && entry.rating != null && (
                <span className="tag rating-tag"><Star size={10} fill="currentColor" /> {fmtRating(entry.rating)} / 10</span>
              )}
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
                {inCollection ? t('detail.personalEdit') : t('catalog.add')}
              </button>
              {entry.sourceUrl && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={(e) => openExternal(entry.sourceUrl, e)}>
                  <ExternalLink size={13} /> {t('collection.openSource', { source: sourceLabel })}
                </button>
              )}
            </div>
          </div>
          <div className="dossier-comp" title={t('collection.ratingLabel')}>
            {inCollection && entry.rating != null ? (
              <Ring pct={ratingPct} size={104} stroke={7}>
                <b>{fmtRating(entry.rating)}</b>
                <span>/ 10</span>
              </Ring>
            ) : (
              <div className="no-comp"><span>★</span><small>{t('collection.ratingPlaceholder')}</small></div>
            )}
          </div>
        </div>
      </section>

      <section className="panel personal-panel">
        <div className="panel-head">
          <div>
            <div className="kicker">{t('detail.personalKicker')}</div>
            <h2 className="panel-title">{t('detail.personalTitle')}</h2>
            {!inCollection && <p className="panel-sub">{t('detail.personalEmpty')}</p>}
          </div>
          <button type="button" className="btn btn-accent btn-sm personal-edit-btn" onClick={() => setCollectionOpen(true)}>
            {inCollection ? <NotebookPen size={13} /> : <Plus size={13} />}
            {inCollection ? t('detail.personalEdit') : t('detail.personalAdd')}
          </button>
        </div>
        {inCollection && (
          <div className="personal-body">
            <div className="personal-tags">
              <span className="tag gold">{t(`collection.status.${entry.status}`)}</span>
              {entry.rating != null && <span className="tag"><Star size={10} fill="currentColor" /> {fmtRating(entry.rating)} / 10</span>}
              {entry.platform && <span className="tag">{entry.platform}</span>}
              {entry.hours != null && <span className="tag">{fmtPlaytime(entry.hours)}</span>}
              {entry.completedDate && <span className="tag gold">{t('collection.completedTag', { date: fmtCompletedDate(entry.completedDate, entry.completedMonthOnly) })}</span>}
            </div>
            {entry.review && (
              <div className="personal-block">
                <span className="personal-k">{t('collection.reviewLabel')}</span>
                <p>{entry.review}</p>
              </div>
            )}
            {entry.notes && (
              <div className="personal-block">
                <span className="personal-k">{t('collection.notesLabel')}</span>
                <p>{entry.notes}</p>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Friends' reviews that use Güire (shared through the cloud for external games too) */}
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
    </>
  );
}
