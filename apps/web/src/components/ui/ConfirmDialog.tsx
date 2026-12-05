import { Button } from './Button.tsx';
import { Modal } from './Modal.tsx';

export function ConfirmDialog({
  title,
  description,
  action,
  onClose,
  onConfirm,
  pending = false,
  error,
}: {
  title: string;
  description: string;
  action: string;
  onClose: () => void;
  onConfirm: () => void;
  pending?: boolean;
  error?: string | undefined;
}) {
  return (
    <Modal
      isOpen
      title={title}
      onClose={() => {
        if (!pending) onClose();
      }}
    >
      <div className="space-y-4 rounded-modal border border-border bg-surface p-5 shadow-popover sm:p-6">
        <h2 className="break-words text-lg font-semibold">{title}</h2>
        <p className="text-text-secondary">{description}</p>
        {error && (
          <p className="text-danger" role="alert">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="secondary"
            data-initial-focus
            disabled={pending}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button type="button" variant="danger" isLoading={pending} onClick={onConfirm}>
            {action}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
