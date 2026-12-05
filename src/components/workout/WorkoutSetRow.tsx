import React, { useState } from 'react';
import { Check } from 'lucide-react';
import type { SetHistoryEntry, WorkoutSet } from '../../types';
import { cn } from '../../utils/cn';
import { parseFocusSetInput } from '../../utils/focusSetInput';
import { isWarmupSet, setTypeLabel } from '../../utils/workoutHelpers';

interface WorkoutSetRowProps {
  set: WorkoutSet;
  previousSet?: SetHistoryEntry;
  hasWeight: boolean;
  isTimed: boolean;
  defaultDurationSeconds?: number;
  targetEffort?: { rpe: number; rir: number };
  warmupIndex?: number;
  warmupCount?: number;
  onCycleType: () => void;
  onCopyPrevious: () => void;
  onWeightDelta: (delta: number) => void;
  onRepsDelta: (delta: number) => void;
  onDurationDelta: (deltaSeconds: number) => void;
  onToggleComplete: () => void;
  isFocusTarget?: boolean;
}

export function getWarmupRowLabel(warmupIndex = 0, warmupCount = 1): string {
  if (warmupCount > 1) {
    return `Разминка ${warmupIndex + 1}/${warmupCount}`;
  }
  return 'Проба';
}

function SetValueInput({ value, label, integer, onDelta }: {
  value: number;
  label: string;
  integer: boolean;
  onDelta: (delta: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      className="workout-set-input"
      aria-label={label}
      inputMode={integer ? 'numeric' : 'decimal'}
      type="text"
      value={draft ?? String(value)}
      onFocus={event => event.currentTarget.select()}
      onChange={event => setDraft(event.currentTarget.value)}
      onBlur={() => {
        const parsed = draft === null ? undefined : parseFocusSetInput(draft, integer);
        if (parsed !== undefined && parsed !== value) onDelta(parsed - value);
        setDraft(null);
      }}
      onKeyDown={event => {
        if (event.key === 'Enter') event.currentTarget.blur();
      }}
    />
  );
}

export const WorkoutSetRow: React.FC<WorkoutSetRowProps> = React.memo(({
  set,
  previousSet,
  hasWeight,
  isTimed,
  defaultDurationSeconds = 60,
  targetEffort,
  warmupIndex = 0,
  warmupCount = 1,
  onCycleType,
  onCopyPrevious,
  onWeightDelta,
  onRepsDelta,
  onDurationDelta,
  onToggleComplete,
  isFocusTarget
}) => {
  const isWarmup = isWarmupSet(set);
  const typeLabel = isWarmup ? getWarmupRowLabel(warmupIndex, warmupCount) : setTypeLabel(set);
  const duration = set.durationSeconds ?? defaultDurationSeconds;
  const previousLabel = previousSet && (isTimed
    ? `${previousSet.durationSeconds ?? 0} с`
    : hasWeight ? `${previousSet.weight} × ${previousSet.reps}` : String(previousSet.reps));

  return (
    <div className={cn('workout-set-entry', set.completed && 'workout-set-done', isFocusTarget && !set.completed && 'workout-set-next')}>
      <div className="workout-set-grid">
        <button type="button" onClick={onCycleType}
          className={cn('workout-set-number', isWarmup && 'workout-set-warmup')}
          aria-label={`Тип подхода: ${typeLabel}. Изменить`}>
          {isWarmup ? 'Р' : setTypeLabel(set)}
        </button>
        {previousLabel !== undefined ? (
          <button type="button" onClick={onCopyPrevious} className="workout-set-previous"
            aria-label={`Повторить прошлый результат, подход ${set.setNumber}: ${previousLabel}`}>
            {previousLabel}
          </button>
        ) : <span className="workout-set-previous">—</span>}
        {hasWeight ? (
          <SetValueInput value={set.weight} label={`Вес, подход ${set.setNumber}`} integer={false} onDelta={onWeightDelta} />
        ) : <span className="workout-set-previous">—</span>}
        {isTimed ? (
          <SetValueInput value={duration} label={`Секунды, подход ${set.setNumber}`} integer onDelta={onDurationDelta} />
        ) : (
          <SetValueInput value={set.reps} label={`Повторения, подход ${set.setNumber}`} integer onDelta={onRepsDelta} />
        )}
        <button type="button" onClick={onToggleComplete} className="workout-set-check" aria-pressed={set.completed}
          aria-label={isWarmup
            ? (set.completed ? 'Снять отметку с пробного подхода' : 'Отметить пробный подход')
            : (set.completed ? `Снять отметку с подхода ${set.setNumber}` : `Отметить подход ${set.setNumber}`)}>
          <Check className="w-5 h-5" strokeWidth={2.2} aria-hidden="true" />
        </button>
      </div>
      {!isWarmup && (targetEffort || set.autoAdjusted) && (
        <p className="workout-set-effort">
          {targetEffort && `Цель RPE ${targetEffort.rpe}${isTimed ? '' : ` · RIR ${targetEffort.rir}`}`}
          {set.autoAdjusted && !set.completed && <span className="text-accent"> · Скорректирован</span>}
        </p>
      )}
    </div>
  );
});
