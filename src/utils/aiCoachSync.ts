import type { ActiveProgram, Exercise, GymProfile, ProgramGoal, WorkoutTemplate } from '../types';
import { EXERCISE_CATALOG, getClosestFixedBarbellWeight } from '../data/exerciseCatalog';
import { isModeWeightExempt, roundToExerciseStep } from './heavyLight';
import { MAX_CALIBRATION_WEIGHT_KG } from './calibration';

export interface AiCoachExercisePatch {
  exerciseId: string;
  suggestedWeightKg?: number;
  suggestedSets?: number;
  suggestedRepRange?: string;
  replaceWithExerciseId?: string;
  comment?: string;
}

export interface AiCoachPayload {
  programNote?: string;
  deloadAction?: 'force' | 'skip' | 'auto';
  exercises: AiCoachExercisePatch[];
}

export interface AiCoachApplyResult {
  templates: WorkoutTemplate[];
  program: ActiveProgram | null;
  commentsCount: number;
  weightUpdatesCount: number;
  swappedCount: number;
  repOrSetUpdatesCount: number;
  deloadUpdated: boolean;
  summaryLines: string[];
}

function parseRepRange(raw?: string): { minReps: number; maxReps: number } | null {
  if (!raw || typeof raw !== 'string') return null;
  const nums = raw.match(/\d+/g)?.map(n => Number.parseInt(n, 10)).filter(n => Number.isFinite(n) && n > 0 && n <= 60);
  if (!nums || nums.length === 0) return null;
  if (nums.length === 1) return { minReps: nums[0], maxReps: nums[0] };
  const minReps = Math.min(nums[0], nums[1]);
  const maxReps = Math.max(nums[0], nums[1]);
  return { minReps, maxReps };
}

function sanitizeExercisePatch(raw: unknown): AiCoachExercisePatch | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const exerciseId = typeof obj.exerciseId === 'string' ? obj.exerciseId.trim() : '';
  if (!exerciseId) return null;

  const weightVal = typeof obj.suggestedWeightKg === 'number'
    ? obj.suggestedWeightKg
    : typeof obj.suggestedWeightKg === 'string'
      ? Number(obj.suggestedWeightKg.replace(',', '.'))
      : undefined;

  const setsVal = typeof obj.suggestedSets === 'number'
    ? obj.suggestedSets
    : typeof obj.suggestedSets === 'string'
      ? Number.parseInt(obj.suggestedSets, 10)
      : undefined;

  return {
    exerciseId,
    suggestedWeightKg: Number.isFinite(weightVal) && (weightVal as number) >= 0 && (weightVal as number) <= MAX_CALIBRATION_WEIGHT_KG
      ? weightVal
      : undefined,
    suggestedSets: Number.isFinite(setsVal) && (setsVal as number) >= 1 && (setsVal as number) <= 8
      ? Math.round(setsVal as number)
      : undefined,
    suggestedRepRange: typeof obj.suggestedRepRange === 'string' ? obj.suggestedRepRange.trim() : undefined,
    replaceWithExerciseId: typeof obj.replaceWithExerciseId === 'string' && obj.replaceWithExerciseId.trim()
      ? obj.replaceWithExerciseId.trim()
      : undefined,
    comment: typeof obj.comment === 'string' ? obj.comment.trim() : undefined
  };
}

/**
 * Extracts a JSON block (fenced ```json ... ``` or raw array/object) from an AI coach reply.
 */
