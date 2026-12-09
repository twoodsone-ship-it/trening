import type {
  AppSettings,
  ActiveProgram,
  CompletedWorkout,
  DayType,
  WorkoutTemplate,
  ActiveWorkout,
  Exercise,
  ExerciseSession,
  ReadinessLevel
} from '../types/index.ts';
import { DEFAULT_TEMPLATES } from '../data/defaultTemplates';
import { EXERCISE_CATALOG, type CatalogExerciseItem } from '../data/exerciseCatalog';
import { workoutNameLabel } from '../utils/uiLabels';
import { createTrialSet, shouldCreateTrialSet } from '../utils/trialSet';
import { roundWeight } from '../utils/roundWeight';
import { sanitizeNumber } from '../utils/workoutMath';
import { hasNewerManualWeight } from './progressionEngine';
import { getDefaultWeightStep } from '../utils/equipmentMap';
import { usesSeparateTemplateWeight } from '../utils/templateWeights';
import { normalizeCoachAdvice } from '../utils/aiCoachAdvice';
import { normalizeBodyWeightGoal, normalizeBodyWeights } from '../utils/bodyWeight';
import {
  calculateSessionEpley1RM,
  isModeWeightExempt,
  normalizeHeavyLightConfig,
  resolveExercise1RM
} from '../utils/heavyLight';
import {
  applyCalibrationToTemplates,
  calculateCalibrated1RM,
  TRANSFER_MAP,
  type CalibrationInput
} from '../utils/calibration';
import {
  resolveAnimationType,
  resolveTechnique,
  resolveAlternatives,
  normalizeMuscleCategory,
  normalizeEquipment
} from '../utils/catalogEnrichment';
import { trackProgramSwaps } from '../utils/workoutNotes';

import {
  hasValidCompletedSet,
  isValidCompletedSet,
  isValidExerciseSession
} from '../utils/sessionValidation';

export {
  normalizeMuscleCategory,
  normalizeEquipment,
  hasValidCompletedSet,
  isValidCompletedSet,
  isValidExerciseSession
};

export const LOCALSTORAGE_BUDGET_BYTES = 5 * 1024 * 1024;
export const TEMPLATE_HISTORY_KEEP = 30;


export function buildRawStorageDump(storage: Storage): string {
  const dump: Record<string, string | null> = {};
  const keys: string[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (key?.startsWith('ironforge_')) {
      keys.push(key);
    }
  }
  keys.sort();
  for (const key of keys) {
    dump[key] = storage.getItem(key);
  }
  return JSON.stringify(dump, null, 2);
}

export function getLocalStorageUsage(storage: Storage): number {
  let bytes = 0;
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (key?.startsWith('ironforge_')) bytes += (key.length + (storage.getItem(key)?.length ?? 0)) * 2;
  }
  return bytes;
}

const STORAGE_KEYS = {
  TEMPLATES: 'ironforge_templates_v1',
  HISTORY: 'ironforge_history_v1',
  SETTINGS: 'ironforge_settings_v1',
  ACTIVE_WORKOUT: 'ironforge_active_session_v1',
  CUSTOM_EXERCISES: 'ironforge_custom_exercises_v1',
  EMERGENCY_SNAPSHOT: 'ironforge_emergency_snapshot_v1',
  ACTIVE_PROGRAM: 'ironforge_active_program_v1'
};

const TEMPLATES_VERSION = 'v4.0';

const DEFAULT_SETTINGS: AppSettings = {
  soundEnabled: true,
  vibrationEnabled: true,
  voiceEnabled: true,
  audioDuckingEnabled: true,
  focusModeDefault: false,
  focusIntroEnabled: true,
  skipRpePrompt: false,
  defaultRestSeconds: 90,
  barbellWeightKg: 20,
  unit: 'kg',
  theme: 'light',
  currentWeek: 'A',
  heavyLightConfig: normalizeHeavyLightConfig(),
  heavyCompoundOnly: true,
  separateTemplateWeights: false,
  aiCoachAdvice: [],
  bodyWeightEntries: [],
  alternateHeavyLightDefault: false,
  mobilityLength: 'standard',
  mobilityAutoAdvanceSeconds: 4,
  mobilityEquipment: {
    band: false,
    wall: true,
    pullupBar: false,
    machine: false
  }
};
const corruptKeys = new Set<string>();

function safeSetItem(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (e) {
    console.error(`Failed to write localStorage key "${key}"`, e);
    return false;
  }
}

function safeRemoveItem(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore storage removal errors
  }
}

function safeJsonParse(raw: string): unknown {
  return JSON.parse(raw, (key, value) => {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      return undefined;
    }
    return value;
  });
}

function lookupCatalog(id: unknown): CatalogExerciseItem | undefined {
  if (typeof id !== 'string' || !id) return undefined;
  return Object.hasOwn(EXERCISE_CATALOG, id) ? EXERCISE_CATALOG[id] : undefined;
}

const ALLOWED_IMPORT_SETTINGS_KEYS = new Set<keyof AppSettings>([
  'soundEnabled',
  'vibrationEnabled',
  'voiceEnabled',
  'audioDuckingEnabled',
  'focusModeDefault',
  'focusIntroEnabled',
  'skipRpePrompt',
  'defaultRestSeconds',
  'barbellWeightKg',
  'unit',
  'theme',
  'currentWeek',
  'gymProfile',
  'activeProgram',
  'heavyLightConfig',
  'heavyCompoundOnly',
  'separateTemplateWeights',
  'aiCoachAdvice',
  'bodyWeightEntries',
  'bodyWeightGoal',
  'alternateHeavyLightDefault',
  'dumbbellStepKg',
  'mobilityLength',
  'mobilityAutoAdvanceSeconds',
  'mobilityEquipment',
  'lastBackupAt',
  'reminderDismissedAt'
]);

function sanitizeImportedSettings(raw: Record<string, unknown>): AppSettings {
  const cleaned: Record<string, unknown> = {};
  for (const key of ALLOWED_IMPORT_SETTINGS_KEYS) {
    if (Object.hasOwn(raw, key) && raw[key] !== undefined) {
      cleaned[key] = raw[key];
    }
  }
  return {
    ...DEFAULT_SETTINGS,
    ...(cleaned as Partial<AppSettings>),
    theme: 'light',
    separateTemplateWeights: cleaned.separateTemplateWeights === true,
    focusIntroEnabled: cleaned.focusIntroEnabled !== false,
    skipRpePrompt: cleaned.skipRpePrompt === true,
    aiCoachAdvice: normalizeCoachAdvice(cleaned.aiCoachAdvice),
    bodyWeightEntries: normalizeBodyWeights(cleaned.bodyWeightEntries),
    bodyWeightGoal: normalizeBodyWeightGoal(cleaned.bodyWeightGoal),
    alternateHeavyLightDefault: cleaned.alternateHeavyLightDefault === true,
    heavyLightConfig: normalizeHeavyLightConfig((cleaned as Partial<AppSettings>).heavyLightConfig)
  };
}

function isValidCustomExercise(raw: unknown): raw is CatalogExerciseItem {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const obj = raw as Record<string, unknown>;
  return (
    typeof obj.id === 'string' &&
    obj.id.trim().length > 0 &&
    typeof obj.name === 'string' &&
    obj.name.trim().length > 0 &&
    typeof obj.category === 'string' &&
    typeof obj.equipment === 'string'
  );
}

