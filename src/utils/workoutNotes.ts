import type { ActiveProgram, CompletedWorkout, Exercise, ProgressionDecision, WorkoutTemplate } from '../types';
import { EXERCISE_CATALOG } from '../data/exerciseCatalog';

export const INTRO_BREAK_DAYS = 14;

/**
 * Computes days elapsed since the last regular (non-calibration) completed workout.
 * Returns null if history is empty or under threshold.
 */
export function getRecentBreakDays(
  history: Pick<CompletedWorkout, 'endTime' | 'workoutMode'>[],
  now = Date.now(),
  thresholdDays = INTRO_BREAK_DAYS
): number | null {
  const regular = history.filter(w => w.workoutMode !== 'calibration');
  if (regular.length === 0) return null;
  const latestEnd = regular.reduce((max, w) => Math.max(max, w.endTime), 0);
  if (!latestEnd) return null;
  const days = Math.floor((now - latestEnd) / 86400000);
  return days >= thresholdDays ? days : null;
}

/**
 * Generates an automatic contextual coach note for an exercise when no custom AI/coach note exists.
 */
export function resolveAutoCoachNote(
  exercise: Pick<Exercise, 'id' | 'coachNote' | 'isCounterweight' | 'unilateral' | 'equipment' | 'weightStep'>,
  options: { decision?: ProgressionDecision; breakDays?: number | null } = {}
): string | undefined {
  if (exercise.coachNote?.trim()) {
    return exercise.coachNote.trim();
  }
  if (options.breakDays && options.breakDays >= INTRO_BREAK_DAYS) {
    return `Перерыв ${options.breakDays} дн.: сделай втяжную сессию в спокойном темпе, оставь 2–3 повт. в запасе.`;
  }
  if (exercise.isCounterweight || exercise.id === 'chest-dips-machine' || exercise.id === 'pull-ups-assisted') {
    return 'Противовес: чем ниже цифра на стеке, тем меньше помощи и выше реальная нагрузка.';
  }
  if (exercise.equipment === 'bodyweight' && exercise.weightStep > 0) {
    return '0 кг — свой вес; числа > 0 — дополнительное отягощение (блин/ремень/жилет).';
  }
  if (exercise.unilateral) {
    return exercise.equipment === 'dumbbell'
      ? 'Указывайте вес ОДНОЙ гантели в руку (повторения — на каждую сторону).'
      : 'Движение на одну сторону: контролируй симметрию слева и справа.';
  }
  if (options.decision === 'PLATEAU_WARNING') {
    return 'Плато 3 тренировки подряд: сбавь скорость опускания до 3 с или рассмотри разгрузку.';
  }
  return undefined;
}

export interface FrequentSwapSuggestion {
  fromId: string;
  fromName: string;
  toId: string;
  toName: string;
  count: number;
}

/**
 * Updates consecutive swap counts in ActiveProgram when a workout includes swapped exercises.
 */
export function trackProgramSwaps(
  program: ActiveProgram | null | undefined,
  completedExercises: CompletedWorkout['exercises']
): ActiveProgram | null | undefined {
  if (!program) return program;
  const prevCounts = { ...(program.swapCounts || {}) };
  let changed = false;

  for (const ex of completedExercises) {
    if (ex.swappedFromId && ex.swappedFromId !== ex.exerciseId) {
      const existing = prevCounts[ex.swappedFromId];
      if (existing && existing.targetId === ex.exerciseId) {
        prevCounts[ex.swappedFromId] = { targetId: ex.exerciseId, count: existing.count + 1 };
      } else {
        prevCounts[ex.swappedFromId] = { targetId: ex.exerciseId, count: 1 };
      }
      changed = true;
    } else if (prevCounts[ex.exerciseId]) {
      // User performed the original exercise as planned -> reset streak
      delete prevCounts[ex.exerciseId];
      changed = true;
    }
  }

  if (!changed) return program;
  return {
    ...program,
    swapCounts: prevCounts
  };
}

/**
 * Returns a suggestion to permanently replace an exercise in the template if swapped to the same alternative 2+ times.
 */
export function getFrequentSwapSuggestion(
  program: ActiveProgram | null | undefined,
  templates: WorkoutTemplate[],
  minCount = 2
): FrequentSwapSuggestion | null {
  if (!program?.swapCounts) return null;
  for (const [fromId, entry] of Object.entries(program.swapCounts)) {
    if (!entry || entry.count < minCount) continue;
    const origEx = templates.flatMap(t => t.exercises).find(e => e.id === fromId);
    const targetCatalog = EXERCISE_CATALOG[entry.targetId];
    if (origEx && targetCatalog) {
      return {
        fromId,
        fromName: origEx.name,
        toId: targetCatalog.id,
        toName: targetCatalog.name,
        count: entry.count
      };
    }
  }
  return null;
}

/**
 * Permanently replaces fromId with toId across templates and clears the swap counter.
 */
export function applyPermanentSwapToProgram(
  templates: WorkoutTemplate[],
  program: ActiveProgram,
  fromId: string,
  toId: string
): { templates: WorkoutTemplate[]; program: ActiveProgram } {
  const cat = EXERCISE_CATALOG[toId];
  const nextTemplates = cat
    ? templates.map(t => ({
        ...t,
        exercises: t.exercises.map(ex =>
          ex.id === fromId
            ? {
                ...ex,
                id: cat.id,
                name: cat.name,
                category: cat.category,
                equipment: cat.equipment,
                animationType: cat.animationType,
                gifUrl: cat.gifUrl,
                technique: cat.technique,
                alternatives: cat.alternatives,
                weightStep: cat.weightStep,
                currentWeight: cat.defaultWeight,
                restSeconds: cat.restSeconds,
                trackingMode: cat.trackingMode || 'reps',
                defaultDurationSeconds: cat.defaultDurationSeconds,
                cardioIntensity: cat.cardioIntensity,
                isCounterweight: cat.isCounterweight,
                unilateral: cat.unilateral,
                history: []
              }
            : ex
        )
      }))
    : templates;

  const nextSwapCounts = { ...(program.swapCounts || {}) };
  delete nextSwapCounts[fromId];

  return {
    templates: nextTemplates,
    program: {
      ...program,
      swapCounts: nextSwapCounts
    }
  };
}
