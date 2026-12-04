import React from 'react';
import { X, RefreshCw, AlertTriangle, Wind, Target } from 'lucide-react';
import type { ExerciseTechniqueGuide, EquipmentType } from '../types/index.ts';
import { ExerciseAnimation } from './ExerciseAnimation';
import { muscleCategoryLabel } from '../utils/uiLabels';
import { useDialogA11y } from '../hooks/useDialogA11y';

interface ExerciseTechniqueModalProps {
  exerciseId?: string;
  exerciseName: string;
  category: string;
  equipment?: EquipmentType;
  animationType: string;
  gifUrl?: string;
  technique?: ExerciseTechniqueGuide;
  isOpen: boolean;
  onClose: () => void;
  onOpenSwapModal?: () => void;
}

const EQUIPMENT_LABELS: Record<string, string> = {
  barbell: 'Штанга',
  dumbbell: 'Гантели',
  cable: 'Блочный тренажер',
  machine: 'Тренажер / Хаммер',
  smith: 'Тренажер Смита',
  'fixed-barbell': 'Цельная штанга',
  bodyweight: 'Собственный вес'
};

export const ExerciseTechniqueModal: React.FC<ExerciseTechniqueModalProps> = ({
  exerciseId,
  exerciseName,
  category,
  equipment = 'barbell',
  animationType,
  gifUrl,
  technique,
  isOpen,
  onClose,
  onOpenSwapModal
}) => {
  const { containerRef, dialogProps } = useDialogA11y({
    isOpen,
    onClose,
    titleId: 'exercise-technique-title'
  });

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-2.5 sm:p-4 bg-forge-base/90 animate-fade-in text-forge-text">
      <div ref={containerRef} {...dialogProps} className="w-full max-w-lg bg-[var(--bg-surface)] border-2 border-[var(--border-strong)] rounded shadow-[var(--shadow-hard-md)] max-h-[min(92dvh,calc(100dvh-1.5rem))] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between p-3.5 sm:p-4 border-b border-[var(--border-subtle)] bg-forge-base gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs font-bold uppercase tracking-wider text-accent bg-[var(--accent-surface)] border border-accent px-2 py-0.5 rounded-[3px]">
                {muscleCategoryLabel(category)}
              </span>
              <span className="text-xs font-semibold text-muted bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] px-2 py-0.5 rounded-[3px]">
                {EQUIPMENT_LABELS[equipment] || equipment}
              </span>
            </div>
            <h3 id="exercise-technique-title" className="font-display uppercase font-bold text-lg text-forge-text mt-1 leading-snug">{exerciseName}</h3>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-11 h-11 flex items-center justify-center text-muted hover:text-forge-text rounded border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] shrink-0"
            aria-label="Закрыть"
          >
            <X className="w-5 h-5" strokeWidth={1.75} />
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <ExerciseAnimation
            exerciseId={exerciseId}
            gifUrl={gifUrl}
            animationType={animationType}
            category={category}
            exerciseName={exerciseName}
            technique={technique}
          />

          {onOpenSwapModal && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSwapModal();
              }}
              className="w-full min-h-[48px] py-3 px-4 bg-[var(--accent-surface)] border border-accent rounded text-xs sm:text-sm font-bold text-accent flex items-center justify-center gap-2"
            >
              <RefreshCw className="w-4 h-4" strokeWidth={1.75} />
              <span>Тренажер занят или его нет в зале? Нажмите для замены</span>
            </button>
          )}

          {technique ? (
            <div className="space-y-3 text-xs sm:text-sm">
              <div className="surface-inset rail-accent p-3.5">
                <div className="flex items-center gap-2 text-accent font-bold mb-1">
                  <Target className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>Работающие мышцы</span>
                </div>
                <p className="text-forge-text leading-relaxed font-medium">{technique.primaryMuscles}</p>
              </div>

              <div className="surface-panel border-l-4 border-l-[var(--light-border)] p-3.5">
                <span className="font-bold text-forge-text block mb-1">1. Исходное положение</span>
                <p className="text-forge-secondary leading-relaxed">{technique.setup}</p>
              </div>

              <div className="surface-panel rail-accent p-3.5">
                <span className="font-bold text-forge-text block mb-1">2. Техника движения</span>
                <p className="text-forge-secondary leading-relaxed">{technique.execution}</p>
              </div>

              <div className="rounded border border-[var(--light-border)] border-l-4 bg-[var(--light-bg)] p-3.5">
                <div className="flex items-center gap-2 text-[var(--light-text)] font-bold mb-1">
                  <Wind className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>3. Правильное дыхание</span>
                </div>
                <p className="text-forge-text leading-relaxed font-medium">{technique.breathing}</p>
              </div>

              {technique.mistakes && technique.mistakes.length > 0 && (
                <div className="rounded border border-[var(--warning-border)] rail-warning bg-[var(--warning-bg)] p-3.5">
                  <div className="flex items-center gap-2 text-[var(--warning-text)] font-bold mb-1.5">
                    <AlertTriangle className="w-4 h-4" strokeWidth={1.75} />
                    <span>Частые ошибки</span>
                  </div>
                  <ul className="list-disc list-inside space-y-1 text-forge-text">
                    {technique.mistakes.map((m, idx) => (
                      <li key={idx} className="leading-relaxed">{m}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <p className="text-muted text-center py-4 text-xs">
              Техника выполняется подконтрольно с прямой спиной и фиксацией в конечной точке.
            </p>
          )}
        </div>

        <div className="p-3 border-t border-[var(--border-subtle)] bg-forge-base flex justify-end pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-3 min-h-[48px] btn-accent text-xs sm:text-sm"
          >
            Закрыть
          </button>
        </div>
      </div>
    </div>
  );
};
