import type {
  ActiveExerciseSession,
  ActiveProgram,
  CompletedWorkout,
  DayModeConfig,
  DayType,
  EquipmentType,
  Exercise,
  ExerciseSession,
  HeavyLightConfig,
  ProgressionRecommendation,
  ReadinessLevel
} from '../types';
import {
  evaluateDoubleProgression,
  hasNewerManualWeight,
  LONG_BREAK_DAYS
} from '../services/progressionEngine';
import { pluralize } from './pluralize';
import { roundWeight } from './roundWeight';
import { isValidCompletedSet, isValidExerciseSession, type SetLike } from './sessionValidation';
import { estimate1RM } from './estimate1RM';

export const HEAVY_LIGHT_BOUNDS = {
  heavy: {
    minReps: 3,
    maxReps: 6,
    minPercent1RM: 80,
    maxPercent1RM: 90,
    minRestSeconds: 150,
    maxRestSeconds: 180,
    minSets: 3,
    maxSets: 5
  },
  light: {
    minReps: 10,
    maxReps: 15,
    minPercent1RM: 60,
    maxPercent1RM: 70,
    minRestSeconds: 60,
    maxRestSeconds: 90,
    minSets: 2,
    maxSets: 4
  }
} as const;

export const DEFAULT_HEAVY_LIGHT_CONFIG: HeavyLightConfig = {
  heavy: {
    minReps: 3,
    maxReps: 6,
    percent1RM: 85,
    restSeconds: 165,
    targetSets: 4
  },
  light: {
    minReps: 10,
    maxReps: 15,
    percent1RM: 65,
    restSeconds: 75,
    targetSets: 3
  }
};

export const DAY_TYPE_LABELS: Record<DayType, string> = {
  heavy: 'Тяжёлая',
  light: 'Лёгкая'
};

export const ISOLATION_HYPERTROPHY_CONFIG: DayModeConfig = {
  minReps: 8,
  maxReps: 12,
  percent1RM: 72,
  restSeconds: 90,
  targetSets: 3
};

export const COMPOUND_EXERCISE_IDS = new Set<string>([
  // Chest
  'bench-press',
  'db-bench-press',
  'incline-db-press',
  'incline-barbell-press',
  'hammer-chest-press',
  'smith-bench-press',
  'dips-chest',
  'decline-bench-press',
  'push-ups',
  // Back
  'lat-pulldown',
  'pull-ups',
  'close-grip-pulldown',
  'hammer-lat-pulldown',
  'barbell-row',
  'db-row',
  'seated-cable-row',
  't-bar-row',
  'chest-supported-db-row',
  'neutral-grip-pulldown',
  'single-arm-cable-row',
  'pull-ups-assisted',
  'hammer-seated-row',
  'deadlift-conventional',
  // Legs
  'barbell-squat',
  'front-squat',
  'leg-press',
  'hack-squat',
  'smith-squat',
  'goblet-squat',
  'romanian-deadlift',
  'db-rdl',
  'bulgarian-split-squat',
  'walking-lunges',
  'step-ups',
  'hip-thrust',
  // Shoulders
  'overhead-press',
  'barbell-overhead-press',
  'seated-db-press',
  'hammer-shoulder-press',
  'smith-shoulder-press',
  'arnold-press',
  // Arms (multi-joint)
  'close-grip-bench-press',
  'tricep-dips'
]);