function preserveCorruptValue(key: string) {
  if (!corruptKeys.has(key)) return;
  try {
    const raw = localStorage.getItem(key);
    if (raw == null) return;
    const prefix = `ironforge_corrupt_${key}_`;
    for (let i = 0; i < localStorage.length; i += 1) if (localStorage.key(i)?.startsWith(prefix)) return;
    const archiveKey = `${prefix}${Date.now()}`;
    if (safeSetItem(archiveKey, raw)) {
      console.warn(`Preserved corrupt localStorage value: ${key}`);
    }
  } catch {
    // Best-effort archival should never abort primary save
  }
}

function cloneDefaultTemplates(): WorkoutTemplate[] {
  return JSON.parse(JSON.stringify(DEFAULT_TEMPLATES));
}

export function migrateExercise(rawEx: any): Exercise {
  if (!rawEx || typeof rawEx !== 'object') {
    return {
      id: 'ex-' + Date.now(),
      name: 'Упражнение',
      category: 'Chest',
      equipment: 'barbell',
      animationType: 'bench-press',
      targetSets: 3,
      minReps: 8,
      maxReps: 12,
      weightStep: 2.5,
      currentWeight: 50,
      restSeconds: 90,
      alternatives: ['db-bench-press', 'hammer-chest-press'],
      history: []
    };
  }

  const catalogItem = lookupCatalog(rawEx.id);
  const category = catalogItem?.category || normalizeMuscleCategory(rawEx.category);
  const equipment = catalogItem?.equipment || normalizeEquipment(rawEx.equipment, rawEx.name);
  const exerciseId = rawEx.id || ('ex-' + Date.now());

  const history = Array.isArray(rawEx.history) ? rawEx.history : [];
  const trackingMode = rawEx.trackingMode || catalogItem?.trackingMode || (exerciseId === 'plank' ? 'duration' : 'reps');
  const stored1RM = typeof rawEx.estimated1RM === 'number' && Number.isFinite(rawEx.estimated1RM) && rawEx.estimated1RM > 0
    ? Math.round(rawEx.estimated1RM * 10) / 10
    : resolveExercise1RM({ estimated1RM: undefined, history, trackingMode });
  const latestModeWeight = (mode: DayType): number | undefined => {
    const rawVal = mode === 'heavy' ? rawEx.heavyWeight : rawEx.lightWeight;
    if (typeof rawVal === 'number' && Number.isFinite(rawVal) && rawVal >= 0) return roundWeight(rawVal);
    const session = history.filter((s: any) => s && s.dayType === mode && s.phase !== 'deload' && isValidExerciseSession(s)).at(-1);
    if (!session) return undefined;
    return extractWorkingWeightFromSets(session.sets || []) ?? (session.weight > 0 ? roundWeight(session.weight) : undefined);
  };

  return {
    id: exerciseId,
    name: rawEx.name || catalogItem?.name || 'Упражнение',
    category,
    equipment,
    animationType: resolveAnimationType(category, catalogItem?.animationType, rawEx.animationType),
    gifUrl: catalogItem?.gifUrl || rawEx.gifUrl,
    technique: resolveTechnique(category, catalogItem?.technique, rawEx.technique),
    alternatives: resolveAlternatives(exerciseId, category, catalogItem?.alternatives, rawEx.alternatives),
    weekVariant: rawEx.weekVariant || 'both',
    supersetGroupId: rawEx.supersetGroupId,
    targetSets: Number(rawEx.targetSets) || catalogItem?.defaultSets || 3,
    minReps: trackingMode === 'duration' ? 0 : Number(rawEx.minReps) || catalogItem?.minReps || 8,
    maxReps: trackingMode === 'duration' ? 0 : Number(rawEx.maxReps) || catalogItem?.maxReps || 12,
    weightStep: rawEx.weightStep !== undefined ? Number(rawEx.weightStep) : (catalogItem?.weightStep ?? 2.5),
    currentWeight: rawEx.currentWeight !== undefined
      ? Number(rawEx.currentWeight)
      : (catalogItem?.defaultWeight ?? 50),
    manualWeightUpdatedAt: Number.isFinite(rawEx.manualWeightUpdatedAt) ? rawEx.manualWeightUpdatedAt : undefined,
    estimated1RM: stored1RM,
    estimated1RMUpdatedAt: Number.isFinite(rawEx.estimated1RMUpdatedAt) ? rawEx.estimated1RMUpdatedAt : undefined,
    heavyWeight: latestModeWeight('heavy'),
    heavyWeightUpdatedAt: Number.isFinite(rawEx.heavyWeightUpdatedAt) ? rawEx.heavyWeightUpdatedAt : undefined,
    lightWeight: latestModeWeight('light'),
    lightWeightUpdatedAt: Number.isFinite(rawEx.lightWeightUpdatedAt) ? rawEx.lightWeightUpdatedAt : undefined,
    restSeconds: Number(rawEx.restSeconds) || catalogItem?.restSeconds || 90,
    trackingMode,
    defaultDurationSeconds: trackingMode === 'duration' ? (Number(rawEx.defaultDurationSeconds) || catalogItem?.defaultDurationSeconds || 45) : Number(rawEx.defaultDurationSeconds) || catalogItem?.defaultDurationSeconds,
    cardioIntensity: rawEx.cardioIntensity || catalogItem?.cardioIntensity,
    isCounterweight: rawEx.isCounterweight ?? catalogItem?.isCounterweight,
    unilateral: rawEx.unilateral ?? catalogItem?.unilateral,
    coachNote: typeof rawEx.coachNote === 'string' && rawEx.coachNote.trim() ? rawEx.coachNote.trim() : undefined,
    notes: rawEx.notes,
    history
  };
}

export function migrateTemplatesList(templates: any[]): WorkoutTemplate[] {
  if (!Array.isArray(templates) || templates.length === 0) {
    return cloneDefaultTemplates();
  }
  const validTemplates = templates.filter(t => t && typeof t === 'object');
  if (validTemplates.length < templates.length) {
    corruptKeys.add(STORAGE_KEYS.TEMPLATES);
  }
  if (validTemplates.length === 0) {
    return cloneDefaultTemplates();
  }
  return validTemplates.map(t => ({
    id: t.id || ('template-' + Date.now()),
    name: workoutNameLabel(t.name || 'Программа тренировок'),
    description: t.description || '',
    icon: t.icon || 'Flame',
    weekVariant: t.weekVariant || 'all',
    scheduledDays: Array.isArray(t.scheduledDays) ? t.scheduledDays : undefined,
    exercises: Array.isArray(t.exercises) ? t.exercises.map(migrateExercise) : [],
    archivedExercises: Array.isArray(t.archivedExercises) ? t.archivedExercises.map(migrateExercise) : undefined
  }));
}

