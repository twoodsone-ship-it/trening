import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EXERCISE_CATALOG } from '../src/data/exerciseCatalog';
import { buildActiveExercises } from '../src/hooks/useWorkoutSession';
import { evaluateDoubleProgression } from '../src/services/progressionEngine';
import { migrateActiveSession, storageService } from '../src/services/storageService';
import type { ActiveProgram, CompletedWorkout, Exercise, ExerciseSession, WorkoutTemplate } from '../src/types';
import { applyAiCoachRecommendations, parseAiCoachInput } from '../src/utils/aiCoachSync';
import { applyCalibrationToTemplates } from '../src/utils/calibration';
import { applyDeloadToTemplate } from '../src/utils/deload';
import { buildModeExercisePlan } from '../src/utils/heavyLight';
import { analyzeProgramHealth } from '../src/utils/programAdaptation';

const now = Date.parse('2026-11-25T12:00:00Z');
const day = 86_400_000;

function exercise(id = 'bench-press', overrides: Partial<Exercise> = {}): Exercise {
  const cat = EXERCISE_CATALOG[id];
  return {
    id, name: cat.name, category: cat.category, equipment: cat.equipment,
    currentWeight: cat.defaultWeight, weightStep: cat.weightStep, targetSets: 3,
    minReps: 8, maxReps: 12, restSeconds: 90, history: [],
    isCounterweight: cat.isCounterweight, ...overrides
  };
}

function template(...exercises: Exercise[]): WorkoutTemplate {
  return { id: 'template', name: 'Шаблон', description: '', exercises };
}

function session(weight: number, time: number, overrides: Partial<ExerciseSession> = {}): ExerciseSession {
  return {
    id: 'session-' + time, workoutId: 'workout-' + time, date: new Date(time).toISOString(),
    targetSets: 3, minReps: 8, maxReps: 12, weight,
    sets: [1, 2, 3].map(setNumber => ({ setNumber, weight, reps: 10, completed: true })),
    totalVolume: weight * 30, estimated1RM: weight * 1.33, ...overrides
  };
}

function workout(ex: Exercise, weight: number, endTime: number, dayType?: CompletedWorkout['dayType']): CompletedWorkout {
  return {
    id: 'workout-' + endTime, templateId: 'template', templateName: 'Шаблон',
    startTime: endTime - 300_000, endTime, totalVolumeKg: weight * 10, durationMinutes: 5, totalSets: 1, dayType,
    exercises: [{
      exerciseId: ex.id, name: ex.name, category: ex.category, equipment: ex.equipment,
      targetSets: 3, minReps: 8, maxReps: 12, workingWeight: weight,
      sets: [{ setNumber: 1, weight, reps: 10, completed: true }],
      progression: evaluateDoubleProgression(3, 8, 12, ex.weightStep, weight, [])
    }]
  };
}

beforeEach(() => {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key)
  });
  vi.spyOn(Date, 'now').mockReturnValue(now);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Audit 1 — manual weight priority', () => {
  it('persists an applied AI weight and resumes progression after a new completed workout', () => {
    const bench = exercise('bench-press', { currentWeight: 60, history: [session(50, now - day)] });
    const result = applyAiCoachRecommendations([template(bench)], null, {
      exercises: [{ exerciseId: bench.id, suggestedWeightKg: 65 }]
    });
    storageService.saveTemplates(result.templates);
    const [saved] = storageService.getTemplates();
    const ex = saved.exercises[0];
    expect(ex.manualWeightUpdatedAt).toBe(now);
    const options = { manualWeightUpdatedAt: ex.manualWeightUpdatedAt };
    expect(evaluateDoubleProgression(3, 8, 12, 2.5, 65, ex.history, 'optimal', new Date(now), options).nextWeight).toBe(65);
    const fresh = session(65, now + day, {
      sets: [1, 2, 3].map(setNumber => ({ setNumber, weight: 65, reps: 12, completed: true }))
    });
    expect(evaluateDoubleProgression(3, 8, 12, 2.5, 65, [...ex.history, fresh], 'optimal', new Date(now + day), options).nextWeight).toBe(67.5);
  });

  it('uses the calibrated template weight in both modes until a new completed session', () => {
    const bench = exercise('bench-press', {
      currentWeight: 60,
      history: [session(100, now - day, { dayType: 'heavy' })]
    });
    const calibrated = applyCalibrationToTemplates([template(bench)], [
      { exerciseId: bench.id, pattern: 'horizontal_push', weight: 75, reps: 8 }
    ]).templates[0].exercises[0];
    expect(calibrated.manualWeightUpdatedAt).toBe(now);
    for (const mode of ['heavy', 'light'] as const) {
      const plan = buildModeExercisePlan(calibrated, mode, 'optimal', undefined, undefined, new Date(now));
      expect(plan.targetWeight).toBe(calibrated.currentWeight);
    }

    const completed = { ...calibrated, history: [...calibrated.history, session(85, now + day, { dayType: 'heavy' })] };
    expect(buildModeExercisePlan(completed, 'heavy', 'optimal', undefined, undefined, new Date(now + day)).recommendation.badgeText).not.toBe('Заданный вес');
    expect(buildModeExercisePlan(completed, 'light', 'optimal', undefined, undefined, new Date(now + day)).recommendation.badgeText).toBe('65% от e1RM');
  });
});

