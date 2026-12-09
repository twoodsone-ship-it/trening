import { describe, expect, it } from 'vitest';
import { MOBILITY_CATALOG, STRETCH_EXERCISES, WARMUP_EXERCISES } from '../src/data/mobilityCatalog';
import {
  generateMobilityPlan,
  getMobilityExerciseSeconds,
  type MobilityWorkoutExerciseInput
} from '../src/services/mobilityGenerator';
import { storageService } from '../src/services/storageService';
import { getBodyTagRank, mapStrengthExerciseToBodyTags } from '../src/utils/mobilityMapping';
import { collectPersonalRecords } from '../src/utils/workoutAnalytics';
import type { CompletedWorkout } from '../src/types';

const CHEST_WORKOUT: MobilityWorkoutExerciseInput[] = [
  { exerciseId: 'bench-press', name: 'Жим штанги лёжа', category: 'Chest', equipment: 'barbell', targetSets: 4 },
  { exerciseId: 'incline-db-press', name: 'Жим гантелей на наклонной', category: 'Chest', equipment: 'dumbbell', targetSets: 3 },
  { exerciseId: 'lateral-raise', name: 'Махи гантелями в стороны', category: 'Shoulders', equipment: 'dumbbell', targetSets: 3 },
  { exerciseId: 'triceps-pushdown', name: 'Разгибания на трицепс', category: 'Arms', equipment: 'cable', targetSets: 3 }
];

const LEGS_WORKOUT: MobilityWorkoutExerciseInput[] = [
  { exerciseId: 'squat', name: 'Приседания со штангой', category: 'Legs', equipment: 'barbell', targetSets: 4 },
  { exerciseId: 'romanian-deadlift', name: 'Румынская тяга', category: 'Legs', equipment: 'barbell', targetSets: 3 },
  { exerciseId: 'leg-curl', name: 'Сгибание ног лёжа', category: 'Legs', equipment: 'machine', targetSets: 3 },
  { exerciseId: 'standing-calf-raise', name: 'Подъёмы на носки стоя', category: 'Legs', equipment: 'machine', targetSets: 3 }
];

describe('mobilityCatalog integrity', () => {
  it('contains distinct warmup and stretch exercises with valid metadata', () => {
    expect(WARMUP_EXERCISES.length).toBeGreaterThanOrEqual(25);
    expect(STRETCH_EXERCISES.length).toBeGreaterThanOrEqual(25);

    const ids = MOBILITY_CATALOG.map(e => e.id);
    expect(new Set(ids).size).toBe(ids.length);

    for (const ex of WARMUP_EXERCISES) {
      expect(ex.kind).toBe('warmup');
      expect(['general', 'mobility', 'activation']).toContain(ex.phase);
      expect(ex.seconds).toBeGreaterThan(0);
      expect(ex.targets.length).toBeGreaterThan(0);
      expect(ex.hint.trim().length).toBeGreaterThan(0);
    }

    for (const ex of STRETCH_EXERCISES) {
      expect(ex.kind).toBe('stretch');
      expect(['cooldown', 'static']).toContain(ex.phase);
      expect(ex.seconds).toBeGreaterThan(0);
      expect(ex.targets.length).toBeGreaterThan(0);
      expect(ex.hint.trim().length).toBeGreaterThan(0);
    }
  });
});

describe('mobilityMapping', () => {
  it('maps strength exercises to specific muscle and joint BodyTags', () => {
    const benchTags = mapStrengthExerciseToBodyTags({
      exerciseId: 'bench-press',
      name: 'Жим штанги лёжа',
      category: 'Chest',
      equipment: 'barbell'
    });
    expect(benchTags).toContain('chest');
    expect(benchTags).toContain('shoulders');
    expect(benchTags).toContain('triceps');
    expect(benchTags).toContain('wrists');

    const squatTags = mapStrengthExerciseToBodyTags({
      exerciseId: 'squat',
      name: 'Приседания со штангой',
      category: 'Legs',
      equipment: 'barbell'
    });
    expect(squatTags).toContain('quads');
    expect(squatTags).toContain('glutes');
    expect(squatTags).toContain('hips');
    expect(squatTags).toContain('ankles');
  });
});

