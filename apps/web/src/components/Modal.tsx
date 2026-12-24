import { useEffect, useRef } from 'react';
import type { ReactNode, RefObject } from 'react';
import { createPortal } from 'react-dom';

/**
 * Accessible dialog primitives (issue #12): focus trap, initial focus, focus restore, Escape,
 * inert background, paused global shortcuts and a stack that supports nested dialogs.
 */
const openStack: HTMLElement[] = [];

export function hasOpenModal(): boolean {
  return openStack.length > 0;
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
  'iframe',
].join(',');

function isVisible(el: HTMLElement): boolean {
  if (el.getAttribute('aria-hidden') === 'true') return false;
  if (el.closest('[inert]')) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  return el.getClientRects().length > 0;
}

export function focusableIn(container: HTMLElement, includeIframes = true): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
    .filter((el) => includeIframes || el.tagName !== 'IFRAME')
    .filter(isVisible);
}

function setInert(el: HTMLElement, value: boolean, hide = true): void {
  if (value) {
    el.setAttribute('inert', '');
    if (hide) el.setAttribute('aria-hidden', 'true');
  } else {
    el.removeAttribute('inert');
    if (hide) el.removeAttribute('aria-hidden');
  }
}

export type DialogA11yOptions = {
  onClose?: () => void;
  closeOnEscape?: boolean;
  initialFocusRef?: RefObject<HTMLElement | null>;
  active?: boolean;
  /** Called when focus would leave the dialog (defaults to returning focus to the first control). */
  containFocus?: boolean;
  /**
   * Marks #root inert while the dialog is open. Must be false for in-page dialogs rendered inside
   * #root (for example the fullscreen map overlay), otherwise their own controls become inert too.
   */
  inertRoot?: boolean;
  /** Include iframes as Tab stops in the trap (disable for fullscreen overlays embedding a cross-origin iframe). */
  includeIframes?: boolean;
};

/**
 * Wires a dialog container (role="dialog"/"alertdialog") into the modal stack and returns its ref.
 * - Moves focus to initialFocusRef, the first [data-autofocus] element, the first focusable control or the container.
 * - Traps Tab/Shift+Tab inside the dialog, closes on Escape, marks #root inert (optional) and restores focus on close.
 */
export function useDialogA11y<T extends HTMLElement = HTMLDivElement>(options: DialogA11yOptions = {}) {
  const { onClose, closeOnEscape = true, initialFocusRef, active = true, containFocus = true, inertRoot = true, includeIframes = true } = options;
  const ref = useRef<T>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const escapeRef = useRef(closeOnEscape);
  escapeRef.current = closeOnEscape;
  const initialRef = useRef(initialFocusRef);
  initialRef.current = initialFocusRef;
  const containRef = useRef(containFocus);
  containRef.current = containFocus;
  const inertRootRef = useRef(inertRoot);
  inertRootRef.current = inertRoot;
  const includeIframesRef = useRef(includeIframes);
  includeIframesRef.current = includeIframes;

  useEffect(() => {
    if (!active) return;
    const el = ref.current;
    if (!el) return;
    const previous = document.activeElement as HTMLElement | null;
    const previousTop = openStack[openStack.length - 1] || null;
    if (previousTop && previousTop !== el) setInert(previousTop, true, false);
    openStack.push(el);
    const root = document.getElementById('root');
    let rootInerted = false;
    if (root && openStack.length === 1 && inertRootRef.current) {
      setInert(root, true, true);
      rootInerted = true;
    }

    const focusInitial = () => {
      if (!el.isConnected) return;
      const preferred = initialRef.current?.current || el.querySelector<HTMLElement>('[data-autofocus]');
      const target = preferred || focusableIn(el, includeIframesRef.current)[0] || el;
      try { target.focus({ preventScroll: true }); } catch { try { target.focus(); } catch { /* noop */ } }
    };
    focusInitial();

    const onKeyDown = (e: KeyboardEvent) => {
      if (openStack[openStack.length - 1] !== el) return;
      if (e.key === 'Escape') {
        if (escapeRef.current && onCloseRef.current) {
          e.preventDefault();
          e.stopPropagation();
          onCloseRef.current();
        }
        return;
      }
      if (e.key !== 'Tab') return;
      const items = focusableIn(el, includeIframesRef.current);
      if (!items.length) {
        e.preventDefault();
        try { el.focus({ preventScroll: true }); } catch { /* noop */ }
        return;
      }
      const current = document.activeElement as HTMLElement | null;
      const first = items[0];
      const last = items[items.length - 1];
      if (!current || !el.contains(current)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
        return;
      }
      if (e.shiftKey && (current === first || current === el)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && current === last) {
        e.preventDefault();
        first.focus();
      }
    };
    const onFocusIn = (e: FocusEvent) => {
      if (!containRef.current) return;
      if (openStack[openStack.length - 1] !== el) return;
      const target = e.target as Node | null;
      if (target && target !== el && !el.contains(target)) {
        const next = focusableIn(el, includeIframesRef.current)[0] || el;
        try { next.focus({ preventScroll: true }); } catch { /* noop */ }
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('focusin', onFocusIn, true);

    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('focusin', onFocusIn, true);
      const idx = openStack.lastIndexOf(el);
      if (idx >= 0) openStack.splice(idx, 1);
      const newTop = openStack[openStack.length - 1] || null;
      if (newTop) setInert(newTop, false, false);
      if (!newTop && root && rootInerted) setInert(root, false, true);
      else if (!newTop && root && root.hasAttribute('inert') && root.getAttribute('aria-hidden') === 'true' && openStack.length === 0) setInert(root, false, true);
      if (previous && previous !== document.body && previous.isConnected && typeof previous.focus === 'function') {
        try { previous.focus({ preventScroll: true }); } catch { /* noop */ }
      }
    };
  }, [active]);

  return ref;
}

export type ModalProps = {
  onClose?: () => void;
  className?: string;
  overlayClassName?: string;
  label?: string;
  labelledBy?: string;
  describedBy?: string;
  children: ReactNode;
  initialFocusRef?: RefObject<HTMLElement | null>;
  closeOnOverlay?: boolean;
  closeOnEscape?: boolean;
  role?: 'dialog' | 'alertdialog';
};

/** Portaled modal with the shared accessible dialog behavior. */
export default function Modal({
  onClose,
  className = '',
  overlayClassName = '',
  label,
  labelledBy,
  describedBy,
  children,
  initialFocusRef,
  closeOnOverlay = true,
  closeOnEscape = true,
  role = 'dialog',
}: ModalProps) {
  const dialogRef = useDialogA11y<HTMLDivElement>({ onClose, closeOnEscape, initialFocusRef });
  return createPortal(
    <div
      className={`overlay ${overlayClassName}`.trim()}
      onClick={(e) => {
        if (closeOnOverlay && onClose && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className={`modal ${className}`.trim()}
        role={role}
        aria-modal="true"
        aria-label={label}
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        tabIndex={-1}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}
