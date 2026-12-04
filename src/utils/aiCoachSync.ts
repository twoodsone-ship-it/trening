import type { ActiveProgram, AppSettings, Exercise, GymProfile, ProgramGoal, WorkoutTemplate } from '../types';
import { EXERCISE_CATALOG, getClosestFixedBarbellWeight, type CatalogExerciseItem } from '../data/exerciseCatalog';
import { isModeWeightExempt, resolveExercise1RM, roundToExerciseStep } from './heavyLight';
import { MAX_CALIBRATION_WEIGHT_KG } from './calibration';
import { isEquipmentAllowed } from './equipmentMap';
import { roundWeight } from './roundWeight';

export const AI_COACH_SAFETY_LIMITS = {
  maxWeightDeltaPct: 0.1,
  minSets: 1,
  maxSets: 6,
  minReps: 1,
  maxReps: 30,
  minBackupSlots: 3,
  maxBackupSlots: 5
} as const;

export const AI_COACH_BACKUPS_STORAGE_KEY = 'ironforge_ai_coach_backups_v1';
export const MAX_AI_COACH_BACKUPS = AI_COACH_SAFETY_LIMITS.maxBackupSlots;

export interface AiCoachExercisePatch {
  exerciseId: string;
  action?: 'add' | 'remove';
  templateId?: string;
  day?: string | number;
  heavyWeight?: unknown;
  lightWeight?: unknown;
  estimated1RM?: unknown;
  suggestedWeightKg?: number;
  suggestedSets?: number;
  suggestedRepRange?: string;
  replaceWithExerciseId?: string;
  comment?: string;
  /** Preserved invalid raw values so preview reports exact skip reasons instead of crashing */
  invalidWeightRaw?: unknown;
  invalidSetsRaw?: unknown;
  invalidRepRangeRaw?: unknown;
}

export interface AiCoachPayload {
  programNote?: string;
  deloadAction?: 'force' | 'skip' | 'auto';
  exercises: AiCoachExercisePatch[];
}

export type AiCoachChangeKind =
  | 'weight'
  | 'mode_weight'
  | 'estimated_1rm'
  | 'add'
  | 'remove'
  | 'sets'
  | 'reps'
  | 'swap'
  | 'comment'
  | 'deload'
  | 'program_note'
  | 'unknown_exercise'
  | 'empty_patch';

export interface AiCoachChangeItem {
  id: string;
  kind: AiCoachChangeKind;
  exerciseId?: string;
  exerciseName: string;
  fieldLabel: string;
  beforeLabel: string;
  afterLabel: string;
  status: 'applicable' | 'skipped';
  skipReason?: string;
  templateIndex?: number;
  exerciseIndex?: number;
  // Resolved internal apply payload
  nextWeightKg?: number;
  loadField?: 'heavyWeight' | 'lightWeight' | 'estimated1RM';
  newExercise?: Exercise;
  nextSets?: number;
  nextMinReps?: number;
  nextMaxReps?: number;
  replaceWithExerciseId?: string;
  nextComment?: string;
  deloadAction?: 'force' | 'skip' | 'auto';
  programNote?: string;
}

export interface AiCoachPreviewResult {
  payload: AiCoachPayload;
  items: AiCoachChangeItem[];
  applicableCount: number;
  skippedCount: number;
}

export interface AiCoachParseResult {
  payload: AiCoachPayload | null;
  error: string | null;
}

export interface AiCoachApplyResult {
  templates: WorkoutTemplate[];
  program: ActiveProgram | null;
  commentsCount: number;
  weightUpdatesCount: number;
  swappedCount: number;
  repOrSetUpdatesCount: number;
  deloadUpdated: boolean;
  appliedCount: number;
  skippedCount: number;
  summaryLines: string[];
  programNoteApplied?: string;
  addedCount?: number;
  removedCount?: number;
}

export interface AiCoachBackupSnapshot {
  id: string;
  createdAt: string;
  summaryLabel: string;
  templates: WorkoutTemplate[];
  program: ActiveProgram | null;
  settings: AppSettings;
}

