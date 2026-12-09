import {
  STRETCH_EXERCISES,
  WARMUP_EXERCISES,
  type BodyTag,
  type MobilityExercise,
  type MobilityNeeds,
  type MobilityPhase
} from '../data/mobilityCatalog';
import { EXERCISE_CATALOG } from '../data/exerciseCatalog';
import type {
  CompletedWorkout,
  EquipmentType,
  GymProfile,
  MobilityEquipmentSettings,
  MobilityLength,
  MuscleCategory
} from '../types';
import { summarizeDiscomfort } from '../utils/workoutAnalytics';
import {
  getBodyTagRank,
  mapStrengthExerciseToBodyTags,
  normalizePainAreaName,
  PAIN_AREA_RULES,
  toAllowedMobilityNeeds
} from '../utils/mobilityMapping';

export interface MobilityWorkoutExerciseInput {
  exerciseId?: string;
  id?: string;
  name: string;
  category: MuscleCategory;
  equipment?: EquipmentType;
  targetSets?: number;
  sets?: {
    completed?: boolean;
    isWarmup?: boolean;
    type?: string;
    reps?: number;
    durationSeconds?: number;
  }[];
  discomfort?: boolean;
  discomfortNote?: string;
}

export interface GenerateMobilityOptions {
  mode: 'warmup' | 'stretch';
  exercises: MobilityWorkoutExerciseInput[];
  length?: MobilityLength;
  equipment?: Partial<MobilityEquipmentSettings>;
  painAreas?: string[];
}

export interface GeneratedMobilityPlan {
  mode: 'warmup' | 'stretch';
  length: MobilityLength;
  exercises: MobilityExercise[];
  totalSeconds: number;
  targetTags: BodyTag[];
  adaptedForPainAreas: string[];
}

interface DurationBudget {
  minSeconds: number;
  targetSeconds: number;
  maxSeconds: number;
  generalMinSeconds: number;
  generalMaxSeconds: number;
}

const BUDGETS: Record<MobilityLength, DurationBudget> = {
  short: {
    minSeconds: 180,
    targetSeconds: 240,
    maxSeconds: 300,
    generalMinSeconds: 45,
    generalMaxSeconds: 90
  },
  standard: {
    minSeconds: 300,
    targetSeconds: 390,
    maxSeconds: 480,
    generalMinSeconds: 60,
    generalMaxSeconds: 120
  },
  long: {
    minSeconds: 480,
    targetSeconds: 540,
    maxSeconds: 600,
    generalMinSeconds: 60,
    generalMaxSeconds: 180
  }
};

const PHASE_ORDER: Record<MobilityPhase, number> = {
  general: 0,
  mobility: 1,
  activation: 2,
  cooldown: 0,
  static: 1
};

export function getMobilityExerciseSeconds(exercise: Pick<MobilityExercise, 'seconds' | 'perSide'>): number {
  return exercise.perSide ? exercise.seconds * 2 : exercise.seconds;
}

function getEffectiveExercisesForMode(
  mode: 'warmup' | 'stretch',
  exercises: MobilityWorkoutExerciseInput[]
): MobilityWorkoutExerciseInput[] {
  if (mode === 'warmup') return exercises;

  // For stretch: prefer exercises that actually had at least one completed set
  const hasAnyCompletedInfo = exercises.some(ex => Array.isArray(ex.sets) && ex.sets.some(s => s.completed));
  if (!hasAnyCompletedInfo) return exercises;

  return exercises.filter(ex => Array.isArray(ex.sets) && ex.sets.some(s => s.completed));
}

function computeTagWeights(exercises: MobilityWorkoutExerciseInput[]): Map<BodyTag, number> {
  const weights = new Map<BodyTag, number>();

  if (exercises.length === 0) {
    weights.set('full-body', 1);
    return weights;
  }

  for (const ex of exercises) {
    const completedWorkingSets = Array.isArray(ex.sets)
      ? ex.sets.filter(s => s.completed && !s.isWarmup && s.type !== 'warmup').length
      : 0;
    const completedAnySets = Array.isArray(ex.sets)
      ? ex.sets.filter(s => s.completed).length
      : 0;
    const setWeight = completedWorkingSets > 0
      ? completedWorkingSets
      : completedAnySets > 0
        ? completedAnySets
        : Math.max(1, ex.targetSets ?? 3);

    const catalogItem = (ex.exerciseId || ex.id) ? EXERCISE_CATALOG[ex.exerciseId || ex.id!] : undefined;
    const isCompound = Boolean(catalogItem?.technique?.primaryMuscles?.includes(','));
    const loadScore = setWeight * (isCompound ? 1.25 : 1);

    const tags = mapStrengthExerciseToBodyTags(ex);
    tags.forEach((tag, idx) => {
      // Primary tag gets full weight, secondary tags get slightly less
      const factor = idx === 0 ? 1 : 0.75;
      weights.set(tag, (weights.get(tag) ?? 0) + loadScore * factor);
    });
  }

  return weights;
}