describe('Audit 2 and 7 — weights stored by mode', () => {
  it.each([
    ['overhead-press', 25, 30],
    ['pull-ups', 5, 10]
  ])('restores separate heavy and light weights for %s', (id, heavy, light) => {
    const ex = exercise(id);
    storageService.saveTemplates([template(ex)]);
    storageService.saveCompletedWorkout(workout(ex, heavy, now - day, 'heavy'));
    storageService.saveCompletedWorkout(workout(ex, light, now, 'light'));
    const [saved] = storageService.getTemplates()[0].exercises;
    expect(saved).toMatchObject({ currentWeight: light, heavyWeight: heavy, lightWeight: light });
    expect(buildModeExercisePlan(saved, 'heavy', 'optimal').targetWeight).toBe(heavy);
    expect(buildModeExercisePlan(saved, 'light', 'optimal').targetWeight).toBe(light);
  });

  it('keeps zero assistance in the heavy slot and ignores light sessions when progressing', () => {
    const ex = exercise('pull-ups-assisted', { estimated1RM: 200 });
    storageService.saveTemplates([template(ex)]);
    storageService.saveCompletedWorkout(workout(ex, 0, now - day, 'heavy'));
    storageService.saveCompletedWorkout(workout(ex, 30, now, 'light'));
    const [saved] = storageService.getTemplates()[0].exercises;
    expect(saved).toMatchObject({ currentWeight: 30, heavyWeight: 0, lightWeight: 30 });
    expect(buildModeExercisePlan(saved, 'heavy', 'optimal', undefined, undefined, new Date(now)).targetWeight).toBe(0);
    expect(buildModeExercisePlan(saved, 'light', 'optimal', undefined, undefined, new Date(now)).targetWeight).toBe(30);
    const firstHeavy = { ...saved, heavyWeight: undefined, history: saved.history.filter(s => s.dayType === 'light') };
    expect(buildModeExercisePlan(firstHeavy, 'heavy', 'optimal', undefined, undefined, new Date(now)).targetWeight).toBe(30);
  });

  it('increases assistance by 10% on plateau deload, rounded to the machine step', () => {
    const ex = exercise('pull-ups-assisted', { weightStep: 5, currentWeight: 75 });
    const previous = [3, 2, 1].map(daysAgo => session(75, now - day * daysAgo));
    const rec = evaluateDoubleProgression(3, 8, 12, 5, 75, previous, 'optimal', new Date(now), { isCounterweight: true });
    expect(rec.decision).toBe('PLATEAU_WARNING');
    expect(rec.suggestedAction).toContain('85 кг');
    expect(applyDeloadToTemplate(template(ex)).exercises[0].currentWeight).toBe(85);
    expect(buildActiveExercises(template(ex), 'optimal', 'deload', 'heavy')[0].targetWeight).toBe(85);
  });
});

