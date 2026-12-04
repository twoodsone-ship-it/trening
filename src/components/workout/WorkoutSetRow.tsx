import React, { useState } from 'react';
import { Check, Minus, Plus, Play, Pencil } from 'lucide-react';
import type { SetHistoryEntry, WorkoutSet } from '../../types';
import { cn } from '../../utils/cn';
import { setTypeLabel } from '../../utils/workoutHelpers';

interface WorkoutSetRowProps {
  set: WorkoutSet;
  previousSet?: SetHistoryEntry;
  weightStep: number;
  trackingMode: 'reps' | 'duration' | 'distance';
  isBodyweight?: boolean;
  isCounterweight?: boolean;
  unilateral?: boolean;
  targetEffort?: { rpe: number; rir: number };
  warmupIndex?: number;
  warmupCount?: number;
  onCycleType: () => void;
  onCopyPrevious: () => void;
  onWeightDelta: (delta: number) => void;
  onRepsDelta: (delta: number) => void;
  onDurationDelta: (deltaSeconds: number) => void;
  onToggleComplete: () => void;
  onStartFocus?: () => void;
  isFocusTarget?: boolean;
}

export function getWarmupRowLabel(warmupIndex = 0, warmupCount = 1): string {
  if (warmupCount > 1) {
    return `Разминка ${warmupIndex + 1}/${warmupCount}`;
  }
  return 'Проба';
}

