import type {
  ActiveExerciseSession,
  Exercise,
  GymProfile,
  WorkoutSet,
  WorkoutTemplate
} from '../types';
import { EXERCISE_CATALOG, getClosestFixedBarbellWeight } from '../data/exerciseCatalog';
import { isModeWeightExempt, roundToExerciseStep } from './heavyLight';
import { estimate1RM } from './estimate1RM';
import { isValidExerciseSession } from './sessionValidation';
import { createTrialSet, shouldCreateTrialSet } from './trialSet';

export type AnchorPattern = 'horizontal_push' | 'squat' | 'pull' | 'hinge';

export interface CalibrationAnchorDef {
  pattern: AnchorPattern;
  label: string;
  exerciseId: string;
  canonicalRatio: number;
}

export interface CalibrationInput {
  pattern: AnchorPattern;
  exerciseId?: string;
  weight: number;
  reps: number;
  rpe?: number;
}

export interface CalibrationApplyResult {
  templates: WorkoutTemplate[];
  calibratedExercisesCount: number;
  anchor1RMs: Partial<Record<AnchorPattern, number>>;
}

const ANCHOR_BY_PROFILE: Record<GymProfile, CalibrationAnchorDef[]> = {
  full: [
    { pattern: 'horizontal_push', label: 'Жим (горизонтальный)', exerciseId: 'bench-press', canonicalRatio: 1.0 },
    { pattern: 'squat', label: 'Присед (ноги)', exerciseId: 'barbell-squat', canonicalRatio: 1.0 },
    { pattern: 'pull', label: 'Тяга (спина)', exerciseId: 'barbell-row', canonicalRatio: 1.0 },
    { pattern: 'hinge', label: 'Румынская тяга (задняя цепь)', exerciseId: 'romanian-deadlift', canonicalRatio: 1.0 }
  ],
  dumbbells: [
    { pattern: 'horizontal_push', label: 'Жим гантелей лёжа', exerciseId: 'db-bench-press', canonicalRatio: 0.35 },
    { pattern: 'squat', label: 'Гоблет-присед', exerciseId: 'goblet-squat', canonicalRatio: 0.27 },
    { pattern: 'pull', label: 'Тяга гантели к поясу', exerciseId: 'db-row', canonicalRatio: 0.43 },
    { pattern: 'hinge', label: 'Румынская тяга с гантелями', exerciseId: 'db-rdl', canonicalRatio: 0.30 }
  ],
  home: [
    { pattern: 'horizontal_push', label: 'Жим гантелей лёжа', exerciseId: 'db-bench-press', canonicalRatio: 0.35 },
    { pattern: 'squat', label: 'Гоблет-присед', exerciseId: 'goblet-squat', canonicalRatio: 0.27 },
    { pattern: 'pull', label: 'Тяга гантели к поясу', exerciseId: 'db-row', canonicalRatio: 0.43 },
    { pattern: 'hinge', label: 'Румынская тяга с гантелями', exerciseId: 'db-rdl', canonicalRatio: 0.30 }
  ]
};

/**
 * Biomechanical ratios relative to canonical barbell anchors (bench=75, squat=90, row=60, rdl=80).
 * Dumbbell unilateral/pair exercises represent weight per ONE dumbbell (matching EXERCISE_CATALOG).
 */