function parseFiniteNumeric(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim().replace(',', '.');
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function parseRawRepRange(raw: string): { minReps: number; maxReps: number; validSyntax: boolean } {
  const trimmed = raw.trim();
  if (!trimmed) return { minReps: 0, maxReps: 0, validSyntax: false };

  const singleMatch = trimmed.match(/^(-?\d+)$/);
  if (singleMatch) {
    const val = Number.parseInt(singleMatch[1], 10);
    return Number.isFinite(val)
      ? { minReps: val, maxReps: val, validSyntax: true }
      : { minReps: 0, maxReps: 0, validSyntax: false };
  }

  const rangeMatch = trimmed.match(/^(-?\d+)\s*(?:[-–—]|до)\s*(-?\d+)$/i);
  if (rangeMatch) {
    const a = Number.parseInt(rangeMatch[1], 10);
    const b = Number.parseInt(rangeMatch[2], 10);
    if (!Number.isFinite(a) || !Number.isFinite(b)) {
      return { minReps: 0, maxReps: 0, validSyntax: false };
    }
    return {
      minReps: Math.min(a, b),
      maxReps: Math.max(a, b),
      validSyntax: true
    };
  }

  return { minReps: 0, maxReps: 0, validSyntax: false };
}

function sanitizeExercisePatch(raw: unknown): AiCoachExercisePatch | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = { ...(raw as Record<string, unknown>) };
  const exerciseId = typeof obj.exerciseId === 'string' ? obj.exerciseId.trim() : '';
  if (!exerciseId) return null;

  const patch: AiCoachExercisePatch = { exerciseId };
  if (obj.action === 'add' || obj.action === 'remove') patch.action = obj.action;
  if (patch.action === 'add') {
    obj.suggestedSets ??= obj.sets;
    obj.suggestedRepRange ??= obj.reps;
  }
  if (typeof obj.templateId === 'string') patch.templateId = obj.templateId.trim();
  if (typeof obj.day === 'string' || typeof obj.day === 'number') patch.day = obj.day;
  for (const key of ['heavyWeight', 'lightWeight', 'estimated1RM'] as const) {
    if (obj[key] != null && obj[key] !== '') patch[key] = obj[key];
  }

  // Unknown extra fields on obj are intentionally ignored
  if (obj.suggestedWeightKg !== undefined && obj.suggestedWeightKg !== null && obj.suggestedWeightKg !== '') {
    const numWeight = parseFiniteNumeric(obj.suggestedWeightKg);
    if (numWeight !== null) {
      patch.suggestedWeightKg = numWeight;
    } else {
      patch.invalidWeightRaw = obj.suggestedWeightKg;
    }
  }

  if (obj.suggestedSets !== undefined && obj.suggestedSets !== null && obj.suggestedSets !== '') {
    const numSets = parseFiniteNumeric(obj.suggestedSets);
    if (numSets !== null) {
      patch.suggestedSets = numSets;
    } else {
      patch.invalidSetsRaw = obj.suggestedSets;
    }
  }

  if (obj.suggestedRepRange !== undefined && obj.suggestedRepRange !== null) {
    if (typeof obj.suggestedRepRange === 'string') {
      const trimmedRange = obj.suggestedRepRange.trim();
      if (trimmedRange) patch.suggestedRepRange = trimmedRange;
    } else if (typeof obj.suggestedRepRange === 'number' && Number.isFinite(obj.suggestedRepRange)) {
      patch.suggestedRepRange = String(obj.suggestedRepRange);
    } else {
      patch.invalidRepRangeRaw = obj.suggestedRepRange;
    }
  }

  if (typeof obj.replaceWithExerciseId === 'string') {
    const trimmedSwap = obj.replaceWithExerciseId.trim();
    if (trimmedSwap) patch.replaceWithExerciseId = trimmedSwap;
  }

  if (typeof obj.comment === 'string') {
    const trimmedComment = obj.comment.trim();
    if (trimmedComment) patch.comment = trimmedComment;
  }

  return patch;
}

function* findBalancedJson(text: string): Generator<string> {
  const brackets: string[] = [];
  let start = 0;
  let quoted = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') quoted = false;
    } else if (char === '{' || char === '[') {
      if (!brackets.length) start = i;
      brackets.push(char === '{' ? '}' : ']');
    } else if (brackets.length) {
      if (char === '"') quoted = true;
      else if (char === '}' || char === ']') {
        if (brackets.pop() !== char) brackets.length = 0;
        else if (!brackets.length) yield text.slice(start, i + 1);
      }
    }
  }
}

/**
 * Parses and strictly validates AI Coach JSON response with readable error messages.
 */
export function parseAiCoachInput(rawText: string): AiCoachParseResult {
  if (!rawText || typeof rawText !== 'string' || !rawText.trim()) {
    return { payload: null, error: 'Вставьте ответ ИИ-тренера с JSON-блоком.' };
  }

  const trimmed = rawText.trim();
  const candidates: string[] = [];
  const fencedRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;
  while ((match = fencedRegex.exec(trimmed)) !== null) {
    if (match[1]) candidates.push(match[1].trim());
  }
  candidates.push(trimmed);

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }

  let sawValidJsonSyntax = false;
  let sawParseSyntaxError = false;
  let schemaError: string | null = null;

  const jsonCandidates = function* () {
    yield* candidates;
    yield* findBalancedJson(trimmed);
  };
  for (const candidate of jsonCandidates()) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(candidate);
      sawValidJsonSyntax = true;
    } catch {
      if (candidate.includes('{') || candidate.includes('[')) {
        sawParseSyntaxError = true;
      }
      continue;
    }

    if (Array.isArray(parsed)) {
      const exercises = parsed.map(sanitizeExercisePatch).filter((x): x is AiCoachExercisePatch => x !== null);
      if (exercises.length > 0) {
        return { payload: { exercises }, error: null };
      }
      schemaError = 'Массив JSON не содержит упражнений с корректным полем exerciseId.';
      continue;
    }

    if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      if (obj.exercises !== undefined && !Array.isArray(obj.exercises)) {
        schemaError = 'Поле exercises в JSON должно быть массивом.';
        continue;
      }
      const rawExercises = Array.isArray(obj.exercises) ? obj.exercises : [];
      const exercises = rawExercises.map(sanitizeExercisePatch).filter((x): x is AiCoachExercisePatch => x !== null);
      const deloadAction =
        obj.deloadAction === 'force' || obj.deloadAction === 'skip' || obj.deloadAction === 'auto'
          ? obj.deloadAction
          : undefined;
      const programNote = typeof obj.programNote === 'string' && obj.programNote.trim() ? obj.programNote.trim() : undefined;

      if (exercises.length > 0 || deloadAction || programNote) {
        return { payload: { exercises, deloadAction, programNote }, error: null };
      }

      if (rawExercises.length > 0) {
        schemaError = 'Ни одно упражнение в JSON не содержит валидного идентификатора exerciseId.';
      } else {
        schemaError = 'JSON не содержит изменений (ожидается непустой массив exercises, deloadAction или programNote).';
      }
    }
  }

  if ((!sawValidJsonSyntax || !schemaError) && sawParseSyntaxError) {
    return {
      payload: null,
      error: 'Битый JSON: не удалось разобрать скобки, запятые или кавычки. Скопируйте блок целиком без обрезания.'
    };
  }

  if (schemaError) {
    return { payload: null, error: schemaError };
  }

  return {
    payload: null,
    error: 'Не найден JSON-блок от ИИ. Вставьте весь ответ ИИ с массивом или объектом правок.'
  };
}