export function parseAiCoachPayload(rawText: string): AiCoachPayload | null {
  if (!rawText || typeof rawText !== 'string') return null;
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const candidates: string[] = [];
  const fencedRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;
  while ((match = fencedRegex.exec(trimmed)) !== null) {
    if (match[1]) candidates.push(match[1].trim());
  }
  candidates.push(trimmed);

  // Also try extracting the last top-level JSON array or object if surrounded by prose
  const firstBracket = trimmed.lastIndexOf('[');
  const lastBracket = trimmed.lastIndexOf(']');
  if (firstBracket !== -1 && lastBracket > firstBracket) {
    candidates.push(trimmed.slice(firstBracket, lastBracket + 1));
  }
  const firstBrace = trimmed.lastIndexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (Array.isArray(parsed)) {
        const exercises = parsed.map(sanitizeExercisePatch).filter((x): x is AiCoachExercisePatch => x !== null);
        if (exercises.length > 0) {
          return { exercises };
        }
      } else if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>;
        const rawExercises = Array.isArray(obj.exercises) ? obj.exercises : [];
        const exercises = rawExercises.map(sanitizeExercisePatch).filter((x): x is AiCoachExercisePatch => x !== null);
        const deloadAction =
          obj.deloadAction === 'force' || obj.deloadAction === 'skip' || obj.deloadAction === 'auto'
            ? obj.deloadAction
            : undefined;
        const programNote = typeof obj.programNote === 'string' ? obj.programNote.trim() : undefined;
        if (exercises.length > 0 || deloadAction || programNote) {
          return { exercises, deloadAction, programNote };
        }
      }
    } catch {
      // Try next candidate
    }
  }

  return null;
}

function buildReplacedExercise(newId: string, existing: Exercise): Exercise {
  const cat = EXERCISE_CATALOG[newId];
  if (!cat) return existing;
  return {
    id: cat.id,
    name: cat.name,
    category: cat.category,
    equipment: cat.equipment,
    animationType: cat.animationType,
    gifUrl: cat.gifUrl,
    technique: cat.technique,
    alternatives: cat.alternatives,
    weekVariant: existing.weekVariant,
    supersetGroupId: existing.supersetGroupId,
    targetSets: existing.targetSets || cat.defaultSets,
    minReps: cat.trackingMode === 'duration' ? 0 : (cat.minReps || existing.minReps),
    maxReps: cat.trackingMode === 'duration' ? 0 : (cat.maxReps || existing.maxReps),
    weightStep: cat.weightStep,
    currentWeight: cat.defaultWeight,
    restSeconds: cat.restSeconds || existing.restSeconds,
    trackingMode: cat.trackingMode || 'reps',
    defaultDurationSeconds: cat.defaultDurationSeconds,
    cardioIntensity: cat.cardioIntensity,
    isCounterweight: cat.isCounterweight,
    unilateral: cat.unilateral,
    coachNote: existing.coachNote,
    history: []
  };
}

export function applyAiCoachRecommendations(
  templates: WorkoutTemplate[],
  program: ActiveProgram | null,
  payload: AiCoachPayload,
  options: { currentCycleBlock?: number } = {}
): AiCoachApplyResult {
  const patchById = new Map<string, AiCoachExercisePatch>();
  for (const item of payload.exercises) {
    patchById.set(item.exerciseId, item);
  }

  let commentsCount = 0;
  let weightUpdatesCount = 0;
  let swappedCount = 0;
  let repOrSetUpdatesCount = 0;
  const summaryLines: string[] = [];

  const nextTemplates = templates.map(template => ({
    ...template,
    exercises: template.exercises.map(ex => {
      const patch = patchById.get(ex.id);
      if (!patch) return ex;

      let updated: Exercise = { ...ex };

      if (patch.replaceWithExerciseId && patch.replaceWithExerciseId !== ex.id && EXERCISE_CATALOG[patch.replaceWithExerciseId]) {
        updated = buildReplacedExercise(patch.replaceWithExerciseId, updated);
        swappedCount += 1;
        summaryLines.push(`Замена: ${ex.name} → ${updated.name}`);
      }

      if (patch.comment) {
        updated.coachNote = patch.comment;
        commentsCount += 1;
      }

      if (patch.suggestedSets != null) {
        updated.targetSets = patch.suggestedSets;
        repOrSetUpdatesCount += 1;
      }

      const parsedRange = parseRepRange(patch.suggestedRepRange);
      if (parsedRange && updated.trackingMode !== 'duration') {
        updated.minReps = parsedRange.minReps;
        updated.maxReps = parsedRange.maxReps;
        repOrSetUpdatesCount += 1;
      }

      if (patch.suggestedWeightKg != null && updated.trackingMode !== 'duration' && updated.category !== 'Cardio') {
        if (updated.equipment === 'fixed-barbell') {
          updated.currentWeight = getClosestFixedBarbellWeight(patch.suggestedWeightKg);
        } else if (updated.weightStep > 0 || updated.isCounterweight) {
          updated.currentWeight = roundToExerciseStep(patch.suggestedWeightKg, updated.weightStep, updated.equipment);
        }
        updated.heavyWeight = undefined;
        updated.lightWeight = undefined;
        weightUpdatesCount += 1;
        summaryLines.push(`Вес ${updated.name}: ${updated.currentWeight} кг`);
      }

      return updated;
    })
  }));

  let nextProgram = program ? { ...program } : null;
  let deloadUpdated = false;
  if (nextProgram) {
    if (payload.deloadAction === 'force' || payload.deloadAction === 'skip') {
      nextProgram.deloadOverride = payload.deloadAction;
      nextProgram.deloadOverrideBlock = options.currentCycleBlock ?? 1;
      deloadUpdated = true;
      summaryLines.push(payload.deloadAction === 'force' ? 'Включена неделя разгрузки' : 'Плановая разгрузка перенесена');
    } else if (payload.deloadAction === 'auto') {
      nextProgram.deloadOverride = undefined;
      nextProgram.deloadOverrideBlock = undefined;
      deloadUpdated = true;
    }

    if (payload.programNote) {
      nextProgram.coachSummaryNote = payload.programNote;
    }
  }

  return {
    templates: nextTemplates,
    program: nextProgram,
    commentsCount,
    weightUpdatesCount,
    swappedCount,
    repOrSetUpdatesCount,
    deloadUpdated,
    summaryLines
  };
}

