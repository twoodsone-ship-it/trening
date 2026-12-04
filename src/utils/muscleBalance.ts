import type { CompletedWorkout, MuscleCategory } from '../types';
import { muscleCategoryLabel } from './uiLabels';
import { isCompoundExercise } from './heavyLight';
import { EXERCISE_CATALOG } from '../data/exerciseCatalog';
import { isValidCompletedSet } from './sessionValidation';

export interface MuscleBalanceWarning {
  category: MuscleCategory | string;
  categoryLabel: string;
  count: number;
  startIndex: number;
  endIndex: number;
  exerciseNames: string[];
  message: string;
}

export interface ExerciseItemForBalance {
  name: string;
  category: string;
  supersetGroupId?: string;
}

/**
 * Muscle categories that naturally concentrate in dedicated workouts (Legs days, Core finishers)
 * and should not trigger consecutive exercise warnings.
 */
export const EXCLUDED_BALANCE_CATEGORIES = new Set<string>(['Legs', 'Core']);

/**
 * Detects 3 or more consecutive exercises targeting the same muscle category outside of supersets.
 * Excludes categories like 'Legs' and 'Core' where clustering is natural.
 */
export function checkMuscleBalance(
  exercises: ExerciseItemForBalance[]
): MuscleBalanceWarning[] {
  if (!exercises || exercises.length < 3) return [];

  const warnings: MuscleBalanceWarning[] = [];
  let i = 0;

  while (i < exercises.length) {
    const current = exercises[i];
    const category = current.category;
    const run: ExerciseItemForBalance[] = [current];
    let j = i + 1;

    while (j < exercises.length) {
      const next = exercises[j];
      if (next.category !== category) break;
      run.push(next);
      j++;
    }

    const isExcludedCategory = EXCLUDED_BALANCE_CATEGORIES.has(category);
    const isSharedSuperset =
      run.length > 1 &&
      run.every(e => Boolean(e.supersetGroupId) && e.supersetGroupId === run[0].supersetGroupId);

    if (run.length >= 3 && !isExcludedCategory && !isSharedSuperset) {
      const label = muscleCategoryLabel(category as MuscleCategory);
      const names = run.map(e => e.name);
      warnings.push({
        category,
        categoryLabel: label,
        count: run.length,
        startIndex: i,
        endIndex: j - 1,
        exerciseNames: names,
        message: `Подряд ${run.length} упражнения на группу «${label}»: ${names.join(', ')}`
      });
    }

    i = j;
  }

  return warnings;
}

export interface MuscleVolumeSummary {
  category: MuscleCategory;
  label: string;
  sets: number;
  minTarget: number;
  maxTarget: number;
  status: 'low' | 'optimal' | 'high';
}

export const WEEKLY_SET_TARGETS: Record<Exclude<MuscleCategory, 'Cardio'>, { min: number; max: number }> = {
  Chest: { min: 10, max: 18 },
  Back: { min: 10, max: 20 },
  Legs: { min: 10, max: 18 },
  Shoulders: { min: 8, max: 16 },
  Arms: { min: 6, max: 14 },
  Core: { min: 4, max: 12 }
};

const TRACKED_MUSCLES: Exclude<MuscleCategory, 'Cardio'>[] = [
  'Chest',
  'Back',
  'Legs',
  'Shoulders',
  'Arms',
  'Core'
];

/**
 * Counts a full working set for the primary group and a half set for its secondary groups.
 */
export function computeWeeklyMuscleVolume(
  history: CompletedWorkout[],
  nowMs: number = Date.now()
): MuscleVolumeSummary[] {
  const start = new Date(nowMs);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  const weekStartMs = start.getTime();

  const counts = new Map<MuscleCategory, number>();
  history.forEach(workout => {
    if (workout.endTime < weekStartMs || workout.endTime > nowMs + 86400000) return;
    workout.exercises.forEach(ex => {
      if (ex.category === 'Cardio') return;
      const workingCount = ex.sets.filter(s => isValidCompletedSet(s, ex.trackingMode)).length;
      if (workingCount > 0) {
        counts.set(ex.category, (counts.get(ex.category) || 0) + workingCount);
        const catalog = EXERCISE_CATALOG[ex.exerciseId];
        if (!catalog || !isCompoundExercise(catalog)) return;
        const secondary: MuscleCategory[] = catalog.category === 'Chest' ? ['Shoulders', 'Arms']
          : catalog.category === 'Shoulders' ? ['Arms']
          : catalog.category === 'Back' && !catalog.id.startsWith('deadlift') ? ['Arms']
          : catalog.id.includes('deadlift') || catalog.id.includes('rdl') ? ['Back'] : [];
        for (const group of secondary) {
          if (group !== ex.category) counts.set(group, (counts.get(group) ?? 0) + workingCount * 0.5);
        }
      }
    });
  });

  return TRACKED_MUSCLES.map(category => {
    const sets = counts.get(category) || 0;
    const { min, max } = WEEKLY_SET_TARGETS[category];
    const status: MuscleVolumeSummary['status'] = sets < min ? 'low' : sets > max ? 'high' : 'optimal';
    return {
      category,
      label: muscleCategoryLabel(category),
      sets,
      minTarget: min,
      maxTarget: max,
      status
    };
  });
}
