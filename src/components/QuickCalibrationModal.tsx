import React, { useEffect, useMemo, useState } from 'react';
import { Check, Target, X } from 'lucide-react';
import type { GymProfile, WorkoutTemplate } from '../types';
import { EXERCISE_CATALOG } from '../data/exerciseCatalog';
import {
  AnchorPattern,
  CalibrationInput,
  MAX_CALIBRATION_REPS,
  MAX_CALIBRATION_WEIGHT_KG,
  calculateCalibrated1RM,
  getCalibrationAnchors
} from '../utils/calibration';
import { useDialogA11y } from '../hooks/useDialogA11y';
import { cn } from '../utils/cn';

interface QuickCalibrationModalProps {
  isOpen: boolean;
  gymProfile?: GymProfile;
  templates: WorkoutTemplate[];
  defaultDumbbellStepKg?: 1 | 2 | 2.5;
  onClose: () => void;
  onApply: (inputs: CalibrationInput[], overwriteExisting: boolean, dumbbellStepKg?: 1 | 2 | 2.5) => number | void;
}

interface AnchorFormRow {
  weight: string;
  reps: string;
  rpe: number | undefined;
}

const RPE_CHOICES = [7, 8, 9, 10] as const;

export const QuickCalibrationModal: React.FC<QuickCalibrationModalProps> = ({
  isOpen,
  gymProfile = 'full',
  templates,
  defaultDumbbellStepKg = 2,
  onClose,
  onApply
}) => {
  const { containerRef, dialogProps } = useDialogA11y({
    dialogId: 'quick-calibration-modal',
    isOpen,
    onClose,
    titleId: 'quick-calibration-title'
  });

  const anchors = useMemo(() => getCalibrationAnchors(gymProfile), [gymProfile]);

  const [rows, setRows] = useState<Record<AnchorPattern, AnchorFormRow>>({
    horizontal_push: { weight: '', reps: '8', rpe: 8 },
    squat: { weight: '', reps: '8', rpe: 8 },
    pull: { weight: '', reps: '8', rpe: 8 },
    hinge: { weight: '', reps: '8', rpe: 8 }
  });
  const [overwriteExisting, setOverwriteExisting] = useState(false);
  const [dumbbellStep, setDumbbellStep] = useState<1 | 2 | 2.5>(defaultDumbbellStepKg);

  useEffect(() => {
    if (!isOpen) return;
    const nextRows: Record<AnchorPattern, AnchorFormRow> = {
      horizontal_push: { weight: '', reps: '8', rpe: 8 },
      squat: { weight: '', reps: '8', rpe: 8 },
      pull: { weight: '', reps: '8', rpe: 8 },
      hinge: { weight: '', reps: '8', rpe: 8 }
    };
    const templateExercises = templates.flatMap(t => t.exercises);
    anchors.forEach(anchor => {
      const existing = templateExercises.find(ex => ex.id === anchor.exerciseId);
      const hasHistory = Boolean(existing?.history && existing.history.length > 0);
      if (hasHistory && existing?.currentWeight) {
        nextRows[anchor.pattern] = {
          weight: String(existing.currentWeight),
          reps: String(existing.minReps || 8),
          rpe: 8
        };
      }
    });
    setRows(nextRows);
    setOverwriteExisting(false);
    setDumbbellStep(defaultDumbbellStepKg);
  }, [isOpen, anchors, templates, defaultDumbbellStepKg]);

  const { validInputs, rowErrors, hasAnyRowError } = useMemo(() => {
    const errors: Partial<Record<AnchorPattern, string>> = {};
    const valid: CalibrationInput[] = [];
    for (const anchor of anchors) {
      const row = rows[anchor.pattern];
      const rawWeight = (row?.weight ?? '').trim();
      if (!rawWeight) continue;
      const w = Number(rawWeight.replace(',', '.'));
      const r = Number((row?.reps ?? '').trim().replace(',', '.'));
      if (!Number.isFinite(w) || w <= 0 || w > MAX_CALIBRATION_WEIGHT_KG) {
        errors[anchor.pattern] = `Вес должен быть больше 0 и не выше ${MAX_CALIBRATION_WEIGHT_KG} кг`;
        continue;
      }
      if (!Number.isFinite(r) || r < 1 || r > MAX_CALIBRATION_REPS || !Number.isInteger(r)) {
        errors[anchor.pattern] = `Повторения: целое число от 1 до ${MAX_CALIBRATION_REPS}`;
        continue;
      }
      valid.push({
        pattern: anchor.pattern,
        exerciseId: anchor.exerciseId,
        weight: w,
        reps: r,
        rpe: row.rpe
      });
    }
    return { validInputs: valid, rowErrors: errors, hasAnyRowError: Object.keys(errors).length > 0 };
  }, [anchors, rows]);

  if (!isOpen) return null;

  const updateRow = (pattern: AnchorPattern, patch: Partial<AnchorFormRow>) => {
    setRows(prev => ({
      ...prev,
      [pattern]: {
        ...prev[pattern],
        ...patch
      }
    }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (hasAnyRowError || validInputs.length === 0) return;
    onApply(validInputs, overwriteExisting, dumbbellStep);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-forge-base/90 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        ref={containerRef}
        {...dialogProps}
        onClick={e => e.stopPropagation()}
        className="w-full max-w-lg bg-[var(--bg-surface)] border-2 border-[var(--border-strong)] rounded max-h-[92vh] flex flex-col shadow-[var(--shadow-hard-md)]"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border-subtle)] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Target className="w-5 h-5 text-accent shrink-0" strokeWidth={1.75} />
            <div className="min-w-0">
              <h2 id="quick-calibration-title" className="font-display text-lg font-bold uppercase text-forge-text truncate">
                Быстрая калибровка весов
              </h2>
              <p className="text-xs text-muted">
                Укажи известные веса — подберём старт по всей программе
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть калибровку"
            className="min-h-[44px] min-w-[44px] rounded border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] flex items-center justify-center text-muted hover:text-forge-text"
          >
            <X className="w-5 h-5" strokeWidth={1.75} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
          {anchors.map(anchor => {
            const row = rows[anchor.pattern] || { weight: '', reps: '8', rpe: 8 };
            const rowError = rowErrors[anchor.pattern];
            const cat = EXERCISE_CATALOG[anchor.exerciseId];
            const placeholderWeight = cat?.defaultWeight ?? 40;
            const wNum = Number(row.weight.trim().replace(',', '.'));
            const rNum = Number(row.reps.trim());
            const e1rm =
              !rowError && Number.isFinite(wNum) && wNum > 0 && Number.isFinite(rNum) && rNum > 0
                ? calculateCalibrated1RM(wNum, rNum, row.rpe)
                : 0;

            return (
              <div
                key={anchor.pattern}
                className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-inset)] p-3 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-forge-text">{anchor.label}</p>
                    <p className="text-xs text-muted truncate">
                      {cat?.name || anchor.label}
                    </p>
                  </div>
                  {e1rm > 0 && (
                    <span className="text-xs font-bold font-mono text-accent bg-[var(--accent-surface)] border border-accent px-2 py-0.5 rounded-[3px] shrink-0 tabular-nums">
                      e1RM ~{e1rm} кг
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block">
                    <span className="text-xs text-muted block mb-1">Рабочий вес (кг)</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder={`Напр. ${placeholderWeight}`}
                      value={row.weight}
                      onChange={e => updateRow(anchor.pattern, { weight: e.target.value })}
                      className="w-full min-h-[44px] px-3 rounded bg-[var(--bg-surface-elevated)] border border-[var(--border-strong)] text-base font-mono font-bold text-forge-text focus:border-accent focus:outline-none tabular-nums"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs text-muted block mb-1">Повторения</span>
                    <input
                      type="number"
                      inputMode="numeric"
                      min="1"
                      max="30"
                      placeholder="8"
                      value={row.reps}
                      onChange={e => updateRow(anchor.pattern, { reps: e.target.value })}
                      className="w-full min-h-[44px] px-3 rounded bg-[var(--bg-surface-elevated)] border border-[var(--border-strong)] text-base font-mono font-bold text-forge-text focus:border-accent focus:outline-none tabular-nums"
                    />
                  </label>
                </div>
                {rowError && (
                  <p role="alert" className="text-xs text-[var(--danger-text)] font-semibold">
                    {rowError}
                  </p>
                )}

                <div>
                  <span className="text-xs text-muted block mb-1">Усилие (RPE, опционально)</span>
                  <div className="grid grid-cols-4 gap-1.5">
                    {RPE_CHOICES.map(rpeVal => {
                      const active = row.rpe === rpeVal;
                      return (
                        <button
                          key={rpeVal}
                          type="button"
                          onClick={() =>
                            updateRow(anchor.pattern, {
                              rpe: active ? undefined : rpeVal
                            })
                          }
                          className={cn(
                            'min-h-[44px] rounded border text-xs font-bold font-mono tabular-nums transition-colors',
                            active
                              ? 'btn-accent'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-muted hover:text-forge-text'
                          )}
                        >
                          RPE {rpeVal}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })}

          <div className="flex items-center justify-between gap-3 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-inset)] px-3 py-2.5">
            <div className="min-w-0">
              <span className="text-xs font-bold text-forge-text block">
                Пересчитать и упражнения с историей
              </span>
              <span className="text-xs text-muted block">
                По умолчанию обновляются только новые движения
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={overwriteExisting}
              aria-label="Пересчитать и упражнения с историей"
              onClick={() => setOverwriteExisting(v => !v)}
              className="min-h-[44px] min-w-[48px] flex items-center justify-center shrink-0"
            >
              <span
                className={cn(
                  'w-12 h-6 rounded-full transition-colors relative flex items-center px-1',
                  overwriteExisting ? 'bg-accent' : 'bg-[var(--border-strong)]'
                )}
              >
                <span
                  className={cn(
                    'w-4 h-4 rounded-full bg-forge-text transition-transform',
                    overwriteExisting ? 'translate-x-6' : 'translate-x-0'
                  )}
                />
              </span>
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-inset)] px-3 py-2.5">
            <div className="min-w-0">
              <span className="text-xs font-bold text-forge-text block">Шаг гантелей в зале</span>
              <span className="text-xs text-muted block">Учитывается при округлении весов</span>
            </div>
            <div className="flex gap-1 shrink-0" role="group" aria-label="Шаг гантелей">
              {([1, 2, 2.5] as const).map(step => (
                <button
                  key={step}
                  type="button"
                  aria-pressed={dumbbellStep === step}
                  onClick={() => setDumbbellStep(step)}
                  className={cn(
                    'min-h-[44px] px-2.5 rounded border text-xs font-mono font-bold tabular-nums',
                    dumbbellStep === step
                      ? 'btn-accent'
                      : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-muted'
                  )}
                >
                  {step} кг
                </button>
              ))}
            </div>
          </div>

          <div className="pt-1 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
            <button
              type="submit"
              disabled={validInputs.length === 0 || hasAnyRowError}
              className="w-full btn-accent min-h-[52px] flex items-center justify-center gap-2 font-bold text-sm uppercase tracking-wide disabled:opacity-40"
            >
              <Check className="w-4 h-4" strokeWidth={2} />
              Применить к программе ({validInputs.length}/{anchors.length})
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
