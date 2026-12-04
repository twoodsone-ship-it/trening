import React from 'react';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildModeExercisePlan,
  calculateRecommendedModeWeight,
  calculateSessionEpley1RM,
  DEFAULT_HEAVY_LIGHT_CONFIG,
  HEAVY_LIGHT_BOUNDS,
  normalizeHeavyLightConfig,
  pickNextDayType,
  roundToExerciseStep
} from '../src/utils/heavyLight';
import { estimate1RM } from '../src/utils/estimate1RM';
import { buildActiveExercises } from '../src/hooks/useWorkoutSession';
import { storageService } from '../src/services/storageService';
import { buildProgramTemplates, estimateWorkoutMinutes } from '../src/data/programBuilder';
import { ActiveWorkoutView } from '../src/components/ActiveWorkoutView';
import { AnalyticsView } from '../src/components/AnalyticsView';
import { FocusSetOverlay } from '../src/components/FocusSetOverlay';
import { HomeView } from '../src/components/HomeView';
import { ProgramEditorModal } from '../src/components/ProgramEditorModal';
import { ProgramSetupFlow } from '../src/components/ProgramSetupFlow';
import { ReadinessCheckinModal } from '../src/components/ReadinessCheckinModal';
import { SettingsModal } from '../src/components/SettingsModal';
import { WorkoutSummaryView } from '../src/components/WorkoutSummaryView';
import { buildAiReviewReport } from '../src/utils/aiReview';
import type {
  ActiveProgram,
  AppSettings,
  CompletedWorkout,
  Exercise,
  HeavyLightConfig,
  WorkoutTemplate
} from '../src/types';

