import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, ReactNode, RefObject } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useDialogA11y } from './Modal';
import { useI18n } from '../i18n';

export const MOBILE_QUERY = '(max-width: 720px)';

/** True on phone-width viewports (≤720 px). Wide windows and the desktop app never see the mobile shell. */
export function useIsMobile(): boolean {
  const [mobile, setMobile] = useState(() => typeof window !== 'undefined' && window.matchMedia(MOBILE_QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia(MOBILE_QUERY);
    const onChange = () => setMobile(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return mobile;
}

export type SheetProps = {
  open: boolean;
  onClose: () => void;
  title?: string;
  titleId?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  initialFocusRef?: RefObject<HTMLElement | null>;
  showClose?: boolean;
};

/**
 * Mobile bottom sheet: portaled to <body>, slides from the bottom, drags down to dismiss, closes on
 * backdrop tap or Escape, traps focus (useDialogA11y) and locks page scroll while open.
 */
export function Sheet({ open, onClose, ...rest }: SheetProps) {
  if (!open) return null;
  return createPortal(<SheetPanel onClose={onClose} {...rest} />, document.body);
}

function SheetPanel({
  onClose, title, titleId, action, children, className = '', bodyClassName = '', initialFocusRef, showClose = true,
}: Omit<SheetProps, 'open'>) {
  const { t } = useI18n();
  const panelRef = useDialogA11y<HTMLDivElement>({ onClose, initialFocusRef });
  const drag = useRef<{ id: number; startY: number; startT: number; dy: number } | null>(null);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    drag.current = { id: e.pointerId, startY: e.clientY, startT: performance.now(), dy: 0 };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* noop */ }
  }
  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    d.dy = Math.max(0, e.clientY - d.startY);
    const el = panelRef.current;
    if (el) {
      el.style.transition = 'none';
      el.style.transform = `translateY(${d.dy}px)`;
    }
  }
  function endDrag(e: ReactPointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    const el = panelRef.current;
    const elapsed = Math.max(1, performance.now() - d.startT);
    const velocity = d.dy / elapsed;
    if (el) {
      el.style.transition = '';
      el.style.transform = '';
    }
    if (d.dy > 96 || (d.dy > 28 && velocity > 0.55)) onClose();
  }

  return (
    <div className="sheet-root">
      <div className="sheet-backdrop" onClick={onClose} aria-hidden="true" />
      <div
        ref={panelRef}
        className={`sheet-panel ${className}`.trim()}
        role="dialog"
        aria-modal="true"
        aria-label={titleId ? undefined : title}
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div
          className="sheet-grip-zone"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          <span className="sheet-grip" aria-hidden="true" />
          {(title || showClose) && (
            <div className="sheet-head">
              <h2 className="sheet-title" id={titleId}>{title}</h2>
              <div className="sheet-head-side">
                {action}
                {showClose && (
                  <button type="button" className="icon-btn sheet-close" onClick={onClose} aria-label={t('common.close')}>
                    <X size={16} />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
        <div className={`sheet-body ${bodyClassName}`.trim()}>{children}</div>
      </div>
    </div>
  );
}

/** Horizontal snap carousel helper class used by CSS (kept here so pages share the same name). */
export const CAROUSEL_CLASS = 'm-carousel';
