import { useEffect, useId, useRef, useState } from 'react';
import { Loader2, ThumbsUp, X } from 'lucide-react';
import { api } from '../api';
import { errorText } from '../errors';
import { useApp } from '../store';
import { useI18n } from '../i18n';
import { fmtInt } from '../format';
import { Avatar, Empty } from './Bits';
import Modal from './Modal';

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
  const [likers, setLikers] = useState<any[]>([]);
  const [loadingLikers, setLoadingLikers] = useState(false);
  const [likersErr, setLikersErr] = useState<string | null>(null);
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

  async function fetchLikers() {
    if (!target) return;
    const seq = ++likersSeq.current;
    try { likersAbort.current?.abort(); } catch { /* noop */ }
    const ctrl = new AbortController();
    likersAbort.current = ctrl;
    setLoadingLikers(true);
    setLikersErr(null);
    try {
      const qs = new URLSearchParams({ kind: target.kind, steamid: target.steamid });
      if (target.kind === 'steam') qs.set('appid', target.targetId); else qs.set('gameKey', target.targetId);
      const res = await api<any>(`/api/reviews/likes?${qs.toString()}`, { fresh: true, signal: ctrl.signal });
      if (seq !== likersSeq.current || ctrl.signal.aborted) return;
      setLikers(Array.isArray(res?.likers) ? res.likers : []);
      setCount(Math.max(0, Math.trunc(Number(res?.count || 0))));
      setLiked(res?.likedByMe === true);
    } catch (e: any) {
      if (seq !== likersSeq.current || e?.aborted || ctrl.signal.aborted) return;
      setLikersErr(errorText(e, t, 'reviews.likesError'));
    } finally {
      if (seq === likersSeq.current) setLoadingLikers(false);
    }
  }

  function openLikers() {
    setOpen(true);
    void fetchLikers();
  }

  function closeLikers() {
    likersSeq.current += 1;
    try { likersAbort.current?.abort(); } catch { /* noop */ }
    setLoadingLikers(false);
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
          {loadingLikers ? (
            <div className="likes-modal-state"><Loader2 size={16} className="spin" aria-hidden="true" /><span>{t('common.loading')}</span></div>
          ) : likersErr ? (
            <div className="alert err" role="alert">
              <span>{likersErr}</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => { void fetchLikers(); }}>{t('common.retry')}</button>
            </div>
          ) : likers.length === 0 ? (
            <div className="likes-modal-empty"><Empty icon={<ThumbsUp size={18} />} title={t('reviews.likesEmptyTitle')} text={t('reviews.likesEmpty')} /></div>
          ) : (
            <ul className="likes-list">
              {likers.map((l: any) => (
                <li key={String(l.steamid)} className="likes-row">
                  <Avatar name={l.name || '?'} url={l.avatarUrl} size={30} />
                  <b>{l.name || 'Steam user'}</b>
                  {l.isMe && <span className="tag gold review-you">{t('reviews.you')}</span>}
                </li>
              ))}
            </ul>
          )}
        </Modal>
      )}
    </>
  );
}
