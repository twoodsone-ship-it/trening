import type { Exercise } from '../types';
import { INTRO_BREAK_DAYS } from './workoutNotes';

export function getDurationTarget(
  exercise: Pick<Exercise, 'category' | 'defaultDurationSeconds' | 'history' | 'trackingMode'>,
  deload = false,
  now = Date.now()
): number | undefined {
  if (exercise.trackingMode !== 'duration') return undefined;
  const baseline = exercise.defaultDurationSeconds || 45;
  const latest = exercise.history.filter(session => Array.isArray(session.sets) &&
    session.sets.some(set => set.completed !== false && !set.isWarmup && set.type !== 'warmup' && (set.durationSeconds ?? 0) > 0) &&
    Date.parse(session.date) <= now).reduce<(typeof exercise.history)[number] | undefined>(
    (best, session) => !best || Date.parse(session.date) >= Date.parse(best.date) ? session : best,
    undefined
  );
  if (!latest) return baseline;
  const goal = (latest.targetDurationSeconds ?? 0) > 0 ? latest.targetDurationSeconds! : baseline;
  if (deload || latest.phase === 'deload' || latest.progressionNote === 'Разгрузочная неделя' ||
    now - Date.parse(latest.date) >= INTRO_BREAK_DAYS * 86400000) return goal;

  const sets = latest.sets.filter(set => !set.isWarmup && set.type !== 'warmup' && set.type !== 'dropset');
  const planned = Math.max(1, latest.targetSets);
  if (sets.length < planned || !sets.slice(0, planned).every(set =>
    set.completed !== false && (set.durationSeconds ?? 0) >= goal && typeof set.rpe === 'number' && set.rpe <= 8
  )) return goal;

  return goal + (exercise.category === 'Cardio' ? 60 : goal <= 60 ? 5 : 10);
}
