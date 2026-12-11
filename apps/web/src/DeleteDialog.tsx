import type { HistoryStep } from '@aftermath/shared/ledger';
import { useEffect, useRef } from 'react';
import { Button, TrashIcon } from './bits.tsx';
import { nameOf } from './names.ts';
import { useI18n } from './i18n/index.tsx';

/**
 * Asks before deleting an item, as a modal. The last steps of its history lead to the delete about to
 * happen, to show that nothing is erased. Escape and a click on the backdrop cancel, unless it is busy.
 */
export function DeleteDialog({
  payment,
  subtitle,
  steps,
  people,
  busy,
  onCancel,
  onConfirm
}: {
  payment: boolean;
  subtitle: string;
  steps: HistoryStep[];
  people: Record<string, string | null>;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { t } = useI18n();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const cancel = () => {
    if (!busy) onCancel();
  };

  return (
    <dialog
      ref={ref}
      className="delete-dialog"
      aria-labelledby="delete-title"
      onCancel={(e) => {
        e.preventDefault();
        cancel();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) cancel();
      }}
    >
      <div className="delete-top">
        <span className="delete-icon">
          <TrashIcon />
        </span>
        <h2 className="display sm" id="delete-title">
          {payment ? t.item.deletePaymentTitle : t.item.deleteExpenseTitle}
        </h2>
        <p className="muted">{subtitle}</p>
      </div>
      <div className="delete-body">
        <ol className="delete-timeline">
          {steps.slice(-2).map((s) => (
            <li key={s.uri}>{t.item.step[s.action](nameOf(s.createdBy, people))}</li>
          ))}
          <li className="now">{t.item.deletedNow}</li>
        </ol>
        <p className="small-note">{t.item.deleteNote}</p>
        <div className="delete-actions">
          <Button className="btn btn-soft" autoFocus disabled={busy} onClick={onCancel}>
            {t.item.keep}
          </Button>
          <Button className="btn btn-danger-solid" busy={busy} onClick={onConfirm}>
            {t.item.delete}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
