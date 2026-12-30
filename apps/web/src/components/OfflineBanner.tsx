import { useEffect, useState, useSyncExternalStore } from 'react';
import { CloudOff, RefreshCw } from 'lucide-react';
import '../styles-offline.css';
import { getApiStatus, subscribeApiStatus } from '../api';
import { useI18n } from '../i18n';

/** Slim status strip shown when Güire Web serves persistent read data or the network is down. */
export default function OfflineBanner() {
  const { t } = useI18n();
  const status = useSyncExternalStore(subscribeApiStatus, getApiStatus, getApiStatus);
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' ? true : navigator.onLine !== false);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  const offline = !online || status.offline;
  if (!offline && !status.cached) return null;
  return (
    <div className={`offline-banner${offline ? ' is-offline' : ''}`} role="status" aria-live="polite">
      {offline ? <CloudOff size={13} aria-hidden="true" /> : <RefreshCw size={13} className="spin" aria-hidden="true" />}
      <span>{offline ? t('offline.banner') : t('offline.updating')}</span>
    </div>
  );
}
