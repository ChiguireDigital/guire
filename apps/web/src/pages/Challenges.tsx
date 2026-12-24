import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { createPortal } from 'react-dom';
import { Camera, Check, ChevronRight, CloudOff, ExternalLink, Image as ImageIcon, Loader2, RefreshCw, Send, Swords, Trash2, Trophy, Upload, X } from 'lucide-react';
import { api, peekCache } from '../api';
import { friendlyError } from '../errors';
import RetryBanner from '../components/RetryBanner';
import { openExternal } from '../external';
import { useApp } from '../store';
import { useI18n } from '../i18n';
import { fmtDate, fmtPlaytime, pctLabel, timeAgo } from '../format';
import { getLadder } from '../ladder';
import { AchMedal, Avatar, Cover, Empty, Loader } from '../components/Bits';
import { challengeErrorText } from '../components/ChallengeModal';
import Modal, { useDialogA11y } from '../components/Modal';
import ConfirmDialog from '../components/ConfirmDialog';

export default function ChallengesPage() {
  const { t, tp, lang } = useI18n();
  const { toast } = useApp();
  const [data, setData] = useState<any>(() => peekCache(`/api/challenges?lang=${lang}`));
  const [err, setErr] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [replyTarget, setReplyTarget] = useState<any>(null);
  const [trophyTarget, setTrophyTarget] = useState<any>(null);
  const [cancelTarget, setCancelTarget] = useState<any>(null);
  const [canceling, setCanceling] = useState(false);
  const [verifyingId, setVerifyingId] = useState<number | null>(null);
  const [lightbox, setLightbox] = useState<{ src: string; alt: string } | null>(null);
  const markingRef = useRef(false);

  const markSeen = useCallback((d: any) => {
    if (!d || d.linked === false || !Number(d.unread?.total || 0) || markingRef.current) return;
    markingRef.current = true;
    api('/api/challenges/seen', { method: 'POST', body: { incoming: true, outgoing: true } })
      .then(() => {
        setData((prev: any) => prev ? {
          ...prev,
          incoming: (prev.incoming || []).map((c: any) => ({ ...c, seen: true })),
          outgoing: (prev.outgoing || []).map((c: any) => ({ ...c, seen: true })),
          unread: { incoming: 0, replies: 0, total: 0 },
        } : prev);
        window.dispatchEvent(new CustomEvent('guire:challenges-refresh'));
      })
      .catch(() => {})
      .finally(() => { markingRef.current = false; });
  }, []);

  const loadInFlight = useRef(false);
  const loadAbort = useRef<AbortController | null>(null);
  const load = useCallback((opts: { fresh?: boolean; spinner?: boolean } = {}) => {
    const { fresh = false, spinner = false } = opts;
    if (loadInFlight.current) return; // 10 s polls never overlap a slow request
    loadInFlight.current = true;
    const ctrl = new AbortController();
    loadAbort.current = ctrl;
    if (spinner) setRefreshing(true);
    api(`/api/challenges?lang=${lang}`, { ...(fresh ? { fresh: true } : {}), signal: ctrl.signal }).then((res) => {
      if (ctrl.signal.aborted) return;
      setData(res); setErr(null); markSeen(res);
    }).catch((e) => { if (!e?.aborted && !ctrl.signal.aborted) setErr(friendlyError(e, t)); })
      .finally(() => {
        if (loadAbort.current === ctrl) loadInFlight.current = false;
        if (spinner) setRefreshing(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markSeen, lang]);

  useEffect(() => {
    load({ fresh: true });
    const onRefresh = () => load({ fresh: true });
    window.addEventListener('guire:challenges-refresh', onRefresh);
    const onVisible = () => { if (document.visibilityState === 'visible') load({ fresh: true }); };
    document.addEventListener('visibilitychange', onVisible);
    // Live view: new challenges, replies and screenshots appear within a few seconds without reloading.
    // Polls every 10 s (each poll goes to Güire Cloud) instead of every 4 s to keep Worker usage low.
    const liveId = window.setInterval(() => { if (document.visibilityState === 'visible') load({ fresh: true }); }, 10000);
    return () => {
      window.clearInterval(liveId);
      try { loadAbort.current?.abort(); } catch { /* noop */ }
      loadInFlight.current = false;
      window.removeEventListener('guire:challenges-refresh', onRefresh);
      document.removeEventListener('visibilitychange', onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  async function cancelChallenge(c: any) {
    setCanceling(true);
    try {
      await api(`/api/challenges/${c.id}`, { method: 'DELETE' });
      setCancelTarget(null);
      toast(t('challenges.canceledToast'), 'ok');
      load({ fresh: true });
    } catch (e: any) {
      toast(challengeErrorText(e, t), 'err');
    } finally {
      setCanceling(false);
    }
  }

  async function verifyChallenge(c: any) {
    if (verifyingId != null) return;
    setVerifyingId(Number(c.id));
    try {
      await api(`/api/challenges/${c.id}/verify`, { method: 'POST' });
      toast(t('challenges.verifiedToast'), 'ok');
      load({ fresh: true });
      window.dispatchEvent(new CustomEvent('guire:challenges-refresh'));
    } catch (e: any) {
      toast(challengeErrorText(e, t), 'err');
    } finally {
      setVerifyingId(null);
    }
  }

  if (err && !data) return <div className="panel"><Empty icon={<Swords size={20} />} title={t('challenges.errorTitle')} text={err} action={<button className="btn btn-ghost btn-sm" onClick={() => load({ fresh: true, spinner: true })}>{t('common.retry')}</button>} /></div>;
  if (!data) return <div className="page-loader"><Loader text={t('common.loading')} /></div>;

  const incoming: any[] = data.incoming || [];
  const outgoing: any[] = data.outgoing || [];
  const incomingOpen = incoming.filter((c) => c.status === 'open').length;
  const outgoingOpen = outgoing.filter((c) => c.status === 'open').length;
  const completedCount = [...incoming, ...outgoing].filter((c) => c.status === 'completed').length;

  return (
    <>
      {err && <RetryBanner onRetry={() => load({ fresh: true })} />}
      <header className="masthead">
        <div>
          <h1 className="mast-title">{t('challenges.title')}</h1>
          <p className="mast-sub">{t('challenges.sub')}</p>
        </div>
        <div className="mast-side">
          {data.demo ? <span className="tag gold">{t('challenges.tagDemo')}</span> : <span className="tag">{tp('challenges.tag', incoming.length + outgoing.length)}</span>}
        </div>
      </header>

      <div className="ledger cols-3">
        <div className="led-cell">
          <span className="k">{t('challenges.kpiIncoming')}</span>
          <span className="v">{incomingOpen}</span>
          <span className="s">{t('challenges.kpiIncomingSub')}</span>
        </div>
        <div className="led-cell">
          <span className="k">{t('challenges.kpiOutgoing')}</span>
          <span className="v">{outgoingOpen}</span>
          <span className="s">{t('challenges.kpiOutgoingSub')}</span>
        </div>
        <div className="led-cell">
          <span className="k">{t('challenges.kpiCompleted')}</span>
          <span className="v">{completedCount}</span>
          <span className="s">{t('challenges.kpiCompletedSub')}</span>
        </div>
      </div>

      {data.linked === false ? (
        <div className="panel">
          <Empty
            icon={<CloudOff size={22} />}
            title={t('challenges.unlinkedTitle')}
            text={t('challenges.unlinkedText')}
          />
        </div>
      ) : (
        <>
          {data.error && <div className="alert warn">{t('challenges.cloudError')}</div>}
          <div className="ch-grid">
            <section className="panel ch-col">
              <div className="panel-head">
                <div>
                  <div className="kicker">{t('challenges.incomingKicker')}</div>
                  <h2 className="panel-title">{t('challenges.incomingTitle')}</h2>
                </div>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => load({ fresh: true, spinner: true })} disabled={refreshing}>
                  <RefreshCw size={12} className={refreshing ? 'spin' : ''} /> {t('challenges.refresh')}
                </button>
              </div>
              {incoming.length === 0 ? (
                <Empty icon={<Swords size={20} />} title={t('challenges.incomingEmptyTitle')} text={t('challenges.incomingEmptyText')} />
              ) : (
                <div className="ch-list">
                  {incoming.map((c) => (
                    <ChallengeCard
                      key={c.id} c={c}
                      onReply={c.status !== 'declined' ? () => setReplyTarget(c) : undefined}
                      onVerify={c.status === 'open' ? () => { void verifyChallenge(c); } : undefined}
                      verifying={verifyingId === Number(c.id)}
                      onTrophy={() => setTrophyTarget(c)}
                      onShot={setLightbox}
                    />
                  ))}
                </div>
              )}
            </section>

            <section className="panel ch-col">
              <div className="panel-head">
                <div>
                  <div className="kicker">{t('challenges.outgoingKicker')}</div>
                  <h2 className="panel-title">{t('challenges.outgoingTitle')}</h2>
                </div>
                <span className="mono-dim">{t('challenges.outgoingHint')}</span>
              </div>
              {outgoing.length === 0 ? (
                <Empty icon={<Trophy size={20} />} title={t('challenges.outgoingEmptyTitle')} text={t('challenges.outgoingEmptyText')} />
              ) : (
                <div className="ch-list">
                  {outgoing.map((c) => (
                    <ChallengeCard key={c.id} c={c} onTrophy={() => setTrophyTarget(c)} onShot={setLightbox} onCancel={c.status === 'open' ? () => setCancelTarget(c) : undefined} />
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      )}

      {replyTarget && (
        <ReplyModal
          challenge={replyTarget}
          onClose={() => setReplyTarget(null)}
          onDone={() => { setReplyTarget(null); load({ fresh: true }); }}
        />
      )}

      {trophyTarget && <TrophyModal challenge={trophyTarget} onClose={() => setTrophyTarget(null)} />}

      {lightbox && <ShotLightbox src={lightbox.src} alt={lightbox.alt} onClose={() => setLightbox(null)} />}

      {cancelTarget && (
        <ConfirmDialog
          title={t('challenges.cancel')}
          message={t('challenges.confirmCancel')}
          confirmLabel={t('challenges.cancel')}
          danger
          busy={canceling}
          onConfirm={() => cancelChallenge(cancelTarget)}
          onCancel={() => setCancelTarget(null)}
        />
      )}
    </>
  );
}

function ShotLightbox({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  const { t } = useI18n();
  const dialogRef = useDialogA11y<HTMLDivElement>({ onClose });
  return createPortal(
    <div
      ref={dialogRef}
      className="shot-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      tabIndex={-1}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <button type="button" className="icon-btn shot-lightbox-close" onClick={onClose} aria-label={t('common.close')} data-autofocus><X size={18} /></button>
      <img src={src} alt={alt} onClick={(e) => e.stopPropagation()} />
    </div>,
    document.body,
  );
}

function ChallengeCard({ c, onReply, onCancel, onVerify, verifying, onTrophy, onShot }: {
  c: any;
  onReply?: () => void;
  onCancel?: () => void;
  onVerify?: () => void;
  verifying?: boolean;
  onTrophy: () => void;
  onShot: (v: { src: string; alt: string }) => void;
}) {
  const { t } = useI18n();
  const incoming = c.direction === 'incoming';
  const otherName = incoming ? c.fromName : c.toName;
  const otherAvatar = incoming ? c.fromAvatar : c.toAvatar;
  const done = c.status === 'completed';
  const declined = c.status === 'declined';
  const isPlatinum = c.targetType === 'platinum';
  const replies: any[] = c.replies || [];

  return (
    <article className={`ch-card ${incoming ? 'is-incoming' : 'is-outgoing'} ${done ? 'is-done' : ''} ${declined ? 'is-declined' : ''}`}>
      <div className="ch-card-top">
        <Avatar name={otherName || '?'} url={otherAvatar} size={34} />
        <div className="ch-who">
          <div className="ch-dir">{incoming ? t('challenges.fromChallenged', { name: otherName || 'Steam friend' }) : t('challenges.youChallenged', { name: otherName || 'Steam friend' })}</div>
          <div className="ch-when" title={c.createdAt ? fmtDate(c.createdAt) : ''}>{c.createdAt ? timeAgo(c.createdAt, t) : ''}</div>
        </div>
        <span className={`tag ${done ? 'ch-done' : declined ? 'ch-declined' : 'gold'}`}>
          {done ? <><Check size={11} /> {t('challenges.completed')}</> : declined ? t('challenges.statusDeclined') : t('challenges.statusOpen')}
        </span>
      </div>

      <div className="ch-game">
        <Cover appid={c.appid} name={c.gameName} iconUrl={c.iconUrl} coverUrl={c.coverImage} headerImage={c.headerImage} className="c-sm" />
        <div className="ch-game-info">
          <div className="ch-game-name">{c.gameName}</div>
          <button
            type="button"
            className="ch-target ch-target-btn"
            onClick={onTrophy}
            title={t('challenges.viewTrophy')}
            aria-label={t('challenges.viewTrophyAria', { name: isPlatinum ? t('challenges.platinumName') : (c.targetName || t('challenges.trophyFallback')) })}
          >
            {c.targetIcon ? <img className="ch-target-ic" src={c.targetIcon} alt="" loading="lazy" /> : <Trophy size={12} />}
            {isPlatinum ? <b>{t('challenges.platinumName')}</b> : <><span>{t('challenges.targetAchievement')}</span><b>{c.targetName || t('challenges.trophyFallback')}</b></>}
            <ChevronRight size={12} className="ch-target-chev" />
          </button>
        </div>
      </div>

      {c.message && <p className="ch-msg">“{c.message}”</p>}

      {replies.length > 0 && (
        <div className="ch-replies">
          {replies.map((r: any) => {
            const shotSrc = `/api/challenges/${c.id}/replies/${r.id}/screenshot`;
            const mine = incoming ? r.fromSteamid === c.toSteamid : r.fromSteamid === c.fromSteamid;
            return (
              <div className="ch-reply" key={r.id}>
                <div className="ch-reply-head">
                  <Avatar name={r.fromName || '?'} url={r.fromAvatar} size={24} />
                  <b>{mine ? t('challenges.you') : (r.fromName || 'Steam friend')}</b>
                  <span>{r.createdAt ? timeAgo(r.createdAt, t) : ''}</span>
                </div>
                {r.message && <p className="ch-reply-msg">{r.message}</p>}
                {r.hasScreenshot && (
                  <button
                    type="button"
                    className="ch-shot-btn"
                    onClick={() => onShot({ src: shotSrc, alt: t('challenges.screenshotAlt', { name: c.gameName }) })}
                    title={t('challenges.openScreenshot')}
                  >
                    <img className="ch-shot" src={shotSrc} alt={t('challenges.screenshotAlt', { name: c.gameName })} loading="lazy" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {(onReply || onCancel || onVerify) && (
        <>
          {onVerify && <p className="ch-verify-hint">{t('challenges.verifyHint')}</p>}
          <div className="ch-actions">
            {onVerify && (
              <button type="button" className="btn btn-accent btn-sm ch-verify" onClick={onVerify} disabled={!!verifying}>
                {verifying ? <Loader2 size={13} className="spin" /> : <Trophy size={13} />}
                {verifying ? t('challenges.verifying') : t('challenges.verify')}
              </button>
            )}
            {onReply && (
              <button type="button" className={`btn ${onVerify ? 'btn-ghost' : 'btn-accent'} btn-sm`} onClick={onReply} disabled={!!verifying}>
                <Camera size={13} /> {done ? t('challenges.replyAgain') : t('challenges.replyWithScreenshot')}
              </button>
            )}
            {onCancel && (
              <button type="button" className="btn btn-ghost btn-sm ch-cancel" onClick={onCancel}>
                <Trash2 size={12} /> {t('challenges.cancel')}
              </button>
            )}
          </div>
        </>
      )}
    </article>
  );
}

function TrophyModal({ challenge: c, onClose }: { challenge: any; onClose: () => void }) {
  const { t } = useI18n();
  const isPlatinum = c.targetType === 'platinum';
  const title = isPlatinum ? t('challenges.platinumName') : (c.targetName || t('challenges.trophyFallback'));
  const description = isPlatinum ? t('challenges.platinumHint') : (c.targetDescription || t('challenges.trophyNoDescription'));
  const gp = c.targetGlobalPercent != null && Number.isFinite(Number(c.targetGlobalPercent)) ? Number(c.targetGlobalPercent) : null;
  const lad = gp != null ? getLadder(gp) : null;
  const guideUrl = !isPlatinum && c.targetApiname
    ? `https://steamcommunity.com/app/${c.appid}/guides/?searchText=${encodeURIComponent(c.targetName || '')}`
    : `https://steamcommunity.com/app/${c.appid}/guides/`;

  return (
    <Modal className="trophy-modal" overlayClassName="trophy-overlay" labelledBy="trophy-pop-title" onClose={onClose}>
        <button type="button" className="icon-btn modal-close" onClick={onClose} aria-label={t('common.close')}><X size={17} /></button>
        <div className="trophy-pop-head">
          <div className="trophy-pop-icon">
            {isPlatinum
              ? <span className="trophy-plat"><Trophy size={30} /></span>
              : c.targetIcon
                ? <img src={c.targetIcon} alt="" />
                : <AchMedal percent={gp} unlocked size={62} />}
          </div>
          <div className="trophy-pop-heading">
            <h2 id="trophy-pop-title" className="modal-title">{title}</h2>
            <div className="trophy-pop-game">
              <Cover appid={c.appid} name={c.gameName} iconUrl={c.iconUrl} coverUrl={c.coverImage} headerImage={c.headerImage} className="c-xxs" />
              <span>{c.gameName}</span>
            </div>
          </div>
        </div>
        <p className="trophy-pop-desc">{description}</p>
        <div className={`trophy-pop-meta ${gp == null || !lad ? 'single' : ''}`}>
          {gp != null && lad && (
            <div>
              <span className="k">{t('challenges.trophyRarity')}</span>
              <b style={{ color: lad.color }}>{pctLabel(gp)} · {t(lad.labelKey).toLowerCase()}</b>
            </div>
          )}
          <div>
            <span className="k">{t('challenges.trophyType')}</span>
            <b>{isPlatinum ? t('challenges.targetPlatinum') : t('challenges.targetAchievement')}</b>
          </div>
          {c.viewerUnlocked && (
            <div className="trophy-pop-unlocked">
              <span className="tag green"><Check size={11} /> {t('challenges.youHaveIt')}</span>
            </div>
          )}
        </div>
        <div className="panel-actions trophy-pop-actions">
          <a className="btn btn-ghost btn-sm" href={guideUrl} target="_blank" rel="noreferrer" onClick={(e) => openExternal(guideUrl, e)}>
            {t('challenges.guideSteam')} <ExternalLink size={12} />
          </a>
          <button type="button" className="btn btn-accent btn-sm" onClick={onClose}>{t('challenges.popClose')}</button>
        </div>
    </Modal>
  );
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result || ''));
    fr.onerror = () => reject(new Error('read-error'));
    fr.readAsDataURL(file);
  });
}

function loadImageEl(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image-error'));
    img.src = src;
  });
}

/** Scales the screenshot down and encodes as JPEG until it comfortably fits the cloud body limit. */
async function compressScreenshot(file: File): Promise<string> {
  if (!/^image\/(png|jpeg|webp)$/i.test(file.type)) throw new Error('invalid-image');
  const original = await readFileAsDataUrl(file);
  const img = await loadImageEl(original);
  let maxDim = 1280;
  let quality = 0.82;
  let out = '';
  for (let attempt = 0; attempt < 7; attempt++) {
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    const w = Math.max(1, Math.round((img.width || 1) * scale));
    const h = Math.max(1, Math.round((img.height || 1) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas-error');
    ctx.fillStyle = '#0E0709'; ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    out = canvas.toDataURL('image/jpeg', quality);
    if (out.length <= 1050000) return out;
    if (quality > 0.5) quality = Math.max(0.45, quality - 0.12);
    else maxDim = Math.max(480, Math.round(maxDim * 0.8));
  }
  if (out.length > 1250000) throw new Error('screenshot-too-large');
  return out;
}

function ReplyModal({ challenge, onClose, onDone }: { challenge: any; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const { toast } = useApp();
  const [message, setMessage] = useState('');
  const [screenshot, setScreenshot] = useState<string | null>(null);
  const [busyShot, setBusyShot] = useState(false);
  const [actionBusy, setActionBusy] = useState<'reply' | 'decline' | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const isPlatinum = challenge.targetType === 'platinum';
  const canDecline = challenge.direction === 'incoming' && challenge.status === 'open';
  const sending = actionBusy !== null;

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusyShot(true); setErr(null);
    try {
      const compressed = await compressScreenshot(file);
      setScreenshot(compressed);
    } catch (ex: any) {
      const code = String(ex?.message || '');
      setErr(code === 'screenshot-too-large' ? t('challenges.errShotLarge') : t('challenges.errInvalidImage'));
    } finally { setBusyShot(false); }
  }

  async function submit(action: 'reply' | 'decline' = 'reply') {
    if (actionBusy) return;
    if (action !== 'decline' && !message.trim() && !screenshot) { setErr(t('challenges.errEmpty')); return; }
    setActionBusy(action); setErr(null);
    try {
      await api(`/api/challenges/${challenge.id}/replies`, {
        method: 'POST',
        body: { message: message.trim(), screenshot: screenshot || undefined, action },
      });
      toast(action === 'decline' ? t('challenges.declinedToast') : t('challenges.replySavedToast'), 'ok');
      onDone();
    } catch (e: any) {
      setErr(challengeErrorText(e, t));
    } finally { setActionBusy(null); }
  }

  return (
    <Modal className="reply-modal" labelledBy="reply-title" onClose={sending ? undefined : onClose} closeOnOverlay={!sending} closeOnEscape={!sending}>
        <button type="button" className="icon-btn modal-close" onClick={onClose} aria-label={t('common.close')}><X size={17} /></button>
        <div className="kicker gold"><Camera size={11} /> {t('challenges.replyKicker')}</div>
        <h2 id="reply-title" className="modal-title">{t('challenges.replyTitle', { name: challenge.fromName || 'Steam friend' })}</h2>
        <p className="modal-lead">{t('challenges.replyLead')}</p>

        <div className="ch-reply-context">
          <Trophy size={13} />
          <span>{challenge.gameName}</span>
          <i>·</i>
          <b>{isPlatinum ? t('challenges.platinumName') : challenge.targetName}</b>
        </div>

        <label className="ch-label" htmlFor="reply-msg">{t('challenges.replyMessageLabel')}</label>
        <textarea id="reply-msg" className="ch-textarea" rows={3} maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)} placeholder={t('challenges.replyMessagePlaceholder')} />

        <div className="ch-label">{t('challenges.replyShotLabel')}</div>
        <input ref={fileRef} type="file" className="reply-file" accept="image/png,image/jpeg,image/webp" onChange={onFile} aria-label={t('challenges.replyShotLabel')} />
        {screenshot ? (
          <div className="reply-shot-preview">
            <img src={screenshot} alt={t('challenges.replyPreviewAlt')} />
            <div className="reply-shot-actions">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => fileRef.current?.click()} disabled={busyShot}><Upload size={12} /> {t('challenges.replyChangeShot')}</button>
              <button type="button" className="btn btn-ghost btn-sm review-delete" onClick={() => setScreenshot(null)} disabled={busyShot}><Trash2 size={12} /> {t('challenges.replyRemoveShot')}</button>
            </div>
          </div>
        ) : (
          <button type="button" className="reply-upload" onClick={() => fileRef.current?.click()} disabled={busyShot}>
            {busyShot ? <Loader2 size={18} className="spin" /> : <ImageIcon size={18} />}
            <span>{busyShot ? t('challenges.replyProcessing') : t('challenges.replyAttach')}</span>
          </button>
        )}

        {canDecline && <p className="ch-decline-note">{t('challenges.declineHint')}</p>}
        {err && <div className="alert err" role="alert" style={{ marginTop: 10 }}>{err}</div>}
        <div className="panel-actions ch-modal-actions">
          <button type="button" className="btn btn-accent" onClick={() => { void submit('reply'); }} disabled={sending || busyShot}>
            {actionBusy === 'reply' ? <Loader2 size={14} className="spin" /> : <Send size={13} />} {actionBusy === 'reply' ? t('challenges.sending') : t('challenges.replySend')}
          </button>
          {canDecline && (
            <button type="button" className="btn btn-ghost ch-decline-btn" onClick={() => { void submit('decline'); }} disabled={sending || busyShot}>
              {actionBusy === 'decline' ? <Loader2 size={14} className="spin" /> : <X size={13} />} {t('challenges.declineAction')}
            </button>
          )}
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={sending}>{t('common.cancel')}</button>
        </div>
    </Modal>
  );
}
