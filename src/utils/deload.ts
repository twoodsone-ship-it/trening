import type { WorkoutTemplate } from '../types';
import { roundWeight } from './roundWeight';

export function getCounterweightDeload(weight: number, step: number, percent = 0.1): number {
  const increased = weight * (1 + percent);
  return roundWeight(step > 0 ? Math.max(Math.floor(weight / step) + 1, Math.round(increased / step)) * step : increased);
}

/** Reduce all working weights in a template by percent (default 10%). */
export function applyDeloadToTemplate(
  template: WorkoutTemplate,
  percent = 0.1
): WorkoutTemplate {
  return {
    ...template,
    exercises: template.exercises.map(ex => ({
      ...ex,
      currentWeight: ex.isCounterweight
        ? getCounterweightDeload(ex.currentWeight, ex.weightStep, percent)
        : Math.max(ex.weightStep, Math.round((ex.currentWeight * (1 - percent)) * 2) / 2),
      manualWeightUpdatedAt: Date.now(),
      heavyWeight: undefined,
      lightWeight: undefined
    }))
  };
}
