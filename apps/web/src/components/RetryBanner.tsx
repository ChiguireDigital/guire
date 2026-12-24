import { AlertCircle } from 'lucide-react';
import { useI18n } from '../i18n';

/** Discreet warning shown above already-painted data when a background revalidation failed. */
export default function RetryBanner({ text, onRetry, busy = false }: { text?: string; onRetry: () => void; busy?: boolean }) {
  const { t } = useI18n();
  return (
    <div className="alert warn retry-banner" role="alert">
      <AlertCircle size={14} />
      <span>{text || t('errors.revalidate')}</span>
      <button type="button" className="btn btn-ghost btn-sm" onClick={onRetry} disabled={busy}>{t('common.retry')}</button>
    </div>
  );
}
