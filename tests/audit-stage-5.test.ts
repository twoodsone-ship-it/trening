import { afterEach, expect, it, vi } from 'vitest';
import { migrateActiveSession, storageService } from '../src/services/storageService';
import type { CompletedWorkout, WorkoutTemplate } from '../src/types';
import { buildModeExercisePlan } from '../src/utils/heavyLight';
import legacyBackup from './fixtures/pre-audit-v1.2.json?raw';

afterEach(() => vi.unstubAllGlobals());

it('imports a real v1.2 backup from the pre-audit app without changing its history or loads', () => {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key)
  });
  const older = JSON.parse(legacyBackup) as { templates: WorkoutTemplate[]; history: CompletedWorkout[] };
  expect(storageService.importBackupJson(legacyBackup)).toBe(true);
  expect(storageService.getHistory()).toEqual(older.history);
  const ex = storageService.getTemplates()[0].exercises[0];
  const { currentWeight, heavyWeight, lightWeight } = older.templates[0].exercises[0];
  expect(ex).toMatchObject({ currentWeight, heavyWeight, lightWeight });
  const now = new Date('2026-12-04T08:00:00Z');
  expect(buildModeExercisePlan(ex, 'heavy', 'optimal', undefined, undefined, now).targetWeight).toBe(heavyWeight);
  expect(buildModeExercisePlan(ex, 'light', 'optimal', undefined, undefined, now).targetWeight).toBe(lightWeight);
  expect(storageService.getSettings()).toMatchObject({
    separateTemplateWeights: false, bodyWeightEntries: [], aiCoachAdvice: [], focusIntroEnabled: true, skipRpePrompt: false
  });
});

it('keeps the active workout mode, chart history and one-time adjustment after a reload', () => {
  const historySessions = [{ date: '2026-12-01', weight: 60, totalVolume: 480, estimated1RM: 76 }];
  const result = migrateActiveSession({
    templateId: 'legacy', workoutMode: 'standard', exercises: [{
      exerciseId: 'bench-press', historySessions, categoryAdjusted: true, sets: [{ id: 'trial', type: 'warmup' }]
    }]
  });
  expect(result?.workoutMode).toBe('standard');
  expect(result?.exercises[0]).toMatchObject({ categoryAdjusted: true, historySessions });
});
