import { useEffect, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { initials, steamCover2xUrl, steamCoverUrl, steamHeaderUrl, flagUrl, countryName } from '../format';

/* ------------------------------------------------------------------ */
/* UI primitives for «Oxblood Ledger» (0.7)                            */
/* ------------------------------------------------------------------ */

export function Logo({ size = 32, withText = false }: { size?: number; withText?: boolean }) {
  return (
    <div className="logo" aria-label="Güire">
      <img
        className="logo-mark"
        src="/logo-mark.svg"
        width={size}
        height={size}
        alt=""
        aria-hidden="true"
        draggable={false}
      />
      {withText && <span className="logo-word" style={{ fontSize: Math.max(15, Math.round(size * 0.75)) }}>Güire</span>}
    </div>
  );
}

/**
 * Vertical 2:3 cover for a game. Uses the official 600×900 cover (lightweight) and only falls
 * back to header/icon if it doesn't exist. If the available art is horizontal, it is shown contained
 * on a dark background so the title and illustration aren't cropped.
 */
export function Cover({ appid, name, iconUrl, coverUrl, headerImage, className = '', style, eager = false }: {
  appid: number | string; name: string; iconUrl?: string | null; coverUrl?: string | null; headerImage?: string | null;
  className?: string; style?: CSSProperties; eager?: boolean;
}) {
  // Deduplicated candidates: repeated URLs (e.g. headerImage === steamHeaderUrl) made React keep the
  // same failed <img> forever, so the error handler never advanced to the initials plate.
  const sources: { url: string; kind: 'portrait' | 'landscape' | 'icon' }[] = [];
  const addSource = (url: any, kind: 'portrait' | 'landscape' | 'icon') => {
    const u = String(url || '').trim();
    if (u && !sources.some((s) => s.url === u)) sources.push({ url: u, kind });
  };
  addSource(coverUrl, 'portrait');
  addSource(steamCoverUrl(appid), 'portrait');
  addSource(steamCover2xUrl(appid), 'portrait');
  addSource(headerImage, 'landscape');
  addSource(steamHeaderUrl(appid), 'landscape');
  addSource(iconUrl, 'icon');
  const sourcesKey = sources.map((s) => s.url).join('|');
  const [idx, setIdx] = useState(0);
  useEffect(() => { setIdx(0); }, [sourcesKey]);
  // Once every candidate image fails, fall back to the initials plate instead of repeating the last broken <img>.
  const cur = sources[idx];
  return (
    <span className={`cover ${cur && cur.kind !== 'portrait' ? `is-${cur.kind}` : ''} ${className}`} style={style} aria-hidden="true">
      {cur ? (
        <img
          key={cur.url}
          src={cur.url}
          alt=""
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          fetchPriority={eager ? 'high' : 'low'}
          draggable={false}
          onError={() => setIdx((i) => i + 1)}
        />
      ) : (
        <span className="cover-plate">
          <span className="cp-rule" />
          <span className="cp-initials">{initials(name)}</span>
          <span className="cp-rule" />
        </span>
      )}
    </span>
  );
}

/** Full-screen background that loads a single image and tries the next one only if it fails. */
export function BackdropArt({ sources, className = '', eager = false }: {
  sources: (string | null | undefined)[]; className?: string; eager?: boolean;
}) {
  const list = (sources || []).filter(Boolean) as string[];
  const [idx, setIdx] = useState(0);
  const key = list.join('|');
  useEffect(() => { setIdx(0); }, [key]);
  const src = list[Math.min(idx, list.length - 1)];
  if (!src) return null;
  return (
    <img
      className={`backdrop-art ${className}`}
      src={src}
      alt=""
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      fetchPriority={eager ? 'high' : undefined}
      draggable={false}
      onError={() => setIdx((i) => i + 1)}
    />
  );
}

/** Steam serves 64×64 `_medium.jpg` and 184×184 `_full.jpg`; small surfaces use the lighter variant. */
export function steamAvatarUrl(url: string | null | undefined, size = 64): string | null {
  if (!url) return null;
  return size <= 64 ? url.replace(/_full\.(jpg|png)$/i, '_medium.$1') : url;
}

export function Avatar({ name, url, size = 34, className = '' }: { name: string; url?: string | null; size?: number; className?: string }) {
  const [err, setErr] = useState(false);
  useEffect(() => { setErr(false); }, [url]);
  // Sidebar, friend cards and small lists use Steam's medium variant (64×64, ≤10 KB); the profile hero keeps _full.
  const src = steamAvatarUrl(url, size);
  return (
    <span
      className={`avatar ${className}`}
      style={{ width: size, height: size, borderRadius: Math.round(size / 2), fontSize: Math.max(10, Math.round(size * 0.34)) }}
    >
      {src && !err ? <img src={src} alt="" loading="lazy" decoding="async" onError={() => setErr(true)} /> : <span className="av-initials">{initials(name || '?')}</span>}
    </span>
  );
}

/** Country flag (image) with optional name. If the image fails, it shows the code. */
export function CountryFlag({ code, showName = false, className = '' }: { code?: string | null; showName?: boolean; className?: string }) {
  const [err, setErr] = useState(false);
  const url = flagUrl(code);
  if (!code) return null;
  return (
    <span className={`country-flag ${className}`} title={countryName(code)}>
      {url && !err ? (
        <img className="flag" src={url} alt={countryName(code) || code} loading="lazy" onError={() => setErr(true)} />
      ) : (
        <span className="flag-code">{code.toUpperCase()}</span>
      )}
      {showName && <span className="country-name">{countryName(code)}</span>}
    </span>
  );
}

/** Thin progress ring with gold→garnet gradient stroke and draw animation. */
export function Ring({ pct, size = 108, stroke = 6, children, className = '' }: { pct: number; size?: number; stroke?: number; children?: ReactNode; className?: string }) {
  const [uid] = useState(() => Math.random().toString(36).slice(2, 9));
  const r = (size - stroke) / 2 - 1;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, Number(pct || 0)));
  const off = c * (1 - clamped / 100);
  return (
    <div className={`ring ${className}`} style={{ width: size, height: size, ['--c' as any]: c, ['--off' as any]: off }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <defs>
          <linearGradient id={`rg${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#F0D49A" />
            <stop offset=".55" stopColor="#D9B36C" />
            <stop offset="1" stopColor="#C22B4C" />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(243,234,226,.14)" strokeWidth={stroke} />
        {clamped > 0 && (
          <circle
            className="ring-fg"
            cx={size / 2} cy={size / 2} r={r} fill="none"
            stroke={`url(#rg${uid})`} strokeWidth={stroke} strokeLinecap="round"
            strokeDasharray={c} strokeDashoffset={off}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        )}
      </svg>
      <div className="ring-c">{children}</div>
    </div>
  );
}

