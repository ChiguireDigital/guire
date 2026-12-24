import type { KeyboardEvent } from 'react';

/**
 * APG tabs keyboard support (issue #25): ArrowLeft/Right/Up/Down move between tabs (wrapping),
 * Home/End jump to the first/last tab. The caller's tab buttons use roving tabIndex and
 * `data-tab-id` so focus can follow selection.
 */
export function tabKeyNav<T extends string>(
  ids: readonly T[],
  current: T,
  onSelect: (id: T) => void,
) {
  return (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Escape') return; // let dialogs close instead of hijacking Escape
    if (e.key === 'Enter' || e.key === ' ') return; // let the focused button activate itself
    const idx = Math.max(0, ids.indexOf(current));
    let next = idx;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (idx + 1) % ids.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (idx - 1 + ids.length) % ids.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = ids.length - 1;
    else return;
    e.preventDefault();
    const id = ids[next];
    const group = e.currentTarget;
    onSelect(id);
    // Focus synchronously: the target tab button already exists (inactive tabs are tabIndex=-1 but
    // still programmatically focusable), so selection and focus move together without a frame delay.
    group.querySelector<HTMLElement>(`[data-tab-id="${String(id).replace(/"/g, '\\"')}"]`)?.focus();
  };
}
