import { useRef, useState } from 'react';
import { ExternalLink, Pencil, Plus, Trash2, X } from 'lucide-react';
import { api } from '../api';
import { errorText } from '../errors';
import { openExternal } from '../external';
import { useI18n } from '../i18n';
import { useApp } from '../store';
import Modal from './Modal';

export type AboutLink = { label: string; url: string };
export type AboutData = { bio: string; links: AboutLink[] };

const MAX_BIO = 300;
const MAX_LINKS = 6;

function safeUrl(value: unknown): string | null {
  const s = String(value || '').trim();
  if (!s || s.length > 300 || !/^https?:\/\/[^\s"'<>]+$/i.test(s)) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.toString();
  } catch { return null; }
}

export function normalizeAbout(raw: unknown): AboutData {
  const r = raw && typeof raw === 'object' ? (raw as any) : {};
  const bio = typeof r.bio === 'string' ? r.bio.slice(0, MAX_BIO) : '';
  const links: AboutLink[] = [];
  if (Array.isArray(r.links)) {
    for (const item of r.links) {
      if (!item || typeof item !== 'object') continue;
      const label = String(item.label || '').replace(/\s+/g, ' ').trim().slice(0, 24);
      const url = safeUrl(item.url);
      if (label && url) links.push({ label, url });
      if (links.length >= MAX_LINKS) break;
    }
  }
  return { bio, links };
}

function normalizeDraftUrl(raw: string): string | null {
  let s = raw.trim();
  if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = `https://${s}`;
  return safeUrl(s);
}

/** Editable "About me" panel (bio + social links shown as "Label: URL") shared by own and friend profiles. */
export default function ProfileAbout({
  about, editable = false, onSaved, mobileHidden = false,
}: {
  about?: unknown; editable?: boolean; onSaved?: (next: AboutData) => void; mobileHidden?: boolean;
}) {
  const { t } = useI18n();
  const { toast } = useApp();
  const data = normalizeAbout(about);
  const hasContent = !!data.bio || data.links.length > 0;
  const [open, setOpen] = useState(false);
  const [bio, setBio] = useState('');
  const [rows, setRows] = useState<AboutLink[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bioRef = useRef<HTMLTextAreaElement | null>(null);

  function openEditor() {
    const base = normalizeAbout(about);
    setBio(base.bio);
    setRows(base.links.length ? base.links.map((l) => ({ ...l })) : [{ label: '', url: '' }]);
    setError(null);
    setOpen(true);
  }

  function setRow(index: number, key: keyof AboutLink, value: string) {
    setRows((prev) => prev.map((row, i) => (i === index ? { ...row, [key]: value } : row)));
  }

  function removeRow(index: number) {
    setRows((prev) => prev.filter((_, i) => i !== index));
  }

  async function save() {
    if (saving) return;
    setError(null);
    const cleanLinks: AboutLink[] = [];
    for (const row of rows) {
      const label = row.label.replace(/\s+/g, ' ').trim();
      const rawUrl = row.url.trim();
      if (!label && !rawUrl) continue;
      if (!label || !rawUrl) { setError(t('profile.aboutIncomplete')); return; }
      const url = normalizeDraftUrl(rawUrl);
      if (!url) { setError(t('profile.aboutInvalidUrl')); return; }
      if (cleanLinks.length >= MAX_LINKS) { setError(t('profile.aboutMaxLinks')); return; }
      const key = `${label.toLowerCase()}|${url}`;
      if (cleanLinks.some((l) => `${l.label.toLowerCase()}|${l.url}` === key)) continue;
      cleanLinks.push({ label: label.slice(0, 24), url });
    }
    if (cleanLinks.length > MAX_LINKS) { setError(t('profile.aboutMaxLinks')); return; }
    setSaving(true);
    try {
      const res = await api<any>('/api/profile/about', { method: 'PUT', body: { bio: bio.trim().slice(0, MAX_BIO), links: cleanLinks } });
      const saved = normalizeAbout(res?.about || { bio: bio.trim().slice(0, MAX_BIO), links: cleanLinks });
      onSaved?.(saved);
      toast(t('profile.aboutSaved'), 'ok');
      setOpen(false);
    } catch (e: any) {
      setError(errorText(e, t, 'profile.aboutError'));
    } finally {
      setSaving(false);
    }
  }

  if (!editable && !hasContent) return null;
  const display = data;

  return (
    <>
      <section
        className={`panel pf-about${hasContent ? '' : ' is-empty'}`}
        data-mobile-hidden={mobileHidden ? 'true' : undefined}
        aria-labelledby="pf-about-title"
      >
        <div className="pf-about-head">
          <div>
            <div className="kicker">{t('profile.aboutKicker')}</div>
            <h2 className="panel-title" id="pf-about-title">{t('profile.aboutTitle')}</h2>
          </div>
          {editable && (
            <button type="button" className="btn btn-ghost btn-sm pf-about-edit" onClick={openEditor}>
              <Pencil size={12} aria-hidden="true" /> {hasContent ? t('profile.aboutEdit') : t('profile.aboutAdd')}
            </button>
          )}
        </div>
        {hasContent ? (
          <>
            {display.bio && <p className="pf-about-bio">{display.bio}</p>}
            {display.links.length > 0 && (
              <div className="pf-about-links">
                {display.links.map((l, i) => (
                  <a
                    key={`${l.label}-${i}`}
                    className="pf-about-link"
                    href={l.url}
                    target="_blank"
                    rel="noreferrer"
                    onClick={(e) => openExternal(l.url, e)}
                    title={l.url}
                  >
                    <b>{l.label}:</b>
                    <span>{l.url}</span>
                    <ExternalLink size={11} aria-hidden="true" />
                  </a>
                ))}
              </div>
            )}
          </>
        ) : (
          <p className="pf-about-empty">{t('profile.aboutEmpty')}</p>
        )}
      </section>

      {open && (
        <Modal className="about-modal" labelledBy="about-modal-title" onClose={() => { if (!saving) setOpen(false); }} initialFocusRef={bioRef}>
          <button type="button" className="icon-btn modal-close" onClick={() => { if (!saving) setOpen(false); }} aria-label={t('common.close')}><X size={17} /></button>
          <div className="kicker gold">{t('profile.aboutKicker')}</div>
          <h2 id="about-modal-title" className="modal-title">{t('profile.aboutEditTitle')}</h2>
          <p className="modal-lead">{t('profile.aboutEditLead')}</p>
          <div className="about-form">
            <label className="about-field">
              <span>{t('profile.aboutBioLabel')} <small>{bio.length}/{MAX_BIO}</small></span>
              <textarea
                ref={bioRef}
                value={bio}
                onChange={(e) => setBio(e.target.value.slice(0, MAX_BIO))}
                rows={4}
                maxLength={MAX_BIO}
                placeholder={t('profile.aboutBioPlaceholder')}
              />
            </label>
            <div className="about-links-head">
              <span className="about-links-title">{t('profile.aboutLinksLabel')}</span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setRows((prev) => (prev.length >= MAX_LINKS ? prev : [...prev, { label: '', url: '' }]))}
                disabled={rows.length >= MAX_LINKS}
              >
                <Plus size={12} aria-hidden="true" /> {t('profile.aboutAddLink')}
              </button>
            </div>
            <div className="about-links-editor">
              {rows.length === 0 && <p className="about-links-empty">{t('profile.aboutNoLinks')}</p>}
              {rows.map((row, i) => (
                <div className="about-row" key={i}>
                  <input
                    className="about-row-label"
                    value={row.label}
                    onChange={(e) => setRow(i, 'label', e.target.value)}
                    maxLength={24}
                    placeholder={t('profile.aboutLabelPlaceholder')}
                    aria-label={t('profile.aboutLabelAria', { n: i + 1 })}
                    autoComplete="off"
                  />
                  <input
                    className="about-row-url"
                    value={row.url}
                    onChange={(e) => setRow(i, 'url', e.target.value)}
                    maxLength={300}
                    placeholder={t('profile.aboutUrlPlaceholder')}
                    aria-label={t('profile.aboutUrlAria', { n: i + 1 })}
                    inputMode="url"
                    autoComplete="off"
                    autoCapitalize="off"
                    spellCheck={false}
                  />
                  <button type="button" className="icon-btn about-row-remove" onClick={() => removeRow(i)} aria-label={t('profile.aboutRemoveLink', { n: i + 1 })} title={t('profile.aboutRemove')}>
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
            <p className="about-hint">{t('profile.aboutLinksHint', { n: MAX_LINKS })}</p>
            {error && <div className="form-error" role="alert">{error}</div>}
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)} disabled={saving}>{t('common.cancel')}</button>
            <button type="button" className="btn btn-primary" onClick={() => { void save(); }} disabled={saving}>
              {saving ? t('profile.aboutSaving') : t('profile.aboutSave')}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