/**
 * Extracts a JSON block (fenced ```json ... ``` or raw array/object) from an AI coach reply.
 */
export function parseAiCoachPayload(rawText: string): AiCoachPayload | null {
  return parseAiCoachInput(rawText).payload;
}

const EQUIPMENT_LABELS: Record<string, string> = {
  barbell: 'штанга',
  'fixed-barbell': 'фиксированная штанга',
  dumbbell: 'гантели',
  cable: 'блоки',
  machine: 'тренажёр',
  bodyweight: 'собственный вес',
  cardio: 'кардио'
};

const DELOAD_ACTION_LABELS: Record<'force' | 'skip' | 'auto', string> = {
  force: 'Включить неделю разгрузки',
  skip: 'Перенести плановую разгрузку',
  auto: 'Автоматический режим разгрузки'
};

function currentDeloadLabel(program: ActiveProgram): string {
  if (program.deloadOverride === 'force') return 'Включена вручную';
  if (program.deloadOverride === 'skip') return 'Перенесена';
  return 'Авто';
}

function lookupCatalogItem(id: unknown) {
  if (typeof id !== 'string' || !id) return undefined;
  return Object.hasOwn(EXERCISE_CATALOG, id) ? EXERCISE_CATALOG[id] : undefined;
}

function buildReplacedExercise(newId: string, existing: Exercise): Exercise {
  const cat = lookupCatalogItem(newId);
  return cat ? buildCatalogExercise(cat, existing) : existing;
}

function buildCatalogExercise(cat: CatalogExerciseItem, existing?: Exercise): Exercise {
  return {
    id: cat.id,
    name: cat.name,
    category: cat.category,
    equipment: cat.equipment,
    animationType: cat.animationType,
    gifUrl: cat.gifUrl,
    technique: cat.technique,
    alternatives: cat.alternatives,
    weekVariant: existing?.weekVariant,
    supersetGroupId: existing?.supersetGroupId,
    targetSets: existing?.targetSets || cat.defaultSets,
    minReps: cat.minReps,
    maxReps: cat.maxReps,
    weightStep: cat.weightStep,
    currentWeight: cat.defaultWeight,
    restSeconds: cat.restSeconds || existing?.restSeconds || 90,
    trackingMode: cat.trackingMode || 'reps',
    defaultDurationSeconds: cat.defaultDurationSeconds,
    cardioIntensity: cat.cardioIntensity,
    isCounterweight: cat.isCounterweight,
    unilateral: cat.unilateral,
    // Always preserve manual user notes & coachNote across swaps
    notes: existing?.notes,
    coachNote: existing?.coachNote,
    history: []
  };
}

function previewLoadChange(
  exercise: Exercise,
  field: 'currentWeight' | NonNullable<AiCoachChangeItem['loadField']>,
  raw: unknown,
  base: Pick<AiCoachChangeItem, 'id' | 'exerciseId' | 'templateIndex' | 'exerciseIndex'>
): AiCoachChangeItem {
  const fieldLabel = { currentWeight: 'Вес', heavyWeight: 'Вес тяжёлого дня', lightWeight: 'Вес лёгкого дня', estimated1RM: 'Расчётный 1RM' }[field];
  const before = (field === 'estimated1RM' ? resolveExercise1RM(exercise) : exercise[field]) ?? exercise.currentWeight;
  const item: AiCoachChangeItem = {
    ...base, fieldLabel, exerciseName: exercise.name, beforeLabel: `${before} кг`, afterLabel: String(raw), status: 'skipped',
    kind: field === 'currentWeight' ? 'weight' : field === 'estimated1RM' ? 'estimated_1rm' : 'mode_weight',
    loadField: field === 'currentWeight' ? undefined : field
  };
  const value = parseFiniteNumeric(raw);
  if (value === null) return { ...item, skipReason: 'Некорректное числовое значение веса' };
  if (exercise.trackingMode === 'duration' || exercise.trackingMode === 'distance' || exercise.category === 'Cardio') {
    return { ...item, skipReason: 'Вес не применяется для кардио и упражнений на время' };
  }
  if (value < 0 || value > MAX_CALIBRATION_WEIGHT_KG || (field === 'estimated1RM' && value === 0)) {
    return { ...item, skipReason: `Вес вне допустимого диапазона (0–${MAX_CALIBRATION_WEIGHT_KG} кг)` };
  }
  const fixed = exercise.equipment === 'fixed-barbell';
  if (!fixed && exercise.weightStep <= 0 && !exercise.isCounterweight) {
    return { ...item, skipReason: 'У упражнения без шага веса изменение веса отключено' };
  }
  const step = fixed && field === 'currentWeight' ? 2.5 : exercise.weightStep > 0 ? exercise.weightStep : 1;
  const snapped = fixed && field !== 'estimated1RM'
    ? getClosestFixedBarbellWeight(value)
    : roundToExerciseStep(value, exercise.weightStep, exercise.equipment);
  const delta = Math.abs(snapped - before);
  item.afterLabel = `${snapped} кг`;
  if (delta < step - 0.001) return { ...item, skipReason: `Изменение меньше шага снаряда (${step} кг)` };
  if (before > 0 && delta > before * AI_COACH_SAFETY_LIMITS.maxWeightDeltaPct + 0.001) {
    return { ...item, skipReason: `Изменение превышает ±10% (макс. ±${roundWeight(before * 0.1)} кг от ${before} кг)` };
  }
  if (before === 0 && snapped > step + 0.001) return { ...item, skipReason: `С 0 кг допустим прирост максимум 1 шаг (${step} кг)` };
  return { ...item, status: 'applicable', nextWeightKg: snapped };
}