function filterCandidates(
  pool: MobilityExercise[],
  allowedNeeds: Set<MobilityNeeds>,
  avoidIds: Set<string>
): MobilityExercise[] {
  return pool.filter(ex => {
    if (ex.needs && !allowedNeeds.has(ex.needs)) return false;
    if (avoidIds.has(ex.id)) return false;
    return true;
  });
}

function scoreExercise(
  ex: MobilityExercise,
  tagWeights: Map<BodyTag, number>,
  coveredTags: Map<BodyTag, number>,
  preferIds: Set<string>
): number {
  let score = 0;

  for (const tag of ex.targets) {
    const weight = tagWeights.get(tag) ?? 0;
    if (weight > 0) {
      const timesCovered = coveredTags.get(tag) ?? 0;
      // Reward covering uncovered worked muscles first
      const coverageMultiplier = timesCovered === 0 ? 2.2 : 1 / (1 + timesCovered * 1.4);
      score += weight * coverageMultiplier;
    } else if (tag === 'full-body') {
      score += 0.35;
    }
  }

  if (preferIds.has(ex.id)) {
    score += 3.5;
  }

  // Slight preference for exercises with >=1 matching target over zero matches
  if (score === 0) {
    score = 0.05;
  }

  return score;
}

function pickFromPhase(
  candidates: MobilityExercise[],
  selectedIds: Set<string>,
  tagWeights: Map<BodyTag, number>,
  coveredTags: Map<BodyTag, number>,
  preferIds: Set<string>,
  maxPhaseSeconds: number,
  currentTotalSeconds: number,
  maxTotalSeconds: number
): { picked: MobilityExercise[]; addedSeconds: number } {
  const picked: MobilityExercise[] = [];
  let phaseSeconds = 0;

  while (true) {
    const remainingPhase = maxPhaseSeconds - phaseSeconds;
    const remainingTotal = maxTotalSeconds - (currentTotalSeconds + phaseSeconds);
    const limit = Math.min(remainingPhase, remainingTotal);
    if (limit <= 0) break;

    const available = candidates.filter(
      ex => !selectedIds.has(ex.id) && getMobilityExerciseSeconds(ex) <= limit
    );
    if (available.length === 0) break;

    let best: MobilityExercise | null = null;
    let bestScore = -Infinity;

    for (const ex of available) {
      const s = scoreExercise(ex, tagWeights, coveredTags, preferIds);
      if (s > bestScore) {
        bestScore = s;
        best = ex;
      }
    }

    if (!best) break;

    selectedIds.add(best.id);
    picked.push(best);
    phaseSeconds += getMobilityExerciseSeconds(best);
    for (const tag of best.targets) {
      coveredTags.set(tag, (coveredTags.get(tag) ?? 0) + 1);
    }
  }

  return { picked, addedSeconds: phaseSeconds };
}

function sortProgramExercises(exercises: MobilityExercise[]): MobilityExercise[] {
  return [...exercises].sort((a, b) => {
    const phaseDiff = PHASE_ORDER[a.phase] - PHASE_ORDER[b.phase];
    if (phaseDiff !== 0) return phaseDiff;
    const rankDiff = getBodyTagRank(a.targets) - getBodyTagRank(b.targets);
    if (rankDiff !== 0) return rankDiff;
    return a.id.localeCompare(b.id);
  });
}

export function extractPainAreas(
  history: CompletedWorkout[],
  gym: GymProfile = 'full',
  activeExercises: MobilityWorkoutExerciseInput[] = []
): string[] {
  const areas = new Set<string>();

  for (const ex of activeExercises) {
    if (ex.discomfort && ex.discomfortNote) {
      const norm = normalizePainAreaName(ex.discomfortNote);
      if (norm) areas.add(norm);
    }
  }

  const summary = summarizeDiscomfort(history, gym);
  for (const row of summary) {
    for (const areaName of Object.keys(row.areas)) {
      const norm = normalizePainAreaName(areaName);
      if (norm) areas.add(norm);
    }
  }

  return Array.from(areas);
}

