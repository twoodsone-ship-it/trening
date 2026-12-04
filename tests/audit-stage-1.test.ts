import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { getEffectiveProgramCycle, getProgramCycle } from '../src/data/programBuilder';
import { buildActiveExercises } from '../src/hooks/useWorkoutSession';
import { prepareExerciseForWorkout, storageService } from '../src/services/storageService';
import type { ActiveProgram, CompletedWorkout, Exercise, ExerciseSession, WorkoutTemplate } from '../src/types';
import { getDurationTarget } from '../src/utils/durationProgression';
import { estimate1RM } from '../src/utils/estimate1RM';
import { buildModeExercisePlan, resolveExercise1RM } from '../src/utils/heavyLight';
import { usesSeparateTemplateWeight } from '../src/utils/templateWeights';

const now = Date.parse('2026-12-04T08:00:00Z');
const day = 86400000;
const bench: Exercise = {
  id: 'bench-press', name: 'Жим', category: 'Chest', equipment: 'barbell', targetSets: 3,
  minReps: 8, maxReps: 12, currentWeight: 60, weightStep: 2.5, restSeconds: 90, history: []
};
const program: ActiveProgram = {
  title: 'План', goal: 'strength', daysPerWeek: 5, gymProfile: 'full',
  startedAt: new Date(now - 90 * day).toISOString(), templateIds: ['a', 'b']
};
function workout(templateId: string, daysAgo: number, weight = 60): CompletedWorkout {
  const endTime = now - daysAgo * day;
  return {
    id: `${templateId}-${daysAgo}`, templateId, templateName: templateId, startTime: endTime - 300000, endTime,
    totalSets: 1, durationMinutes: 5, totalVolumeKg: weight * 8,
    exercises: [{
      exerciseId: bench.id, name: bench.name, category: bench.category, targetSets: 3,
      minReps: 8, maxReps: 12, workingWeight: weight, sets: [{ setNumber: 1, weight, reps: 8 }],
      progression: { decision: 'INCREASE_REPS', nextWeight: weight, targetRepRange: '8-12', badgeText: '',
        badgeColor: 'blue', analysis: '', suggestedAction: '', consecutivePlateauCount: 0 }
    }]
  };
}
function session(daysAgo: number, weight: number, overrides: Partial<ExerciseSession> = {}): ExerciseSession {
  const logged = workout('a', daysAgo, weight);
  return {
    id: logged.id, workoutId: logged.id, date: new Date(logged.endTime).toISOString(),
    targetSets: 3, minReps: 8, maxReps: 12, weight, sets: logged.exercises[0].sets,
    estimated1RM: estimate1RM(weight, 8), totalVolume: logged.totalVolumeKg, ...overrides
  };
}

describe('Stage 1.1 — Epley and rolling estimate', () => {
  it('uses Epley for repetitions, observed weight for one rep, and zero for invalid inputs', () => {
    expect(estimate1RM(100, 5)).toBe(116.7);
    expect(estimate1RM(102.25, 1)).toBe(102.25);
    expect(estimate1RM(100, 0)).toBe(0);
    expect(estimate1RM(Infinity, 4)).toBe(0);
  });

  it('uses the eight-week maximum excluding deloads, even when an older peak was stored', () => {
    const ex = { ...bench, estimated1RM: 160, history: [
      session(57, 125), session(56, 70), session(20, 65), session(2, 130, { phase: 'deload' })
    ] };
    expect(resolveExercise1RM(ex, undefined, now)).toBe(88.7);
    expect(buildModeExercisePlan(ex, 'heavy', 'optimal', undefined, undefined, new Date(now)).targetWeight).toBe(75);
  });

  it('uses old sessions or a legacy stored estimate when the recent window is empty', () => {
    expect(resolveExercise1RM({ ...bench, history: [session(58, 80)] }, undefined, now)).toBe(101.3);
    expect(resolveExercise1RM({ ...bench, estimated1RM: 90 }, undefined, now)).toBe(90);
    expect(resolveExercise1RM(bench, undefined, now)).toBeUndefined();
  });
});

describe('Stage 1.2 — calendar-independent program cycle', () => {
  it.each([2, 3, 4, 5, 6] as const)('counts weeks in a %i-day split after 14- and 30-day gaps', (daysPerWeek) => {
    const current = { ...program, daysPerWeek };
    const completed = Array.from({ length: daysPerWeek }, (_, i) => workout('a', 30 + i));
    expect(getProgramCycle(current, [], now).week).toBe(1);
    expect(getProgramCycle(current, completed.slice(1), now).week).toBe(1);
    expect(getProgramCycle(current, completed, now - 16 * day).week).toBe(2);
    expect(getProgramCycle(current, completed, now).week).toBe(2);
  });

  it('ignores calibration, earlier programs, other templates, and duplicate records', () => {
    const completed = workout('a', 14);
    expect(getProgramCycle({ ...program, daysPerWeek: 2 }, [
      completed, completed, workout('c', 14), workout('a', 91),
      { ...workout('b', 14), workoutMode: 'calibration' }
    ], now).phase).toBe('base');
  });

  it('forces, skips, and clears deload on the tracked block', () => {
    const current = { ...program, daysPerWeek: 2 as const };
    const completed = Array.from({ length: 6 }, (_, i) => workout('a', i + 1));
    expect(getEffectiveProgramCycle(current, completed, now).phase).toBe('deload');
    expect(getEffectiveProgramCycle({ ...current, deloadOverride: 'skip', deloadOverrideBlock: 1 }, completed, now).phase).toBe('progress');
    expect(getEffectiveProgramCycle({ ...current, deloadOverride: 'force', deloadOverrideBlock: 1 }, [], now).phase).toBe('deload');
    expect(getEffectiveProgramCycle({ ...current, deloadOverride: 'force', deloadOverrideBlock: 2 }, [], now).phase).toBe('base');
  });
});