function previewDayChanges(
  templates: WorkoutTemplate[], program: ActiveProgram | null, payload: AiCoachPayload, gymProfile: GymProfile
): AiCoachChangeItem[] {
  const result: AiCoachChangeItem[] = [];
  const days = templates.map((template, index) => ({ template, index, exercises: [...template.exercises] }))
    .filter(({ template }) => !program || program.templateIds.includes(template.id));
  let additions = 0;
  let removals = 0;

  for (const action of ['add', 'remove'] as const) {
    payload.exercises.forEach((patch, index) => {
      if (patch.action !== action) return;
      const cat = lookupCatalogItem(patch.exerciseId);
      const identifier = patch.templateId || patch.day;
      const selected = typeof identifier === 'number'
        ? days.filter((_, position) => position + 1 === identifier)
        : identifier ? days.filter(day => day.template.id === identifier || day.template.name === identifier) : days;
      const targets = action === 'add' ? selected : selected.filter(day => day.exercises.some(ex => ex.id === patch.exerciseId));
      const item: AiCoachChangeItem = {
        id: `structure:${index}:${patch.exerciseId}`, kind: action, exerciseId: patch.exerciseId,
        exerciseName: cat?.name ?? patch.exerciseId, fieldLabel: action === 'add' ? 'Добавление' : 'Удаление',
        beforeLabel: action === 'add' ? 'Нет в плане' : 'В плане', afterLabel: action === 'add' ? 'В плане' : 'Убрать из плана',
        status: 'skipped'
      };
      if (!cat && (action === 'add' || !targets.length)) {
        result.push({ ...item, skipReason: 'Неизвестный exerciseId' });
        return;
      }
      if (!targets.length || (action === 'add' && (!identifier || targets.length !== 1))) {
        result.push({ ...item, skipReason: action === 'add' ? 'Укажите один существующий день программы' : 'Упражнение не найдено в указанном дне программы' });
        return;
      }
      for (const day of targets) {
        const row = { ...item, id: `${item.id}:${day.template.id}`, templateIndex: day.index, exerciseName: `${item.exerciseName} · ${day.template.name}` };
        if (action === 'add' && cat) {
          const sets = patch.suggestedSets ?? cat.defaultSets;
          const reps = parseRawRepRange(patch.suggestedRepRange ?? `${cat.minReps}-${cat.maxReps}`);
          let reason: string | undefined;
          if (additions >= 2) reason = 'Допустимо не больше 2 добавлений за раз';
          else if (!isEquipmentAllowed(cat.equipment, gymProfile)) reason = 'Оборудование недоступно в профиле зала';
          else if (day.exercises.some(ex => ex.id === cat.id)) reason = 'Упражнение уже есть в этом дне';
          else if (patch.invalidSetsRaw !== undefined || !Number.isInteger(sets) || sets < 1 || sets > 6) reason = 'Допустимо от 1 до 6 подходов';
          else if (cat.trackingMode !== 'duration' && (patch.invalidRepRangeRaw !== undefined || !reps.validSyntax || reps.minReps < 1 || reps.maxReps > 30)) {
            reason = 'Допустимо от 1 до 30 повторений';
          }
          if (reason) { result.push({ ...row, skipReason: reason }); continue; }
          const archived = day.template.archivedExercises?.find(ex => ex.id === cat.id);
          const newExercise = { ...(archived ?? buildCatalogExercise(cat)), targetSets: sets,
            minReps: cat.trackingMode === 'duration' ? 0 : reps.minReps, maxReps: cat.trackingMode === 'duration' ? 0 : reps.maxReps };
          day.exercises.push(newExercise);
          result.push({ ...row, status: 'applicable', newExercise, afterLabel: `${sets} подх. · ${cat.trackingMode === 'duration' ? 'на время' : `${reps.minReps}–${reps.maxReps} повт.`}` });
          additions++;
        } else if (action === 'remove') {
          const ex = day.exercises.find(exercise => exercise.id === patch.exerciseId);
          const reason = removals >= 2 ? 'Допустимо не больше 2 удалений за раз'
            : !ex || !day.template.exercises.some(exercise => exercise.id === patch.exerciseId) ? 'Упражнение не найдено в исходном дне программы'
            : day.exercises.length <= 1 ? 'Нельзя оставить день пустым' : undefined;
          if (reason) { result.push({ ...row, skipReason: reason }); continue; }
          day.exercises = day.exercises.filter(exercise => exercise !== ex);
          result.push({ ...row, status: 'applicable' });
          removals++;
        }
      }
    });
  }
  return result;
}

/**
 * Builds an explicit preview of all proposed AI changes, checking safety bounds,
 * catalog validity, muscle-group equivalence and gym-profile equipment rules.
 */