export const TRANSFER_MAP: Record<string, { pattern: AnchorPattern; ratio: number }> = {
  // Chest
  'bench-press': { pattern: 'horizontal_push', ratio: 1.0 },
  'db-bench-press': { pattern: 'horizontal_push', ratio: 0.35 },
  'incline-db-press': { pattern: 'horizontal_push', ratio: 0.32 },
  'incline-barbell-press': { pattern: 'horizontal_push', ratio: 0.80 },
  'hammer-chest-press': { pattern: 'horizontal_push', ratio: 0.80 },
  'smith-bench-press': { pattern: 'horizontal_push', ratio: 0.87 },
  'cable-crossover': { pattern: 'horizontal_push', ratio: 0.24 },
  'pec-deck-fly': { pattern: 'horizontal_push', ratio: 0.60 },
  'cable-crossover-low': { pattern: 'horizontal_push', ratio: 0.18 },
  'incline-db-fly': { pattern: 'horizontal_push', ratio: 0.19 },
  'decline-bench-press': { pattern: 'horizontal_push', ratio: 0.93 },
  'dumbbell-pullover': { pattern: 'horizontal_push', ratio: 0.29 },

  // Back
  'barbell-row': { pattern: 'pull', ratio: 1.0 },
  'db-row': { pattern: 'pull', ratio: 0.43 },
  'lat-pulldown': { pattern: 'pull', ratio: 1.05 },
  'close-grip-pulldown': { pattern: 'pull', ratio: 0.98 },
  'hammer-lat-pulldown': { pattern: 'pull', ratio: 1.15 },
  'hammer-seated-row': { pattern: 'pull', ratio: 1.05 },
  'barbell-shrugs': { pattern: 'pull', ratio: 1.25 },
  'db-shrugs': { pattern: 'pull', ratio: 0.48 },
  'seated-cable-row': { pattern: 'pull', ratio: 0.83 },
  't-bar-row': { pattern: 'pull', ratio: 0.75 },
  'straight-arm-pulldown': { pattern: 'pull', ratio: 0.52 },
  'chest-supported-db-row': { pattern: 'pull', ratio: 0.37 },
  'neutral-grip-pulldown': { pattern: 'pull', ratio: 0.90 },
  'single-arm-cable-row': { pattern: 'pull', ratio: 0.45 },
  'deadlift-conventional': { pattern: 'hinge', ratio: 1.13 },

  // Legs
  'barbell-squat': { pattern: 'squat', ratio: 1.0 },
  'front-squat': { pattern: 'squat', ratio: 0.78 },
  'leg-press': { pattern: 'squat', ratio: 1.67 },
  'hack-squat': { pattern: 'squat', ratio: 0.89 },
  'smith-squat': { pattern: 'squat', ratio: 0.78 },
  'goblet-squat': { pattern: 'squat', ratio: 0.27 },
  'leg-extension': { pattern: 'squat', ratio: 0.50 },
  'hip-abduction-machine': { pattern: 'squat', ratio: 0.50 },
  'hip-adduction-machine': { pattern: 'squat', ratio: 0.45 },
  'bulgarian-split-squat': { pattern: 'squat', ratio: 0.16 },
  'walking-lunges': { pattern: 'squat', ratio: 0.14 },
  'step-ups': { pattern: 'squat', ratio: 0.14 },
  'cable-glute-kickback': { pattern: 'hinge', ratio: 0.22 },
  'standing-calf-raise': { pattern: 'squat', ratio: 0.55 },
  'seated-calf-raise': { pattern: 'squat', ratio: 0.39 },
  'calf-press-leg-press': { pattern: 'squat', ratio: 1.0 },
  'romanian-deadlift': { pattern: 'hinge', ratio: 1.0 },
  'db-rdl': { pattern: 'hinge', ratio: 0.30 },
  'leg-curls-lying': { pattern: 'hinge', ratio: 0.50 },
  'seated-leg-curl': { pattern: 'hinge', ratio: 0.50 },
  'hip-thrust': { pattern: 'hinge', ratio: 0.75 },

  // Shoulders
  'overhead-press': { pattern: 'horizontal_push', ratio: 0.55 },
  'barbell-overhead-press': { pattern: 'horizontal_push', ratio: 0.60 },
  'cable-rear-delt-fly': { pattern: 'pull', ratio: 0.16 },
  'seated-db-press': { pattern: 'horizontal_push', ratio: 0.24 },
  'hammer-shoulder-press': { pattern: 'horizontal_push', ratio: 0.60 },
  'smith-shoulder-press': { pattern: 'horizontal_push', ratio: 0.53 },
  'lateral-raises': { pattern: 'horizontal_push', ratio: 0.13 },
  'cable-lateral-raise': { pattern: 'horizontal_push', ratio: 0.12 },
  'face-pulls': { pattern: 'pull', ratio: 0.38 },
  'arnold-press': { pattern: 'horizontal_push', ratio: 0.21 },
  'rear-delt-fly-machine': { pattern: 'pull', ratio: 0.58 },
  'incline-rear-delt-fly': { pattern: 'pull', ratio: 0.13 },
  'cable-upright-row': { pattern: 'pull', ratio: 0.60 },
  'cable-front-raise': { pattern: 'horizontal_push', ratio: 0.18 },
  'upright-row-barbell': { pattern: 'pull', ratio: 0.58 },

  // Arms
  'bicep-curls': { pattern: 'pull', ratio: 0.46 },
  'db-incline-curls': { pattern: 'pull', ratio: 0.20 },
  'hammer-curls': { pattern: 'pull', ratio: 0.23 },
  'cable-bicep-curl': { pattern: 'pull', ratio: 0.45 },
  'preacher-curl': { pattern: 'pull', ratio: 0.46 },
  'concentration-curl': { pattern: 'pull', ratio: 0.20 },
  'cable-rope-hammer-curl': { pattern: 'pull', ratio: 0.45 },
  'tricep-pushdown': { pattern: 'horizontal_push', ratio: 0.42 },
  'french-press': { pattern: 'horizontal_push', ratio: 0.43 },
  'overhead-cable-extension': { pattern: 'horizontal_push', ratio: 0.36 },
  'skull-crushers': { pattern: 'horizontal_push', ratio: 0.40 },
  'close-grip-bench-press': { pattern: 'horizontal_push', ratio: 0.80 },
  'overhead-rope-extension': { pattern: 'horizontal_push', ratio: 0.30 }
};

