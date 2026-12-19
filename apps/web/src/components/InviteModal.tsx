import { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, Share2, X } from 'lucide-react';
import { useI18n } from '../i18n';
import { useApp } from '../store';
import { openExternal } from '../external';

export const DOWNLOAD_URL = 'https://github.com/ChiguireDigital/guire/releases/latest/download/Guire_x64-setup.exe';
export const REPO_URL = 'https://github.com/ChiguireDigital/guire';

export default function InviteModal({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const { toast } = useApp();
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onClose(); }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      toast(t('invite.copied'), 'ok');
      window.setTimeout(() => setCopied((c) => (c === key ? null : c)), 1800);
    } catch { /* noop */ }
  }

  const message = t('invite.message', { url: DOWNLOAD_URL });
  const shareText = t('invite.shareText');
  const links = [
    { key: 'whatsapp', label: t('invite.whatsapp'), url: `https://wa.me/?text=${encodeURIComponent(message)}` },
    { key: 'telegram', label: t('invite.telegram'), url: `https://t.me/share/url?url=${encodeURIComponent(DOWNLOAD_URL)}&text=${encodeURIComponent(shareText)}` },
    { key: 'x', label: t('invite.x'), url: `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(DOWNLOAD_URL)}` },
  ];

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal invite-modal" role="dialog" aria-modal="true" aria-labelledby="invite-title" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="icon-btn modal-close" onClick={onClose} aria-label={t('common.close')}><X size={17} /></button>
        <div className="kicker gold">{t('invite.kicker')}</div>
        <h2 id="invite-title" className="modal-title">{t('invite.title')}</h2>
        <p className="modal-lead">{t('invite.lead')}</p>

        <div className="invite-box">
          <div className="invite-box-label">{t('invite.messageLabel')}</div>
          <p className="invite-message">{message}</p>
          <div className="invite-actions">
            <button type="button" className="btn btn-accent btn-sm" onClick={() => copy(message, 'message')}>
              {copied === 'message' ? <Check size={13} /> : <Copy size={13} />} {t('invite.copyMessage')}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => copy(DOWNLOAD_URL, 'link')}>
              {copied === 'link' ? <Check size={13} /> : <Copy size={13} />} {t('invite.copyLink')}
            </button>
          </div>
        </div>

        <div className="invite-share">
          <div className="invite-box-label"><Share2 size={12} /> {t('invite.shareVia')}</div>
          <div className="invite-share-btns">
            {links.map((l) => (
              <a key={l.key} className="btn btn-ghost btn-sm" href={l.url} target="_blank" rel="noreferrer" onClick={(e) => openExternal(l.url, e)}>
                {l.label} <ExternalLink size={11} />
              </a>
            ))}
          </div>
        </div>
        <p className="fineprint">{t('invite.fineprint', { url: REPO_URL })}</p>
      </div>
    </div>
  );
}
