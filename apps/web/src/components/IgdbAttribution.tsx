import { ExternalLink } from 'lucide-react';
import { openExternal } from '../external';
import { useI18n } from '../i18n';

export const IGDB_SITE_URL = 'https://www.igdb.com/';

/**
 * Required IGDB commercial-partnership attribution: "Games metadata is powered by IGDB.com",
 * linked to IGDB.com, visible on every page (global footer) and in the external catalog.
 */
export function IgdbAttribution({ className = '', showIcon = false }: { className?: string; showIcon?: boolean }) {
  const { t } = useI18n();
  return (
    <a
      className={`igdb-attribution${className ? ` ${className}` : ''}`}
      href={IGDB_SITE_URL}
      target="_blank"
      rel="noreferrer"
      onClick={(e) => openExternal(IGDB_SITE_URL, e)}
    >
      <span>{t('catalog.igdbPowered')}</span>
      {showIcon && <ExternalLink size={11} aria-hidden="true" />}
    </a>
  );
}

export default IgdbAttribution;