export function migrateActiveSession(workout: any): ActiveWorkout | null {
  if (!workout || !Array.isArray(workout.exercises)) return null;

  const migratedExercises = workout.exercises.map((rawEx: any) => {
    const catalogItem = lookupCatalog(rawEx.exerciseId || rawEx.id);
    const category = catalogItem?.category || normalizeMuscleCategory(rawEx.category);
    const equipment = catalogItem?.equipment || normalizeEquipment(rawEx.equipment, rawEx.name);
    const exerciseId = rawEx.exerciseId || rawEx.id || ('ex-' + Date.now());

    return {
      exerciseId,
      name: rawEx.name || catalogItem?.name || 'Упражнение',
      category,
      equipment,
      animationType: resolveAnimationType(category, catalogItem?.animationType, rawEx.animationType),
      gifUrl: catalogItem?.gifUrl || rawEx.gifUrl,
      technique: resolveTechnique(category, catalogItem?.technique, rawEx.technique),
      alternatives: resolveAlternatives(exerciseId, category, catalogItem?.alternatives, rawEx.alternatives),
      supersetGroupId: rawEx.supersetGroupId,
      targetSets: Number(rawEx.targetSets) || catalogItem?.defaultSets || 3,
      minReps: Number(rawEx.minReps ?? catalogItem?.minReps ?? 8),
      maxReps: Number(rawEx.maxReps ?? catalogItem?.maxReps ?? 12),
      weightStep: rawEx.weightStep !== undefined ? Number(rawEx.weightStep) : (catalogItem?.weightStep ?? 2.5),
      targetWeight: rawEx.targetWeight !== undefined ? Number(rawEx.targetWeight) : (catalogItem?.defaultWeight ?? 50),
      restSeconds: Number(rawEx.restSeconds) || catalogItem?.restSeconds || 90,
      trackingMode: rawEx.trackingMode || catalogItem?.trackingMode || 'reps',
      defaultDurationSeconds: Number(rawEx.defaultDurationSeconds) || catalogItem?.defaultDurationSeconds,
      cardioIntensity: rawEx.cardioIntensity || catalogItem?.cardioIntensity,
      isCounterweight: rawEx.isCounterweight ?? catalogItem?.isCounterweight,
      unilateral: rawEx.unilateral ?? catalogItem?.unilateral,
      coachNote: typeof rawEx.coachNote === 'string' ? rawEx.coachNote : undefined,
      discomfort: typeof rawEx.discomfort === 'boolean' ? rawEx.discomfort : undefined,
      discomfortNote: typeof rawEx.discomfortNote === 'string' ? rawEx.discomfortNote : undefined,
      swappedFromId: typeof rawEx.swappedFromId === 'string' ? rawEx.swappedFromId : undefined,
      categoryAdjusted: typeof rawEx.categoryAdjusted === 'boolean' ? rawEx.categoryAdjusted : undefined,
      historySessions: Array.isArray(rawEx.historySessions)
        ? rawEx.historySessions.filter((session: unknown) =>
          session != null && typeof session === 'object' && 'date' in session && typeof session.date === 'string')
        : undefined,
      sets: Array.isArray(rawEx.sets) ? rawEx.sets : [],
      recommendation: rawEx.recommendation || {
        decision: 'FIRST_SESSION',
        nextWeight: Number(rawEx.targetWeight ?? catalogItem?.defaultWeight ?? 50),
        targetRepRange: `${rawEx.minReps ?? catalogItem?.minReps ?? 8}-${rawEx.maxReps ?? catalogItem?.maxReps ?? 12}`,
        badgeText: '🏁 Базовый цикл',
        badgeColor: 'blue',
        analysis: 'Тренировка в штатном режиме прогрессии.',
        suggestedAction: 'Выполняйте подход с контролем техники.',
        consecutivePlateauCount: 0
      },
      previousPerformance: rawEx.previousPerformance
    };
  });

  // Add the default trial to exercises that have not yet started in saved sessions.
  migratedExercises.forEach((ex: any, index: number) => {
    if (ex.sets.some((set: any) => set.completed || set.type === 'warmup' || set.isWarmup)) return;
    if (shouldCreateTrialSet(ex)) {
      ex.sets.unshift(createTrialSet(ex, `trial-${workout.startTime || Date.now()}-${index}`));
    }
  });

  return {
    templateId: workout.templateId || 'custom',
    templateName: workoutNameLabel(workout.templateName || 'Тренировка'),
    readiness: (workout.readiness as ReadinessLevel) || 'optimal',
    dayType: workout.dayType === 'heavy' || workout.dayType === 'light' ? workout.dayType : undefined,
    workoutMode: workout.workoutMode === 'calibration' || workout.workoutMode === 'standard' ? workout.workoutMode : undefined,
    startTime: Number(workout.startTime) || Date.now(),
    cycleWeek: workout.cycleWeek,
    cyclePhase: workout.cyclePhase,
    warmup: workout.warmup,
    stretch: workout.stretch,
    exercises: migratedExercises
  };
}

export function extractWorkingWeightFromSets(
  sets: { completed?: boolean; reps: number; type?: string; isWarmup?: boolean; weight: number }[]
): number | undefined {
  const workingSets = sets.filter(s => s.completed !== false && s.reps > 0 && s.type !== 'warmup' && !s.isWarmup && s.type !== 'dropset');
  const topWorkingWeight = workingSets.reduce((top, set) => Math.max(top, set.weight), 0);
  const actualWeight = workingSets.filter(s => s.weight >= topWorkingWeight - 0.01).at(-1)?.weight;
  if (actualWeight != null) return roundWeight(actualWeight);
  return undefined;
}

export function deriveExerciseHistoryFromCompletedWorkouts(
  exerciseId: string,
  history: CompletedWorkout[],
  templateSessions?: ExerciseSession[],
  templateId?: string
): ExerciseSession[] {
  const result: ExerciseSession[] = [];
  const historyWorkoutIds = new Set<string>();

  const sortedHistory = [...history].sort((a, b) => a.endTime - b.endTime);
  for (const workout of sortedHistory) {
    historyWorkoutIds.add(workout.id);
    if (workout.workoutMode === 'calibration' || (templateId && workout.templateId !== templateId)) continue;
    const completedEx = workout.exercises.find(e => e.exerciseId === exerciseId);
    if (!completedEx || !hasValidCompletedSet(completedEx)) continue;

    const workingSets = completedEx.sets.filter(s => isValidCompletedSet(s, completedEx.trackingMode));
    const totalVol = workingSets.reduce((sum, s) => sum + (s.weight || 0) * (s.reps || 0), 0);
    const totalDuration = workingSets.reduce((sum, s) => sum + (s.durationSeconds || 0), 0);
    const maxSet1RM = calculateSessionEpley1RM(completedEx.sets, completedEx.trackingMode);

    result.push({
      id: 'derived-' + workout.id + '-' + completedEx.exerciseId,
      workoutId: workout.id,
      templateId: workout.templateId,
      targetDurationSeconds: completedEx.targetDurationSeconds,
      date: new Date(workout.endTime).toISOString(),
      targetSets: completedEx.targetSets,
      minReps: completedEx.minReps,
      maxReps: completedEx.maxReps,
      weight: roundWeight(completedEx.workingWeight),
      sets: completedEx.sets.map(s => ({ ...s, weight: roundWeight(s.weight), completed: s.completed !== false })),
      totalVolume: Math.round(totalVol),
      totalDurationSeconds: totalDuration || undefined,
      estimated1RM: maxSet1RM,
      progressionNote: completedEx.progression?.badgeText,
      phase: workout.cyclePhase === 'deload' ? 'deload' : undefined,
      dayType: workout.dayType,
      decision: workout.cyclePhase === 'deload' ? undefined : completedEx.progression?.decision
    });
  }

  if (templateSessions && templateSessions.length > 0) {
    for (const session of templateSessions) {
      if (!isValidExerciseSession(session) || (templateId && session.templateId !== templateId)) continue;
      if (!session.workoutId || !historyWorkoutIds.has(session.workoutId)) {
        result.push(session);
      }
    }
  }

  result.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  return result;
}