export function buildAiCoachPreview(
  templates: WorkoutTemplate[],
  program: ActiveProgram | null,
  payload: AiCoachPayload,
  options: { gymProfile?: GymProfile; currentCycleBlock?: number } = {}
): AiCoachPreviewResult {
  const gymProfile: GymProfile = options.gymProfile || program?.gymProfile || 'full';
  const items: AiCoachChangeItem[] = [];
  const patchById = new Map<string, AiCoachExercisePatch>();

  for (const patch of payload.exercises) {
    if (!patch.action) patchById.set(patch.exerciseId, patch);
  }

  const matchedExerciseIds = new Set<string>();

  templates.forEach((template, templateIndex) => {
    template.exercises.forEach((ex, exerciseIndex) => {
      const patch = patchById.get(ex.id);
      if (!patch) return;
      matchedExerciseIds.add(ex.id);

      const basePrefix = `${templateIndex}:${exerciseIndex}:${ex.id}`;
      let activeContextEx: Exercise = ex;
      let patchProducedItem = false;

      // 1. Exercise Swap validation (catalog + muscle category + gym profile equipment)
      if (patch.replaceWithExerciseId !== undefined) {
        patchProducedItem = true;
        if (patch.replaceWithExerciseId === ex.id) {
          items.push({
            id: `${basePrefix}:swap`,
            kind: 'swap',
            exerciseId: ex.id,
            exerciseName: ex.name,
            fieldLabel: 'Замена',
            beforeLabel: ex.name,
            afterLabel: 'Пропущено',
            status: 'skipped',
            skipReason: 'Указано то же самое упражнение',
            templateIndex,
            exerciseIndex
          });
        } else {
          const targetCat = lookupCatalogItem(patch.replaceWithExerciseId);
          if (!targetCat) {
            items.push({
              id: `${basePrefix}:swap`,
              kind: 'swap',
              exerciseId: ex.id,
              exerciseName: ex.name,
              fieldLabel: 'Замена',
              beforeLabel: ex.name,
              afterLabel: patch.replaceWithExerciseId,
              status: 'skipped',
              skipReason: 'Упражнения для замены нет в каталоге',
              templateIndex,
              exerciseIndex
            });
          } else if (targetCat.category !== ex.category) {
            items.push({
              id: `${basePrefix}:swap`,
              kind: 'swap',
              exerciseId: ex.id,
              exerciseName: ex.name,
              fieldLabel: 'Замена',
              beforeLabel: ex.name,
              afterLabel: targetCat.name,
              status: 'skipped',
              skipReason: `Другая группа мышц (${targetCat.category} вместо ${ex.category})`,
              templateIndex,
              exerciseIndex
            });
          } else if (!isEquipmentAllowed(targetCat.equipment, gymProfile)) {
            const equipLabel = EQUIPMENT_LABELS[targetCat.equipment] || targetCat.equipment;
            items.push({
              id: `${basePrefix}:swap`,
              kind: 'swap',
              exerciseId: ex.id,
              exerciseName: ex.name,
              fieldLabel: 'Замена',
              beforeLabel: ex.name,
              afterLabel: targetCat.name,
              status: 'skipped',
              skipReason: `Оборудование «${equipLabel}» недоступно в профиле зала`,
              templateIndex,
              exerciseIndex
            });
          } else {
            items.push({
              id: `${basePrefix}:swap`,
              kind: 'swap',
              exerciseId: ex.id,
              exerciseName: ex.name,
              fieldLabel: 'Замена',
              beforeLabel: ex.name,
              afterLabel: targetCat.name,
              status: 'applicable',
              templateIndex,
              exerciseIndex,
              replaceWithExerciseId: targetCat.id
            });
            activeContextEx = buildReplacedExercise(targetCat.id, ex);
          }
        }
      }

      const proposedLoads = {
        currentWeight: patch.invalidWeightRaw ?? patch.suggestedWeightKg,
        heavyWeight: patch.heavyWeight,
        lightWeight: patch.lightWeight,
        estimated1RM: patch.estimated1RM
      };
      for (const field of ['currentWeight', 'heavyWeight', 'lightWeight', 'estimated1RM'] as const) {
        if (proposedLoads[field] === undefined) continue;
        patchProducedItem = true;
        items.push(previewLoadChange(activeContextEx, field, proposedLoads[field], {
          id: `${basePrefix}:${field === 'currentWeight' ? 'weight' : field}`,
          exerciseId: ex.id, templateIndex, exerciseIndex
        }));
      }

      // 3. Sets limit (1..6, integer)
      if (patch.invalidSetsRaw !== undefined) {
        patchProducedItem = true;
        items.push({
          id: `${basePrefix}:sets`,
          kind: 'sets',
          exerciseId: ex.id,
          exerciseName: activeContextEx.name,
          fieldLabel: 'Подходы',
          beforeLabel: `${activeContextEx.targetSets}`,
          afterLabel: String(patch.invalidSetsRaw),
          status: 'skipped',
          skipReason: 'Некорректное количество подходов (допустимо 1–6)',
          templateIndex,
          exerciseIndex
        });
      } else if (patch.suggestedSets !== undefined) {
        patchProducedItem = true;
        const sets = patch.suggestedSets;
        if (
          !Number.isInteger(sets) ||
          sets < AI_COACH_SAFETY_LIMITS.minSets ||
          sets > AI_COACH_SAFETY_LIMITS.maxSets
        ) {
          items.push({
            id: `${basePrefix}:sets`,
            kind: 'sets',
            exerciseId: ex.id,
            exerciseName: activeContextEx.name,
            fieldLabel: 'Подходы',
            beforeLabel: `${activeContextEx.targetSets}`,
            afterLabel: `${sets}`,
            status: 'skipped',
            skipReason: `Количество подходов должно быть от ${AI_COACH_SAFETY_LIMITS.minSets} до ${AI_COACH_SAFETY_LIMITS.maxSets}`,
            templateIndex,
            exerciseIndex
          });
        } else {
          items.push({
            id: `${basePrefix}:sets`,
            kind: 'sets',
            exerciseId: ex.id,
            exerciseName: activeContextEx.name,
            fieldLabel: 'Подходы',
            beforeLabel: `${activeContextEx.targetSets} подх.`,
            afterLabel: `${sets} подх.`,
            status: 'applicable',
            templateIndex,
            exerciseIndex,
            nextSets: sets
          });
        }
      }

      // 4. Reps range limit (1..30)
      if (patch.invalidRepRangeRaw !== undefined) {
        patchProducedItem = true;
        items.push({
          id: `${basePrefix}:reps`,
          kind: 'reps',
          exerciseId: ex.id,
          exerciseName: activeContextEx.name,
          fieldLabel: 'Повторения',
          beforeLabel: `${activeContextEx.minReps}–${activeContextEx.maxReps}`,
          afterLabel: String(patch.invalidRepRangeRaw),
          status: 'skipped',
          skipReason: 'Некорректный формат повторений (ожидается диапазон 1–30)',
          templateIndex,
          exerciseIndex
        });
      } else if (patch.suggestedRepRange !== undefined) {
        patchProducedItem = true;
        if (activeContextEx.trackingMode === 'duration') {
          items.push({
            id: `${basePrefix}:reps`,
            kind: 'reps',
            exerciseId: ex.id,
            exerciseName: activeContextEx.name,
            fieldLabel: 'Повторения',
            beforeLabel: 'На время',
            afterLabel: patch.suggestedRepRange,
            status: 'skipped',
            skipReason: 'Повторения не применяются к упражнениям на время',
            templateIndex,
            exerciseIndex
          });
        } else {
          const parsedRange = parseRawRepRange(patch.suggestedRepRange);
          if (!parsedRange.validSyntax) {
            items.push({
              id: `${basePrefix}:reps`,
              kind: 'reps',
              exerciseId: ex.id,
              exerciseName: activeContextEx.name,
              fieldLabel: 'Повторения',
              beforeLabel: `${activeContextEx.minReps}–${activeContextEx.maxReps}`,
              afterLabel: patch.suggestedRepRange,
              status: 'skipped',
              skipReason: 'Некорректный формат диапазона повторений',
              templateIndex,
              exerciseIndex
            });
          } else if (
            parsedRange.minReps < AI_COACH_SAFETY_LIMITS.minReps ||
            parsedRange.maxReps > AI_COACH_SAFETY_LIMITS.maxReps
          ) {
            items.push({
              id: `${basePrefix}:reps`,
              kind: 'reps',
              exerciseId: ex.id,
              exerciseName: activeContextEx.name,
              fieldLabel: 'Повторения',
              beforeLabel: `${activeContextEx.minReps}–${activeContextEx.maxReps} повт.`,
              afterLabel: `${parsedRange.minReps}–${parsedRange.maxReps} повт.`,
              status: 'skipped',
              skipReason: `Диапазон повторений должен быть от ${AI_COACH_SAFETY_LIMITS.minReps} до ${AI_COACH_SAFETY_LIMITS.maxReps}`,
              templateIndex,
              exerciseIndex
            });
          } else {
            items.push({
              id: `${basePrefix}:reps`,
              kind: 'reps',
              exerciseId: ex.id,
              exerciseName: activeContextEx.name,
              fieldLabel: 'Повторения',
              beforeLabel: `${activeContextEx.minReps}–${activeContextEx.maxReps} повт.`,
              afterLabel: `${parsedRange.minReps}–${parsedRange.maxReps} повт.`,
              status: 'applicable',
              templateIndex,
              exerciseIndex,
              nextMinReps: parsedRange.minReps,
              nextMaxReps: parsedRange.maxReps
            });
          }
        }
      }

      // 5. Coach note (writes ONLY coachNote, never overwrites manual user notes)
      if (patch.comment !== undefined) {
        patchProducedItem = true;
        items.push({
          id: `${basePrefix}:comment`,
          kind: 'comment',
          exerciseId: ex.id,
          exerciseName: activeContextEx.name,
          fieldLabel: 'Заметка ИИ',
          beforeLabel: activeContextEx.coachNote || 'Нет заметки',
          afterLabel: patch.comment,
          status: 'applicable',
          templateIndex,
          exerciseIndex,
          nextComment: patch.comment
        });
      }

      if (!patchProducedItem) {
        items.push({
          id: `${basePrefix}:empty`,
          kind: 'empty_patch',
          exerciseId: ex.id,
          exerciseName: ex.name,
          fieldLabel: 'Рекомендация',
          beforeLabel: 'Без изменений',
          afterLabel: 'Пустые поля',
          status: 'skipped',
          skipReason: 'Нет непустых полей для изменения',
          templateIndex,
          exerciseIndex
        });
      }
    });
  });

  // Unknown exercise IDs must be visible as skipped, never silently broken or crash
  payload.exercises.forEach((patch, idx) => {
    if (!patch.action && !matchedExerciseIds.has(patch.exerciseId)) {
      const catEntry = lookupCatalogItem(patch.exerciseId);
      items.push({
        id: `unknown:${idx}:${patch.exerciseId}`,
        kind: 'unknown_exercise',
        exerciseId: patch.exerciseId,
        exerciseName: catEntry?.name || patch.exerciseId,
        fieldLabel: 'Упражнение',
        beforeLabel: 'Отсутствует в программе',
        afterLabel: 'Пропущено',
        status: 'skipped',
        skipReason: catEntry
          ? 'Упражнения нет в текущих шаблонах программы'
          : `Неизвестный идентификатор «${patch.exerciseId}»`
      });
    }
  });

  if (payload.deloadAction) {
    if (program) {
      items.push({
        id: 'program:deload',
        kind: 'deload',
        exerciseName: 'Разгрузка',
        fieldLabel: 'Разгрузка',
        beforeLabel: currentDeloadLabel(program),
        afterLabel: DELOAD_ACTION_LABELS[payload.deloadAction],
        status: 'applicable',
        deloadAction: payload.deloadAction
      });
    } else {
      items.push({
        id: 'program:deload',
        kind: 'deload',
        exerciseName: 'Разгрузка',
        fieldLabel: 'Разгрузка',
        beforeLabel: 'Нет программы',
        afterLabel: DELOAD_ACTION_LABELS[payload.deloadAction],
        status: 'skipped',
        skipReason: 'Активная программа не выбрана'
      });
    }
  }

  if (payload.programNote) {
    if (program) {
      items.push({
        id: 'program:note',
        kind: 'program_note',
        exerciseName: 'Программа (заметка ИИ)',
        fieldLabel: 'Заметка программы',
        beforeLabel: program.coachSummaryNote || 'Нет заметки',
        afterLabel: payload.programNote,
        status: 'applicable',
        programNote: payload.programNote
      });
    } else {
      items.push({
        id: 'program:note',
        kind: 'program_note',
        exerciseName: 'Программа (заметка ИИ)',
        fieldLabel: 'Заметка программы',
        beforeLabel: 'Нет программы',
        afterLabel: payload.programNote,
        status: 'skipped',
        skipReason: 'Активная программа не выбрана'
      });
    }
  }

  items.push(...previewDayChanges(templates, program, payload, gymProfile));
  const applicableCount = items.filter(i => i.status === 'applicable').length;
  const skippedCount = items.length - applicableCount;

  return {
    payload,
    items,
    applicableCount,
    skippedCount
  };
}

