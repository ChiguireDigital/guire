import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { Check, Image as ImageIcon, Loader2, Minus, Plus, RotateCcw, X } from 'lucide-react';
import { useI18n } from '../i18n';
import { errorText } from '../errors';
import { useIsMobile } from './MobileUI';

export type CoverValue = { url: string; zoom: number; x: number; y: number; video?: string | null };
export type HeroKpi = { key?: string; k: string; value: ReactNode; sub?: ReactNode };

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}
function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

/** Shared profile hero: Steam profile background cover + avatar/name/actions + KPI strip.
 *  On your own profile it also provides drag / wheel / slider pan & zoom cover editing. */
export default function ProfileHero({
  profile, sub, actions, kpis, cover, editable = false, onSaveCover,
}: {
  profile: { name: string; avatarUrl?: string | null };
  sub: ReactNode;
  actions?: ReactNode;
  kpis: HeroKpi[];
  cover: CoverValue | null;
  editable?: boolean;
  onSaveCover?: (cover: CoverValue) => Promise<void>;
}) {
  const { t } = useI18n();
  const isMobile = useIsMobile();
  const coverRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ px: number; py: number; panX: number; panY: number; overflowX: number; overflowY: number } | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<CoverValue | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [nat, setNat] = useState({ w: 0, h: 0 });
  const [imgErr, setImgErr] = useState(false);
  const [videoErr, setVideoErr] = useState(false);
  // Read both preferences synchronously on first render so reduced-motion / Save-Data never mount or fetch the video.
  const [reduceMotion, setReduceMotion] = useState(() => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)').matches : false));
  const [dataSaver, setDataSaver] = useState(() => {
    try {
      const c = (navigator as any).connection;
      return !!(c && (c.saveData || /^(slow-2g|2g|3g)$/.test(String(c.effectiveType || ''))));
    } catch { return false; }
  });
  // null = follow the default (desktop autoplay, mobile/reduced/saveData poster); true/false = explicit user choice.
  const [videoChoice, setVideoChoice] = useState<boolean | null>(null);
  const [videoInView, setVideoInView] = useState(true);
  const [pageVisible, setPageVisible] = useState(() => typeof document === 'undefined' ? true : document.visibilityState !== 'hidden');
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const saved: CoverValue | null = cover?.url
    ? { url: cover.url, zoom: Number(cover.zoom) || 1, x: Number(cover.x) || 0, y: Number(cover.y) || 0, video: cover.video ?? null }
    : null;
  const view = editing && draft ? draft : saved;

  useEffect(() => { setImgErr(false); setVideoErr(false); setNat({ w: 0, h: 0 }); setVideoChoice(null); }, [view?.url, view?.video]);
  useEffect(() => {
    const mq = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    if (!mq) return;
    const apply = () => setReduceMotion(!!mq.matches);
    apply();
    try { mq.addEventListener('change', apply); return () => mq.removeEventListener('change', apply); }
    catch { return; }
  }, []);
  useEffect(() => {
    const read = () => {
      try {
        const c = (navigator as any).connection;
        return !!(c && (c.saveData || /^(slow-2g|2g|3g)$/.test(String(c.effectiveType || ''))));
      } catch { return false; }
    };
    setDataSaver(read());
    const c = (navigator as any).connection;
    if (!c || typeof c.addEventListener !== 'function') return;
    const onChange = () => setDataSaver(read());
    c.addEventListener('change', onChange);
    return () => c.removeEventListener('change', onChange);
  }, []);
  useEffect(() => {
    const onVis = () => setPageVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);
  useEffect(() => {
    const el = coverRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [editing, saved?.url]);

  const layout = useMemo(() => {
    if (!view?.url || !box.w || !box.h) return null;
    const iw = nat.w || 1600;
    const ih = nat.h || 900;
    const baseScale = Math.max(box.w / iw, box.h / ih);
    const scale = baseScale * clamp(view.zoom, 1, 2.5);
    const rw = iw * scale;
    const rh = ih * scale;
    const overflowX = Math.max(0, rw - box.w);
    const overflowY = Math.max(0, rh - box.h);
    return {
      left: (box.w - rw) / 2 - view.x * (overflowX / 2),
      top: (box.h - rh) / 2 - view.y * (overflowY / 2),
      width: rw, height: rh, overflowX, overflowY,
    };
  }, [box, nat, view?.url, view?.zoom, view?.x, view?.y]);

  useEffect(() => {
    if (!editing) return;
    const el = coverRef.current;
    if (!el) return;
    const onWheel = (ev: WheelEvent) => {
      if ((ev.target as HTMLElement | null)?.closest('.prof-cover-controls')) return;
      ev.preventDefault();
      const dir = ev.deltaY < 0 ? 1 : -1;
      setDraft((d) => (d ? { ...d, zoom: round3(clamp(d.zoom + dir * 0.06, 1, 2.5)) } : d));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [editing]);

  function startEdit() {
    if (!saved) return;
    setDraft({ ...saved });
    setError(null);
    setEditing(true);
  }
  function cancelEdit() {
    if (saving) return;
    setEditing(false);
    setDraft(null);
    setError(null);
  }
  function resetEdit() {
    setDraft((d) => (d ? { ...d, zoom: 1, x: 0, y: 0 } : d));
  }
  function setZoom(next: number) {
    setDraft((d) => (d ? { ...d, zoom: round3(clamp(next, 1, 2.5)) } : d));
  }
  async function saveEdit() {
    if (!draft || !onSaveCover || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onSaveCover({ ...draft, zoom: round3(draft.zoom), x: round3(draft.x), y: round3(draft.y) });
      setEditing(false);
      setDraft(null);
    } catch (e: any) {
      setError(errorText(e, t, 'profile.coverError'));
    } finally {
      setSaving(false);
    }
  }
  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (!editing || !draft || !layout || saving) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button,input,a,.prof-cover-controls')) return;
    e.preventDefault();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* noop */ }
    dragRef.current = { px: e.clientX, py: e.clientY, panX: draft.x, panY: draft.y, overflowX: layout.overflowX, overflowY: layout.overflowY };
  }
  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const st = dragRef.current;
    if (!st) return;
    const dx = e.clientX - st.px;
    const dy = e.clientY - st.py;
    setDraft((d) => {
      if (!d) return d;
      const nx = st.overflowX > 0 ? clamp(st.panX - (dx * 2) / st.overflowX, -1, 1) : d.x;
      const ny = st.overflowY > 0 ? clamp(st.panY - (dy * 2) / st.overflowY, -1, 1) : d.y;
      return { ...d, x: round3(nx), y: round3(ny) };
    });
  }
  function onPointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    dragRef.current = null;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* noop */ }
  }

  const initial = String(profile.name || '?').trim().slice(0, 1).toUpperCase() || '?';
  // Animated backgrounds never autoplay on phones, Save-Data/slow connections or reduced-motion;
  // users can still request the video explicitly with the poster toggle.
  const autoVideo = !isMobile && !reduceMotion && !dataSaver && !videoErr;
  const videoAllowed = !!view?.video && !videoErr;
  const showVideo = videoAllowed && (videoChoice === true || (videoChoice === null && autoVideo));
  // Pause when the hero scrolls out of view or the tab is hidden; resume only when it is safe.
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (!showVideo || !videoInView || !pageVisible || editing || reduceMotion) {
      try { v.pause(); } catch { /* noop */ }
    } else {
      try { const pr = v.play(); if (pr && typeof pr.catch === 'function') pr.catch(() => {}); } catch { /* noop */ }
    }
  }, [showVideo, videoInView, pageVisible, editing, reduceMotion]);
  useEffect(() => {
    if (!showVideo) { setVideoInView(true); return; }
    const el = coverRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => {
      const entry = entries[0];
      setVideoInView(!!entry && entry.isIntersecting);
    }, { threshold: 0.05 });
    io.observe(el);
    return () => io.disconnect();
  }, [showVideo]);
  return (
    <>
      <section className={`prof-hero${editing ? ' is-editing' : ''}`}>
        <div
          ref={coverRef}
          className={`prof-cover${editing ? ' is-editing' : ''}`}
          style={{ touchAction: editing ? 'none' : undefined }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          {view?.url && !imgErr ? (
            showVideo ? (
              <video
                key={view.video || 'video'}
                ref={(el) => {
                  videoRef.current = el;
                  if (el) el.muted = true;
                }}
                className="prof-cover-img prof-cover-video"
                src={view.video || undefined}
                poster={view.url}
                autoPlay
                muted
                loop
                playsInline
                preload="metadata"
                disablePictureInPicture
                disableRemotePlayback
                aria-hidden="true"
                draggable={false}
                onLoadedMetadata={(e) => {
                  const v = e.currentTarget;
                  if (v.videoWidth > 0 && v.videoHeight > 0) setNat({ w: v.videoWidth, h: v.videoHeight });
                }}
                onError={() => setVideoErr(true)}
                style={layout ? { left: `${layout.left}px`, top: `${layout.top}px`, width: `${layout.width}px`, height: `${layout.height}px` } : undefined}
              />
            ) : (
              <img
                className="prof-cover-img"
                src={view.url}
                alt=""
                draggable={false}
                onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
                onError={() => setImgErr(true)}
                style={layout ? { left: `${layout.left}px`, top: `${layout.top}px`, width: `${layout.width}px`, height: `${layout.height}px` } : undefined}
              />
            )
          ) : (
            <div className="prof-cover-fallback" aria-hidden="true" />
          )}
          {videoAllowed && !editing && (
            <button
              type="button"
              className="prof-video-toggle"
              onClick={() => setVideoChoice((prev) => !(prev === true || (prev === null && autoVideo)))}
              aria-pressed={showVideo}
            >
              {showVideo ? t('profile.pauseVideo') : t('profile.playVideo')}
            </button>
          )}
          <div className="prof-cover-shade" aria-hidden="true" />

          <div className="prof-hero-top">
            <span className="prof-avatar" aria-hidden="true">
              {profile.avatarUrl ? <img src={profile.avatarUrl} alt="" width={96} height={96} loading="eager" decoding="async" draggable={false} /> : <span>{initial}</span>}
            </span>
            <div className="prof-hero-main">
              <h1 className="prof-name">{profile.name}</h1>
              <div className="prof-sub">{sub}</div>
            </div>
            {!editing && (
              <div className="prof-hero-actions">
                {editable && saved && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={startEdit}>
                    <ImageIcon size={13} /> {t('profile.coverEdit')}
                  </button>
                )}
                {actions}
              </div>
            )}
          </div>

          {editing && (
            <>
              <div className="prof-cover-edit-hint">{isMobile ? t('mobile.coverEditHint') : t('profile.coverEditHint')}</div>
              <div className="prof-cover-controls">
                <div className="prof-zoom-group">
                  <button type="button" className="prof-zoom-btn" onClick={() => setZoom((draft?.zoom || 1) - 0.1)} disabled={saving || (draft?.zoom || 1) <= 1} aria-label={t('profile.coverZoomOut')}>
                    <Minus size={13} />
                  </button>
                  <input
                    type="range" min={1} max={2.5} step={0.01} value={draft?.zoom || 1}
                    onChange={(e) => setZoom(Number(e.target.value))}
                    aria-label={t('profile.coverZoom')}
                    disabled={saving}
                  />
                  <button type="button" className="prof-zoom-btn" onClick={() => setZoom((draft?.zoom || 1) + 0.1)} disabled={saving || (draft?.zoom || 1) >= 2.5} aria-label={t('profile.coverZoomIn')}>
                    <Plus size={13} />
                  </button>
                  <span className="prof-zoom-value">{Math.round((draft?.zoom || 1) * 100)}%</span>
                </div>
                <div className="prof-edit-buttons">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={resetEdit} disabled={saving}>
                    <RotateCcw size={12} /> {t('profile.coverReset')}
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={cancelEdit} disabled={saving}>
                    <X size={12} /> {t('profile.coverCancel')}
                  </button>
                  <button type="button" className="btn btn-accent btn-sm" onClick={saveEdit} disabled={saving}>
                    {saving ? <Loader2 size={12} className="spin" /> : <Check size={12} />}
                    {saving ? t('profile.coverSaving') : t('profile.coverSave')}
                  </button>
                </div>
              </div>
              {error && <div className="prof-cover-error" role="alert">{error}</div>}
            </>
          )}
        </div>
        <div className="prof-kpis">
          {kpis.map((kpi, i) => (
            <div className="prof-kpi" key={kpi.key || i}>
              <div className="k">{kpi.k}</div>
              <b>{kpi.value}</b>
              {kpi.sub && <span className="sub">{kpi.sub}</span>}
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
