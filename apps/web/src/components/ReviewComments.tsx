import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Loader2, MessageCircle, Send, Trash2 } from 'lucide-react';
import { api } from '../api';
import { errorText } from '../errors';
import { useApp } from '../store';
import { useI18n } from '../i18n';
import { fmtInt, timeAgo } from '../format';
import { Avatar } from './Bits';

function targetOf(review: any): { kind: 'steam' | 'gameKey'; targetId: string; steamid: string; key: string } | null {
  const steamid = String(review?.steamid || review?.author?.steamid || '');
  if (!/^\d{17}$/.test(steamid)) return null;
  const kind: 'steam' | 'gameKey' = (review?.kind === 'gameKey' || (!review?.appid && review?.gameKey)) ? 'gameKey' : 'steam';
  const targetId = kind === 'gameKey' ? String(review?.gameKey || '') : String(review?.appid ?? '');
  if (kind === 'gameKey' ? !/^(igdb|steam):\d{1,10}$/.test(targetId) : !/^\d{1,9}$/.test(targetId)) return null;
  return { kind, targetId, steamid, key: review?.key || `${kind}:${targetId}:${steamid}` };
}

/** Expandable comment thread for any social review card (Steam or catalog reviews). */
export default function ReviewComments({ review, className = '' }: { review: any; className?: string }) {
  const { t, tp } = useI18n();
  const { toast } = useApp();
  const target = targetOf(review);
  const [open, setOpen] = useState(false);
  const [comments, setComments] = useState<any[]>([]);
  const [count, setCount] = useState<number | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [nextBefore, setNextBefore] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [posting, setPosting] = useState(false);
  const [text, setText] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const seqRef = useRef(0);

  if (!target) return null;

  async function load(append: boolean) {
    if (!target) return;
    const seq = append ? seqRef.current : ++seqRef.current;
    if (append) setLoadingMore(true);
    else { setLoading(true); setErr(null); }
    try {
      const qs = new URLSearchParams({ kind: target.kind, steamid: target.steamid, limit: '50' });
      if (target.kind === 'steam') qs.set('appid', target.targetId);
      else qs.set('gameKey', target.targetId);
      if (append && nextBefore != null) qs.set('before', String(nextBefore));
      const res = await api<any>(`/api/reviews/comments?${qs.toString()}`, { fresh: true });
      if (seq !== seqRef.current) return;
      const list = Array.isArray(res?.comments) ? res.comments : [];
      setComments((prev) => (append ? [...list, ...prev.filter((p) => !list.some((c: any) => c.id === p.id))] : list));
      setCount(Math.max(0, Math.trunc(Number(res?.count ?? list.length))));
      setHasMore(res?.hasMore === true);
      setNextBefore(res?.nextBefore ?? null);
      setErr(null);
    } catch (e: any) {
      if (seq !== seqRef.current) return;
      if (append) toast(errorText(e, t, 'reviews.commentLoadError'), 'err');
      else setErr(errorText(e, t, 'reviews.commentLoadError'));
    } finally {
      if (seq === seqRef.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }

  function toggle() {
    if (open) { setOpen(false); return; }
    setOpen(true);
    setErr(null);
    void load(false);
  }

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (!target || posting) return;
    const value = text.replace(/\s+/g, ' ').trim().slice(0, 500);
    if (!value) return;
    setPosting(true);
    try {
      const body: any = { kind: target.kind, steamid: target.steamid, text: value };
      if (target.kind === 'steam') body.appid = Number(target.targetId);
      else body.gameKey = target.targetId;
      const res = await api<any>('/api/reviews/comments', { method: 'POST', body });
      const cm = res?.comment;
      if (cm) setComments((prev) => (prev.some((p) => p.id === cm.id) ? prev : [...prev, cm]));
      setCount(Math.max(0, Math.trunc(Number(res?.count ?? ((count ?? 0) + 1)))));
      setText('');
    } catch (e: any) {
      toast(errorText(e, t, 'reviews.commentSendError'), 'err');
    } finally {
      setPosting(false);
    }
  }

  async function remove(id: number) {
    if (!target || busyId != null) return;
    setBusyId(id);
    try {
      const res = await api<any>('/api/reviews/comments/delete', { method: 'POST', body: { id } });
      setComments((prev) => prev.filter((c) => c.id !== id));
      setCount(Math.max(0, Math.trunc(Number(res?.count ?? Math.max(0, (count ?? 1) - 1)))));
    } catch (e: any) {
      toast(errorText(e, t, 'reviews.commentDeleteError'), 'err');
    } finally {
      setBusyId(null);
    }
  }

  const toggleLabel = count != null && count > 0 ? tp('reviews.commentsCount', count, { n: fmtInt(count) }) : t('reviews.commentOpen');

  return (
    <div className={`review-comments ${open ? 'is-open' : ''} ${className}`.trim()}>
      <button
        type="button"
        className={`rl-btn review-comments-toggle ${open ? 'on' : ''}`}
        aria-expanded={open}
        onClick={toggle}
        title={t('reviews.commentOpen')}
      >
        <MessageCircle size={12} aria-hidden="true" />
        <span>{toggleLabel}</span>
      </button>
      {open && (
        <div className="review-comments-panel">
          {loading && !comments.length ? (
            <div className="review-comments-state"><Loader2 size={13} className="spin" aria-hidden="true" /> {t('common.loading')}</div>
          ) : err && !comments.length ? (
            <div className="review-comments-state is-err" role="alert">
              <span>{err}</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => { void load(false); }}>{t('common.retry')}</button>
            </div>
          ) : (
            <>
              {hasMore && (
                <button type="button" className="review-comments-more" onClick={() => { void load(true); }} disabled={loadingMore}>
                  {loadingMore && <Loader2 size={12} className="spin" aria-hidden="true" />} {t('reviews.commentLoadMore')}
                </button>
              )}
              {comments.length === 0 ? (
                <div className="review-comments-empty">{t('reviews.commentEmpty')}</div>
              ) : (
                <ul className="review-comments-list">
                  {comments.map((c) => (
                    <li key={c.id} className={`review-comment ${c.mine ? 'is-mine' : ''}`}>
                      <Avatar name={c.author?.name || 'Steam user'} url={c.author?.avatarUrl} size={22} />
                      <div className="review-comment-main">
                        <div className="review-comment-head">
                          <b>{c.author?.name || 'Steam user'}{c.mine && <span className="tag gold review-you">{t('reviews.you')}</span>}</b>
                          <span className="review-comment-time">{timeAgo(c.createdAt || c.updatedAt, t)}</span>
                          {c.mine && (
                            <button
                              type="button" className="review-comment-del" onClick={() => { void remove(c.id); }}
                              disabled={busyId === c.id} aria-label={t('reviews.commentDelete')} title={t('reviews.commentDelete')}
                            >
                              {busyId === c.id ? <Loader2 size={11} className="spin" aria-hidden="true" /> : <Trash2 size={11} aria-hidden="true" />}
                            </button>
                          )}
                        </div>
                        <p className="review-comment-text">{c.text}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          <form className="review-comment-form" onSubmit={(e) => { void submit(e); }}>
            <input
              className="review-comment-input" value={text} onChange={(e) => setText(e.target.value)}
              placeholder={t('reviews.commentPlaceholder')} aria-label={t('reviews.commentPlaceholder')}
              maxLength={500} disabled={posting}
            />
            <button
              type="submit" className="icon-btn review-comment-send"
              disabled={posting || !text.trim()} aria-label={t('reviews.commentSend')} title={t('reviews.commentSend')}
            >
              {posting ? <Loader2 size={13} className="spin" aria-hidden="true" /> : <Send size={13} aria-hidden="true" />}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