export function applyAiCoachRecommendations(
  templates: WorkoutTemplate[],
  program: ActiveProgram | null,
  payload: AiCoachPayload,
  options: { currentCycleBlock?: number; gymProfile?: GymProfile; selectedIds?: Set<string> } = {}
): AiCoachApplyResult {
  const preview = buildAiCoachPreview(templates, program, payload, {
    gymProfile: options.gymProfile,
    currentCycleBlock: options.currentCycleBlock
  });

  const isSelected = (item: AiCoachChangeItem) =>
    item.status === 'applicable' && (!options.selectedIds || options.selectedIds.has(item.id));

  const selectedItems = preview.items.filter(isSelected);
  const bySlot = new Map<string, AiCoachChangeItem[]>();
  for (const item of selectedItems) {
    if (item.templateIndex !== undefined && item.exerciseIndex !== undefined) {
      const key = `${item.templateIndex}:${item.exerciseIndex}`;
      const list = bySlot.get(key) ?? [];
      list.push(item);
      bySlot.set(key, list);
    }
  }

  let commentsCount = 0;
  let weightUpdatesCount = 0;
  let swappedCount = 0;
  let repOrSetUpdatesCount = 0;
  let addedCount = 0;
  let removedCount = 0;
  let skippedCount = preview.skippedCount;
  let programNoteApplied: string | undefined;
  const summaryLines: string[] = [];
  const updatedAt = Date.now();

  const nextTemplates = templates.map((template, tIdx) => ({
    ...template,
    exercises: template.exercises.map((ex, eIdx) => {
      const slotItems = bySlot.get(`${tIdx}:${eIdx}`);
      if (!slotItems || slotItems.length === 0) return ex;

      // Preserve existing object fields including manual user `notes` and `history`
      let updated: Exercise = { ...ex };

      const swapItem = slotItems.find(i => i.kind === 'swap' && i.replaceWithExerciseId);
      if (swapItem?.replaceWithExerciseId) {
        const prevName = updated.name;
        updated = buildReplacedExercise(swapItem.replaceWithExerciseId, updated);
        swappedCount += 1;
        summaryLines.push(`Замена: ${prevName} → ${updated.name}`);
      }

      const commentItem = slotItems.find(i => i.kind === 'comment' && i.nextComment);
      if (commentItem?.nextComment) {
        updated.coachNote = commentItem.nextComment;
        commentsCount += 1;
      }

      const setsItem = slotItems.find(i => i.kind === 'sets' && i.nextSets !== undefined);
      if (setsItem?.nextSets !== undefined) {
        updated.targetSets = setsItem.nextSets;
        repOrSetUpdatesCount += 1;
      }

      const repsItem = slotItems.find(
        i => i.kind === 'reps' && i.nextMinReps !== undefined && i.nextMaxReps !== undefined
      );
      if (repsItem && updated.trackingMode !== 'duration') {
        updated.minReps = repsItem.nextMinReps!;
        updated.maxReps = repsItem.nextMaxReps!;
        repOrSetUpdatesCount += 1;
      }

      const weightItem = slotItems.find(i => i.kind === 'weight' && i.nextWeightKg !== undefined);
      const validatedLoads = slotItems.flatMap(item => {
        const field = item.loadField ?? (item.kind === 'weight' ? 'currentWeight' : undefined);
        if (!field || item.nextWeightKg === undefined) return [];
        const checked = previewLoadChange(updated, field, item.nextWeightKg, item);
        if (checked.status !== 'applicable') { skippedCount++; return []; }
        return [checked];
      });
      const validatedWeight = validatedLoads.find(item => item.id === weightItem?.id);
      if (validatedWeight?.nextWeightKg !== undefined) {
        updated.currentWeight = validatedWeight.nextWeightKg;
        updated.manualWeightUpdatedAt = updatedAt;
        updated.heavyWeight = undefined;
        updated.heavyWeightUpdatedAt = undefined;
        updated.lightWeight = undefined;
        updated.lightWeightUpdatedAt = undefined;
        weightUpdatesCount += 1;
        summaryLines.push(`Вес ${updated.name}: ${ex.currentWeight} → ${updated.currentWeight} кг`);
      }
      for (const item of validatedLoads) {
        if (!item.loadField || item.nextWeightKg === undefined) continue;
        updated[item.loadField] = item.nextWeightKg;
        updated[`${item.loadField}UpdatedAt`] = updatedAt;
        weightUpdatesCount++;
        summaryLines.push(`${item.fieldLabel} · ${updated.name}: ${item.beforeLabel} → ${item.afterLabel}`);
      }

      return updated;
    })
  }));

  for (const item of selectedItems) {
    if (item.templateIndex === undefined || (item.kind !== 'add' && item.kind !== 'remove')) continue;
    const template = nextTemplates[item.templateIndex];
    if (item.kind === 'add' && item.newExercise && !template.exercises.some(ex => ex.id === item.exerciseId)) {
      template.exercises.push(item.newExercise);
      template.archivedExercises = template.archivedExercises?.filter(ex => ex.id !== item.exerciseId);
      addedCount++;
      summaryLines.push(`Добавлено: ${item.exerciseName}`);
    } else if (item.kind === 'remove' && template.exercises.length > 1) {
      const index = template.exercises.findIndex(ex => ex.id === item.exerciseId);
      if (index === -1) { skippedCount++; continue; }
      const [removed] = template.exercises.splice(index, 1);
      template.archivedExercises = [...(template.archivedExercises ?? []).filter(ex => ex.id !== removed.id), removed];
      removedCount++;
      summaryLines.push(`Удалено: ${item.exerciseName}`);
    } else {
      skippedCount++;
    }
  }

  let nextProgram = program ? { ...program } : null;
  let deloadUpdated = false;
  if (nextProgram) {
    const deloadItem = selectedItems.find(i => i.kind === 'deload' && i.deloadAction);
    if (deloadItem?.deloadAction === 'force' || deloadItem?.deloadAction === 'skip') {
      nextProgram.deloadOverride = deloadItem.deloadAction;
      nextProgram.deloadOverrideBlock = options.currentCycleBlock ?? 1;
      deloadUpdated = true;
      summaryLines.push(deloadItem.deloadAction === 'force' ? 'Включена неделя разгрузки' : 'Плановая разгрузка перенесена');
    } else if (deloadItem?.deloadAction === 'auto') {
      nextProgram.deloadOverride = undefined;
      nextProgram.deloadOverrideBlock = undefined;
      deloadUpdated = true;
    }

    const noteItem = selectedItems.find(i => i.kind === 'program_note' && i.programNote);
    if (noteItem?.programNote) {
      nextProgram.coachSummaryNote = noteItem.programNote;
      programNoteApplied = noteItem.programNote;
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
    appliedCount: selectedItems.length - (skippedCount - preview.skippedCount),
    skippedCount,
    addedCount,
    removedCount,
    programNoteApplied,
    summaryLines
  };
}

function getSafeStorage(explicit?: Pick<Storage, 'getItem' | 'setItem'>): Pick<Storage, 'getItem' | 'setItem'> | null {
  if (explicit) return explicit;
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function getAiCoachBackups(
  storage?: Pick<Storage, 'getItem' | 'setItem'>
): AiCoachBackupSnapshot[] {
  const store = getSafeStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(AI_COACH_BACKUPS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is AiCoachBackupSnapshot =>
        Boolean(item && typeof item === 'object' && typeof item.id === 'string' && Array.isArray(item.templates))
    );
  } catch {
    return [];
  }
}

export function saveAiCoachBackup(
  snapshot: Omit<AiCoachBackupSnapshot, 'id' | 'createdAt'>,
  storage?: Pick<Storage, 'getItem' | 'setItem'>
): AiCoachBackupSnapshot[] {
  const store = getSafeStorage(storage);
  const existing = getAiCoachBackups(store ?? undefined);
  const cloned: AiCoachBackupSnapshot = JSON.parse(
    JSON.stringify({
      id: `ai-backup-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      createdAt: new Date().toISOString(),
      ...snapshot
    })
  );
  const updated = [cloned, ...existing].slice(0, MAX_AI_COACH_BACKUPS);
  if (store) {
    try {
      store.setItem(AI_COACH_BACKUPS_STORAGE_KEY, JSON.stringify(updated));
    } catch {
      return existing;
    }
  }
  return store ? updated : existing;
}

export function popLatestAiCoachBackup(
  storage?: Pick<Storage, 'getItem' | 'setItem'>
): { restored: AiCoachBackupSnapshot | null; remaining: AiCoachBackupSnapshot[] } {
  const store = getSafeStorage(storage);
  const existing = getAiCoachBackups(store ?? undefined);
  if (existing.length === 0) {
    return { restored: null, remaining: [] };
  }
  const [latest, ...remaining] = existing;
  if (store) {
    try {
      store.setItem(AI_COACH_BACKUPS_STORAGE_KEY, JSON.stringify(remaining));
    } catch {
      // Ignore write error
    }
  }
  return { restored: latest, remaining };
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
        const cat = lookupCatalogItem(rawEx.id);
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
          manualWeightUpdatedAt: prev?.manualWeightUpdatedAt,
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