export function Empty({ icon, title, text, action }: { icon?: ReactNode; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="empty">
      {icon && <div className="empty-ic">{icon}</div>}
      <div className="empty-title">{title}</div>
      {text && <div className="empty-text">{text}</div>}
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}

export function Loader({ text = 'Loading…' }: { text?: string }) {
  return (
    <div className="loader" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <span>{text}</span>
    </div>
  );
}

/** Page-level loader: spinner only; its label stays available to screen readers (no visible loading text flash on tab changes). */
export function PageLoader({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="page-loader" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </div>
  );
}

/** Achievement medal: real icon if available; otherwise a wine plate with a star (unlocked) or a question mark. */
export function AchMedal({ iconUrl, percent, unlocked = true, size = 40 }: { iconUrl?: string | null; percent?: number | null; unlocked?: boolean; size?: number }) {
  const [err, setErr] = useState(false);
  useEffect(() => { setErr(false); }, [iconUrl]);
  const radius = Math.max(6, Math.round(size * 0.18));
  if (iconUrl && !err) {
    return (
      <span className={`ach-medal img ${unlocked ? '' : 'locked'}`} style={{ width: size, height: size, borderRadius: radius }}>
        <img src={iconUrl} alt="" onError={() => setErr(true)} />
      </span>
    );
  }
  return (
    <span
      className={`ach-medal fallback ${unlocked ? '' : 'locked'}`}
      style={{ width: size, height: size, borderRadius: radius, fontSize: Math.round(size * 0.42) }}
    >
      {unlocked || percent != null ? '★' : '?'}
    </span>
  );
}
