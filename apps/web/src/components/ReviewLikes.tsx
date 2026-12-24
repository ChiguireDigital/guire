import { useEffect, useId, useRef, useState } from 'react';
import { Loader2, ThumbsUp, X } from 'lucide-react';
import { api } from '../api';
import { errorText } from '../errors';
import { useApp } from '../store';
import { useI18n } from '../i18n';
import { fmtInt } from '../format';
import { Avatar, Empty } from './Bits';
import Modal from './Modal';

type LikesTab = 'all' | 'friends';
const LIKES_PAGE_SIZE = 50;

function targetOf(review: any): { kind: 'steam' | 'gameKey'; targetId: string; steamid: string; key: string } | null {
  const steamid = String(review?.steamid || review?.author?.steamid || '');
  if (!/^\d{17}$/.test(steamid)) return null;
  const kind: 'steam' | 'gameKey' = (review?.kind === 'gameKey' || (!review?.appid && review?.gameKey)) ? 'gameKey' : 'steam';
  const targetId = kind === 'gameKey' ? String(review?.gameKey || '') : String(review?.appid ?? '');
  if (kind === 'gameKey' ? !/^(igdb|steam):\d{1,10}$/.test(targetId) : !/^\d{1,9}$/.test(targetId)) return null;
  return { kind, targetId, steamid, key: review?.key || `${kind}:${targetId}:${steamid}` };
}