describe('Audit 3 — advice for the current program', () => {
  const program: ActiveProgram = {
    goal: 'strength', title: 'План', daysPerWeek: 2, gymProfile: 'full',
    startedAt: new Date(now - 20 * day).toISOString(), templateIds: ['template']
  };

  it('offers only acknowledgement at two days per week and offers a reduction at three', () => {
    const past = workout(exercise(), 50, now - 15 * day);
    const advice = analyzeProgramHealth(program, [past]);
    expect(advice).toMatchObject({ id: 'missed-fortnight', actionLabel: 'Понятно' });
    expect(advice).not.toHaveProperty('suggestedDaysPerWeek');
    expect(analyzeProgramHealth({ ...program, daysPerWeek: 3 }, [past])?.suggestedDaysPerWeek).toBe(2);
  });

  it('ignores a prior program with the same template ID', () => {
    expect(analyzeProgramHealth(program, [workout(exercise(), 50, now - 21 * day)])).toBeNull();
    expect(analyzeProgramHealth(program, [workout(exercise(), 50, now - 20 * day + 1000)])).toBeNull();
  });
});

describe('Audit 4 — JSON embedded in an AI reply', () => {
  const payload = { programNote: 'Сохрани {запас} и "темп"', exercises: [{ exerciseId: 'bench-press', suggestedWeightKg: 65 }] };
  const json = JSON.stringify(payload);
  it.each([
    ['plain', json],
    ['prose', 'Совет перед ответом\n' + json + '\nПодробности ниже'],
    ['fenced', 'Итог:\n```json\n' + json + '\n```'],
    ['balanced objects', 'Формат {шаблон}, данные ' + json + ' примечание {конец}'],
    ['nested objects', JSON.stringify({ ...payload, details: { load: { recommended: 65 } } })]
  ])('parses %s with all fields intact', (_, raw) => {
    expect(parseAiCoachInput(raw)).toMatchObject({ payload, error: null });
  });

  it('reports malformed JSON clearly', () => {
    expect(parseAiCoachInput('Ответ: {"exercises":[{"exerciseId":"bench-press",}]}')).toMatchObject({
      payload: null, error: expect.stringContaining('Битый JSON')
    });
  });
});

describe('Audit 6 and 8 — readiness and saved input', () => {
  it('uses one fewer working set for sleep deprivation with the same starting weight', () => {
    const bench = exercise('bench-press', { currentWeight: 60 });
    for (const mode of [undefined, 'heavy', 'light'] as const) {
      const rested = buildActiveExercises(template(bench), 'optimal', 'base', mode)[0];
      const sleepDeprived = buildActiveExercises(template(bench), 'sleep_deprived', 'base', mode)[0];
      expect(sleepDeprived.targetWeight).toBe(rested.targetWeight);
      expect(sleepDeprived.targetSets).toBe(rested.targetSets - 1);
    }
  });

  it('reads the dumbbell step from settings when saving an in-gym calibration', () => {
    const dumbbell = exercise('incline-db-press', { weightStep: 2 });
    storageService.saveTemplates([template(dumbbell)]);
    storageService.saveSettings({ ...storageService.getSettings(), dumbbellStepKg: 2.5 });
    storageService.saveCompletedWorkout({ ...workout(exercise(), 77.5, now), workoutMode: 'calibration' });
    const [saved] = storageService.getTemplates()[0].exercises;
    expect(saved).toMatchObject({ weightStep: 2.5, manualWeightUpdatedAt: now });
    expect(saved.currentWeight % 2.5).toBe(0);
  });

  it('persists the selected equipment and default step for a custom exercise added during a workout', () => {
    storageService.saveTemplates([template(exercise())]);
    const custom = exercise('bench-press', { id: 'custom-cable', name: 'Тяга', equipment: 'cable' });
    storageService.saveCompletedWorkout(workout(custom, 27, now));
    expect(storageService.getTemplates()[0].exercises.find(ex => ex.id === custom.id))
      .toMatchObject({ equipment: 'cable', weightStep: 4.5 });
  });

  it('keeps zero reps and zero load when restoring a timed active exercise', () => {
    const active = migrateActiveSession({
      templateId: 'template',
      exercises: [{ exerciseId: 'plank', minReps: 0, maxReps: 0, targetWeight: 0, trackingMode: 'duration' }]
    });
    expect(active?.exercises[0]).toMatchObject({
      minReps: 0, maxReps: 0, targetWeight: 0, recommendation: { nextWeight: 0, targetRepRange: '0-0' }
    });
  });
});
