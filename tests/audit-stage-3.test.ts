import { afterEach, describe, expect, it, vi } from 'vitest';
import { storageService } from '../src/services/storageService';
import type { CompletedWorkout } from '../src/types';
import { buildAiReviewReport } from '../src/utils/aiReview';
import { bodyWeightTrend, normalizeBodyWeights, parseBodyWeight } from '../src/utils/bodyWeight';
import { computeWeeklyMuscleVolume } from '../src/utils/muscleBalance';
import { collectPersonalRecords, getTargetEffort, summarizeDiscomfort } from '../src/utils/workoutAnalytics';

const now = Date.parse('2026-12-04T08:00:00Z');
const day = 86400000;
const press: CompletedWorkout['exercises'][number] = {
  exerciseId: 'bench-press', name: 'Жим', category: 'Chest', targetSets: 3, minReps: 8, maxReps: 12, workingWeight: 60,
  sets: [{ setNumber: 1, weight: 60, reps: 8 }],
  progression: { decision: 'FIRST_SESSION', nextWeight: 60, badgeText: '', badgeColor: 'blue',
    targetRepRange: '8-12', analysis: '', suggestedAction: '', consecutivePlateauCount: 0 }
};
const workout = (exercise = press, daysAgo = 0): CompletedWorkout => ({
  id: 'w' + daysAgo, templateId: 'a', templateName: 'А', startTime: now - daysAgo * day - 500000,
  endTime: now - daysAgo * day, durationMinutes: 10, totalVolumeKg: 480, totalSets: 1, exercises: [exercise]
});

afterEach(() => vi.unstubAllGlobals());

describe('Stage 3.1 — body weight', () => {
  it('accepts comma and dot and the inclusive boundaries of 20–400 kg', () => {
    expect(parseBodyWeight('2024-02-29', '70,25')?.kg).toBe(70.25);
    expect(parseBodyWeight('2024-02-29', '70.25')?.kg).toBe(70.25);
    expect(parseBodyWeight('2024-02-29', 20)?.kg).toBe(20);
    expect(parseBodyWeight('2024-02-29', 400)?.kg).toBe(400);
    expect(parseBodyWeight('2024-02-29', 19.99)).toBeNull();
    expect(parseBodyWeight('2024-02-29', 400.01)).toBeNull();
    expect(parseBodyWeight('2025-02-29', 80)).toBeNull();
    expect(parseBodyWeight('2025-12-01', '7e1')).toBeNull();
  });
  it('uses only recorded days in the trailing seven days, including with a single record', () => {
    const single = [{ date: '2026-11-25', kg: 60 }];
    expect(bodyWeightTrend([])).toEqual([]);
    expect(bodyWeightTrend(single)).toEqual([{ ...single[0], averageKg: 60 }]);
    expect(bodyWeightTrend([
      ...single, { date: '2026-11-26', kg: 81 }, { date: '2026-11-26', kg: 82 }, { date: '2026-12-02', kg: 84 }
    ]).at(-1)?.averageKg).toBe(83);
    expect(normalizeBodyWeights(null)).toEqual([]);
  });
  it('imports pre-feature backups and round-trips valid data into the next AI report', () => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key)
    });
    expect(storageService.importBackupJson(JSON.stringify({ settings: { soundEnabled: false } }))).toBe(true);
    expect(storageService.getSettings().bodyWeightEntries).toEqual([]);
    storageService.saveSettings({
      ...storageService.getSettings(), bodyWeightEntries: [{ date: '2026-12-01', kg: 80.1 }], bodyWeightGoal: 'maintain'
    });
    const backup = storageService.exportBackupJson();
    storageService.resetAllData();
    expect(storageService.importBackupJson(backup)).toBe(true);
    const report = buildAiReviewReport([], storageService.getSettings(), { period: 'last8' });
    expect(report).toContain('Цель: Поддержание');
    expect(report).toContain('2026-12-01: 80.1 кг');
  });
});

describe('Stage 3.2 and 3.3 — effort and discomfort', () => {
  it('sets default, heavy, light and deload effort with corresponding RIR', () => {
    expect(getTargetEffort()).toEqual({ rpe: 8, rir: 2 });
    expect(getTargetEffort('heavy')).toEqual({ rpe: 8, rir: 2 });
    expect(getTargetEffort('light')).toEqual({ rpe: 7, rir: 3 });
    expect(getTargetEffort('heavy', true)).toEqual({ rpe: 6, rir: 4 });
  });
  it('counts only recent marks, handles missing legacy zones and suggests a gym-compatible replacement', () => {
    expect(summarizeDiscomfort([], 'full', now)).toEqual([]);
    const mark = { ...press, discomfort: true };
    const history = [
      workout({ ...mark, discomfortNote: ' плечо ' }, 0), workout({ ...mark, name: 'Жим иначе', discomfortNote: 'Плечо' }, 1),
      workout(mark, 2), workout({ ...mark, discomfortNote: 'Колено' }, 31), workout(press, 3)
    ];
    expect(summarizeDiscomfort(history.slice(0, 2), 'home', now)[0].replacement).toBeUndefined();
    expect(summarizeDiscomfort(history, 'home', now)[0]).toMatchObject({
      count: 3, areas: { Плечо: 2, 'Зона не указана': 1 }, replacement: expect.any(String)
    });
  });
});

describe('Stage 3.4 — analytics grouping', () => {
  it('combines renamed exercises by ID without combining distinct exercises of the same name', () => {
    const all = [workout(press), workout({ ...press, name: 'Новый жим' }, 1), workout({ ...press, exerciseId: 'custom-bench' }, 2)];
    expect(collectPersonalRecords(all).map(record => record.exerciseId)).toEqual(['bench-press', 'custom-bench']);
    expect(collectPersonalRecords([workout({ ...press, sets: [{ ...press.sets[0], completed: false }] })])).toEqual([]);
    expect(collectPersonalRecords([])).toEqual([]);
  });
  it('adds half a completed bench set to shoulders and arms, without credit for warmups', () => {
    const volume = computeWeeklyMuscleVolume([workout({ ...press, sets: [...press.sets, { ...press.sets[0], type: 'warmup' }] })], now);
    expect(volume.find(row => row.category === 'Chest')?.sets).toBe(1);
    expect(volume.find(row => row.category === 'Arms')?.sets).toBe(0.5);
    expect(volume.find(row => row.category === 'Shoulders')?.sets).toBe(0.5);
    expect(computeWeeklyMuscleVolume([], now).every(row => row.sets === 0)).toBe(true);
  });
});
