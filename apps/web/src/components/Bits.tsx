import { useEffect, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { initials, steamCover2xUrl, steamCoverUrl, steamHeaderUrl, steamHeroUrl, flagUrl, countryName } from '../format';

/* ------------------------------------------------------------------ */
/* Primitivas de la interfaz «Oxblood Ledger» (0.7)                    */
/* ------------------------------------------------------------------ */

export function Logo({ size = 32, withText = false }: { size?: number; withText?: boolean }) {
  return (
    <div className="logo" aria-label="Güire">
      <svg className="logo-mark" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
        <rect x="1" y="1" width="62" height="62" rx="16" fill="#6E1428" />
        <rect x="1" y="1" width="62" height="62" rx="16" fill="none" stroke="#F3EAE2" strokeOpacity=".16" strokeWidth="1.5" />
        <path d="M43.6 27.9 A15 15 0 1 0 47 39 L36 39" fill="none" stroke="#F3EAE2" strokeWidth="5.4" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="38.4" cy="12.2" r="2.7" fill="#F3EAE2" />
        <circle cx="46.6" cy="12.2" r="2.7" fill="#F3EAE2" />
      </svg>
      {withText && <span className="logo-word" style={{ fontSize: Math.max(15, Math.round(size * 0.6)) }}>Güire</span>}
    </div>
  );
}

/**
 * Portada vertical 2:3 de un juego. Prueba en orden las fuentes de mayor a menor calidad
 * (portada 2x → portada → cabecera → hero → icono) y, si no hay arte (juegos sintéticos de la demo),
 * pinta una placa tipográfica vino con las iniciales, como un lomo de libro.
 */
export function Cover({ appid, name, iconUrl, headerImage, className = '', style, eager = false }: {
  appid: number | string; name: string; iconUrl?: string | null; headerImage?: string | null;
  className?: string; style?: CSSProperties; eager?: boolean;
}) {
  const sources = [
    steamCover2xUrl(appid), steamCoverUrl(appid), headerImage, steamHeaderUrl(appid), steamHeroUrl(appid), iconUrl,
  ].filter(Boolean) as string[];
  const [idx, setIdx] = useState(0);
  useEffect(() => { setIdx(0); }, [appid, headerImage, iconUrl]);
  const src = sources[idx];
  return (
    <span className={`cover ${className}`} style={style} aria-hidden="true">
      {src ? (
        <img key={src} src={src} alt="" loading={eager ? 'eager' : 'lazy'} draggable={false} onError={() => setIdx((i) => i + 1)} />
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

export function Avatar({ name, url, size = 34, className = '' }: { name: string; url?: string | null; size?: number; className?: string }) {
  const [err, setErr] = useState(false);
  useEffect(() => { setErr(false); }, [url]);
  return (
    <span
      className={`avatar ${className}`}
      style={{ width: size, height: size, borderRadius: Math.max(6, Math.round(size * 0.24)), fontSize: Math.max(10, Math.round(size * 0.34)) }}
    >
      {url && !err ? <img src={url} alt="" onError={() => setErr(true)} /> : <span className="av-initials">{initials(name || '?')}</span>}
    </span>
  );
}

/** Banderita del país (imagen) con nombre opcional. Si la imagen falla, muestra el código. */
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

/** Anillo de progreso fino con trazo degradado oro→granate y animación de dibujado. */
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

export function Loader({ text = 'Cargando…' }: { text?: string }) {
  return (
    <div className="loader">
      <span className="spinner" />
      <span>{text}</span>
    </div>
  );
}

/** Medalla de logro: icono real si existe; si no, placa vino con estrella (desbloqueado) o interrogante. */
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