export interface SharedProgramBundle {
  kind: 'ironforge_program_template_v1';
  exportedAt: string;
  program: {
    goal: ProgramGoal;
    daysPerWeek: ActiveProgram['daysPerWeek'];
    gymProfile: GymProfile;
    title: string;
    coreSessionsPerWeek?: ActiveProgram['coreSessionsPerWeek'];
    cardioSessionsPerWeek?: number;
    alternateHeavyLight?: boolean;
    coachSummaryNote?: string;
  };
  templates: Array<{
    id: string;
    name: string;
    description: string;
    scheduledDays?: number[];
    exercises: Array<{
      id: string;
      name: string;
      targetSets: number;
      minReps: number;
      maxReps: number;
      restSeconds: number;
      currentWeight: number;
      coachNote?: string;
    }>;
  }>;
}

export function exportProgramOnlyJson(templates: WorkoutTemplate[], program: ActiveProgram): string {
  const bundle: SharedProgramBundle = {
    kind: 'ironforge_program_template_v1',
    exportedAt: new Date().toISOString(),
    program: {
      goal: program.goal,
      daysPerWeek: program.daysPerWeek,
      gymProfile: program.gymProfile,
      title: program.title,
      coreSessionsPerWeek: program.coreSessionsPerWeek,
      cardioSessionsPerWeek: program.cardioSessionsPerWeek,
      alternateHeavyLight: program.alternateHeavyLight,
      coachSummaryNote: program.coachSummaryNote
    },
    templates: templates.map(t => ({
      id: t.id,
      name: t.name,
      description: t.description,
      scheduledDays: t.scheduledDays,
      exercises: t.exercises.map(ex => ({
        id: ex.id,
        name: ex.name,
        targetSets: ex.targetSets,
        minReps: ex.minReps,
        maxReps: ex.maxReps,
        restSeconds: ex.restSeconds,
        currentWeight: isModeWeightExempt(ex) ? ex.currentWeight : roundToExerciseStep(ex.currentWeight, ex.weightStep, ex.equipment),
        coachNote: ex.coachNote
      }))
    }))
  };
  return JSON.stringify(bundle, null, 2);
}

/**
 * Imports a shared program template without erasing existing workout history for matching exercises.
 */