export function getCalibrationAnchors(gymProfile: GymProfile = 'full'): CalibrationAnchorDef[] {
  return ANCHOR_BY_PROFILE[gymProfile] || ANCHOR_BY_PROFILE.full;
}

/**
 * RIR-adjusted Epley 1RM for submaximal calibration tests (e.g. RPE 7-8).
 * If RPE is provided (6..10), accounts for reps-in-reserve: reps + (10 - rpe).
 */
export function calculateCalibrated1RM(weight: number, reps: number, rpe?: number): number {
  if (!Number.isFinite(weight) || !Number.isFinite(reps) || weight <= 0 || reps <= 0) {
    return 0;
  }
  const rir = rpe != null && Number.isFinite(rpe) && rpe >= 6 && rpe <= 10
    ? Math.max(0, 10 - rpe)
    : 0;
  const effectiveReps = Math.min(30, reps + rir);
  return estimate1RM(weight, effectiveReps);
}

/** Inverse Epley for converting target e1RM to working weight at target rep midpoint. */
function workingWeightFrom1RM(e1RM: number, minReps: number, maxReps: number): number {
  const midReps = Math.max(1, Math.round((minReps + maxReps) / 2));
  if (midReps === 1) return e1RM;
  return e1RM / (1 + midReps / 30);
}

function fallbackMappingForExercise(ex: Pick<Exercise, 'id' | 'category' | 'equipment' | 'isCounterweight'>): { pattern: AnchorPattern; ratio: number } | null {
  if (ex.isCounterweight || ex.id === 'chest-dips-machine' || ex.id === 'pull-ups-assisted') return null; // Counterweight machine
  if (TRANSFER_MAP[ex.id]) return TRANSFER_MAP[ex.id];
  if (ex.category === 'Chest' || ex.category === 'Shoulders') {
    return { pattern: 'horizontal_push', ratio: ex.equipment === 'dumbbell' ? 0.28 : 0.65 };
  }
  if (ex.category === 'Back') {
    return { pattern: 'pull', ratio: ex.equipment === 'dumbbell' ? 0.35 : 0.80 };
  }
  if (ex.category === 'Legs') {
    return { pattern: 'squat', ratio: ex.equipment === 'dumbbell' ? 0.22 : 0.75 };
  }
  if (ex.category === 'Arms') {
    return { pattern: 'pull', ratio: ex.equipment === 'dumbbell' ? 0.20 : 0.42 };
  }
  return null;
}

