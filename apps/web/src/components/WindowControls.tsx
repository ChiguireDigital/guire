import { Minus, Square, X } from 'lucide-react';
import { isTauriApp } from '../update';
import { useI18n } from '../i18n';

/** Controles propios de la ventana sin bordes (solo visibles en la app Tauri). */
export default function WindowControls({ className = '' }: { className?: string }) {
  const { t } = useI18n();
  if (!isTauriApp()) return null;
  async function run(action: 'min' | 'max' | 'close') {
    try {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      const w = getCurrentWindow();
      if (action === 'min') await w.minimize();
      else if (action === 'max') await w.toggleMaximize();
      else await w.close();
    } catch { /* sin ventana Tauri */ }
  }
  return (
    <div className={`win-controls ${className}`.trim()}>
      <button type="button" className="win-btn" aria-label={t('window.minimize')} title={t('window.minimize')} onClick={() => run('min')}><Minus size={14} /></button>
      <button type="button" className="win-btn" aria-label={t('window.maximizeRestore')} title={t('window.maximizeRestore')} onClick={() => run('max')}><Square size={10} /></button>
      <button type="button" className="win-btn win-close" aria-label={t('window.close')} title={t('window.close')} onClick={() => run('close')}><X size={14} /></button>
    </div>
  );
}
