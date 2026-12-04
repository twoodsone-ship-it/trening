import { roundWeight } from './roundWeight';
import { isWarmupSet } from './workoutHelpers';
import type { WorkoutSet } from '../types';

export type FocusSetEdits = Partial<Pick<WorkoutSet, 'weight' | 'reps' | 'durationSeconds'>>;

export function applyFocusSetEdits(set: WorkoutSet, edits: FocusSetEdits): WorkoutSet {
  return {
    ...set,
    ...edits,
    ...(edits.weight !== undefined && { manualWeight: true, autoAdjusted: false }),
    ...(edits.durationSeconds !== undefined && { reps: 0 })
  };
}

export function parseFocusSetInput(text: string, integer: boolean): number | undefined {
  const trimmed = text.trim();
  if (!/^\d+(?:[.,]\d+)?$/.test(trimmed)) return undefined;
  const parsed = Number(trimmed.replace(',', '.'));
  if (!Number.isFinite(parsed)) return undefined;
  const normalized = integer ? Math.round(parsed) : roundWeight(parsed);
  return Number.isFinite(normalized) ? normalized : undefined;
}

export function shouldPromptForSetRpe(set: Pick<WorkoutSet, 'type' | 'isWarmup'>, skip: boolean | undefined, selectedRpe?: number): boolean {
  return !isWarmupSet(set) && !skip && selectedRpe === undefined;
}

export function shouldShowFocusIntroduction(enabled: boolean | undefined, exerciseIndex: number, introduced: boolean): boolean {
  return enabled !== false && exerciseIndex > 0 && !introduced;
}