export const MAX_CALIBRATION_WEIGHT_KG = 500;
export const MAX_CALIBRATION_REPS = 30;

/**
 * Computes canonical 1RM per anchor pattern and transfers estimated1RM + starting weight
 * to exercises in all templates (preserving exercises with existing real history by default).
 */
export function applyCalibrationToTemplates(
  templates: WorkoutTemplate[],
  inputs: CalibrationInput[],
  options: { overwriteExisting?: boolean; dumbbellStepKg?: 1 | 2 | 2.5 } = {}
): CalibrationApplyResult {
  const overwriteExisting = options.overwriteExisting ?? false;
  const dumbbellStepKg = options.dumbbellStepKg;
  const updatedAt = Date.now();
  const canonical1RMs: Partial<Record<AnchorPattern, number>> = {};

  for (const input of inputs) {
    if (
      !Number.isFinite(input.weight) ||
      input.weight <= 0 ||
      input.weight > MAX_CALIBRATION_WEIGHT_KG ||
      !Number.isFinite(input.reps) ||
      input.reps <= 0
    ) {
      continue;
    }
    const clampedReps = Math.min(MAX_CALIBRATION_REPS, Math.max(1, Math.round(input.reps)));
    const raw1RM = calculateCalibrated1RM(input.weight, clampedReps, input.rpe);
    if (raw1RM <= 0) continue;
    const sourceRatio = (input.exerciseId && TRANSFER_MAP[input.exerciseId]?.ratio) || 1.0;
    const canonical = raw1RM / sourceRatio;
    canonical1RMs[input.pattern] = Math.round(canonical * 10) / 10;
  }

  let calibratedExercisesCount = 0;

  const updatedTemplates = templates.map(template => ({
    ...template,
    exercises: template.exercises.map(ex => {
      const hasRealHistory = Array.isArray(ex.history) && ex.history.some(isValidExerciseSession);
      const isDirectAnchor = inputs.some(i => i.exerciseId === ex.id);
      if (hasRealHistory && !overwriteExisting && !isDirectAnchor) {
        return ex;
      }

      if (ex.trackingMode === 'duration' || ex.category === 'Cardio' || ex.equipment === 'bodyweight' || ex.weightStep <= 0) {
        return ex;
      }

      const mapping = fallbackMappingForExercise(ex);
      if (!mapping) return ex;

      const canonical = canonical1RMs[mapping.pattern];
      if (!canonical || canonical <= 0) return ex;

      const estimated1RM = Math.round(canonical * mapping.ratio * 10) / 10;
      const rawWorking = workingWeightFrom1RM(estimated1RM, ex.minReps || 8, ex.maxReps || 12);

      let nextWeight = ex.currentWeight;
      const effectiveStep =
        ex.equipment === 'dumbbell' && dumbbellStepKg && dumbbellStepKg > 0
          ? dumbbellStepKg
          : ex.weightStep;
      if (ex.equipment === 'fixed-barbell') {
        nextWeight = getClosestFixedBarbellWeight(rawWorking);
      } else if (!isModeWeightExempt(ex)) {
        nextWeight = roundToExerciseStep(rawWorking, effectiveStep, ex.equipment);
      }

      calibratedExercisesCount += 1;
      return {
        ...ex,
        weightStep: effectiveStep,
        estimated1RM,
        estimated1RMUpdatedAt: updatedAt,
        currentWeight: nextWeight,
        manualWeightUpdatedAt: ex.equipment === 'fixed-barbell' || !isModeWeightExempt(ex)
          ? updatedAt
          : ex.manualWeightUpdatedAt,
        heavyWeight: undefined,
        heavyWeightUpdatedAt: undefined,
        lightWeight: undefined,
        lightWeightUpdatedAt: undefined
      };
    })
  }));

  return {
    templates: updatedTemplates,
    calibratedExercisesCount,
    anchor1RMs: canonical1RMs
  };
}