export function generateMobilityPlan(options: GenerateMobilityOptions): GeneratedMobilityPlan {
  const length: MobilityLength = options.length ?? 'standard';
  const budget = BUDGETS[length];
  const allowedNeeds = toAllowedMobilityNeeds(options.equipment);

  const adaptedForPainAreas: string[] = [];
  const avoidIds = new Set<string>();
  const preferIds = new Set<string>();

  for (const rawArea of options.painAreas ?? []) {
    const normalized = normalizePainAreaName(rawArea);
    if (!normalized) continue;
    if (!adaptedForPainAreas.includes(normalized)) {
      adaptedForPainAreas.push(normalized);
    }
    const rule = PAIN_AREA_RULES[normalized];
    if (rule) {
      rule.avoidIds.forEach(id => avoidIds.add(id));
      rule.preferIds.forEach(id => preferIds.add(id));
    }
  }

  const effectiveExercises = getEffectiveExercisesForMode(options.mode, options.exercises);
  const tagWeights = computeTagWeights(effectiveExercises);
  const targetTags = Array.from(tagWeights.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([tag]) => tag);

  const coveredTags = new Map<BodyTag, number>();
  const selectedIds = new Set<string>();
  const selected: MobilityExercise[] = [];
  let totalSeconds = 0;

  if (options.mode === 'warmup') {
    const pool = filterCandidates(WARMUP_EXERCISES, allowedNeeds, avoidIds);
    const generalPool = pool.filter(e => e.phase === 'general');
    const mobilityPool = pool.filter(e => e.phase === 'mobility');
    const activationPool = pool.filter(e => e.phase === 'activation');

    // 1. General pulse-raising phase (1-2 min in standard, adapted for short/long)
    const generalPick = pickFromPhase(
      generalPool,
      selectedIds,
      tagWeights,
      coveredTags,
      preferIds,
      budget.generalMaxSeconds,
      totalSeconds,
      budget.maxSeconds
    );
    selected.push(...generalPick.picked);
    totalSeconds += generalPick.addedSeconds;

    // 2. Dynamic joint mobility (~55% of remaining budget)
    const remainingAfterGeneral = Math.max(0, budget.targetSeconds - totalSeconds);
    const mobilityBudget = Math.max(
      90,
      Math.min(budget.maxSeconds - totalSeconds, Math.round(remainingAfterGeneral * 0.58))
    );
    const mobilityPick = pickFromPhase(
      mobilityPool,
      selectedIds,
      tagWeights,
      coveredTags,
      preferIds,
      mobilityBudget,
      totalSeconds,
      budget.maxSeconds
    );
    selected.push(...mobilityPick.picked);
    totalSeconds += mobilityPick.addedSeconds;

    // 3. Target muscle activation (fill up to target/max)
    const activationTargetBudget = Math.max(60, budget.targetSeconds - totalSeconds);
    const activationPick = pickFromPhase(
      activationPool,
      selectedIds,
      tagWeights,
      coveredTags,
      preferIds,
      activationTargetBudget,
      totalSeconds,
      budget.maxSeconds
    );
    selected.push(...activationPick.picked);
    totalSeconds += activationPick.addedSeconds;

    // Top-up if still below minSeconds
    if (totalSeconds < budget.minSeconds) {
      const topUp = pickFromPhase(
        [...mobilityPool, ...activationPool],
        selectedIds,
        tagWeights,
        coveredTags,
        preferIds,
        budget.maxSeconds - totalSeconds,
        totalSeconds,
        budget.maxSeconds
      );
      selected.push(...topUp.picked);
      totalSeconds += topUp.addedSeconds;
    }
  } else {
    const pool = filterCandidates(STRETCH_EXERCISES, allowedNeeds, avoidIds);
    const cooldownPool = pool.filter(e => e.phase === 'cooldown');
    const staticPool = pool.filter(e => e.phase === 'static');

    // 1. Cooldown breathing for standard & long
    if (length !== 'short' && cooldownPool.length > 0) {
      const cooldownPick = pickFromPhase(
        cooldownPool,
        selectedIds,
        tagWeights,
        coveredTags,
        preferIds,
        60,
        totalSeconds,
        budget.maxSeconds
      );
      selected.push(...cooldownPick.picked);
      totalSeconds += cooldownPick.addedSeconds;
    }

    // 2. Static stretches for worked muscles
    const staticBudget = budget.targetSeconds - totalSeconds;
    const staticPick = pickFromPhase(
      staticPool,
      selectedIds,
      tagWeights,
      coveredTags,
      preferIds,
      staticBudget,
      totalSeconds,
      budget.maxSeconds
    );
    selected.push(...staticPick.picked);
    totalSeconds += staticPick.addedSeconds;

    // Top-up if below minSeconds
    if (totalSeconds < budget.minSeconds) {
      const topUp = pickFromPhase(
        staticPool,
        selectedIds,
        tagWeights,
        coveredTags,
        preferIds,
        budget.maxSeconds - totalSeconds,
        totalSeconds,
        budget.maxSeconds
      );
      selected.push(...topUp.picked);
      totalSeconds += topUp.addedSeconds;
    }
  }

  return {
    mode: options.mode,
    length,
    exercises: sortProgramExercises(selected),
    totalSeconds,
    targetTags,
    adaptedForPainAreas
  };
}