describe('generateMobilityPlan', () => {
  it('builds a 5-8 minute warmup with general -> mobility -> activation phases and no static stretches', () => {
    const plan = generateMobilityPlan({
      mode: 'warmup',
      exercises: CHEST_WORKOUT,
      length: 'standard',
      equipment: { band: false, wall: true, pullupBar: false, machine: false }
    });

    expect(plan.totalSeconds).toBeGreaterThanOrEqual(300);
    expect(plan.totalSeconds).toBeLessThanOrEqual(480);
    expect(plan.exercises.every(e => e.kind === 'warmup')).toBe(true);
    expect(plan.exercises.some(e => e.phase === 'general')).toBe(true);
    expect(plan.exercises.some(e => e.phase === 'mobility')).toBe(true);
    expect(plan.exercises.some(e => e.phase === 'activation')).toBe(true);

    // No duplicates
    const ids = plan.exercises.map(e => e.id);
    expect(new Set(ids).size).toBe(ids.length);

    // General phase is 1-2 minutes
    const generalSec = plan.exercises
      .filter(e => e.phase === 'general')
      .reduce((sum, e) => sum + getMobilityExerciseSeconds(e), 0);
    expect(generalSec).toBeGreaterThanOrEqual(60);
    expect(generalSec).toBeLessThanOrEqual(120);

    // Phase ordering: general -> mobility -> activation
    const phaseOrder = { general: 0, mobility: 1, activation: 2, cooldown: 0, static: 1 };
    for (let i = 1; i < plan.exercises.length; i++) {
      const prev = plan.exercises[i - 1];
      const curr = plan.exercises[i];
      expect(phaseOrder[prev.phase]).toBeLessThanOrEqual(phaseOrder[curr.phase]);
      if (prev.phase === curr.phase) {
        expect(getBodyTagRank(prev.targets)).toBeLessThanOrEqual(getBodyTagRank(curr.targets));
      }
    }
  });

  it('builds a 5-8 minute static stretch with no dynamic warmup exercises', () => {
    const plan = generateMobilityPlan({
      mode: 'stretch',
      exercises: LEGS_WORKOUT,
      length: 'standard',
      equipment: { band: false, wall: true, pullupBar: false, machine: false }
    });

    expect(plan.totalSeconds).toBeGreaterThanOrEqual(300);
    expect(plan.totalSeconds).toBeLessThanOrEqual(480);
    expect(plan.exercises.every(e => e.kind === 'stretch')).toBe(true);

    // Verify perSide doubles duration in totalSeconds
    const recomputed = plan.exercises.reduce(
      (sum, e) => sum + (e.perSide ? e.seconds * 2 : e.seconds),
      0
    );
    expect(plan.totalSeconds).toBe(recomputed);

    // Leg workout stretch should target lower-body muscles
    const allTargets = new Set(plan.exercises.flatMap(e => e.targets));
    expect(allTargets.has('quads') || allTargets.has('hamstrings') || allTargets.has('glutes')).toBe(true);
  });

  it('prioritizes only muscles with actually completed sets during stretch', () => {
    const mixedWorkout: MobilityWorkoutExerciseInput[] = [
      {
        exerciseId: 'bench-press',
        name: 'Жим штанги лёжа',
        category: 'Chest',
        sets: [{ completed: true, reps: 10 }, { completed: true, reps: 10 }]
      },
      {
        exerciseId: 'squat',
        name: 'Приседания со штангой',
        category: 'Legs',
        sets: [{ completed: false, reps: 10 }, { completed: false, reps: 10 }]
      }
    ];

    const plan = generateMobilityPlan({
      mode: 'stretch',
      exercises: mixedWorkout,
      length: 'short',
      equipment: { wall: true }
    });

    expect(plan.targetTags).toContain('chest');
    expect(plan.targetTags).not.toContain('quads');
  });

  it('respects short and long length presets', () => {
    const shortWarmup = generateMobilityPlan({
      mode: 'warmup',
      exercises: CHEST_WORKOUT,
      length: 'short'
    });
    const longWarmup = generateMobilityPlan({
      mode: 'warmup',
      exercises: CHEST_WORKOUT,
      length: 'long'
    });

    expect(shortWarmup.totalSeconds).toBeGreaterThanOrEqual(180);
    expect(shortWarmup.totalSeconds).toBeLessThanOrEqual(300);
    expect(longWarmup.totalSeconds).toBeGreaterThanOrEqual(480);
    expect(longWarmup.totalSeconds).toBeLessThanOrEqual(600);
  });

  it('filters out exercises whose needs are not available', () => {
    const withoutGear = generateMobilityPlan({
      mode: 'warmup',
      exercises: CHEST_WORKOUT,
      length: 'long',
      equipment: { band: false, wall: false, pullupBar: false, machine: false }
    });
    expect(withoutGear.exercises.every(e => !e.needs)).toBe(true);

    const stretchWithoutWall = generateMobilityPlan({
      mode: 'stretch',
      exercises: CHEST_WORKOUT,
      length: 'standard',
      equipment: { band: false, wall: false, pullupBar: false, machine: false }
    });
    expect(stretchWithoutWall.exercises.every(e => !e.needs)).toBe(true);
  });

  it('adapts warmup and stretch for discomfort / pain areas', () => {
    const kneeSafeStretch = generateMobilityPlan({
      mode: 'stretch',
      exercises: LEGS_WORKOUT,
      length: 'standard',
      painAreas: ['Колено']
    });
    expect(kneeSafeStretch.adaptedForPainAreas).toContain('Колено');
    const stretchIds = new Set(kneeSafeStretch.exercises.map(e => e.id));
    expect(stretchIds.has('st-pigeon')).toBe(false);
    expect(stretchIds.has('st-deep-squat-hold')).toBe(false);
    expect(stretchIds.has('st-quad-standing')).toBe(false);

    const backSafeWarmup = generateMobilityPlan({
      mode: 'warmup',
      exercises: LEGS_WORKOUT,
      length: 'standard',
      painAreas: ['Поясница']
    });
    const warmupIds = new Set(backSafeWarmup.exercises.map(e => e.id));
    expect(warmupIds.has('wu-superman')).toBe(false);
    expect(warmupIds.has('wu-inchworm')).toBe(false);
  });

  it('does not pollute PRs or set statistics when warmup/stretch records are stored on CompletedWorkout', () => {
    const workout: CompletedWorkout = {
      id: 'w-1',
      templateId: 't-1',
      templateName: 'Верх А',
      startTime: 1000,
      endTime: 2000,
      durationMinutes: 45,
      totalVolumeKg: 1000,
      totalSets: 2,
      warmup: { completedAt: 1100, durationSeconds: 360, exerciseCount: 7, length: 'standard' },
      stretch: { completedAt: 1950, durationSeconds: 340, exerciseCount: 6, length: 'standard' },
      exercises: [
        {
          exerciseId: 'bench-press',
          name: 'Жим штанги лёжа',
          category: 'Chest',
          targetSets: 2,
          minReps: 8,
          maxReps: 12,
          workingWeight: 50,
          sets: [
            { setNumber: 1, weight: 50, reps: 10, completed: true, type: 'working' },
            { setNumber: 2, weight: 50, reps: 10, completed: true, type: 'working' }
          ],
          progression: {
            decision: 'CONSOLIDATE_WEIGHT',
            nextWeight: 50,
            targetRepRange: '8-12',
            badgeText: 'Закрепить',
            badgeColor: 'blue',
            analysis: '',
            suggestedAction: '',
            consecutivePlateauCount: 0
          }
        }
      ]
    };

    const prs = collectPersonalRecords([workout]);
    expect(prs).toHaveLength(1);
    expect(prs[0].exerciseId).toBe('bench-press');
  });

  it('persists post-workout stretch via updateCompletedWorkoutMobility and preserves mobility settings on backup import', () => {
    const store = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
      clear: () => { store.clear(); },
      get length() { return store.size; },
      key: (i: number) => Array.from(store.keys())[i] ?? null
    };
    const prevStorage = (globalThis as { localStorage?: unknown }).localStorage;
    Object.defineProperty(globalThis, 'localStorage', { value: mockStorage, configurable: true, writable: true });

    try {
      const completed: CompletedWorkout = {
        id: 'w-mob-1',
        templateId: 't-1',
        templateName: 'Верх А',
        startTime: 1000,
        endTime: 2000,
        durationMinutes: 40,
        totalVolumeKg: 500,
        totalSets: 1,
        exercises: []
      };
      mockStorage.setItem('ironforge_history_v1', JSON.stringify([completed]));
      const updated = storageService.updateCompletedWorkoutMobility('w-mob-1', 'stretch', {
        completedAt: 2100,
        durationSeconds: 360,
        exerciseCount: 7,
        length: 'standard'
      });
      expect(updated?.stretch?.exerciseCount).toBe(7);
      expect(storageService.getHistory()[0]?.stretch?.durationSeconds).toBe(360);

      const settings = storageService.getSettings();
      storageService.saveSettings({
        ...settings,
        mobilityLength: 'long',
        mobilityAutoAdvanceSeconds: 5,
        mobilityEquipment: { band: true, wall: false, pullupBar: true, machine: true }
      });
      const backup = storageService.exportBackupJson();
      store.clear();
      const res = storageService.importBackupJson(backup);
      expect(res).toBe(true);
      const restored = storageService.getSettings();
      expect(restored.mobilityLength).toBe('long');
      expect(restored.mobilityAutoAdvanceSeconds).toBe(5);
      expect(restored.mobilityEquipment).toEqual({ band: true, wall: false, pullupBar: true, machine: true });
    } finally {
      Object.defineProperty(globalThis, 'localStorage', { value: prevStorage, configurable: true, writable: true });
    }
  });
});
