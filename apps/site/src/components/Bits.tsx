import { useEffect, useState } from 'react';
import { AlertTriangle, ImageOff, RefreshCw } from 'lucide-react';
import { useI18n } from '../i18n';

export function GameCover({
  coverUrl,
  headerUrl,
  name,
  className = '',
}: {
  coverUrl?: string | null;
  headerUrl?: string | null;
  name: string;
  className?: string;
}) {
  const candidates = [coverUrl, headerUrl].filter(Boolean) as string[];
  const [idx, setIdx] = useState(0);
  useEffect(() => { setIdx(0); }, [coverUrl, headerUrl]);
  const src = candidates[idx];
  if (!src) {
    return (
      <div className={`cover-fallback ${className}`} aria-label={name}>
        <ImageOff size={22} />
      </div>
    );
  }
  return (
    <img
      className={`cover-img ${className}`}
      src={src}
      alt={name}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setIdx((i) => (i + 1 < candidates.length ? i + 1 : -1))}
    />
  );
}

export function Avatar({ src, name, size = 40, className = '' }: { src?: string | null; name: string; size?: number; className?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [src]);
  const initial = (name || '?').trim().charAt(0).toUpperCase() || '?';
  if (!src || failed) {
    return (
      <span className={`avatar-fallback ${className}`} style={{ width: size, height: size, fontSize: Math.max(12, Math.round(size * 0.38)) }} aria-hidden="true">
        {initial}
      </span>
    );
  }
  return (
    <img
      className={`avatar-img ${className}`}
      src={src}
      alt=""
      width={size}
      height={size}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="spinner-wrap" role="status">
      <span className="spinner" />
      {label ? <span>{label}</span> : null}
    </div>
  );
}

export function FullLoader() {
  const { t } = useI18n();
  return <div className="full-loader"><Spinner label={t('loading')} /></div>;
}

export function ErrorPanel({ title, text, onRetry }: { title: string; text?: string; onRetry?: () => void }) {
  const { t } = useI18n();
  return (
    <div className="state-panel error-panel" role="alert">
      <div className="state-icon"><AlertTriangle size={22} /></div>
      <h2>{title}</h2>
      {text ? <p>{text}</p> : null}
      {onRetry ? (
        <button className="btn btn-ghost" type="button" onClick={onRetry}>
          <RefreshCw size={14} /> {t('retry')}
        </button>
      ) : null}
    </div>
  );
}

export function EmptyPanel({ title, text }: { title: string; text?: string }) {
  return (
    <div className="state-panel">
      <div className="state-icon"><ImageOff size={22} /></div>
      <h2>{title}</h2>
      {text ? <p>{text}</p> : null}
    </div>
  );
}
