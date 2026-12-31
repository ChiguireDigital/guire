import { Building2, Code, ExternalLink, Globe } from 'lucide-react';
import { useI18n } from '../i18n';
import { openExternal } from '../external';

function cleanNames(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const raw = typeof item === 'string' ? item : (item && typeof item === 'object' ? (item as any).name : '');
    const name = String(raw || '').replace(/\s+/g, ' ').trim().slice(0, 100);
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
    if (out.length >= 6) break;
  }
  return out;
}

function safeUrl(value: unknown): string | null {
  const s = String(value || '').trim();
  if (!s || s.length > 300 || !/^https?:\/\/[^\s"'<>]+$/i.test(s)) return null;
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null;
  } catch { return null; }
}

function Names({ list }: { list: string[] }) {
  return (
    <>
      {list.map((name, i) => (
        <span key={name}>{i > 0 && <span className="dc-dot">·</span>}{name}</span>
      ))}
    </>
  );
}

/** Unlabeled developer/publisher lines and the developer/official website button for the game detail hero. */
export default function GameCredits({
  developers, publishers, developerWebsite, website,
}: {
  developers?: unknown; publishers?: unknown; developerWebsite?: unknown; website?: unknown;
}) {
  const { t } = useI18n();
  const devs = cleanNames(developers);
  const pubs = cleanNames(publishers);
  const devUrl = safeUrl(developerWebsite);
  const site = safeUrl(website);
  const web = devUrl || site;
  if (!devs.length && !pubs.length && !web) return null;
  return (
    <div className="dossier-credits">
      {(devs.length > 0 || pubs.length > 0) && (
        <div className="dc-lines">
          {devs.length > 0 && (
            <div className="dc-line dev">
              <Code size={13} aria-hidden="true" />
              <span><Names list={devs} /></span>
            </div>
          )}
          {pubs.length > 0 && (
            <div className="dc-line pub">
              <Building2 size={13} aria-hidden="true" />
              <span><Names list={pubs} /></span>
            </div>
          )}
        </div>
      )}
      {web && (
        <button type="button" className="dossier-web-btn" onClick={(e) => openExternal(web, e)} title={web}>
          <Globe size={13} aria-hidden="true" className="dc-web-globe" />
          <span>{devUrl ? t('detail.developerWebsite') : t('detail.officialWebsite')}</span>
          <ExternalLink size={11} aria-hidden="true" className="dc-web-out" />
        </button>
      )}
    </div>
  );
}