export function compactTemplatesExerciseHistory(
  templates: WorkoutTemplate[],
  history: CompletedWorkout[],
  keepWindow: number = TEMPLATE_HISTORY_KEEP
): void {
  const historyWorkoutIds = new Set(history.map(w => w.id));
  for (const template of templates) {
    for (const exercise of template.exercises) {
      if (!Array.isArray(exercise.history) || exercise.history.length <= keepWindow) {
        continue;
      }

      const legacySessions: ExerciseSession[] = [];
      const syncedSessions: ExerciseSession[] = [];

      for (const session of exercise.history) {
        if (session.workoutId && historyWorkoutIds.has(session.workoutId)) {
          syncedSessions.push(session);
        } else {
          legacySessions.push(session);
        }
      }

      if (syncedSessions.length > keepWindow) {
        const keptSynced = syncedSessions.slice(-keepWindow);
        const combined = [...legacySessions, ...keptSynced];
        combined.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
        exercise.history = combined;
      }
    }
  }
}

export function isValidCompletedWorkout(item: any): item is CompletedWorkout {
  return Boolean(
    item &&
    typeof item === 'object' &&
    typeof item.id === 'string' &&
    typeof item.endTime === 'number' &&
    Array.isArray(item.exercises)
  );
}

export function partitionRawHistory(raw: string | null): { valid: CompletedWorkout[]; rejected: any[] } {
  if (!raw) return { valid: [], rejected: [] };
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return { valid: [], rejected: [] };
    const valid: CompletedWorkout[] = [];
    const rejected: any[] = [];
    for (const item of parsed) {
      if (isValidCompletedWorkout(item)) {
        valid.push(item);
      } else {
        rejected.push(item);
      }
    }
    return { valid, rejected };
  } catch {
    corruptKeys.add(STORAGE_KEYS.HISTORY);
    console.warn('Failed to load history');
    return { valid: [], rejected: [] };
  }
}

function syncExerciseStateFromHistory(exercise: Exercise, allSessions: ExerciseSession[]): void {
  const nonDeload = allSessions.filter(s => s.phase !== 'deload' && s.progressionNote !== 'Разгрузочная неделя');
  const exempt = isModeWeightExempt(exercise);

  if (hasNewerManualWeight(exercise.manualWeightUpdatedAt, allSessions)) return;
  if (!hasNewerManualWeight(exercise.estimated1RMUpdatedAt, allSessions)) {
    exercise.estimated1RM = resolveExercise1RM({ ...exercise, estimated1RM: undefined, history: allSessions });
  }

  const latestWeightFor = (predicate: (s: ExerciseSession) => boolean): number | undefined => {
    const latest = nonDeload.filter(predicate).at(-1);
    if (!latest) return undefined;
    return extractWorkingWeightFromSets(latest.sets || []) ?? (latest.weight ? roundWeight(latest.weight) : undefined);
  };

  for (const mode of ['heavy', 'light'] as const) {
    if (!hasNewerManualWeight(exercise[`${mode}WeightUpdatedAt`], allSessions.filter(s => s.dayType === mode))) {
      exercise[`${mode}Weight`] = latestWeightFor(s => s.dayType === mode);
    }
  }

  const latestNormalWeight = latestWeightFor(s => !s.dayType || exempt);
  if (latestNormalWeight != null) {
    exercise.currentWeight = roundWeight(latestNormalWeight);
  }
}

export function prepareExerciseForWorkout(exercise: Exercise, history: CompletedWorkout[], templateId?: string): Exercise {
  const sessions = deriveExerciseHistoryFromCompletedWorkouts(exercise.id, history, exercise.history, templateId);
  if (!sessions.length) return templateId ? { ...exercise, history: [] } : exercise;
  const prepared = { ...exercise, history: sessions };
  syncExerciseStateFromHistory(prepared, sessions);
  return prepared;
}