export function isCompoundExercise(exercise: { id?: string; exerciseId?: string; category?: string }): boolean {
  const id = exercise.id || exercise.exerciseId;
  if (id && COMPOUND_EXERCISE_IDS.has(id)) return true;
  // Custom exercises without catalog ID: treat major multi-joint categories cautiously if not Core/Cardio/Arms
  if (!id || id.startsWith('custom-')) {
    return exercise.category === 'Chest' || exercise.category === 'Back' || exercise.category === 'Legs';
  }
  return false;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

export function normalizeDayModeConfig(
  raw: Partial<DayModeConfig> | undefined,
  fallback: DayModeConfig
): DayModeConfig {
  const minReps = clampInt(raw?.minReps, 1, 40, fallback.minReps);
  const maxReps = Math.max(minReps, clampInt(raw?.maxReps, 1, 60, fallback.maxReps));
  const percent1RM = clampInt(raw?.percent1RM, 30, 100, fallback.percent1RM);
  const restSeconds = clampInt(raw?.restSeconds, 15, 600, fallback.restSeconds);
  const targetSets = clampInt(raw?.targetSets, 1, 10, fallback.targetSets);

  return {
    minReps,
    maxReps,
    percent1RM,
    restSeconds,
    targetSets
  };
}

export function normalizeHeavyLightConfig(
  raw?: Partial<HeavyLightConfig> | null
): HeavyLightConfig {
  return {
    heavy: normalizeDayModeConfig(raw?.heavy, DEFAULT_HEAVY_LIGHT_CONFIG.heavy),
    light: normalizeDayModeConfig(raw?.light, DEFAULT_HEAVY_LIGHT_CONFIG.light)
  };
}

/**
 * Computes the best Epley e1RM across completed working sets (excluding warmups and dropsets).
 */
export function calculateSessionEpley1RM(
  sets: SetLike[],
  trackingMode?: 'reps' | 'duration' | 'distance'
): number {
  if (!Array.isArray(sets) || sets.length === 0) return 0;
  if (trackingMode === 'duration' || trackingMode === 'distance') return 0;

  let max1RM = 0;
  for (const s of sets) {
    if (!isValidCompletedSet(s, trackingMode)) continue;
    if (s.type === 'dropset') continue;
    const est = estimate1RM(s.weight ?? 0, s.reps ?? 0);
    if (est > max1RM) max1RM = est;
  }
  return Math.round(max1RM * 10) / 10;
}

/**
 * Exercises with fixed barbells (e.g. solid OHP barbells) or bodyweight
 * keep their weight unchanged in Heavy/Light mode; only target reps, sets, and rest change.
 */
export function isModeWeightExempt(exercise: {
  id?: string;
  exerciseId?: string;
  equipment?: EquipmentType;
  weightStep?: number;
  trackingMode?: string;
  category?: string;
  isCounterweight?: boolean;
}): boolean {
  const id = exercise.id || exercise.exerciseId;
  if (exercise.isCounterweight || id === 'chest-dips-machine' || id === 'pull-ups-assisted') return true;
  if (exercise.trackingMode === 'duration' || exercise.trackingMode === 'distance') return true;
  if (exercise.category === 'Cardio') return true;
  if (exercise.equipment === 'fixed-barbell' || exercise.equipment === 'bodyweight') return true;
  if (exercise.weightStep !== undefined && exercise.weightStep <= 0) return true;
  return false;
}

/**
 * Rounds a raw weight in kg to the exercise's discrete step, respecting 4.5 kg cable stacks.
 */
export function roundToExerciseStep(
  rawWeight: number,
  weightStep: number,
  equipment?: EquipmentType
): number {
  if (!Number.isFinite(rawWeight) || rawWeight <= 0) return 0;
  if (weightStep <= 0) return roundWeight(rawWeight);

  const snapped = Math.round(rawWeight / weightStep) * weightStep;
  if (equipment === 'cable' || weightStep === 4.5) {
    return Math.max(4.5, Math.round(snapped * 10) / 10);
  }
  return Math.max(weightStep, roundWeight(snapped));
}

export function calculateRecommendedModeWeight(
  e1RM: number,
  modeConfig: Pick<DayModeConfig, 'percent1RM'>,
  weightStep: number,
  equipment?: EquipmentType
): number {
  if (!Number.isFinite(e1RM) || e1RM <= 0) return 0;
  const rawWeight = e1RM * (modeConfig.percent1RM / 100);
  return roundToExerciseStep(rawWeight, weightStep, equipment);
}

/**
 * Uses the best working-set estimate in the past eight weeks, falling back to older records.
 */
export function resolveExercise1RM(
  exercise: Pick<Exercise, 'estimated1RM' | 'history' | 'trackingMode' | 'estimated1RMUpdatedAt'>,
  fallbackHistory?: ExerciseSession[],
  now = Date.now()
): number | undefined {
  if (exercise.trackingMode === 'duration' || exercise.trackingMode === 'distance') return undefined;

  const sessions = exercise.history?.length ? exercise.history : (fallbackHistory ?? []);
  let allTimeBest = 0;
  let recentBest = 0;
  const cutoff = now - 8 * 7 * 86400000;
  for (const session of sessions) {
    if (!isValidExerciseSession(session)) continue;
    if (session.phase === 'deload' || session.progressionNote === 'Разгрузочная неделя') continue;
    const fromSets = Array.isArray(session.sets) && session.sets.length > 0
      ? calculateSessionEpley1RM(session.sets, exercise.trackingMode)
      : 0;
    const candidate = fromSets > 0
      ? fromSets
      : (typeof session.estimated1RM === 'number' && Number.isFinite(session.estimated1RM) ? session.estimated1RM : 0);
    allTimeBest = Math.max(allTimeBest, candidate);
    const timestamp = Date.parse(session.date);
    if (timestamp >= cutoff && timestamp <= now) recentBest = Math.max(recentBest, candidate);
  }

  const stored = exercise.estimated1RM;
  const estimate = stored !== undefined && hasNewerManualWeight(exercise.estimated1RMUpdatedAt, sessions)
    ? stored
    : recentBest || allTimeBest || stored;
  return estimate !== undefined && Number.isFinite(estimate) && estimate > 0 ? Math.round(estimate * 10) / 10 : undefined;
}

/**
 * Determines the next day type ('heavy' | 'light') from the last completed workout in the active program.
 * Returns undefined when alternation is disabled.
 */
export function pickNextDayType(
  program: ActiveProgram | null | undefined,
  history: Pick<CompletedWorkout, 'templateId' | 'endTime' | 'dayType' | 'workoutMode'>[]
): DayType | undefined {
  if (!program?.alternateHeavyLight) return undefined;

  const startedAt = new Date(program.startedAt).getTime();
  const last = history
    .filter(h =>
      h.workoutMode !== 'calibration' &&
      program.templateIds.includes(h.templateId) &&
      (!Number.isFinite(startedAt) || h.endTime >= startedAt)
    )
    .sort((a, b) => b.endTime - a.endTime)[0];

  if (!last || !last.dayType) return 'heavy';
  return last.dayType === 'heavy' ? 'light' : 'heavy';
}

function extractWorkingWeight(session?: ExerciseSession): number | undefined {
  if (!session) return undefined;
  const sets = Array.isArray(session.sets)
    ? session.sets.filter(s => s.completed !== false && s.reps > 0 && s.type !== 'warmup' && !s.isWarmup && s.type !== 'dropset')
    : [];
  const top = sets.reduce((m, s) => Math.max(m, s.weight), 0);
  const actual = sets.filter(s => s.weight >= top - 0.01).at(-1)?.weight;
  if (actual != null) return actual;
  return session.weight > 0 ? session.weight : undefined;
}

export interface ModeExercisePlan {
  targetSets: number;
  minReps: number;
  maxReps: number;
  restSeconds: number;
  targetWeight: number;
  recommendation: ProgressionRecommendation;
  previousPerformance?: ActiveExerciseSession['previousPerformance'];
}

/**
 * Computes target sets, reps, rest, weight, progression advice, and mode-isolated ghost data
 * for an exercise in Heavy or Light mode.
 */
export function buildModeExercisePlan(
  ex: Exercise,
  dayType: DayType,
  readiness: ReadinessLevel,
  heavyLightConfig?: HeavyLightConfig | null,
  fallbackHistory?: ExerciseSession[],
  now: Date = new Date(),
  options: { heavyCompoundOnly?: boolean } = {}
): ModeExercisePlan {
  const heavyCompoundOnly = options.heavyCompoundOnly ?? true;
  const isIsolationOnHeavy = dayType === 'heavy' && heavyCompoundOnly && !isCompoundExercise(ex);
  const config = isIsolationOnHeavy
    ? ISOLATION_HYPERTROPHY_CONFIG
    : normalizeHeavyLightConfig(heavyLightConfig)[dayType];
  const modeLabel = isIsolationOnHeavy ? 'Тяжёлая (подсобка)' : DAY_TYPE_LABELS[dayType];
  const rawHistory = ex.history?.length ? ex.history : (fallbackHistory ?? []);
  const validHistory = rawHistory.filter(isValidExerciseSession);
  const modeHistory = validHistory.filter(s => s.dayType === dayType);
  const modeRegularHistory = modeHistory.filter(
    s => s.phase !== 'deload' && s.progressionNote !== 'Разгрузочная неделя'
  );
  const lastModeSession = (modeRegularHistory.length ? modeRegularHistory : modeHistory).at(-1);

  const previousPerformance = lastModeSession
    ? {
        date: lastModeSession.date,
        weight: lastModeSession.weight,
        sets: lastModeSession.sets
      }
    : undefined;

  // Timed & cardio exercises keep their original structure
  if (ex.trackingMode === 'duration' || ex.category === 'Cardio') {
    const baseWeight = roundWeight(ex.currentWeight);
    const recommendation: ProgressionRecommendation = ex.trackingMode === 'duration'
      ? {
          decision: 'FIRST_SESSION',
          nextWeight: 0,
          targetRepRange: 'по времени',
          badgeText: 'Работа по времени',
          badgeColor: 'blue',
          analysis: 'Выберите комфортную длительность и сохраняйте ровную технику.',
          suggestedAction: 'Увеличивайте длительность постепенно, если нагрузка ощущается комфортной.',
          consecutivePlateauCount: 0
        }
      : evaluateDoubleProgression(ex.targetSets, ex.minReps, ex.maxReps, ex.weightStep, baseWeight, validHistory, readiness, now);

    return {
      targetSets: ex.targetSets,
      minReps: ex.minReps,
      maxReps: ex.maxReps,
      restSeconds: ex.restSeconds || 60,
      targetWeight: baseWeight,
      recommendation,
      previousPerformance: (validHistory.at(-1))
        ? {
            date: validHistory.at(-1)!.date,
            weight: validHistory.at(-1)!.weight,
            sets: validHistory.at(-1)!.sets
          }
        : undefined
    };
  }

  const targetSets = config.targetSets;
  const minReps = config.minReps;
  const maxReps = config.maxReps;
  const restSeconds = config.restSeconds;

  const modeStoredWeight = dayType === 'heavy' ? ex.heavyWeight : ex.lightWeight;
  const modeUpdatedAt = dayType === 'heavy' ? ex.heavyWeightUpdatedAt : ex.lightWeightUpdatedAt;
  const modeOverride = modeStoredWeight != null && hasNewerManualWeight(modeUpdatedAt, modeHistory);
  const globalOverride = hasNewerManualWeight(ex.manualWeightUpdatedAt, validHistory);
  if (modeOverride || globalOverride) {
    const useMode = modeOverride && (!globalOverride || modeUpdatedAt! >= ex.manualWeightUpdatedAt!);
    const recommendation = evaluateDoubleProgression(
      targetSets, minReps, maxReps, ex.weightStep, useMode ? modeStoredWeight! : ex.currentWeight,
      useMode ? modeHistory : validHistory, readiness, now,
      { manualWeightUpdatedAt: useMode ? modeUpdatedAt : ex.manualWeightUpdatedAt }
    );
    return { targetSets, minReps, maxReps, restSeconds, targetWeight: recommendation.nextWeight, recommendation, previousPerformance };
  }

  // Fixed barbells, bodyweight and counterweights use their stored weights by mode.
  if (isModeWeightExempt(ex)) {
    const baseWeight = roundWeight(modeStoredWeight ?? ex.currentWeight);
    if (ex.isCounterweight || ex.id === 'chest-dips-machine' || ex.id === 'pull-ups-assisted') {
      const cwHistory = modeHistory;
      const cwRec = cwHistory.length > 0
        ? evaluateDoubleProgression(targetSets, minReps, maxReps, ex.weightStep, baseWeight, cwHistory, readiness, now, { isCounterweight: true })
        : {
            decision: 'INCREASE_REPS' as const,
            nextWeight: baseWeight,
            targetRepRange: `${minReps}-${maxReps}`,
            badgeText: DAY_TYPE_LABELS[dayType],
            badgeColor: (dayType === 'heavy' ? 'amber' : 'blue') as 'amber' | 'blue',
            analysis: 'Тренажёр с противовесом: вес помощи не пересчитывается процентом между режимами.',
            suggestedAction: `Выполните ${targetSets} ${pluralize(targetSets, ['подход', 'подхода', 'подходов'])} по ${minReps}–${maxReps} повторений с противовесом ${baseWeight} кг (отдых ${restSeconds} с).`,
            consecutivePlateauCount: 0
          };
      return {
        targetSets,
        minReps,
        maxReps,
        restSeconds,
        targetWeight: cwRec.nextWeight,
        previousPerformance,
        recommendation: cwRec
      };
    }

    const equipmentNote = ex.equipment === 'fixed-barbell'
      ? 'Фиксированная штанга: используем рабочий вес для текущего режима.'
      : 'Упражнение с весом тела: целевые повторения и отдых адаптированы под режим.';

    return {
      targetSets,
      minReps,
      maxReps,
      restSeconds,
      targetWeight: baseWeight,
      previousPerformance,
      recommendation: {
        decision: 'INCREASE_REPS',
        nextWeight: baseWeight,
        targetRepRange: `${minReps}-${maxReps}`,
        badgeText: DAY_TYPE_LABELS[dayType],
        badgeColor: dayType === 'heavy' ? 'amber' : 'blue',
        analysis: equipmentNote,
        suggestedAction: baseWeight > 0
          ? `Выполните ${targetSets} ${pluralize(targetSets, ['подход', 'подхода', 'подходов'])} по ${minReps}–${maxReps} повторений с весом ${baseWeight} кг (отдых ${restSeconds} с).`
          : `Выполните ${targetSets} ${pluralize(targetSets, ['подход', 'подхода', 'подходов'])} по ${minReps}–${maxReps} повторений (отдых ${restSeconds} с).`,
        consecutivePlateauCount: 0
      }
    };
  }

  const e1RM = resolveExercise1RM(ex, fallbackHistory, now.getTime());
  const hasHistory = validHistory.length > 0 || (e1RM != null && e1RM > 0);

  // Case 1: No history for this exercise -> use last used weight without inventing a percentage
  if (!hasHistory) {
    let baseWeight = roundWeight(ex.currentWeight);
    if ((ex.equipment === 'cable' || ex.weightStep === 4.5) && baseWeight > 0) {
      baseWeight = Math.max(4.5, Math.round(baseWeight / 4.5) * 4.5);
    }
    const recommendation = evaluateDoubleProgression(
      targetSets,
      minReps,
      maxReps,
      ex.weightStep,
      baseWeight,
      [],
      readiness,
      now
    );
    return {
      targetSets,
      minReps,
      maxReps,
      restSeconds,
      targetWeight: baseWeight,
      previousPerformance: undefined,
      recommendation: {
        ...recommendation,
        nextWeight: baseWeight,
        suggestedAction: `Выполните ${targetSets} ${pluralize(targetSets, ['подход', 'подхода', 'подходов'])} по ${minReps}–${maxReps} повторений с весом ${baseWeight} кг (отдых ${restSeconds} с).`
      }
    };
  }

  // Case 2: Overall history / e1RM exists, but no sessions in THIS mode yet -> e1RM * percent
  if (modeHistory.length === 0 && e1RM != null && e1RM > 0) {
    const percentWeight = calculateRecommendedModeWeight(e1RM, config, ex.weightStep, ex.equipment);
    const recommendation = evaluateDoubleProgression(
      targetSets,
      minReps,
      maxReps,
      ex.weightStep,
      percentWeight,
      [],
      readiness,
      now
    );

    return {
      targetSets,
      minReps,
      maxReps,
      restSeconds,
      targetWeight: percentWeight,
      previousPerformance: undefined,
      recommendation: {
        ...recommendation,
        nextWeight: percentWeight,
        badgeText: `${config.percent1RM}% от e1RM`,
        badgeColor: dayType === 'heavy' ? 'amber' : 'blue',
        analysis: `Расчётный максимум (e1RM): ${e1RM} кг. Режим «${modeLabel}» (${config.percent1RM}%): ${percentWeight} кг.`,
        suggestedAction: `Выполните ${targetSets} ${pluralize(targetSets, ['подход', 'подхода', 'подходов'])} по ${minReps}–${maxReps} повторений с весом ${percentWeight} кг (отдых ${restSeconds} с).`
      }
    };
  }

  // Case 3: Mode history exists -> double progression + RPE auto-regulation isolated to this mode
  const fallbackModeWeight = e1RM != null && e1RM > 0
    ? calculateRecommendedModeWeight(e1RM, config, ex.weightStep, ex.equipment)
    : ex.currentWeight;
  const rawBaseWeight = extractWorkingWeight(lastModeSession) ?? modeStoredWeight ?? fallbackModeWeight;
  const modeBaseWeight = roundToExerciseStep(rawBaseWeight, ex.weightStep, ex.equipment);

  const rawRec = evaluateDoubleProgression(
    targetSets,
    minReps,
    maxReps,
    ex.weightStep,
    modeBaseWeight,
    modeHistory,
    readiness,
    now
  );

  let nextWeight = roundToExerciseStep(rawRec.nextWeight, ex.weightStep, ex.equipment);
  let analysis = rawRec.analysis;

  // Keep this mode aligned upward if e1RM rose significantly in the other mode,
  // without overriding an intentional deload or long-break return.
  const lastModeDate = Date.parse(lastModeSession?.date ?? '');
  const ageDays = Number.isFinite(lastModeDate) ? Math.max(0, (now.getTime() - lastModeDate) / 86400000) : 0;
  if (
    e1RM != null &&
    e1RM > 0 &&
    rawRec.decision !== 'DELOAD_RECOMMENDED' &&
    ageDays < LONG_BREAK_DAYS
  ) {
    const floorPercent = Math.max(30, config.percent1RM - 5);
    const floorWeight = roundToExerciseStep(e1RM * (floorPercent / 100), ex.weightStep, ex.equipment);
    if (nextWeight < floorWeight) {
      nextWeight = calculateRecommendedModeWeight(e1RM, config, ex.weightStep, ex.equipment);
      analysis = `Расчётный максимум вырос до ${e1RM} кг — вес для режима «${modeLabel}» (${config.percent1RM}%) обновлён до ${nextWeight} кг.`;
    }
  }

  return {
    targetSets,
    minReps,
    maxReps,
    restSeconds,
    targetWeight: nextWeight,
    previousPerformance,
    recommendation: {
      ...rawRec,
      nextWeight,
      analysis
    }
  };
}
