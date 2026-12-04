import type { CompletedWorkout, DayType, GymProfile, MuscleCategory } from '../types';
import { EXERCISE_CATALOG } from '../data/exerciseCatalog';
import { isEquipmentAllowed } from './equipmentMap';
import { estimate1RM } from './estimate1RM';
import { isValidCompletedSet } from './sessionValidation';

export const DISCOMFORT_AREAS = ['Плечо', 'Поясница', 'Колено', 'Локоть', 'Кисть'] as const;

export function getTargetEffort(dayType?: DayType, deload = false) {
  const rpe = deload ? 6 : dayType === 'light' ? 7 : 8;
  return { rpe, rir: 10 - rpe };
}

export function collectPersonalRecords(history: CompletedWorkout[]) {
  const results = new Map<string, {
    exerciseId: string; exerciseName: string; category: MuscleCategory; maxWeight: number; max1RM: number; date: string;
  }>();
  for (const workout of history) {
    for (const exercise of workout.exercises) {
      if (exercise.category === 'Cardio') continue;
      const { category, name: exerciseName } = exercise;
      const exerciseId = exercise.exerciseId || `legacy:${exerciseName}`;
      for (const set of exercise.sets) {
        if (!isValidCompletedSet(set, 'reps')) continue;
        const max1RM = estimate1RM(set.weight, set.reps);
        const previous = results.get(exerciseId);
        if (max1RM <= (previous?.max1RM ?? 0)) continue;
        results.set(exerciseId, {
          exerciseId, exerciseName, category, maxWeight: set.weight, max1RM,
          date: new Date(workout.endTime).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })
        });
      }
    }
  }
  return Array.from(results.values()).sort((a, b) => b.max1RM - a.max1RM);
}

export function summarizeDiscomfort(history: CompletedWorkout[], gym: GymProfile, now = Date.now()) {
  const rows = new Map<string, { exerciseId: string; name: string; category: MuscleCategory; count: number; areas: Record<string, number> }>();
  for (const workout of history) {
    if (workout.endTime < now - 30 * 86400000 || workout.endTime > now) continue;
    for (const exercise of workout.exercises) {
      if (!exercise.discomfort) continue;
      const exerciseId = exercise.exerciseId || `legacy:${exercise.name}`;
      const entry = rows.get(exerciseId) ?? { exerciseId, name: exercise.name, category: exercise.category, count: 0, areas: {} };
      const zone = DISCOMFORT_AREAS.find(area => area.toLocaleLowerCase('ru') === exercise.discomfortNote?.trim().toLocaleLowerCase('ru')) ?? 'Зона не указана';
      entry.count++;
      entry.areas[zone] = (entry.areas[zone] ?? 0) + 1;
      rows.set(entry.exerciseId, entry);
    }
  }
  return [...rows.values()].map(entry => {
    const catalog = EXERCISE_CATALOG[entry.exerciseId];
    const usable = (candidate: typeof catalog) => candidate && candidate.id !== entry.exerciseId && isEquipmentAllowed(candidate.equipment, gym);
    const alternative = entry.count >= 3
      ? catalog?.alternatives.map(id => EXERCISE_CATALOG[id]).find(usable)
        ?? Object.values(EXERCISE_CATALOG).find(candidate => candidate.category === entry.category && usable(candidate))
      : undefined;
    return { ...entry, replacement: alternative?.name };
  }).sort((a, b) => b.count - a.count);
}