/** Like toggle + "who liked this" list for any social review card. */
export default function ReviewLikes({ review, className = '' }: { review: any; className?: string }) {
  const { t, tp } = useI18n();
  const { toast } = useApp();
  const titleId = useId();
  const target = targetOf(review);
  const targetKey = target?.key || '';
  const [liked, setLiked] = useState(!!review?.likedByMe);
  const [count, setCount] = useState(Math.max(0, Math.trunc(Number(review?.likeCount || 0))));
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<LikesTab>('all');
  const [likers, setLikers] = useState<any[]>([]);
  const [friendsCount, setFriendsCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadingLikers, setLoadingLikers] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [likersErr, setLikersErr] = useState<string | null>(null);
  const [errAppend, setErrAppend] = useState(false);
  const likersSeq = useRef(0);
  const likersAbort = useRef<AbortController | null>(null);

  useEffect(() => {
    setLiked(!!review?.likedByMe);
    setCount(Math.max(0, Math.trunc(Number(review?.likeCount || 0))));
  }, [targetKey, review?.likedByMe, review?.likeCount]);

  useEffect(() => () => { try { likersAbort.current?.abort(); } catch { /* noop */ } }, []);

  if (!target) return null;

  async function toggle() {
    if (!target || busy) return;
    setBusy(true);
    try {
      const res = await api<any>('/api/reviews/like', {
        method: 'POST',
        body: {
          kind: target.kind,
          ...(target.kind === 'steam' ? { appid: Number(target.targetId) } : { gameKey: target.targetId }),
          steamid: target.steamid,
          liked: !liked,
        },
      });
      setLiked(res?.liked === true);
      setCount(Math.max(0, Math.trunc(Number(res?.count || 0))));
    } catch (e: any) {
      toast(errorText(e, t, 'reviews.likeError'), 'err');
    } finally {
      setBusy(false);
    }
  }

  async function loadLikers(nextTab: LikesTab, append: boolean) {
    if (!target) return;
    const seq = ++likersSeq.current;
    try { likersAbort.current?.abort(); } catch { /* noop */ }
    const ctrl = new AbortController();
    likersAbort.current = ctrl;
    const offset = append ? likers.length : 0;
    if (append) setLoadingMore(true);
    else {
      setLoadingLikers(true);
      setLikers([]);
      setHasMore(false);
    }
    setLikersErr(null);
    setErrAppend(false);
    try {
      const qs = new URLSearchParams({
        kind: target.kind, steamid: target.steamid, filter: nextTab,
        offset: String(offset), limit: String(LIKES_PAGE_SIZE),
      });
      if (target.kind === 'steam') qs.set('appid', target.targetId); else qs.set('gameKey', target.targetId);
      const res = await api<any>(`/api/reviews/likes?${qs.toString()}`, { fresh: true, signal: ctrl.signal });
      if (seq !== likersSeq.current || ctrl.signal.aborted) return;
      const page = Array.isArray(res?.likers) ? res.likers : [];
      setLikers((prev) => append
        ? [...prev, ...page.filter((x: any) => !prev.some((p: any) => String(p.steamid) === String(x.steamid)))]
        : page);
      setCount(Math.max(0, Math.trunc(Number(res?.count || 0))));
      setFriendsCount(Math.max(0, Math.trunc(Number(res?.friendsCount || 0))));
      setHasMore(res?.hasMore === true);
      setLiked(res?.likedByMe === true);
    } catch (e: any) {
      if (seq !== likersSeq.current || e?.aborted || ctrl.signal.aborted) return;
      setLikersErr(errorText(e, t, 'reviews.likesError'));
      setErrAppend(append);
    } finally {
      if (seq === likersSeq.current) {
        setLoadingLikers(false);
        setLoadingMore(false);
      }
    }
  }

  function openLikers() {
    setOpen(true);
    setTab('all');
    setLikers([]);
    setFriendsCount(0);
    setHasMore(false);
    setLikersErr(null);
    setErrAppend(false);
    void loadLikers('all', false);
  }

  function switchTab(next: LikesTab) {
    if (next === tab) return;
    setTab(next);
    setLikelyEmpty();
    void loadLikers(next, false);
  }

  function setLikelyEmpty() {
    setLikers([]);
    setHasMore(false);
    setLikersErr(null);
    setErrAppend(false);
    setLoadingMore(false);
  }

  function closeLikers() {
    likersSeq.current += 1;
    try { likersAbort.current?.abort(); } catch { /* noop */ }
    setLoadingLikers(false);
    setLoadingMore(false);
    setOpen(false);
  }

  return (
    <>
      <div className={`review-likes ${liked ? 'is-liked' : ''} ${className}`.trim()}>
        <button
          type="button"
          className={`rl-btn rl-toggle ${liked ? 'on' : ''}`}
          aria-pressed={liked}
          onClick={() => { void toggle(); }}
          disabled={busy}
          title={liked ? t('reviews.liked') : t('reviews.like')}
        >
          {busy ? <Loader2 size={12} className="spin" aria-hidden="true" /> : <ThumbsUp size={12} aria-hidden="true" />}
          <span>{liked ? t('reviews.liked') : t('reviews.like')}</span>
        </button>
        <button
          type="button"
          className="rl-btn rl-count"
          onClick={openLikers}
          aria-label={tp('reviews.likesOpen', count, { n: fmtInt(count) })}
          title={tp('reviews.likesOpen', count, { n: fmtInt(count) })}
        >
          {tp('reviews.likesCount', count, { n: fmtInt(count) })}
        </button>
      </div>

      {open && (
        <Modal className="likes-modal" labelledBy={titleId} onClose={closeLikers}>
          <button type="button" className="icon-btn modal-close" onClick={closeLikers} aria-label={t('common.close')}><X size={17} /></button>
          <div className="kicker gold"><ThumbsUp size={11} aria-hidden="true" /> {t('reviews.likesKicker')}</div>
          <h2 id={titleId} className="modal-title">{tp('reviews.likesTitle', count, { n: fmtInt(count) })}</h2>
          <div className="likes-tabs" role="tablist" aria-label={t('reviews.likesTabsAria')}>
            <button
              type="button" role="tab" aria-selected={tab === 'all'}
              className={`likes-tab ${tab === 'all' ? 'on' : ''}`}
              onClick={() => switchTab('all')}
            >
              <span>{t('reviews.likesTabAll')}</span>
              <span className="likes-tab-count">{fmtInt(count)}</span>
            </button>
            <button
              type="button" role="tab" aria-selected={tab === 'friends'}
              className={`likes-tab ${tab === 'friends' ? 'on' : ''}`}
              onClick={() => switchTab('friends')}
            >
              <span>{t('reviews.likesTabFriends')}</span>
              <span className="likes-tab-count">{fmtInt(friendsCount)}</span>
            </button>
          </div>
          {loadingLikers ? (
            <div className="likes-modal-state"><Loader2 size={16} className="spin" aria-hidden="true" /><span>{t('common.loading')}</span></div>
          ) : likersErr && likers.length === 0 ? (
            <div className="alert err" role="alert">
              <span>{likersErr}</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => { void loadLikers(tab, errAppend); }}>{t('common.retry')}</button>
            </div>
          ) : likers.length === 0 ? (
            <div className="likes-modal-empty">
              <Empty
                icon={<ThumbsUp size={18} />}
                title={tab === 'friends' ? t('reviews.likesEmptyFriendsTitle') : t('reviews.likesEmptyTitle')}
                text={tab === 'friends' ? t('reviews.likesEmptyFriends') : t('reviews.likesEmpty')}
              />
            </div>
          ) : (
            <>
              <ul className="likes-list">
                {likers.map((l: any) => (
                  <li key={String(l.steamid)} className="likes-row">
                    <Avatar name={l.name || '?'} url={l.avatarUrl} size={30} />
                    <b>{l.name || 'Steam user'}</b>
                    {l.isMe && <span className="tag gold review-you">{t('reviews.you')}</span>}
                    {!l.isMe && l.isFriend && tab === 'all' && <span className="tag likes-friend-tag">{t('reviews.friendTag')}</span>}
                  </li>
                ))}
              </ul>
              {likersErr && (
                <div className="alert err likes-more-err" role="alert">
                  <span>{likersErr}</span>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => { void loadLikers(tab, errAppend); }}>{t('common.retry')}</button>
                </div>
              )}
              {hasMore && (
                <div className="likes-more-row">
                  <button
                    type="button" className="btn btn-ghost btn-sm likes-more-btn"
                    disabled={loadingMore}
                    onClick={() => { void loadLikers(tab, true); }}
                  >
                    {loadingMore && <Loader2 size={12} className="spin" aria-hidden="true" />}
                    <span>{loadingMore ? t('common.loading') : t('reviews.likesLoadMore')}</span>
                  </button>
                </div>
              )}
            </>
          )}
        </Modal>
      )}
    </>
  );
}
