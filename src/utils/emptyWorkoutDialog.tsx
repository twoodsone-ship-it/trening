import React from 'react';
import { hasAnyValidCompletedSets, type ExerciseOrSessionLike } from './sessionValidation';
import { useDialogA11y } from '../hooks/useDialogA11y';

export type EmptyWorkoutDialogAction = 'cancel' | 'discard' | 'save_empty';

/**
 * Checks if the workout completion flow should prompt the user
 * with the empty workout confirmation dialog.
 * Prompts if NO exercise has at least one valid completed set.
 */
export function shouldPromptEmptyWorkoutFinish(exercises: ExerciseOrSessionLike[]): boolean {
  return !hasAnyValidCompletedSets(exercises);
}

/**
 * Pure decision resolver for empty workout dialog actions.
 */
export function resolveEmptyWorkoutFinishAction(action: EmptyWorkoutDialogAction): {
  save: boolean;
  cancelSession: boolean;
  dismissDialog: boolean;
} {
  switch (action) {
    case 'discard':
      return { save: false, cancelSession: true, dismissDialog: true };
    case 'save_empty':
      return { save: true, cancelSession: false, dismissDialog: true };
    case 'cancel':
    default:
      return { save: false, cancelSession: false, dismissDialog: true };
  }
}

export interface EmptyWorkoutConfirmModalProps {
  isOpen: boolean;
  onDiscard: () => void;
  onSaveEmpty: () => void;
  onBack: () => void;
}

export const EmptyWorkoutConfirmModal: React.FC<EmptyWorkoutConfirmModalProps> = ({
  isOpen,
  onDiscard,
  onSaveEmpty,
  onBack
}) => {
  const { containerRef, dialogProps } = useDialogA11y({
    dialogId: 'empty-workout-confirm-dialog',
    isOpen,
    onClose: onBack,
    titleId: 'empty-workout-title'
  });

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-forge-base/90 animate-fade-in">
      <div
        ref={containerRef}
        {...dialogProps}
        className="w-full max-w-sm surface-panel p-5 border-2 border-[var(--border-strong)] shadow-[var(--shadow-hard-md)] space-y-4 animate-slide-up"
      >
        <div className="space-y-1">
          <h2
            id="empty-workout-title"
            className="font-display text-xl font-bold uppercase text-forge-text tracking-tight"
          >
            Ни одного подхода не выполнено.
          </h2>
          <p className="text-xs text-muted leading-relaxed">
            В этой тренировке нет завершённых рабочих подходов. Выберите действие:
          </p>
        </div>

        <div className="space-y-2 pt-2">
          <button
            type="button"
            onClick={onDiscard}
            className="w-full min-h-[48px] px-4 py-3 rounded font-semibold text-sm text-[var(--danger-text)] bg-[var(--danger-bg)] border border-[var(--danger-border)] transition-colors flex items-center justify-center text-center"
          >
            Выйти без сохранения
          </button>

          <button
            type="button"
            onClick={onSaveEmpty}
            className="w-full min-h-[48px] px-4 py-3 rounded font-semibold text-sm text-forge-text bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] transition-colors flex items-center justify-center text-center"
          >
            Сохранить пустую
          </button>

          <button
            type="button"
            onClick={onBack}
            className="w-full min-h-[48px] px-4 py-3 btn-accent text-sm flex items-center justify-center text-center"
          >
            Назад
          </button>
        </div>
      </div>
    </div>
  );
};