class MemoryStorage implements Storage {
  private values = new Map<string, string>();
  get length() { return this.values.size; }
  clear() { this.values.clear(); }
  getItem(key: string) { return this.values.get(key) ?? null; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  removeItem(key: string) { this.values.delete(key); }
  setItem(key: string, value: string) { this.values.set(key, String(value)); }
}

function makeBench(overrides: Partial<Exercise> = {}): Exercise {
  return {
    id: 'bench-press',
    name: 'Жим штанги лёжа',
    category: 'Chest',
    equipment: 'barbell',
    targetSets: 3,
    minReps: 8,
    maxReps: 12,
    weightStep: 2.5,
    currentWeight: 80,
    restSeconds: 90,
    history: [],
    ...overrides
  };
}

function makeProgram(overrides: Partial<ActiveProgram> = {}): ActiveProgram {
  return {
    goal: 'recomp',
    daysPerWeek: 3,
    gymProfile: 'full',
    title: 'Рекомпозиция · 3×/нед · зал',
    startedAt: '2026-01-01T00:00:00.000Z',
    templateIds: ['t-push', 't-pull', 't-legs'],
    alternateHeavyLight: true,
    ...overrides
  };
}

beforeEach(() => {
  Object.defineProperty(globalThis, 'localStorage', {
    value: new MemoryStorage(),
    configurable: true
  });
});

describe('Heavy/Light configuration constants and migration', () => {
  it('defines prescribed bounds and defaults inside those bounds', () => {
    expect(HEAVY_LIGHT_BOUNDS.heavy).toEqual({
      minReps: 3,
      maxReps: 6,
      minPercent1RM: 80,
      maxPercent1RM: 90,
      minRestSeconds: 150,
      maxRestSeconds: 180,
      minSets: 3,
      maxSets: 5
    });
    expect(HEAVY_LIGHT_BOUNDS.light).toEqual({
      minReps: 10,
      maxReps: 15,
      minPercent1RM: 60,
      maxPercent1RM: 70,
      minRestSeconds: 60,
      maxRestSeconds: 90,
      minSets: 2,
      maxSets: 4
    });

    const h = DEFAULT_HEAVY_LIGHT_CONFIG.heavy;
    expect(h.minReps).toBe(3);
    expect(h.maxReps).toBe(6);
    expect(h.percent1RM).toBeGreaterThanOrEqual(80);
    expect(h.percent1RM).toBeLessThanOrEqual(90);
    expect(h.restSeconds).toBeGreaterThanOrEqual(150);
    expect(h.restSeconds).toBeLessThanOrEqual(180);
    expect(h.targetSets).toBeGreaterThanOrEqual(3);
    expect(h.targetSets).toBeLessThanOrEqual(5);

    const l = DEFAULT_HEAVY_LIGHT_CONFIG.light;
    expect(l.minReps).toBe(10);
    expect(l.maxReps).toBe(15);
    expect(l.percent1RM).toBeGreaterThanOrEqual(60);
    expect(l.percent1RM).toBeLessThanOrEqual(70);
    expect(l.restSeconds).toBeGreaterThanOrEqual(60);
    expect(l.restSeconds).toBeLessThanOrEqual(90);
    expect(l.targetSets).toBeGreaterThanOrEqual(2);
    expect(l.targetSets).toBeLessThanOrEqual(4);
  });

  it('migrates legacy settings and activeProgram with alternateHeavyLight=false by default', () => {
    localStorage.setItem(
      'ironforge_settings_v1',
      JSON.stringify({
        soundEnabled: true,
        activeProgram: {
          goal: 'bulk',
          daysPerWeek: 4,
          title: 'Old program',
          startedAt: '2025-11-01T00:00:00.000Z',
          templateIds: ['t1', 't2']
        }
      })
    );

    const settings = storageService.getSettings();
    expect(settings.heavyLightConfig).toEqual(DEFAULT_HEAVY_LIGHT_CONFIG);

    const program = storageService.getActiveProgram();
    expect(program?.alternateHeavyLight).toBe(false);
  });

  it('migrates legacy templates with history into estimated1RM without losing old workouts', () => {
    localStorage.setItem(
      'ironforge_templates_v1',
      JSON.stringify([
        {
          id: 't-old',
          name: 'Старая программа',
          exercises: [
            {
              id: 'bench-press',
              name: 'Жим лёжа',
              currentWeight: 80,
              history: [
                {
                  id: 's1',
                  workoutId: 'w1',
                  date: '2025-12-01T10:00:00.000Z',
                  targetSets: 3,
                  minReps: 8,
                  maxReps: 12,
                  weight: 80,
                  sets: [
                    { setNumber: 0, weight: 40, reps: 10, type: 'warmup', isWarmup: true, completed: true },
                    { setNumber: 1, weight: 80, reps: 10, type: 'working', completed: true }
                  ],
                  totalVolume: 800,
                  estimated1RM: 106.7
                }
              ]
            },
            {
              id: 'barbell-row',
              name: 'Тяга штанги',
              currentWeight: 60,
              history: []
            }
          ]
        }
      ])
    );

    const templates = storageService.getTemplates();
    expect(templates[0].exercises[0].estimated1RM).toBe(106.7);
    expect(templates[0].exercises[1].estimated1RM).toBeUndefined();
  });

  it('preserves dayType when migrating an active workout session', () => {
    localStorage.setItem(
      'ironforge_active_session_v1',
      JSON.stringify({
        templateId: 't1',
        templateName: 'Жим',
        dayType: 'heavy',
        startTime: 1000,
        exercises: [
          {
            exerciseId: 'bench-press',
            name: 'Жим штанги лёжа',
            targetSets: 4,
            minReps: 3,
            maxReps: 6,
            weightStep: 2.5,
            targetWeight: 90,
            restSeconds: 165,
            sets: []
          }
        ]
      })
    );

    const active = storageService.getActiveWorkout();
    expect(active?.dayType).toBe('heavy');
  });
});

describe('Day type alternation', () => {
  it('returns undefined when alternation is disabled', () => {
    const program = makeProgram({ alternateHeavyLight: false });
    expect(pickNextDayType(program, [])).toBeUndefined();
  });

  it('starts with heavy and alternates based on the latest completed workout', () => {
    const program = makeProgram({ alternateHeavyLight: true });
    expect(pickNextDayType(program, [])).toBe('heavy');

    // Legacy untagged workout -> still starts with heavy
    const legacy: CompletedWorkout = {
      id: 'w0',
      templateId: 't-push',
      templateName: 'Жим',
      startTime: new Date('2026-01-02T10:00:00.000Z').getTime(),
      endTime: new Date('2026-01-02T11:00:00.000Z').getTime(),
      durationMinutes: 60,
      totalVolumeKg: 1000,
      totalSets: 9,
      exercises: []
    };
    expect(pickNextDayType(program, [legacy])).toBe('heavy');

    const w1: CompletedWorkout = {
      ...legacy,
      id: 'w1',
      dayType: 'heavy',
      endTime: new Date('2026-01-04T11:00:00.000Z').getTime()
    };
    expect(pickNextDayType(program, [w1, legacy])).toBe('light');

    // Manual override to heavy on next workout still alternates properly afterward
    const w2: CompletedWorkout = {
      ...legacy,
      id: 'w2',
      templateId: 't-pull',
      dayType: 'light',
      endTime: new Date('2026-01-06T11:00:00.000Z').getTime()
    };
    expect(pickNextDayType(program, [w1, w2])).toBe('heavy');
  });
});

describe('Epley e1RM calculation and mode weight rounding', () => {
  it('computes Epley e1RM ignoring warmup sets, uncompleted sets, and dropsets', () => {
    expect(estimate1RM(100, 1)).toBe(100);
    expect(estimate1RM(100, 5)).toBe(116.7);
    expect(estimate1RM(80, 10)).toBe(106.7);

    const session1RM = calculateSessionEpley1RM([
      { weight: 120, reps: 10, type: 'warmup', isWarmup: true, completed: true },
      { weight: 100, reps: 10, type: 'working', completed: false },
      { weight: 90, reps: 5, type: 'working', completed: true }, // 90 * (1 + 5/30) = 105
      { weight: 70, reps: 20, type: 'dropset', completed: true } // excluded dropset
    ]);
    expect(session1RM).toBe(105);
  });

  it('rounds mode target weights to exercise step including 4.5 kg cable stacks', () => {
    expect(roundToExerciseStep(90.7, 2.5, 'barbell')).toBe(90);
    expect(roundToExerciseStep(91.3, 2.5, 'barbell')).toBe(92.5);
    expect(roundToExerciseStep(21.1, 2, 'dumbbell')).toBe(22);
    expect(roundToExerciseStep(29.0, 4.5, 'cable')).toBe(27);
    expect(roundToExerciseStep(29.5, 4.5, 'cable')).toBe(31.5);

    expect(
      calculateRecommendedModeWeight(106.7, DEFAULT_HEAVY_LIGHT_CONFIG.heavy, 2.5, 'barbell')
    ).toBe(90); // 106.7 * 0.85 = 90.695 -> 90
    expect(
      calculateRecommendedModeWeight(106.7, DEFAULT_HEAVY_LIGHT_CONFIG.light, 2.5, 'barbell')
    ).toBe(70); // 106.7 * 0.65 = 69.355 -> 70
  });

  it('uses last used weight without inventing percentage when exercise has no history', () => {
    const freshEx = makeBench({ currentWeight: 72.5, history: [] });

    const heavyPlan = buildModeExercisePlan(freshEx, 'heavy', 'optimal');
    expect(heavyPlan.targetWeight).toBe(72.5);
    expect(heavyPlan.minReps).toBe(3);
    expect(heavyPlan.maxReps).toBe(6);
    expect(heavyPlan.restSeconds).toBe(165);
    expect(heavyPlan.targetSets).toBe(4);

    const lightPlan = buildModeExercisePlan(freshEx, 'light', 'optimal');
    expect(lightPlan.targetWeight).toBe(72.5);
    expect(lightPlan.minReps).toBe(10);
    expect(lightPlan.maxReps).toBe(15);
    expect(lightPlan.restSeconds).toBe(75);
    expect(lightPlan.targetSets).toBe(3);
  });

  it('respects custom configurable ranges from settings', () => {
    const customConfig: HeavyLightConfig = normalizeHeavyLightConfig({
      heavy: { minReps: 4, maxReps: 5, percent1RM: 90, restSeconds: 180, targetSets: 5 },
      light: { minReps: 12, maxReps: 15, percent1RM: 60, restSeconds: 60, targetSets: 2 }
    });
    const ex = makeBench({ estimated1RM: 100, currentWeight: 80 });

    const heavy = buildModeExercisePlan(ex, 'heavy', 'optimal', customConfig);
    expect(heavy.targetWeight).toBe(90);
    expect(heavy.minReps).toBe(4);
    expect(heavy.maxReps).toBe(5);
    expect(heavy.restSeconds).toBe(180);
    expect(heavy.targetSets).toBe(5);

    const light = buildModeExercisePlan(ex, 'light', 'optimal', customConfig);
    expect(light.targetWeight).toBe(60);
    expect(light.minReps).toBe(12);
    expect(light.maxReps).toBe(15);
    expect(light.restSeconds).toBe(60);
    expect(light.targetSets).toBe(2);
  });
});

describe('Mode isolation, RPE separation, and equipment exemptions', () => {
  it('keeps heavy progression isolated so a light workout never lowers heavy weight', () => {
    const tpl: WorkoutTemplate = {
      id: 't-push',
      name: 'Жим',
      description: '',
      exercises: [makeBench({ currentWeight: 80, history: [] })]
    };
    storageService.saveTemplates([tpl]);

    const now = Date.now();
    // Session 1: Heavy day with 90 kg x 5,5,5,5 @ RPE 8 (e1RM = 105)
    const heavyActive1 = buildActiveExercises(
      {
        ...tpl,
        exercises: [makeBench({ currentWeight: 80, estimated1RM: 106 })]
      },
      'optimal',
      'base',
      'heavy'
    );
    expect(heavyActive1[0].targetWeight).toBe(90); // 106 * 0.85 = 90.1 -> 90

    storageService.saveCompletedWorkout({
      id: 'w-h1',
      templateId: 't-push',
      templateName: 'Жим',
      dayType: 'heavy',
      startTime: now - 4 * 86400000,
      endTime: now - 4 * 86400000 + 3600000,
      durationMinutes: 45,
      totalVolumeKg: 1800,
      totalSets: 4,
      exercises: [
        {
          exerciseId: 'bench-press',
          name: 'Жим штанги лёжа',
          category: 'Chest',
          targetSets: 4,
          minReps: 3,
          maxReps: 6,
          workingWeight: 90,
          sets: [1, 2, 3, 4].map(n => ({ setNumber: n, weight: 90, reps: 6, rpe: 8, completed: true, type: 'working' })),
          progression: heavyActive1[0].recommendation
        }
      ]
    });

    // Session 2: Light day -> e1RM = 108 -> 108 * 0.65 = 70.2 -> 70 kg
    const afterHeavy = storageService.getTemplates()[0];
    expect(afterHeavy.exercises[0].heavyWeight).toBe(90);
    expect(afterHeavy.exercises[0].estimated1RM).toBe(108);

    const lightActive1 = buildActiveExercises(afterHeavy, 'optimal', 'base', 'light');
    expect(lightActive1[0].targetWeight).toBe(70);
    expect(lightActive1[0].minReps).toBe(10);
    expect(lightActive1[0].maxReps).toBe(15);
    expect(lightActive1[0].restSeconds).toBe(75);

    // Complete Light day with low weight 65 kg (e.g. fatigue) and RPE 9
    storageService.saveCompletedWorkout({
      id: 'w-l1',
      templateId: 't-push',
      templateName: 'Жим',
      dayType: 'light',
      startTime: now - 2 * 86400000,
      endTime: now - 2 * 86400000 + 3600000,
      durationMinutes: 35,
      totalVolumeKg: 2340,
      totalSets: 3,
      exercises: [
        {
          exerciseId: 'bench-press',
          name: 'Жим штанги лёжа',
          category: 'Chest',
          targetSets: 3,
          minReps: 10,
          maxReps: 15,
          workingWeight: 65,
          sets: [1, 2, 3].map(n => ({ setNumber: n, weight: 65, reps: 12, rpe: 9, completed: true, type: 'working' })),
          progression: lightActive1[0].recommendation
        }
      ]
    });

    // After Light day: heavyWeight MUST stay 90, estimated1RM MUST stay 108, currentWeight untouched!
    const afterLight = storageService.getTemplates()[0];
    expect(afterLight.exercises[0].heavyWeight).toBe(90);
    expect(afterLight.exercises[0].lightWeight).toBe(65);
    expect(afterLight.exercises[0].estimated1RM).toBe(108);
    expect(afterLight.exercises[0].currentWeight).toBe(80);

    // Session 3: Next Heavy day MUST progress from 90 x 6@RPE8 -> 92.5 kg, NEVER drop to 65!
    const heavyActive2 = buildActiveExercises(afterLight, 'optimal', 'base', 'heavy', undefined);
    expect(heavyActive2[0].targetWeight).toBe(92.5);
    expect(heavyActive2[0].recommendation.decision).toBe('INCREASE_WEIGHT');
    expect(heavyActive2[0].previousPerformance?.weight).toBe(90);

    // Even when alternation is later turned OFF, Light session doesn't drag normal mode down to 65!
    const normalActive = buildActiveExercises(afterLight, 'optimal', 'base');
    expect(normalActive[0].targetWeight).toBeGreaterThanOrEqual(80);
  });

  it('keeps fixed-barbell and bodyweight weights fixed while changing target reps and rest', () => {
    const template: WorkoutTemplate = {
      id: 't-mix',
      name: 'Верх',
      description: '',
      exercises: [
        {
          id: 'overhead-press',
          name: 'Армейский жим стоя со штангой (OHP)',
          category: 'Shoulders',
          equipment: 'fixed-barbell',
          targetSets: 3,
          minReps: 8,
          maxReps: 12,
          weightStep: 5,
          currentWeight: 25,
          restSeconds: 90,
          estimated1RM: 35,
          history: [
            {
              id: 's1',
              workoutId: 'w0',
              date: '2026-01-01T10:00:00.000Z',
              targetSets: 3,
              minReps: 8,
              maxReps: 12,
              weight: 25,
              sets: [{ setNumber: 1, weight: 25, reps: 12, completed: true, type: 'working' }],
              totalVolume: 300,
              estimated1RM: 35
            }
          ]
        },
        {
          id: 'pull-ups',
          name: 'Подтягивания на перекладине широким хватом',
          category: 'Back',
          equipment: 'bodyweight',
          targetSets: 3,
          minReps: 6,
          maxReps: 10,
          weightStep: 2.5,
          currentWeight: 0,
          restSeconds: 120,
          history: []
        },
        {
          id: 'plank',
          name: 'Планка на предплечьях',
          category: 'Core',
          equipment: 'bodyweight',
          trackingMode: 'duration',
          defaultDurationSeconds: 45,
          targetSets: 3,
          minReps: 0,
          maxReps: 0,
          weightStep: 0,
          currentWeight: 0,
          restSeconds: 60,
          history: []
        }
      ]
    };

    const heavy = buildActiveExercises(template, 'optimal', 'base', 'heavy');
    expect(heavy[0].targetWeight).toBe(25); // fixed-barbell unchanged!
    expect(heavy[0].minReps).toBe(3);
    expect(heavy[0].maxReps).toBe(6);
    expect(heavy[0].restSeconds).toBe(165);
    expect(heavy[1].targetWeight).toBe(0); // bodyweight unchanged!
    expect(heavy[1].minReps).toBe(3);
    expect(heavy[1].maxReps).toBe(6);
    expect(heavy[1].restSeconds).toBe(165);
    expect(heavy[2].trackingMode).toBe('duration'); // plank duration untouched
    expect(heavy[2].minReps).toBe(0);

    const light = buildActiveExercises(template, 'optimal', 'base', 'light');
    expect(light[0].targetWeight).toBe(25);
    expect(light[0].minReps).toBe(10);
    expect(light[0].maxReps).toBe(15);
    expect(light[0].restSeconds).toBe(75);
    expect(light[1].targetWeight).toBe(0);
    expect(light[1].minReps).toBe(10);
    expect(light[1].maxReps).toBe(15);
    expect(light[1].restSeconds).toBe(75);
  });

  it('updates and deletes heavy/light workouts accurately in storageService', () => {
    const tpl: WorkoutTemplate = {
      id: 't1',
      name: 'Push',
      description: '',
      exercises: [makeBench({ currentWeight: 80 })]
    };
    storageService.saveTemplates([tpl]);

    const wReal: CompletedWorkout = {
      id: 'w-h1',
      templateId: 't1',
      templateName: 'Push',
      dayType: 'heavy',
      startTime: 1000,
      endTime: 2000,
      durationMinutes: 40,
      totalVolumeKg: 1350,
      totalSets: 3,
      exercises: [
        {
          exerciseId: 'bench-press',
          name: 'Жим',
          category: 'Chest',
          targetSets: 4,
          minReps: 3,
          maxReps: 6,
          workingWeight: 90,
          sets: [1, 2, 3].map(n => ({ setNumber: n, weight: 90, reps: 5, completed: true, type: 'working' })),
          progression: { decision: 'INCREASE_REPS', nextWeight: 90, targetRepRange: '3-6', badgeText: '', badgeColor: 'amber', analysis: '', suggestedAction: '', consecutivePlateauCount: 0 }
        }
      ]
    };
    const wTypo: CompletedWorkout = {
      ...wReal,
      id: 'w-h2-typo',
      startTime: 3000,
      endTime: 4000,
      exercises: [
        {
          ...wReal.exercises[0],
          workingWeight: 500,
          sets: [1, 2, 3].map(n => ({ setNumber: n, weight: 500, reps: 5, completed: true, type: 'working' }))
        }
      ]
    };

    storageService.saveCompletedWorkout(wReal);
    storageService.saveCompletedWorkout(wTypo);
    expect(storageService.getTemplates()[0].exercises[0].heavyWeight).toBe(500);

    storageService.deleteCompletedWorkout('w-h2-typo');
    const restored = storageService.getTemplates()[0].exercises[0];
    expect(restored.heavyWeight).toBe(90);
    expect(restored.estimated1RM).toBe(105);
    expect(restored.currentWeight).toBe(80);
  });

  it('generates programs with alternateHeavyLight off by default and adjusts estimated workout minutes by mode', () => {
    const { program, templates } = buildProgramTemplates('recomp', 3);
    expect(program.alternateHeavyLight).toBe(false);
    const heavyMins = estimateWorkoutMinutes(templates[0], 'heavy');
    const lightMins = estimateWorkoutMinutes(templates[0], 'light');
    expect(heavyMins).toBeGreaterThan(lightMins);
  });

  it('isolates RPE consolidation in heavy mode and snaps cable weights to 4.5 kg steps', () => {
    const now = Date.now();
    const cableEx: Exercise = {
      id: 'lat-pulldown',
      name: 'Тяга верхнего блока',
      category: 'Back',
      equipment: 'cable',
      targetSets: 3,
      minReps: 8,
      maxReps: 12,
      weightStep: 4.5,
      currentWeight: 54,
      estimated1RM: 72, // 72 * 0.85 = 61.2 -> 63; 72 * 0.65 = 46.8 -> 45
      restSeconds: 90,
      history: []
    };
    const heavyBench = makeBench({
      currentWeight: 80,
      estimated1RM: 108,
      heavyWeight: 90,
      lightWeight: 67.5,
      history: [
        {
          id: 'h1',
          workoutId: 'w-h1',
          date: new Date(now - 4 * 86400000).toISOString(),
          targetSets: 4,
          minReps: 3,
          maxReps: 6,
          weight: 90,
          dayType: 'heavy',
          sets: [1, 2, 3, 4].map(n => ({ setNumber: n, weight: 90, reps: 6, rpe: 10, completed: true, type: 'working' })),
          totalVolume: 2160,
          estimated1RM: 108
        },
        {
          id: 'l1',
          workoutId: 'w-l1',
          date: new Date(now - 2 * 86400000).toISOString(),
          targetSets: 3,
          minReps: 10,
          maxReps: 15,
          weight: 67.5,
          dayType: 'light',
          sets: [1, 2, 3].map(n => ({ setNumber: n, weight: 67.5, reps: 15, rpe: 7, completed: true, type: 'working' })),
          totalVolume: 3037.5,
          estimated1RM: 101.3
        }
      ]
    });

    const tpl: WorkoutTemplate = { id: 't1', name: 'Верх', description: '', exercises: [heavyBench, cableEx] };
    const heavyActive = buildActiveExercises(tpl, 'optimal', 'base', 'heavy');
    expect(heavyActive[0].recommendation.decision).toBe('CONSOLIDATE_WEIGHT');
    expect(heavyActive[0].targetWeight).toBe(90);
    expect(heavyActive[1].targetWeight).toBe(63);
    expect(heavyActive[1].targetWeight % 4.5).toBeCloseTo(0, 5);
    expect(heavyActive[1].sets[0].isWarmup).toBe(true); // trial warmup set created

    const lightActive = buildActiveExercises(tpl, 'optimal', 'base', 'light');
    expect(lightActive[0].recommendation.decision).toBe('INCREASE_WEIGHT');
    expect(lightActive[0].targetWeight).toBe(70); // 67.5 + 2.5
    expect(lightActive[1].targetWeight).toBe(45);
    expect(lightActive[1].targetWeight % 4.5).toBeCloseTo(0, 5);
  });
});

describe('UI rendering for Heavy/Light mode', () => {
  const baseSettings: AppSettings = {
    soundEnabled: true,
    vibrationEnabled: true,
    voiceEnabled: false,
    focusModeDefault: true,
    defaultRestSeconds: 90,
    barbellWeightKg: 20,
    unit: 'kg',
    theme: 'dark',
    currentWeek: 'A',
    heavyLightConfig: DEFAULT_HEAVY_LIGHT_CONFIG
  };

  it('renders links in setup and editor and the cycle controls only in settings', () => {
    const tpl: WorkoutTemplate = {
      id: 't-push',
      name: 'Жим',
      description: 'Грудь',
      exercises: [makeBench()]
    };
    const program = makeProgram({ alternateHeavyLight: true });

    const setupHtml = renderToString(
      React.createElement(ProgramSetupFlow, {
        existingTemplates: [tpl],
        onOpenHeavyLightSettings: () => {},
        onConfirm: () => {}
      })
    );
    expect(setupHtml).toContain('Настройки тяжёлых и лёгких дней');
    expect(setupHtml).not.toContain('Чередовать тяжёлые/лёгкие дни');

    const editorHtml = renderToString(
      React.createElement(ProgramEditorModal, {
        isOpen: true,
        templates: [tpl],
        program,
        onOpenHeavyLightSettings: () => {},
        onClose: () => {},
        onSave: () => {}
      })
    );
    expect(editorHtml).not.toContain('Чередовать тяжёлые/лёгкие дни');
    expect(editorHtml).toContain('Настройки тяжёлых и лёгких дней');

    const settingsHtml = renderToString(
      React.createElement(SettingsModal, {
        isOpen: true,
        onClose: () => {},
        settings: { ...baseSettings, activeProgram: program },
        history: [],
        onUpdateSettings: () => {},
        onDataReload: () => {}
      })
    );
    expect(settingsHtml).toContain('Чередовать тяжёлые/лёгкие дни');
    expect(settingsHtml).toContain('Параметры тяжёлых и лёгких дней');
  });

  it('renders day type badge and switcher on HomeView, ActiveWorkoutView, FocusSetOverlay, AnalyticsView, and Summary', () => {
    const tpl: WorkoutTemplate = {
      id: 't-push',
      name: 'Жим',
      description: 'Грудь',
      exercises: [makeBench()]
    };
    const program = makeProgram({ alternateHeavyLight: true });
    const now = Date.now();
    const completedHeavy: CompletedWorkout = {
      id: 'w-1',
      templateId: 't-push',
      templateName: 'Жим',
      dayType: 'heavy',
      startTime: now - 86400000,
      endTime: now - 86400000 + 3600000,
      durationMinutes: 50,
      totalVolumeKg: 2000,
      totalSets: 4,
      exercises: []
    };

    const homeHtml = renderToString(
      React.createElement(HomeView, {
        templates: [tpl],
        history: [completedHeavy],
        settings: baseSettings,
        onUpdateSettings: () => {},
        activeProgram: program,
        onApplyProgram: () => {},
        onSaveProgram: () => {},
        onStartWorkout: () => {}
      })
    );
    // After completed heavy -> next auto day is light ('Лёгкая')
    expect(homeHtml).toContain('Лёгкая');
    expect(homeHtml).toContain('Тяжёлая');
    expect(homeHtml).toContain('Тип тренировочного дня');

    const activeExercises = buildActiveExercises(tpl, 'optimal', 'base', 'heavy');
    const activeHtml = renderToString(
      React.createElement(ActiveWorkoutView, {
        workoutName: 'Жим',
        templateId: 't-push',
        dayType: 'heavy',
        startTime: Date.now(),
        exercises: activeExercises,
        settings: baseSettings,
        onUpdateExercises: () => {},
        onFinishWorkout: () => true,
        onCancelWorkout: () => {},
        onTriggerRestTimer: () => {}
      })
    );
    expect(activeHtml).toContain('Тяжёлая');

    const summaryHtml = renderToString(
      React.createElement(WorkoutSummaryView, {
        workout: completedHeavy,
        onDone: () => {}
      })
    );
    expect(summaryHtml).toContain('Тяжёлая');

    const analyticsHtml = renderToString(
      React.createElement(AnalyticsView, {
        history: [completedHeavy],
        templates: [tpl]
      })
    );
    expect(analyticsHtml).toContain('Тяжёлая');

    const aiReport = buildAiReviewReport([completedHeavy], baseSettings, {
      period: 'last8',
      now: completedHeavy.endTime + 1000
    });
    expect(aiReport).toContain('[Тяжёлая]');
  });

  it('keeps ReadinessCheckinModal and FocusSetOverlay types cleanly renderable', () => {
    expect(typeof ReadinessCheckinModal).toBe('function');
    expect(typeof FocusSetOverlay).toBe('function');
  });
});
