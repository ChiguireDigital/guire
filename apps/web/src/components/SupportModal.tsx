import { useEffect, useState } from 'react';
import { ExternalLink, Heart, X } from 'lucide-react';
import { api } from '../api';
import { useI18n } from '../i18n';
import { openExternal } from '../external';
import Modal from './Modal';

/** Ko-fi support dialog (lazy chunk: not part of the public login entry). */
export default function SupportModal({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const [info, setInfo] = useState<any>(null);

  useEffect(() => {
    api('/api/support/info', { fresh: true }).then(setInfo).catch(() => setInfo({ configured: false }));
  }, []);

  const methods: any[] = info && info.kofi
    ? [{ key: 'kofi', label: 'Ko-fi', value: info.kofi }]
    : [];
  const configured = methods.length > 0;

  return (
    <Modal className="support-modal" labelledBy="support-title" onClose={onClose}>
      <button type="button" className="icon-btn modal-close" onClick={onClose} aria-label={t('common.close')}><X size={17} /></button>
      <div className="kicker gold">{t('support.kicker')}</div>
      <h2 id="support-title" className="modal-title">{t('support.title')}</h2>
      <p className="modal-lead">{t('support.lead')}</p>
      {configured ? (
        <div className="support-methods">
          {methods.map((m) => (
            <div className="support-method-row" key={m.key}>
              <div className="sm-info"><b>{m.label}</b><span>{String(m.value || '').replace(/^https?:\/\//, '')}</span></div>
              <a className="btn btn-gold btn-sm" href={m.value} target="_blank" rel="noreferrer" onClick={(e) => openExternal(m.value, e)}><Heart size={13} fill="currentColor" aria-hidden="true" /> {t('support.open')} <ExternalLink size={12} /></a>
            </div>
          ))}
          <p className="fineprint">
            {info.name ? t('support.fineprintName', { name: info.name }) : t('support.fineprint')}
          </p>
        </div>
      ) : !info ? (
        <div className="support-note">{t('settings.supportLoading')}</div>
      ) : (
        <div className="support-note">{t('support.note')}</div>
      )}
      <p className="fineprint center">{t('support.optionalFineprint')}</p>
    </Modal>
  );
}
