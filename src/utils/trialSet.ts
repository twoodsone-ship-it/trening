import type { WorkoutSet } from '../types';
import { getTrialFixedBarbellWeight } from '../data/exerciseCatalog';

interface TrialExercise {
  equipment?: string;
  category?: string;
  trackingMode?: 'reps' | 'duration' | 'distance';
  targetWeight: number;
  weightStep: number;
  minReps: number;
  defaultDurationSeconds?: number;
}

export function shouldCreateTrialSet(exercise: {
  equipment?: string;
  category?: string;
  trackingMode?: string;
}): boolean {
  if (exercise.equipment === 'bodyweight') return false;
  if (exercise.category === 'Cardio' || exercise.category?.toLowerCase() === 'cardio') return false;
  if (exercise.trackingMode && exercise.trackingMode !== 'reps') return false;
  return true;
}

export function createTrialSet(exercise: TrialExercise, id: string): WorkoutSet {
  const step = exercise.weightStep > 0 ? exercise.weightStep : 0;
  let weight = 0;
  if (exercise.equipment === 'fixed-barbell') {
    weight = getTrialFixedBarbellWeight(exercise.targetWeight);
  } else {
    const trialWeight = exercise.targetWeight > 0 && step > 0
      ? Math.min(exercise.targetWeight * 0.5, exercise.equipment === 'barbell' ? 20 : Infinity)
      : 0;
    weight = step > 0 ? Math.max(0, Math.round(trialWeight / step) * step) : 0;
  }
  const isTimed = exercise.trackingMode === 'duration';

  return {
    id,
    setNumber: 0,
    weight,
    reps: isTimed ? 0 : Math.min(8, Math.max(5, exercise.minReps)),
    durationSeconds: isTimed ? Math.min(60, Math.max(15, Math.round((exercise.defaultDurationSeconds || 60) / 2))) : undefined,
    rpe: undefined,
    completed: false,
    type: 'warmup',
    isWarmup: true
  };
}

/**
 * Generates 2-3 progressive ramp-up warmup sets for heavy compound lifts >= 60 kg.
 * Falls back to a single trial set for lighter loads or non-heavy days.
 */
export function createProgressiveWarmupSets(
  exercise: TrialExercise,
  isHeavyCompound: boolean,
  idPrefix: string,
  barbellWeight = 20
): WorkoutSet[] {
  if (!shouldCreateTrialSet(exercise)) return [];
  if (!isHeavyCompound || exercise.targetWeight < 60 || exercise.equipment === 'fixed-barbell') {
    return [createTrialSet(exercise, idPrefix)];
  }

  const step = exercise.weightStep > 0 ? exercise.weightStep : 2.5;
  const snap = (raw: number): number => {
    const rounded = Math.round(raw / step) * step;
    const minW = exercise.equipment === 'barbell' ? barbellWeight : step;
    const snapped = Math.max(minW, rounded);
    return exercise.equipment === 'cable' || step === 4.5
      ? Math.max(4.5, Math.round(snapped * 10) / 10)
      : Math.round(snapped * 4) / 4;
  };

  const stages: { pct: number; reps: number }[] = exercise.targetWeight >= 85
    ? [
        { pct: 0.5, reps: 6 },
        { pct: 0.72, reps: 3 },
        { pct: 0.88, reps: 1 }
      ]
    : [
        { pct: 0.5, reps: 6 },
        { pct: 0.75, reps: 3 }
      ];

  const seenWeights = new Set<number>();
  const warmups: WorkoutSet[] = [];

  stages.forEach((stage, idx) => {
    const w = snap(exercise.targetWeight * stage.pct);
    if (w >= exercise.targetWeight - 0.01 || seenWeights.has(w)) return;
    seenWeights.add(w);
    warmups.push({
      id: `${idPrefix}-w${idx}`,
      setNumber: 0,
      weight: w,
      reps: stage.reps,
      rpe: undefined,
      completed: false,
      type: 'warmup',
      isWarmup: true
    });
  });

  if (warmups.length === 0) {
    return [createTrialSet(exercise, idPrefix)];
  }

  return warmups;
}