/**
 * Builds the 4 anchor exercises for an in-gym Calibration Workout.
 * Each exercise starts with 1 light trial warmup + 2 ramp-up sets targeting 6-8 reps at RPE 7-8.
 */
export function buildCalibrationWorkoutExercises(
  gymProfile: GymProfile = 'full',
  templates: WorkoutTemplate[] = []
): ActiveExerciseSession[] {
  const anchors = getCalibrationAnchors(gymProfile);
  const existingById = new Map<string, Exercise>();
  templates.forEach(t => t.exercises.forEach(ex => {
    if (!existingById.has(ex.id)) existingById.set(ex.id, ex);
  }));

  return anchors.map((anchor, idx) => {
    const catalogItem = EXERCISE_CATALOG[anchor.exerciseId];
    const existing = existingById.get(anchor.exerciseId);
    const weightStep = existing?.weightStep ?? catalogItem?.weightStep ?? 2.5;
    const equipment = existing?.equipment ?? catalogItem?.equipment ?? 'barbell';

    // Conservative starting weight (~55% of default catalog weight or barbell weight)
    const catalogWeight = existing?.currentWeight ?? catalogItem?.defaultWeight ?? 40;
    const startWeight = equipment === 'barbell'
      ? Math.max(20, roundToExerciseStep(catalogWeight * 0.6, weightStep, equipment))
      : roundToExerciseStep(Math.max(weightStep, catalogWeight * 0.6), weightStep, equipment);

    const step2Weight = equipment === 'barbell' || equipment === 'machine'
      ? roundToExerciseStep(startWeight + weightStep * 2, weightStep, equipment)
      : roundToExerciseStep(startWeight + weightStep, weightStep, equipment);

    const sets: WorkoutSet[] = [];
    if (shouldCreateTrialSet({ equipment, category: catalogItem?.category, trackingMode: 'reps' })) {
      sets.push(createTrialSet({
        equipment,
        category: catalogItem?.category,
        trackingMode: 'reps',
        targetWeight: startWeight,
        weightStep,
        minReps: 6
      }, `cal-trial-${Date.now()}-${idx}`));
    }

    sets.push(
      {
        id: `cal-${Date.now()}-${idx}-1`,
        setNumber: 1,
        weight: startWeight,
        reps: 6,
        completed: false,
        type: 'working'
      },
      {
        id: `cal-${Date.now()}-${idx}-2`,
        setNumber: 2,
        weight: step2Weight,
        reps: 6,
        completed: false,
        type: 'working'
      }
    );

    return {
      exerciseId: anchor.exerciseId,
      name: catalogItem?.name || anchor.label,
      category: catalogItem?.category || 'Chest',
      equipment,
      animationType: catalogItem?.animationType,
      gifUrl: catalogItem?.gifUrl,
      technique: catalogItem?.technique,
      alternatives: catalogItem?.alternatives,
      targetSets: 2,
      minReps: 6,
      maxReps: 8,
      weightStep,
      targetWeight: startWeight,
      restSeconds: 90,
      sets,
      trackingMode: 'reps',
      recommendation: {
        decision: 'FIRST_SESSION',
        nextWeight: startWeight,
        targetRepRange: '6-8',
        badgeText: 'Калибровка (RPE 7–8)',
        badgeColor: 'purple',
        analysis: 'Выполните 6–8 повторений с умеренным усилием (RPE 7–8). Если слишком легко — добавьте вес.',
        suggestedAction: 'Остановитесь, как только подход ощущается на 7–8 баллов из 10 (в запасе 2–3 повторения).',
        consecutivePlateauCount: 0
      }
    };
  });
}
