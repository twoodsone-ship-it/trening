import React from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, X } from 'lucide-react';
import { useDialogA11y } from '../hooks/useDialogA11y';
import { cn } from '../utils/cn';

interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'warning' | 'accent';
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialogContent: React.FC<ConfirmDialogProps> = ({
  isOpen,
  title,
  message,
  confirmLabel = 'Подтвердить',
  cancelLabel = 'Отмена',
  tone = 'warning',
  onConfirm,
  onCancel
}) => {
  const { containerRef, dialogProps } = useDialogA11y({
    isOpen,
    onClose: onCancel,
    titleId: 'confirm-dialog-title'
  });

  if (!isOpen) return null;

  const railClass =
    tone === 'danger' ? 'rail-danger' : tone === 'accent' ? 'rail-accent' : 'rail-warning';
  const iconColor =
    tone === 'danger' ? 'text-[var(--danger-text)]' : tone === 'accent' ? 'text-accent' : 'text-[var(--warning-text)]';

  return (
    <div className="fixed inset-0 z-[240] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-forge-base/90 animate-fade-in text-forge-text">
      <div
        ref={containerRef}
        {...dialogProps}
        className={cn(
          'w-full max-w-md bg-[var(--bg-surface)] border-2 border-[var(--border-strong)] rounded p-5 shadow-[var(--shadow-hard-md)] pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4',
          railClass
        )}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className={cn('w-5 h-5 mt-0.5 shrink-0', iconColor)} strokeWidth={1.75} aria-hidden="true" />
            <div className="min-w-0">
              <h2 id="confirm-dialog-title" className="font-display text-xl font-bold uppercase leading-tight">
                {title}
              </h2>
              <p className="text-xs sm:text-sm text-forge-secondary mt-1.5 leading-relaxed">
                {message}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] min-w-[44px] btn-ghost flex items-center justify-center shrink-0"
            aria-label="Закрыть"
          >
            <X className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <div className="flex gap-2 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 min-h-[48px] btn-secondary text-sm"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={cn(
              'flex-1 min-h-[48px] text-sm px-4',
              tone === 'danger' ? 'btn-danger' : 'btn-accent'
            )}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

export const ConfirmDialog: React.FC<ConfirmDialogProps> = (props) => {
  if (!props.isOpen || typeof document === 'undefined') return null;
  return createPortal(<ConfirmDialogContent {...props} />, document.body);
};
