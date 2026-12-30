import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { openExternal } from '../external';
import { isTauriApp } from '../update';
import { LEGAL_PATHS, SITE_URL, SUPPORT_EMAIL } from '../legal';
import type { LegalDoc } from '../legal';

/**
 * Legal/support links work in both targets:
 * - web (guire.app): plain anchor to the static prerendered public page (no app bundle);
 * - desktop (Tauri): opens the published page on guire.app in the system browser.
 */
export function LegalLink({ doc, className, children, onNavigate }: {
  doc: LegalDoc;
  className?: string;
  children: ReactNode;
  onNavigate?: () => void;
}) {
  const path = LEGAL_PATHS[doc];
  if (isTauriApp()) {
    const url = `${SITE_URL}${path}`;
    return (
      <a className={className} href={url} target="_blank" rel="noreferrer" onClick={(e) => openExternal(url, e)}>
        {children}
      </a>
    );
  }
  return (
    <a className={className} href={path} onClick={onNavigate}>
      {children}
    </a>
  );
}

/** `mailto:` in the browser; in the desktop app opens the public support page (Tauri only opens http/https). */
export function SupportEmailLink({ className, children }: { className?: string; children?: ReactNode }) {
  if (isTauriApp()) {
    const url = `${SITE_URL}${LEGAL_PATHS.support}`;
    return (
      <a className={className} href={url} target="_blank" rel="noreferrer" onClick={(e) => openExternal(url, e)}>
        {children ?? SUPPORT_EMAIL}
      </a>
    );
  }
  return (
    <a className={className} href={`mailto:${SUPPORT_EMAIL}`}>
      {children ?? SUPPORT_EMAIL}
    </a>
  );
}
