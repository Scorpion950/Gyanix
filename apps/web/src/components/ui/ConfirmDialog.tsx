import { AlertTriangle, X } from 'lucide-react';
import { Button } from './Button.tsx';
import { Modal } from './Modal.tsx';

export interface ConfirmDialogProps {
  title: string;
  itemName?: string | undefined;
  description: string;
  consequences?: readonly string[] | undefined;
  action: string;
  cancelLabel?: string | undefined;
  variant?: 'danger' | 'default' | undefined;
  onClose: () => void;
  onConfirm: () => void;
  pending?: boolean | undefined;
  error?: string | undefined;
}

export function ConfirmDialog({
  title,
  itemName,
  description,
  consequences,
  action,
  cancelLabel = 'Cancel',
  variant = 'danger',
  onClose,
  onConfirm,
  pending = false,
  error,
}: ConfirmDialogProps) {
  return (
    <Modal
      isOpen
      title={title}
      onClose={() => {
        if (!pending) onClose();
      }}
    >
      <div className="space-y-4 rounded-modal border border-border bg-surface p-5 shadow-popover sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            {variant === 'danger' && (
              <div
                aria-hidden="true"
                className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-control bg-danger/10 text-danger"
              >
                <AlertTriangle size={18} />
              </div>
            )}
            <div className="min-w-0 space-y-1">
              <h2
                className={
                  variant === 'danger'
                    ? 'break-words text-lg font-heading font-semibold text-text-default'
                    : 'break-words text-lg font-heading font-semibold text-text-default'
                }
              >
                {title}
              </h2>
              {itemName && (
                <p className="break-words text-sm font-medium text-text-default">{itemName}</p>
              )}
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={pending}
            onClick={onClose}
            aria-label="Close dialog"
          >
            <X size={16} />
          </Button>
        </div>

        <p className="break-words text-xs leading-relaxed text-text-secondary">{description}</p>

        {consequences && consequences.length > 0 && (
          <ul className="list-disc space-y-1 rounded-control border border-danger/25 bg-danger/5 py-2.5 pl-7 pr-3 text-xs text-text-secondary">
            {consequences.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        )}

        {error && (
          <p
            className="rounded-control border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger"
            role="alert"
          >
            {error}
          </p>
        )}

        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="secondary"
            data-initial-focus
            disabled={pending}
            onClick={onClose}
            className="w-full sm:w-auto"
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={variant}
            isLoading={pending}
            disabled={pending}
            onClick={() => {
              if (!pending) onConfirm();
            }}
            className="w-full sm:w-auto"
          >
            {action}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