export const WorkoutSetRow: React.FC<WorkoutSetRowProps> = React.memo(({
  set,
  previousSet,
  weightStep,
  trackingMode,
  isBodyweight = false,
  isCounterweight = false,
  unilateral = false,
  targetEffort,
  warmupIndex = 0,
  warmupCount = 1,
  onCycleType,
  onCopyPrevious,
  onWeightDelta,
  onRepsDelta,
  onDurationDelta,
  onToggleComplete,
  onStartFocus,
  isFocusTarget
}) => {
  const [editing, setEditing] = useState(false);
  const isWarmup = set.type === 'warmup' || set.isWarmup;
  const isTimed = trackingMode === 'duration';
  const hasWeight = !isTimed && weightStep > 0;
  const duration = set.durationSeconds || 0;
  const durationLabel = `${Math.floor(duration / 60).toString().padStart(2, '0')}:${(duration % 60).toString().padStart(2, '0')}`;
  const formatWeightChip = (w: number) => {
    if (isCounterweight) return `${w} кг помощь`;
    if (isBodyweight) return w > 0 ? `+${w} кг` : 'свой вес';
    return `${w} кг`;
  };
  const previousLabel = !previousSet
    ? '—'
    : isTimed
      ? `${Math.floor((previousSet.durationSeconds || 0) / 60).toString().padStart(2, '0')}:${((previousSet.durationSeconds || 0) % 60).toString().padStart(2, '0')}`
      : isBodyweight && previousSet.weight === 0
        ? `свой вес × ${previousSet.reps}`
        : `${previousSet.weight} × ${previousSet.reps}`;

  const handleComplete = () => {
    if (!set.completed && onStartFocus) {
      onStartFocus();
      return;
    }
    onToggleComplete();
  };

  return (
    <div
      className={cn(
        'border-b border-[var(--border-subtle)] py-1.5 rounded-[3px] transition-colors',
        set.completed && 'bg-[var(--bg-surface-inset)] border-l-2 border-l-[var(--success-border)] px-2',
        !set.completed && isFocusTarget && 'bg-[var(--bg-surface)] border border-accent border-l-4 px-2'
      )}
    >
      <div className="grid grid-cols-[68px_minmax(0,1fr)_48px] gap-2 items-center">
        <button
          type="button"
          onClick={onCycleType}
          aria-label={`Тип подхода: ${isWarmup ? getWarmupRowLabel(warmupIndex, warmupCount) : setTypeLabel(set)}. Изменить`}
          className={cn(
            'w-[68px] min-h-[48px] px-1 rounded font-mono font-bold text-[11px] border flex flex-col items-center justify-center leading-tight',
            isWarmup ? 'text-[var(--warning-text)] bg-[var(--warning-bg)] border-[var(--warning-border)]' : 'text-forge-secondary bg-[var(--bg-surface-inset)] border-[var(--border-strong)]'
          )}
        >
          {isWarmup ? (
            warmupCount > 1 ? (
              <>
                <span>Разминка </span>
                <span>{warmupIndex + 1}/{warmupCount}</span>
              </>
            ) : (
              'Проба'
            )
          ) : (
            setTypeLabel(set)
          )}
        </button>
        <button
          type="button"
          onClick={() => setEditing(v => !v)}
          aria-expanded={editing}
          aria-label="Изменить вес и повторения"
          className="min-w-0 min-h-[56px] text-left py-1.5"
        >
          <span className="flex items-baseline flex-wrap gap-x-2 gap-y-0.5 font-mono tabular-nums">
            {isTimed ? (
              <span className={cn('text-xl font-black', set.completed ? 'text-forge-secondary' : 'text-accent')}>
                {durationLabel}
              </span>
            ) : (
              <>
                {hasWeight && (
                  <span className={cn('text-xl font-black', set.completed ? 'text-forge-secondary' : 'text-forge-text')}>
                    {formatWeightChip(set.weight)}
                  </span>
                )}
                {hasWeight && <span className="text-muted text-sm">×</span>}
                <span className={cn('text-xl font-black', set.completed ? 'text-forge-secondary' : 'text-accent')}>
                  {set.reps} <span className="text-xs font-semibold text-muted">повт.</span>
                </span>
              </>
            )}
            {set.autoAdjusted && !set.completed && (
              <span className="text-[11px] px-1.5 py-0.5 rounded-sm bg-[var(--accent-surface)] border border-[var(--accent-border)] text-accent font-mono font-bold tracking-tight self-center">
                авто
              </span>
            )}
            <Pencil className="w-3.5 h-3.5 text-muted shrink-0 self-center" strokeWidth={1.75} aria-hidden="true" />
          </span>
          {!isWarmup && targetEffort && (
            <span className="block text-xs text-forge-secondary font-mono">
              Цель RPE {targetEffort.rpe}{!isTimed && ` · RIR ${targetEffort.rir}`}
            </span>
          )}
          {previousSet && (
            <span className="block text-xs text-muted mt-0.5 font-mono tabular-nums">
              Прошлый: {previousLabel}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={handleComplete}
          className={cn(
            'w-12 h-12 rounded border flex items-center justify-center',
            set.completed
              ? 'bg-[var(--success-bg)] border-[var(--success-border)] text-[var(--success-text)]'
              : isFocusTarget
                ? 'btn-accent'
                : 'btn-secondary text-accent'
          )}
          aria-label={set.completed ? 'Снять отметку с подхода' : isWarmup ? 'Начать пробный подход' : `Начать подход ${set.setNumber}`}
        >
          {set.completed ? <Check className="w-5 h-5" strokeWidth={2.2} aria-hidden="true" /> : <Play className="w-5 h-5 fill-current" strokeWidth={1.75} aria-hidden="true" />}
        </button>
      </div>
      {editing && <div className="space-y-2 pb-2.5 pt-1.5">
        {hasWeight && (
          <InlineStepper
            label={
              isCounterweight
                ? 'Противовес · кг'
                : isBodyweight
                  ? 'Доп. вес · кг'
                  : unilateral
                    ? 'Вес 1 стороны · кг'
                    : 'Вес · кг'
            }
            value={set.weight}
            onMinus={() => onWeightDelta(-weightStep)}
            onPlus={() => onWeightDelta(weightStep)}
          />
        )}
        {isTimed ? <InlineStepper label="Время" value={durationLabel} onMinus={() => onDurationDelta(-15)} onPlus={() => onDurationDelta(15)} /> : <InlineStepper label="Повторы" value={set.reps} onMinus={() => onRepsDelta(-1)} onPlus={() => onRepsDelta(1)} />}
        {previousSet && <button type="button" onClick={onCopyPrevious} className="min-h-[44px] w-full text-xs btn-ghost">Повторить прошлый результат</button>}
      </div>}
    </div>
  );
});

function InlineStepper({
  label,
  value,
  onMinus,
  onPlus
}: {
  label: string;
  value: number | string;
  onMinus: () => void;
  onPlus: () => void;
}) {
  return (
    <div className="min-w-0 min-h-[52px] rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-inset)] px-1 flex items-center justify-between gap-1">
      <button type="button" onClick={onMinus} className="w-12 h-12 min-w-[48px] min-h-[48px] flex items-center justify-center rounded border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)]" aria-label={`Уменьшить: ${label}`}>
        <Minus className="w-4 h-4" strokeWidth={1.75} />
      </button>
      <span className="min-w-0 flex-1 text-center">
        <span className="block text-xs font-semibold uppercase tracking-wider text-muted truncate">{label}</span>
        <span className="block font-mono font-bold text-base tabular-nums text-forge-text truncate">{value}</span>
      </span>
      <button type="button" onClick={onPlus} className="w-12 h-12 min-w-[48px] min-h-[48px] flex items-center justify-center rounded border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)]" aria-label={`Увеличить: ${label}`}>
        <Plus className="w-4 h-4" strokeWidth={1.75} />
      </button>
    </div>
  );
}
