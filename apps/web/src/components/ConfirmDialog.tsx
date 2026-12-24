import { useId, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import Modal from './Modal';
import { useI18n } from '../i18n';

type Props = {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  /** Optional strong confirmation: the user must type this exact word before the action is enabled. */
  requireText?: string;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
};

/**
 * Localized accessible confirmation dialog (replaces window.confirm). role="alertdialog", initial
 * focus on Cancel, Escape cancels, danger button for destructive actions and optional typed word.
 */
export default function ConfirmDialog({
  title,
  message,
  confirmLabel,
  cancelLabel,
  danger = true,
  busy = false,
  requireText,
  onConfirm,
  onCancel,
}: Props) {
  const { t } = useI18n();
  const titleId = useId();
  const msgId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [typed, setTyped] = useState('');
  const [working, setWorking] = useState(false);
  const isBusy = !!busy || working;
  const blocked = !!requireText && typed.trim() !== requireText;

  async function confirm() {
    if (blocked || isBusy) return;
    setWorking(true);
    try {
      await onConfirm();
    } finally {
      setWorking(false);
    }
  }

  return (
    <Modal
      role="alertdialog"
      className="confirm-modal"
      labelledBy={titleId}
      describedBy={msgId}
      onClose={isBusy ? undefined : onCancel}
      closeOnOverlay={!isBusy}
      closeOnEscape={!isBusy}
      initialFocusRef={cancelRef}
    >
      <div className="confirm-head">
        <span className="confirm-ic" aria-hidden="true"><AlertTriangle size={18} /></span>
        <h2 id={titleId} className="modal-title">{title}</h2>
      </div>
      <p id={msgId} className="modal-lead">{message}</p>
      {requireText && (
        <label className="confirm-type">
          <span>{t('confirm.typeToConfirm', { word: requireText })}</span>
          <input
            type="text"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            disabled={isBusy}
          />
        </label>
      )}
      <div className="confirm-actions">
        <button ref={cancelRef} type="button" className="btn btn-ghost" onClick={onCancel} disabled={isBusy} data-autofocus>
          {cancelLabel || t('common.cancel')}
        </button>
        <button
          type="button"
          className={danger ? 'btn btn-danger' : 'btn btn-accent'}
          onClick={() => { void confirm(); }}
          disabled={isBusy || blocked}
        >
          {confirmLabel || t('common.confirm')}
        </button>
      </div>
    </Modal>
  );
}
