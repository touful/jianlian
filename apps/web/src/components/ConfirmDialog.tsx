import type { ReactNode } from 'react';
import ModalLayer from './ModalLayer';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description?: ReactNode;
  confirmText?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** 删除等高风险操作的二次确认 */
export default function ConfirmDialog({
  open,
  title,
  description,
  confirmText = '确认',
  danger = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  if (!open) return null;
  return (
    <ModalLayer onClose={onCancel} className="items-center px-6">
      <div
        className="modal-dialog w-full max-w-xs rounded-2xl bg-card p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <h2 className="text-base font-semibold">{title}</h2>
        {description && <p className="mt-2 text-sm leading-6 text-secondary">{description}</p>}
        <div className="mt-5 flex gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-12 flex-1 rounded-xl bg-sunken text-sm font-medium text-body active:scale-95"
          >
            取消
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`min-h-12 flex-1 rounded-xl text-sm font-semibold active:scale-95 ${
              danger ? 'bg-danger text-on-danger' : 'bg-accent text-on-accent'
            }`}
          >
            {confirmText}
          </button>
        </div>
      </div>
    </ModalLayer>
  );
}