export function importProgramOnlyJson(
  jsonString: string,
  existingTemplates: WorkoutTemplate[] = []
): { program: ActiveProgram; templates: WorkoutTemplate[] } | null {
  try {
    const parsed = JSON.parse(jsonString);
    if (!parsed || parsed.kind !== 'ironforge_program_template_v1' || !parsed.program || !Array.isArray(parsed.templates)) {
      return null;
    }

    const existingById = new Map<string, Exercise>();
    existingTemplates.forEach(t => t.exercises.forEach(ex => {
      if (!existingById.has(ex.id)) existingById.set(ex.id, ex);
    }));

    const templates: WorkoutTemplate[] = parsed.templates.map((t: any, idx: number) => ({
      id: typeof t.id === 'string' && t.id ? t.id : `imported-tpl-${Date.now()}-${idx}`,
      name: typeof t.name === 'string' && t.name ? t.name : `День ${idx + 1}`,
      description: typeof t.description === 'string' ? t.description : '',
      icon: 'Dumbbell',
      weekVariant: 'all' as const,
      scheduledDays: Array.isArray(t.scheduledDays) ? t.scheduledDays : undefined,
      exercises: (Array.isArray(t.exercises) ? t.exercises : []).map((rawEx: any): Exercise => {
        const cat = EXERCISE_CATALOG[rawEx.id];
        const prev = existingById.get(rawEx.id);
        return {
          id: String(rawEx.id || `ex-${Date.now()}`),
          name: String(rawEx.name || cat?.name || rawEx.id || 'Упражнение'),
          category: cat?.category || prev?.category || 'Chest',
          equipment: cat?.equipment || prev?.equipment || 'barbell',
          animationType: cat?.animationType || prev?.animationType,
          gifUrl: cat?.gifUrl || prev?.gifUrl,
          technique: cat?.technique || prev?.technique,
          alternatives: cat?.alternatives || prev?.alternatives || [],
          targetSets: Math.max(1, Math.min(10, Number(rawEx.targetSets) || cat?.defaultSets || 3)),
          minReps: cat?.trackingMode === 'duration' ? 0 : Math.max(1, Math.min(50, Number(rawEx.minReps) || cat?.minReps || 8)),
          maxReps: cat?.trackingMode === 'duration' ? 0 : Math.max(1, Math.min(60, Number(rawEx.maxReps) || cat?.maxReps || 12)),
          weightStep: cat?.weightStep ?? prev?.weightStep ?? 2.5,
          currentWeight: prev?.history?.length ? prev.currentWeight : (Number(rawEx.currentWeight) || cat?.defaultWeight || 20),
          estimated1RM: prev?.estimated1RM,
          heavyWeight: prev?.heavyWeight,
          lightWeight: prev?.lightWeight,
          restSeconds: Math.max(15, Math.min(600, Number(rawEx.restSeconds) || cat?.restSeconds || 90)),
          trackingMode: cat?.trackingMode || prev?.trackingMode || 'reps',
          defaultDurationSeconds: cat?.defaultDurationSeconds || prev?.defaultDurationSeconds,
          cardioIntensity: cat?.cardioIntensity || prev?.cardioIntensity,
          isCounterweight: cat?.isCounterweight ?? prev?.isCounterweight,
          unilateral: cat?.unilateral ?? prev?.unilateral,
          coachNote: typeof rawEx.coachNote === 'string' && rawEx.coachNote.trim() ? rawEx.coachNote.trim() : undefined,
          history: prev?.history || []
        };
      })
    }));

    const p = parsed.program;
    const program: ActiveProgram = {
      goal: (['recomp', 'cut', 'bulk', 'strength'].includes(p.goal) ? p.goal : 'recomp') as ProgramGoal,
      daysPerWeek: ([2, 3, 4, 5, 6].includes(p.daysPerWeek) ? p.daysPerWeek : 3) as ActiveProgram['daysPerWeek'],
      gymProfile: (['full', 'dumbbells', 'home'].includes(p.gymProfile) ? p.gymProfile : 'full') as GymProfile,
      title: typeof p.title === 'string' && p.title ? p.title : 'Импортированная программа',
      startedAt: new Date().toISOString(),
      templateIds: templates.map(t => t.id),
      coreSessionsPerWeek: p.coreSessionsPerWeek,
      cardioSessionsPerWeek: p.cardioSessionsPerWeek,
      alternateHeavyLight: Boolean(p.alternateHeavyLight),
      coachSummaryNote: typeof p.coachSummaryNote === 'string' ? p.coachSummaryNote : undefined
    };

    return { program, templates };
  } catch {
    return null;
  }
}