export const storageService = {
  deriveExerciseHistory(exerciseId: string, templateSessions?: ExerciseSession[], templateId?: string): ExerciseSession[] {
    return deriveExerciseHistoryFromCompletedWorkouts(exerciseId, this.getHistory(), templateSessions, templateId);
  },

  getTemplates(): WorkoutTemplate[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.TEMPLATES);
      if (data) {
        const parsed = JSON.parse(data);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return migrateTemplatesList(parsed);
        }
      }
    } catch {
      corruptKeys.add(STORAGE_KEYS.TEMPLATES);
      console.warn('Failed to parse templates from storage');
    }
    // Empty until user picks a program — return [] so Home shows setup wizard
    return [];
  },

  saveTemplates(templates: WorkoutTemplate[]): boolean {
    preserveCorruptValue(STORAGE_KEYS.TEMPLATES);
    const ok = safeSetItem(STORAGE_KEYS.TEMPLATES, JSON.stringify(templates));
    if (ok) {
      safeSetItem('ironforge_templates_version', TEMPLATES_VERSION);
    }
    return ok;
  },

  saveAiCoachState(templates: WorkoutTemplate[], program: ActiveProgram | null, settings: AppSettings): boolean {
    const keys = [STORAGE_KEYS.TEMPLATES, STORAGE_KEYS.SETTINGS, STORAGE_KEYS.ACTIVE_PROGRAM];
    const previous = keys.map(key => localStorage.getItem(key));
    try {
      localStorage.setItem(keys[0], JSON.stringify(templates));
      localStorage.setItem(keys[1], JSON.stringify({ ...settings, activeProgram: program }));
      if (program) localStorage.setItem(keys[2], JSON.stringify(program));
      else localStorage.removeItem(keys[2]);
      return true;
    } catch (error) {
      keys.forEach((key, index) => {
        const value = previous[index];
        if (value === null) safeRemoveItem(key);
        else safeSetItem(key, value);
      });
      console.error('Failed to save AI coach changes', error);
      return false;
    }
  },

  getHistory(): CompletedWorkout[] {
    const raw = localStorage.getItem(STORAGE_KEYS.HISTORY);
    return partitionRawHistory(raw).valid;
  },

  updateCompletedWorkout(id: string, next: CompletedWorkout): boolean {
    const rawHistory = localStorage.getItem(STORAGE_KEYS.HISTORY);
    if (!rawHistory) return false;
    const { valid: history, rejected } = partitionRawHistory(rawHistory);

    const workoutIndex = history.findIndex(w => w.id === id);
    if (workoutIndex === -1) return false;

    const existingWorkout = history[workoutIndex];
    if (!next || !Array.isArray(next.exercises)) return false;

    if (next.exercises.length !== existingWorkout.exercises.length) return false;
    for (let i = 0; i < next.exercises.length; i += 1) {
      if (next.exercises[i].exerciseId !== existingWorkout.exercises[i].exerciseId) return false;
      if (!Array.isArray(next.exercises[i].sets) || next.exercises[i].sets.length !== existingWorkout.exercises[i].sets.length) {
        return false;
      }
    }

    const previousTemplates = localStorage.getItem(STORAGE_KEYS.TEMPLATES);
    const previousHistory = rawHistory;

    let totalVolumeKg = 0;
    let totalSets = 0;
    let totalCardioSeconds = 0;

    const updatedExercises = next.exercises.map((nextEx, exIdx) => {
      const existingEx = existingWorkout.exercises[exIdx];
      const sanitizedSets = nextEx.sets.map((s, setIdx) => {
        const origSet = existingEx.sets[setIdx];
        const weight = roundWeight(sanitizeNumber(s.weight, 1000));
        const reps = Math.round(sanitizeNumber(s.reps, 500));
        const rpe = s.rpe != null ? Math.min(10, Math.max(6, sanitizeNumber(s.rpe, 10))) : undefined;
        return {
          ...origSet,
          weight,
          reps,
          rpe
        };
      });

      const actualWeight = extractWorkingWeightFromSets(sanitizedSets);
      const workingWeight = actualWeight ?? roundWeight(sanitizeNumber(nextEx.workingWeight ?? existingEx.workingWeight, 1000));

      const workingSets = sanitizedSets.filter(s => s.completed !== false && !s.isWarmup && s.type !== 'warmup');
      totalVolumeKg += workingSets.reduce((sum, s) => sum + s.weight * s.reps, 0);
      totalSets += workingSets.length;
      if (nextEx.category === 'Cardio' && nextEx.trackingMode === 'duration') {
        totalCardioSeconds += workingSets.reduce((sum, s) => sum + (s.durationSeconds || 0), 0);
      }

      return {
        ...existingEx,
        workingWeight,
        sets: sanitizedSets,
        progression: existingEx.progression
      };
    });

    const updatedWorkout: CompletedWorkout = {
      ...existingWorkout,
      totalVolumeKg: Math.round(totalVolumeKg),
      totalSets,
      totalCardioSeconds: existingWorkout.totalCardioSeconds !== undefined ? totalCardioSeconds : undefined,
      warmup: next.warmup ?? existingWorkout.warmup,
      stretch: next.stretch ?? existingWorkout.stretch,
      exercises: updatedExercises
    };

    const nextHistory = [...history];
    nextHistory[workoutIndex] = updatedWorkout;

    const templates = this.getTemplates();
    const settings = this.getSettings();
    const program = this.getActiveProgram();
    templates.forEach(template => {
      template.exercises.forEach(exercise => {
        const scope = usesSeparateTemplateWeight(settings, program, templates, template.id, exercise) ? template.id : undefined;
        if (scope && scope !== updatedWorkout.templateId) return;
        const matchingSession = exercise.history.find(s => s.workoutId === id);
        const updatedEx = updatedWorkout.exercises.find(e => e.exerciseId === exercise.id);

        if (matchingSession) {
          if (updatedEx) {
            if (!hasValidCompletedSet(updatedEx)) {
              exercise.history = exercise.history.filter(s => s.workoutId !== id);
            } else {
              const workingSets = updatedEx.sets.filter(s => isValidCompletedSet(s, updatedEx.trackingMode));
              const totalVol = workingSets.reduce((sum, s) => sum + (s.weight || 0) * (s.reps || 0), 0);
              const totalDuration = workingSets.reduce((sum, s) => sum + (s.durationSeconds || 0), 0);
              const maxSet1RM = calculateSessionEpley1RM(updatedEx.sets, updatedEx.trackingMode);

              matchingSession.weight = roundWeight(updatedEx.workingWeight);
              matchingSession.sets = updatedEx.sets.map(s => ({ ...s, weight: roundWeight(s.weight), completed: s.completed !== false }));
              matchingSession.totalVolume = Math.round(totalVol);
              matchingSession.totalDurationSeconds = totalDuration || undefined;
              matchingSession.estimated1RM = maxSet1RM;
            }
            syncExerciseStateFromHistory(exercise, deriveExerciseHistoryFromCompletedWorkouts(exercise.id, nextHistory, exercise.history, scope));
          }
        } else if (updatedEx && hasValidCompletedSet(updatedEx)) {
          const workingSets = updatedEx.sets.filter(s => isValidCompletedSet(s, updatedEx.trackingMode));
          const totalVol = workingSets.reduce((sum, s) => sum + (s.weight || 0) * (s.reps || 0), 0);
          const totalDuration = workingSets.reduce((sum, s) => sum + (s.durationSeconds || 0), 0);
          const maxSet1RM = calculateSessionEpley1RM(updatedEx.sets, updatedEx.trackingMode);

          exercise.history.push({
            id: 'h-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
            workoutId: updatedWorkout.id,
            templateId: updatedWorkout.templateId,
            targetDurationSeconds: updatedEx.targetDurationSeconds,
            date: new Date(updatedWorkout.endTime).toISOString(),
            targetSets: updatedEx.targetSets,
            minReps: updatedEx.minReps,
            maxReps: updatedEx.maxReps,
            weight: roundWeight(updatedEx.workingWeight),
            sets: updatedEx.sets.map(s => ({ ...s, weight: roundWeight(s.weight), completed: s.completed !== false })),
            totalVolume: Math.round(totalVol),
            totalDurationSeconds: totalDuration || undefined,
            estimated1RM: maxSet1RM,
            progressionNote: updatedEx.progression?.badgeText,
            phase: updatedWorkout.cyclePhase === 'deload' ? 'deload' : undefined,
            dayType: updatedWorkout.dayType,
            decision: updatedWorkout.cyclePhase === 'deload' ? undefined : updatedEx.progression?.decision
          });
          exercise.history.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
          syncExerciseStateFromHistory(exercise, deriveExerciseHistoryFromCompletedWorkouts(exercise.id, nextHistory, exercise.history, scope));
        }
      });
    });

    compactTemplatesExerciseHistory(templates, nextHistory);

    try {
      preserveCorruptValue(STORAGE_KEYS.TEMPLATES);
      preserveCorruptValue(STORAGE_KEYS.HISTORY);
      localStorage.setItem(STORAGE_KEYS.TEMPLATES, JSON.stringify(templates));
      localStorage.setItem('ironforge_templates_version', TEMPLATES_VERSION);
      localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify([...nextHistory, ...rejected]));
      return true;
    } catch (error) {
      if (previousTemplates == null) localStorage.removeItem(STORAGE_KEYS.TEMPLATES);
      else localStorage.setItem(STORAGE_KEYS.TEMPLATES, previousTemplates);
      if (previousHistory == null) localStorage.removeItem(STORAGE_KEYS.HISTORY);
      else localStorage.setItem(STORAGE_KEYS.HISTORY, previousHistory);
      throw error;
    }
  },

  updateCompletedWorkoutMobility(
    id: string,
    kind: 'warmup' | 'stretch',
    record: import('../types').MobilityCompletionRecord
  ): CompletedWorkout | null {
    const rawHistory = localStorage.getItem(STORAGE_KEYS.HISTORY);
    const { valid: history, rejected } = partitionRawHistory(rawHistory);
    const workoutIndex = history.findIndex(w => w.id === id);
    if (workoutIndex === -1) return null;
    const updated: CompletedWorkout = { ...history[workoutIndex], [kind]: record };
    const nextHistory = [...history];
    nextHistory[workoutIndex] = updated;
    preserveCorruptValue(STORAGE_KEYS.HISTORY);
    if (!safeSetItem(STORAGE_KEYS.HISTORY, JSON.stringify([...nextHistory, ...rejected]))) {
      return null;
    }
    return updated;
  },

  deleteCompletedWorkout(id: string): boolean {
    const rawHistory = localStorage.getItem(STORAGE_KEYS.HISTORY);
    if (!rawHistory) return false;
    const { valid: history, rejected } = partitionRawHistory(rawHistory);

    const workoutIndex = history.findIndex(w => w.id === id);
    if (workoutIndex === -1) return false;

    const previousTemplates = localStorage.getItem(STORAGE_KEYS.TEMPLATES);
    const previousHistory = rawHistory;

    const nextHistory = history.filter(w => w.id !== id);
    const templates = this.getTemplates();
    const settings = this.getSettings();
    const program = this.getActiveProgram();

    templates.forEach(template => {
      template.exercises.forEach(exercise => {
        const scope = usesSeparateTemplateWeight(settings, program, templates, template.id, exercise) ? template.id : undefined;
        const hasSession = exercise.history.some(s => s.workoutId === id);
        if (hasSession) {
          exercise.history = exercise.history.filter(s => s.workoutId !== id);
          syncExerciseStateFromHistory(exercise, deriveExerciseHistoryFromCompletedWorkouts(exercise.id, nextHistory, exercise.history, scope));
        }
      });
    });

    compactTemplatesExerciseHistory(templates, nextHistory);

    try {
      preserveCorruptValue(STORAGE_KEYS.TEMPLATES);
      preserveCorruptValue(STORAGE_KEYS.HISTORY);
      localStorage.setItem(STORAGE_KEYS.TEMPLATES, JSON.stringify(templates));
      localStorage.setItem('ironforge_templates_version', TEMPLATES_VERSION);
      localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify([...nextHistory, ...rejected]));
      return true;
    } catch (error) {
      if (previousTemplates == null) localStorage.removeItem(STORAGE_KEYS.TEMPLATES);
      else localStorage.setItem(STORAGE_KEYS.TEMPLATES, previousTemplates);
      if (previousHistory == null) localStorage.removeItem(STORAGE_KEYS.HISTORY);
      else localStorage.setItem(STORAGE_KEYS.HISTORY, previousHistory);
      throw error;
    }
  },

  saveCompletedWorkout(workout: CompletedWorkout) {
    const recordedWorkout: CompletedWorkout = {
      ...workout,
      exercises: workout.exercises.map(exercise => ({
        ...exercise,
        workingWeight: roundWeight(exercise.workingWeight),
        sets: exercise.sets.map(set => ({ ...set, weight: roundWeight(set.weight) }))
      }))
    };
    const rawHistory = localStorage.getItem(STORAGE_KEYS.HISTORY);
    const { valid: history, rejected } = partitionRawHistory(rawHistory);
    if (history.some(existing => existing.id === workout.id)) return;
    const previousTemplates = localStorage.getItem(STORAGE_KEYS.TEMPLATES);
    const previousHistory = rawHistory;
    history.unshift(recordedWorkout);
    let templates = this.getTemplates();
    const workoutTemplate = templates.find(t => t.id === workout.templateId);
    const settings = this.getSettings();
    const currentProg = this.getActiveProgram();
    if (workout.workoutMode === 'calibration' && templates.length) {
      const calibrationInputs: CalibrationInput[] = [];
      recordedWorkout.exercises.forEach(completedEx => {
        if (!hasValidCompletedSet(completedEx)) return;
        const mapping = TRANSFER_MAP[completedEx.exerciseId];
        if (!mapping) return;
        const workingSets = completedEx.sets.filter(s => isValidCompletedSet(s, completedEx.trackingMode) && s.type !== 'dropset');
        let bestSet: { weight: number; reps: number; rpe?: number; score: number } | null = null;
        for (const s of workingSets) {
          const score = calculateCalibrated1RM(s.weight || 0, s.reps || 0, s.rpe);
          if (score > 0 && (!bestSet || score > bestSet.score)) {
            bestSet = { weight: s.weight, reps: s.reps, rpe: s.rpe, score };
          }
        }
        if (bestSet) {
          calibrationInputs.push({
            pattern: mapping.pattern,
            exerciseId: completedEx.exerciseId,
            weight: bestSet.weight,
            reps: bestSet.reps,
            rpe: bestSet.rpe
          });
        }
      });
      if (calibrationInputs.length > 0) {
        templates = applyCalibrationToTemplates(templates, calibrationInputs, {
          overwriteExisting: false,
          dumbbellStepKg: settings.dumbbellStepKg
        }).templates;
      }
    } else if (templates.length) {
      recordedWorkout.exercises.forEach(completedEx => {
        if (!hasValidCompletedSet(completedEx)) return;

        const matchingExercises: Exercise[] = [];
        const source = workoutTemplate?.exercises.find(exercise => exercise.id === completedEx.exerciseId) ?? {
          id: completedEx.exerciseId, minReps: completedEx.minReps, maxReps: completedEx.maxReps
        };
        const separate = usesSeparateTemplateWeight(settings, currentProg, templates, workout.templateId, source);
        for (const template of templates) {
          if (separate && template !== workoutTemplate) continue;
          for (const candidate of template.exercises) {
            if (candidate.id === completedEx.exerciseId) {
              matchingExercises.push(candidate);
            }
          }
        }

        if (matchingExercises.length === 0 && workoutTemplate) {
          if (workoutTemplate.archivedExercises?.some(exercise => exercise.id === completedEx.exerciseId)) return;
          const catalog = EXERCISE_CATALOG[completedEx.exerciseId];
          const equipment = catalog?.equipment ?? normalizeEquipment(completedEx.equipment, completedEx.name);
          const defaultStep = getDefaultWeightStep(equipment, settings.dumbbellStepKg);
          const weightStep = completedEx.trackingMode === 'duration' || completedEx.trackingMode === 'distance'
            ? completedEx.weightStep ?? 0
            : completedEx.weightStep || defaultStep;
          const createdExercise: Exercise = {
            id: completedEx.exerciseId,
            name: completedEx.name,
            category: completedEx.category,
            equipment,
            animationType: catalog?.animationType,
            gifUrl: catalog?.gifUrl,
            technique: catalog?.technique,
            alternatives: catalog?.alternatives,
            targetSets: completedEx.targetSets,
            minReps: completedEx.minReps,
            maxReps: completedEx.maxReps,
            weightStep: catalog?.weightStep ?? weightStep,
            currentWeight: completedEx.workingWeight,
            restSeconds: catalog?.restSeconds || 60,
            trackingMode: completedEx.trackingMode || catalog?.trackingMode || 'reps',
            defaultDurationSeconds: catalog?.defaultDurationSeconds,
            cardioIntensity: catalog?.cardioIntensity,
            isCounterweight: catalog?.isCounterweight,
            unilateral: catalog?.unilateral,
            history: []
          };
          workoutTemplate.exercises.push(createdExercise);
          matchingExercises.push(createdExercise);
        }
        if (matchingExercises.length === 0) return;

        const actualWeight = extractWorkingWeightFromSets(completedEx.sets);
        const workingSets = completedEx.sets.filter(s => isValidCompletedSet(s, completedEx.trackingMode));
        const totalVol = workingSets.reduce((sum, s) => sum + (s.weight || 0) * (s.reps || 0), 0);
        const totalDuration = workingSets.reduce((sum, s) => sum + (s.durationSeconds || 0), 0);
        const maxSet1RM = calculateSessionEpley1RM(completedEx.sets, completedEx.trackingMode);

        matchingExercises.forEach((exercise, idx) => {
          const exempt = isModeWeightExempt(exercise);
          if (workout.cyclePhase !== 'deload') {
            if (actualWeight != null && (exercise.manualWeightUpdatedAt ?? 0) <= workout.endTime) {
              const weight = roundWeight(actualWeight);
              if (!workout.dayType || exempt) exercise.currentWeight = weight;
              if (workout.dayType && (exercise[`${workout.dayType}WeightUpdatedAt`] ?? 0) <= workout.endTime) {
                exercise[`${workout.dayType}Weight`] = weight;
              }
            }
          }

          exercise.history.push({
            id: 'h-' + Date.now() + '-' + idx + '-' + Math.random().toString(36).substring(2, 6),
            workoutId: workout.id,
            templateId: workout.templateId,
            targetDurationSeconds: completedEx.targetDurationSeconds,
            date: new Date(workout.endTime).toISOString(),
            targetSets: completedEx.targetSets,
            minReps: completedEx.minReps,
            maxReps: completedEx.maxReps,
            weight: roundWeight(completedEx.workingWeight),
            sets: completedEx.sets.map(s => ({ ...s, weight: roundWeight(s.weight), completed: s.completed !== false })),
            totalVolume: Math.round(totalVol),
            totalDurationSeconds: totalDuration || undefined,
            estimated1RM: maxSet1RM,
            progressionNote: completedEx.progression.badgeText,
            phase: workout.cyclePhase === 'deload' ? 'deload' : undefined,
            dayType: workout.dayType,
            decision: workout.cyclePhase === 'deload' ? undefined : completedEx.progression.decision
          });
          if (maxSet1RM > 0 && workout.cyclePhase !== 'deload') {
            const sessions = deriveExerciseHistoryFromCompletedWorkouts(exercise.id, history, exercise.history, separate ? workout.templateId : undefined);
            exercise.estimated1RM = resolveExercise1RM({ ...exercise, history: sessions });
          }
        });
      });
    }
    compactTemplatesExerciseHistory(templates, history);
    const updatedProg = workout.workoutMode !== 'calibration'
      ? trackProgramSwaps(currentProg, recordedWorkout.exercises)
      : currentProg;
    try {
      preserveCorruptValue(STORAGE_KEYS.TEMPLATES);
      preserveCorruptValue(STORAGE_KEYS.HISTORY);
      localStorage.setItem(STORAGE_KEYS.TEMPLATES, JSON.stringify(templates));
      localStorage.setItem('ironforge_templates_version', TEMPLATES_VERSION);
      localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify([...history, ...rejected]));
      if (updatedProg && updatedProg !== currentProg) {
        this.saveActiveProgram(updatedProg);
      }
      if (typeof navigator !== 'undefined' && navigator.storage?.persist) void navigator.storage.persist().catch(() => undefined);
    } catch (error) {
      if (previousTemplates == null) localStorage.removeItem(STORAGE_KEYS.TEMPLATES);
      else localStorage.setItem(STORAGE_KEYS.TEMPLATES, previousTemplates);
      if (previousHistory == null) localStorage.removeItem(STORAGE_KEYS.HISTORY);
      else localStorage.setItem(STORAGE_KEYS.HISTORY, previousHistory);
      throw error;
    }
  },

  getSettings(): AppSettings {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.SETTINGS);
      if (data) {
        const parsed = JSON.parse(data);
        return {
          ...DEFAULT_SETTINGS,
          ...parsed,
          theme: 'light',
          separateTemplateWeights: parsed?.separateTemplateWeights === true,
          focusIntroEnabled: parsed?.focusIntroEnabled !== false,
          skipRpePrompt: parsed?.skipRpePrompt === true,
          aiCoachAdvice: normalizeCoachAdvice(parsed?.aiCoachAdvice),
          bodyWeightEntries: normalizeBodyWeights(parsed?.bodyWeightEntries),
          bodyWeightGoal: normalizeBodyWeightGoal(parsed?.bodyWeightGoal),
          alternateHeavyLightDefault: parsed?.alternateHeavyLightDefault === true,
          heavyLightConfig: normalizeHeavyLightConfig(parsed?.heavyLightConfig)
        };
      }
    } catch {
      // fallback
    }
    return {
      ...DEFAULT_SETTINGS,
      heavyLightConfig: normalizeHeavyLightConfig()
    };
  },

  saveSettings(settings: AppSettings): boolean {
    return safeSetItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
  },

  getActiveWorkout(): ActiveWorkout | null {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.ACTIVE_WORKOUT);
      if (data) {
        return migrateActiveSession(JSON.parse(data));
      }
    } catch {
      //
    }
    return null;
  },

  saveActiveWorkout(workout: ActiveWorkout | null): boolean {
    if (workout === null) {
      safeRemoveItem(STORAGE_KEYS.ACTIVE_WORKOUT);
      return true;
    }
    return safeSetItem(STORAGE_KEYS.ACTIVE_WORKOUT, JSON.stringify(workout));
  },

  getCustomExercises(): CatalogExerciseItem[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.CUSTOM_EXERCISES);
      if (data) {
        const parsed = JSON.parse(data);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      //
    }
    return [];
  },

  saveCustomExercise(item: CatalogExerciseItem) {
    try {
      const customs = this.getCustomExercises();
      const existingIdx = customs.findIndex(c => c.id === item.id);
      if (existingIdx !== -1) {
        customs[existingIdx] = item;
      } else {
        customs.push(item);
      }
      localStorage.setItem(STORAGE_KEYS.CUSTOM_EXERCISES, JSON.stringify(customs));
    } catch (e) {
      console.error('Failed to save custom exercise', e);
    }
  },

  exportBackupJson(): string {
    try {
      this.saveSettings({ ...this.getSettings(), lastBackupAt: Date.now() });
    } catch (error) {
      console.warn('Failed to save backup timestamp', error);
    }
    const backup = {
      version: '1.2',
      exportDate: new Date().toISOString(),
      templates: this.getTemplates(),
      history: this.getHistory(),
      settings: this.getSettings(),
      customExercises: this.getCustomExercises(),
      activeWorkout: this.getActiveWorkout()
    };
    return JSON.stringify(backup, null, 2);
  },

  createEmergencySnapshot(): void {
    try {
      const snapshot = {
        timestamp: Date.now(),
        date: new Date().toISOString(),
        templates: localStorage.getItem(STORAGE_KEYS.TEMPLATES),
        history: localStorage.getItem(STORAGE_KEYS.HISTORY),
        settings: localStorage.getItem(STORAGE_KEYS.SETTINGS),
        activeWorkout: localStorage.getItem(STORAGE_KEYS.ACTIVE_WORKOUT),
        customExercises: localStorage.getItem(STORAGE_KEYS.CUSTOM_EXERCISES),
        templatesVersion: localStorage.getItem('ironforge_templates_version')
      };
      localStorage.setItem(STORAGE_KEYS.EMERGENCY_SNAPSHOT, JSON.stringify(snapshot));
    } catch (e) {
      console.warn('Failed to create emergency snapshot', e);
    }
  },

  hasEmergencySnapshot(): boolean {
    try {
      return !!localStorage.getItem(STORAGE_KEYS.EMERGENCY_SNAPSHOT);
    } catch {
      return false;
    }
  },

  restoreEmergencySnapshot(): boolean {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.EMERGENCY_SNAPSHOT);
      if (!raw) return false;
      const snap = safeJsonParse(raw);
      if (!snap || typeof snap !== 'object' || Array.isArray(snap)) return false;
      const rec = snap as Record<string, unknown>;
      if (typeof rec.templates === 'string') safeSetItem(STORAGE_KEYS.TEMPLATES, rec.templates);
      if (typeof rec.history === 'string') safeSetItem(STORAGE_KEYS.HISTORY, rec.history);
      if (typeof rec.settings === 'string') safeSetItem(STORAGE_KEYS.SETTINGS, rec.settings);
      if (typeof rec.activeWorkout === 'string') safeSetItem(STORAGE_KEYS.ACTIVE_WORKOUT, rec.activeWorkout);
      if (typeof rec.customExercises === 'string') safeSetItem(STORAGE_KEYS.CUSTOM_EXERCISES, rec.customExercises);
      if (typeof rec.templatesVersion === 'string') {
        safeSetItem('ironforge_templates_version', rec.templatesVersion);
      }
      return true;
    } catch (e) {
      console.error('Failed to restore emergency snapshot', e);
      return false;
    }
  },

  clearEmergencySnapshot(): void {
    safeRemoveItem(STORAGE_KEYS.EMERGENCY_SNAPSHOT);
  },

  restoreWorkoutDeletion(prevTemplatesRaw: string | null, prevHistoryRaw: string | null): boolean {
    try {
      if (prevTemplatesRaw != null) {
        if (!safeSetItem(STORAGE_KEYS.TEMPLATES, prevTemplatesRaw)) return false;
      } else {
        safeRemoveItem(STORAGE_KEYS.TEMPLATES);
      }
      if (prevHistoryRaw != null) {
        if (!safeSetItem(STORAGE_KEYS.HISTORY, prevHistoryRaw)) return false;
      } else {
        safeRemoveItem(STORAGE_KEYS.HISTORY);
      }
      return true;
    } catch {
      return false;
    }
  },

  importBackupJson(jsonString: string): boolean {
    try {
      const data = safeJsonParse(jsonString) as Record<string, unknown>;
      if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
      if (data.templates !== undefined && !Array.isArray(data.templates)) return false;
      if (data.history !== undefined && !Array.isArray(data.history)) return false;
      if (data.customExercises !== undefined && !Array.isArray(data.customExercises)) return false;
      if (data.settings !== undefined && (!data.settings || typeof data.settings !== 'object' || Array.isArray(data.settings))) return false;
      const nextTemplates = data.templates ? migrateTemplatesList(data.templates) : null;
      const nextHistory = data.history == null ? null : data.history.filter(isValidCompletedWorkout);
      if (Array.isArray(data.history) && nextHistory && nextHistory.length !== data.history.length) {
        console.warn(`Пропущено некорректных тренировок при импорте: ${data.history.length - nextHistory.length}`);
      }
      const nextActiveWorkout = data.activeWorkout === undefined ? undefined : migrateActiveSession(data.activeWorkout);
      const nextSettings = data.settings ? sanitizeImportedSettings(data.settings as Record<string, unknown>) : null;
      const nextCustomExercises = data.customExercises
        ? data.customExercises.filter(isValidCustomExercise)
        : null;
      this.createEmergencySnapshot();
      if (nextTemplates) {
        preserveCorruptValue(STORAGE_KEYS.TEMPLATES);
        if (!safeSetItem(STORAGE_KEYS.TEMPLATES, JSON.stringify(nextTemplates))) throw new Error('Quota');
        safeSetItem('ironforge_templates_version', TEMPLATES_VERSION);
      }
      if (nextHistory) {
        preserveCorruptValue(STORAGE_KEYS.HISTORY);
        if (!safeSetItem(STORAGE_KEYS.HISTORY, JSON.stringify(nextHistory))) throw new Error('Quota');
      }
      if (nextSettings) {
        if (!safeSetItem(STORAGE_KEYS.SETTINGS, JSON.stringify(nextSettings))) throw new Error('Quota');
        if (nextSettings.activeProgram) {
          safeSetItem(STORAGE_KEYS.ACTIVE_PROGRAM, JSON.stringify(nextSettings.activeProgram));
        } else {
          safeRemoveItem(STORAGE_KEYS.ACTIVE_PROGRAM);
        }
      }
      if (nextCustomExercises) {
        if (!safeSetItem(STORAGE_KEYS.CUSTOM_EXERCISES, JSON.stringify(nextCustomExercises))) throw new Error('Quota');
      }
      if (nextActiveWorkout !== undefined) {
        if (nextActiveWorkout) {
          if (!safeSetItem(STORAGE_KEYS.ACTIVE_WORKOUT, JSON.stringify(nextActiveWorkout))) throw new Error('Quota');
        } else {
          safeRemoveItem(STORAGE_KEYS.ACTIVE_WORKOUT);
        }
      }
      this.clearEmergencySnapshot();
      return true;
    } catch (e) {
      this.restoreEmergencySnapshot();
      console.error('Import failed', e);
      return false;
    }
  },

  resetAllData() {
    safeRemoveItem(STORAGE_KEYS.TEMPLATES);
    safeRemoveItem(STORAGE_KEYS.HISTORY);
    safeRemoveItem(STORAGE_KEYS.ACTIVE_WORKOUT);
    safeRemoveItem(STORAGE_KEYS.SETTINGS);
    safeRemoveItem(STORAGE_KEYS.ACTIVE_PROGRAM);
    safeRemoveItem(STORAGE_KEYS.CUSTOM_EXERCISES);
    safeSetItem('ironforge_templates_version', TEMPLATES_VERSION);
    const freshTemplates = cloneDefaultTemplates();
    safeSetItem(STORAGE_KEYS.TEMPLATES, JSON.stringify(freshTemplates));
  },

  resetTemplates(): WorkoutTemplate[] {
    const freshTemplates = cloneDefaultTemplates();
    safeSetItem(STORAGE_KEYS.TEMPLATES, JSON.stringify(freshTemplates));
    return freshTemplates;
  },

  getActiveProgram(): ActiveProgram | null {
    try {
      const normalize = (p: ActiveProgram): ActiveProgram => ({
        ...p,
        gymProfile: p.gymProfile || this.getSettings().gymProfile || 'full',
        coreSessionsPerWeek: p.coreSessionsPerWeek ?? 2,
        cardioSessionsPerWeek: p.cardioSessionsPerWeek ?? (p.goal === 'cut' ? Math.min(3, p.daysPerWeek) : p.goal === 'recomp' ? Math.min(2, p.daysPerWeek) : 0),
        alternateHeavyLight: Boolean(p.alternateHeavyLight)
      });
      const fromSettings = this.getSettings().activeProgram;
      if (fromSettings) return normalize(fromSettings);
      const raw = localStorage.getItem(STORAGE_KEYS.ACTIVE_PROGRAM);
      if (raw) return normalize(safeJsonParse(raw) as ActiveProgram);
    } catch {
      //
    }
    return null;
  },

  saveActiveProgram(program: ActiveProgram | null) {
    if (program === null) {
      safeRemoveItem(STORAGE_KEYS.ACTIVE_PROGRAM);
      this.saveSettings({ ...this.getSettings(), activeProgram: null });
      return;
    }
    safeSetItem(STORAGE_KEYS.ACTIVE_PROGRAM, JSON.stringify(program));
    this.saveSettings({ ...this.getSettings(), activeProgram: program });
  },

  applyGeneratedProgram(program: ActiveProgram, templates: WorkoutTemplate[]) {
    this.saveTemplates(templates);
    this.saveActiveProgram(program);
  }
};