describe('Stage 1.3 — progression for timed sets', () => {
  const timed = { ...bench, id: 'plank', category: 'Core' as const, equipment: 'bodyweight' as const,
    trackingMode: 'duration' as const, defaultDurationSeconds: 45 };
  function timedSession(goal: number, time = goal, rpe: number | undefined = 8, daysAgo = 2): ExerciseSession {
    return session(daysAgo, 0, {
      targetDurationSeconds: goal,
      sets: [1, 2, 3].map(setNumber => ({ setNumber, weight: 0, reps: 0, durationSeconds: time, rpe, completed: true }))
    });
  }
  it.each([[45, 50], [60, 65], [61, 71]])('advances %i seconds to %i', (goal, expected) => {
    expect(getDurationTarget({ ...timed, history: [timedSession(goal)] }, false, now)).toBe(expected);
  });
  it('adds a minute to cardio and uses the next goal in the active set', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(now);
      const cardio: Exercise = { ...timed, category: 'Cardio', history: [timedSession(300)] };
      const active = buildActiveExercises({ id: 'a', name: 'Кардио', description: '', exercises: [cardio] }, 'optimal', 'base')[0];
      expect(active.defaultDurationSeconds).toBe(360);
      expect(active.sets.find(set => set.type === 'working')?.durationSeconds).toBe(360);
    } finally {
      vi.useRealTimers();
    }
  });
  it('holds when effort is 9–10, a set is short or incomplete, after a deload, and after a break', () => {
    const good = timedSession(60);
    const cases = [timedSession(60, 60, 9), timedSession(60, 60, 10), timedSession(60, 59), timedSession(60, 60, 8, 14),
      { ...good, phase: 'deload' as const }, { ...good, sets: good.sets.slice(0, 2) }];
    for (const past of cases) expect(getDurationTarget({ ...timed, history: [past] }, false, now)).toBe(60);
    expect(getDurationTarget({ ...timed, history: [good] }, true, now)).toBe(60);
  });
  it('accepts empty and old histories with no recorded planned duration', () => {
    expect(getDurationTarget(timed, false, now)).toBe(45);
    const legacy = { ...timedSession(45), targetDurationSeconds: undefined };
    expect(getDurationTarget({ ...timed, history: [legacy] }, false, now)).toBe(50);
    expect(getDurationTarget(bench, false, now)).toBeUndefined();
  });
});

describe('Stage 1.4 — weights on different templates', () => {
  const templates: WorkoutTemplate[] = [
    { id: 'a', name: 'A', description: '', exercises: [bench] },
    { id: 'b', name: 'B', description: '', exercises: [{ ...bench, minReps: 4, maxReps: 6 }] }
  ];
  beforeEach(() => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key)
    });
    storageService.saveTemplates(templates);
    storageService.saveActiveProgram(program);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('keeps global weights when disabled and isolates performed weights when enabled', () => {
    storageService.saveCompletedWorkout(workout('a', 8, 65));
    expect(storageService.getTemplates().map(t => t.exercises[0].currentWeight)).toEqual([65, 65]);
    storageService.saveSettings({ ...storageService.getSettings(), separateTemplateWeights: true });
    storageService.saveCompletedWorkout(workout('b', 5, 75));
    expect(storageService.getTemplates().map(t => t.exercises[0].currentWeight)).toEqual([65, 75]);
    storageService.saveSettings({ ...storageService.getSettings(), separateTemplateWeights: false });
    storageService.saveCompletedWorkout(workout('b', 3, 77.5));
    expect(storageService.getTemplates().map(t => t.exercises[0].currentWeight)).toEqual([77.5, 77.5]);
    const saved = storageService.getTemplates()[0].exercises[0];
    expect(prepareExerciseForWorkout(saved, storageService.getHistory(), 'a').currentWeight).toBe(65);
  });

  it('leaves old backups, equal rep ranges and shorter splits on the shared behavior', () => {
    expect(storageService.getSettings().separateTemplateWeights).toBe(false);
    expect(storageService.importBackupJson(JSON.stringify({ templates, settings: { soundEnabled: false } }))).toBe(true);
    expect(storageService.getSettings().separateTemplateWeights).toBe(false);
    expect(usesSeparateTemplateWeight({ separateTemplateWeights: true }, { ...program, daysPerWeek: 4 }, templates, 'a', bench)).toBe(false);
    expect(usesSeparateTemplateWeight({ separateTemplateWeights: true }, program, [templates[0]], 'a', bench)).toBe(false);
  });
});
