import React from 'react';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyCalibrationToTemplates,
  buildCalibrationWorkoutExercises,
  calculateCalibrated1RM,
  getCalibrationAnchors
} from '../src/utils/calibration';
import { buildModeExercisePlan, pickNextDayType } from '../src/utils/heavyLight';
import { computeWeeklyMuscleVolume, WEEKLY_SET_TARGETS } from '../src/utils/muscleBalance';
import { createProgressiveWarmupSets } from '../src/utils/trialSet';
import { buildProgramTemplates, pickTodaysTemplate } from '../src/data/programBuilder';
import { FIXED_BARBELL_WEIGHTS_KG } from '../src/data/exerciseCatalog';
import { buildActiveExercises } from '../src/hooks/useWorkoutSession';
import { storageService } from '../src/services/storageService';
import { QuickCalibrationModal } from '../src/components/QuickCalibrationModal';
import { ProgramSetupFlow } from '../src/components/ProgramSetupFlow';
import { HomeView } from '../src/components/HomeView';
import { ProgramEditorModal } from '../src/components/ProgramEditorModal';
import { SettingsModal } from '../src/components/SettingsModal';
import { ReadinessCheckinModal } from '../src/components/ReadinessCheckinModal';
import { ActiveWorkoutView } from '../src/components/ActiveWorkoutView';
import { FocusSetOverlay, getFocusSetPhaseLabel } from '../src/components/FocusSetOverlay';
import { ExerciseHistoryChart } from '../src/components/ExerciseHistoryChart';
import { AnalyticsView } from '../src/components/AnalyticsView';
import { WorkoutSummaryView } from '../src/components/WorkoutSummaryView';
import type {
  ActiveExerciseSession,
  ActiveProgram,
  AppSettings,
  CompletedWorkout,
  Exercise,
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

function makeEx(overrides: Partial<Exercise> = {}): Exercise {
  return {
    id: 'bench-press',
    name: 'Жим штанги лёжа',
    category: 'Chest',
    equipment: 'barbell',
    targetSets: 3,
    minReps: 8,
    maxReps: 12,
    weightStep: 2.5,
    currentWeight: 60,
    restSeconds: 90,
    history: [],
    ...overrides
  };
}

function makeSettings(overrides: Partial<AppSettings> = {}): AppSettings {
  return {
    ...storageService.getSettings(),
    barbellWeightKg: 20,
    soundEnabled: false,
    vibrationEnabled: false,
    heavyCompoundOnly: true,
    ...overrides
  };
}

describe('Calibration & Trainer Improvements', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: new MemoryStorage(),
      configurable: true
    });
  });

  describe('calculateCalibrated1RM (RIR-adjusted Epley)', () => {
    it('matches standard Epley when RPE is omitted or RPE=10', () => {
      expect(calculateCalibrated1RM(80, 6)).toBe(96);
      expect(calculateCalibrated1RM(80, 6, 10)).toBe(96);
    });

    it('adds RIR = (10 - rpe) effective reps when RPE is in 6..10', () => {
      // 80 * (1 + (6 + 2) / 30) = 101.333 -> 101.3
      expect(calculateCalibrated1RM(80, 6, 8)).toBe(101.3);
      // 60 * (1 + (8 + 4) / 30) = 60 * 1.4 = 84
      expect(calculateCalibrated1RM(60, 8, 6)).toBe(84);
    });

    it('returns 0 for non-positive or invalid inputs', () => {
      expect(calculateCalibrated1RM(0, 8, 8)).toBe(0);
      expect(calculateCalibrated1RM(60, 0, 8)).toBe(0);
      expect(calculateCalibrated1RM(Number.NaN, 8)).toBe(0);
    });
  });

  describe('getCalibrationAnchors & applyCalibrationToTemplates', () => {
    it('selects profile-appropriate 4 anchor exercises', () => {
      expect(getCalibrationAnchors('full').map(a => a.exerciseId)).toEqual([
        'bench-press',
        'barbell-squat',
        'barbell-row',
        'romanian-deadlift'
      ]);
      expect(getCalibrationAnchors('dumbbells').map(a => a.exerciseId)).toEqual([
        'db-bench-press',
        'goblet-squat',
        'db-row',
        'db-rdl'
      ]);
      expect(getCalibrationAnchors('home').map(a => a.exerciseId)).toEqual([
        'db-bench-press',
        'goblet-squat',
        'db-row',
        'db-rdl'
      ]);
    });

    it('transfers weights across exercises respecting equipment rounding, fixed barbells, cables, and bodyweight exemption', () => {
      const templates: WorkoutTemplate[] = [
        {
          id: 't1',
          name: 'День А',
          description: '',
          exercises: [
            makeEx({ id: 'bench-press', currentWeight: 40, minReps: 8, maxReps: 10 }),
            makeEx({ id: 'incline-db-press', name: 'Жим гантелей под углом', equipment: 'dumbbell', weightStep: 2, currentWeight: 12 }),
            makeEx({ id: 'lat-pulldown', name: 'Тяга верхнего блока', category: 'Back', equipment: 'cable', weightStep: 4.5, currentWeight: 36 }),
            makeEx({ id: 'overhead-press', name: 'Армейский жим', category: 'Shoulders', equipment: 'fixed-barbell', weightStep: 5, currentWeight: 20 }),
            makeEx({ id: 'pullups', name: 'Подтягивания', category: 'Back', equipment: 'bodyweight', weightStep: 0, currentWeight: 0 }),
            makeEx({ id: 'treadmill-walk', name: 'Дорожка', category: 'Cardio', equipment: 'machine', trackingMode: 'duration', weightStep: 0, currentWeight: 0 })
          ]
        }
      ];

      const res = applyCalibrationToTemplates(templates, [
        { pattern: 'horizontal_push', exerciseId: 'bench-press', weight: 80, reps: 6, rpe: 8 },
        { pattern: 'pull', exerciseId: 'barbell-row', weight: 70, reps: 8, rpe: 8 }
      ]);

      expect(res.calibratedExercisesCount).toBe(4);
      const out = res.templates[0].exercises;
      expect(out[0].estimated1RM).toBe(101.3);
      expect(out[0].currentWeight).toBeGreaterThan(70);
      expect(out[1].estimated1RM).toBeGreaterThan(25);
      // Cable 4.5 kg step rounding check
      expect(Math.round((out[2].currentWeight / 4.5) * 100) / 100).toBe(Math.round(out[2].currentWeight / 4.5));
      // Fixed barbell snapped to catalog discrete weights
      expect(FIXED_BARBELL_WEIGHTS_KG).toContain(out[3].currentWeight);
      // Bodyweight and cardio left untouched
      expect(out[4].estimated1RM).toBeUndefined();
      expect(out[4].currentWeight).toBe(0);
      expect(out[5].estimated1RM).toBeUndefined();
      expect(out[5].currentWeight).toBe(0);
    });

    it('preserves exercises with existing real history unless overwriteExisting=true', () => {
      const trainedCurl = makeEx({
        id: 'bicep-curls',
        name: 'Сгибания',
        category: 'Arms',
        equipment: 'barbell',
        weightStep: 2.5,
        currentWeight: 32.5,
        history: [
          {
            id: 'h1',
            workoutId: 'w1',
            date: '2026-10-01T10:00:00Z',
            targetSets: 3,
            minReps: 10,
            maxReps: 12,
            weight: 32.5,
            sets: [{ setNumber: 1, weight: 32.5, reps: 10, completed: true }],
            totalVolume: 325,
            estimated1RM: 43.3
          }
        ]
      });

      const resKeep = applyCalibrationToTemplates(
        [{ id: 't', name: 'A', description: '', exercises: [trainedCurl] }],
        [{ pattern: 'pull', exerciseId: 'barbell-row', weight: 90, reps: 5, rpe: 9 }],
        { overwriteExisting: false }
      );
      expect(resKeep.calibratedExercisesCount).toBe(0);
      expect(resKeep.templates[0].exercises[0].currentWeight).toBe(32.5);

      const resOverwrite = applyCalibrationToTemplates(
        [{ id: 't', name: 'A', description: '', exercises: [trainedCurl] }],
        [{ pattern: 'pull', exerciseId: 'barbell-row', weight: 90, reps: 5, rpe: 9 }],
        { overwriteExisting: true }
      );
      expect(resOverwrite.calibratedExercisesCount).toBe(1);
      expect(resOverwrite.templates[0].exercises[0].currentWeight).not.toBe(32.5);
    });
  });

  describe('In-gym Calibration Workout & Storage Isolation', () => {
    it('builds 4 anchor ramp-up exercises and keeps split/heavy-light rotation unaffected on completion', () => {
      const built = buildProgramTemplates('bulk', 3, [], 'full', 1, 0, true);
      storageService.saveTemplates(built.templates);
      storageService.saveActiveProgram(built.program);

      const calExercises = buildCalibrationWorkoutExercises('full', built.templates);
      expect(calExercises).toHaveLength(4);
      expect(calExercises.map(e => e.exerciseId)).toEqual([
        'bench-press',
        'barbell-squat',
        'barbell-row',
        'romanian-deadlift'
      ]);
      expect(calExercises[0].sets.some(s => s.isWarmup || s.type === 'warmup')).toBe(true);
      expect(calExercises[0].sets.filter(s => s.type === 'working').length).toBe(2);

      const completedCalibration: CompletedWorkout = {
        id: 'w-cal-1',
        templateId: 'calibration',
        templateName: 'Калибровка весов',
        workoutMode: 'calibration',
        readiness: 'optimal',
        startTime: Date.now() - 1200_000,
        endTime: Date.now(),
        durationMinutes: 20,
        totalVolumeKg: 1400,
        totalSets: 4,
        exercises: [
          {
            exerciseId: 'bench-press',
            name: 'Жим штанги лёжа',
            category: 'Chest',
            targetSets: 2,
            minReps: 6,
            maxReps: 8,
            workingWeight: 80,
            sets: [
              { setNumber: 1, weight: 80, reps: 6, rpe: 8, type: 'working' }
            ],
            progression: calExercises[0].recommendation
          }
        ]
      };

      storageService.saveCompletedWorkout(completedCalibration);
      const historyAfter = storageService.getHistory();
      expect(historyAfter[0]?.workoutMode).toBe('calibration');

      // Does not pollute exercise history or advance template / heavy-light order
      const templatesAfter = storageService.getTemplates();
      const bench = templatesAfter.flatMap(t => t.exercises).find(e => e.id === 'bench-press');
      expect(bench?.history).toHaveLength(0);
      expect(bench?.estimated1RM).toBe(101.3);

      const nextTemplate = pickTodaysTemplate(templatesAfter, built.program, [completedCalibration]);
      expect(nextTemplate?.id).toBe(built.program.templateIds[0]);
      expect(pickNextDayType(built.program, [completedCalibration])).toBe('heavy');
    });
  });

  describe('Compound-only Heavy Day, Pyramid Warmups & Sleep Protection', () => {
    it('keeps isolation exercises at hypertrophy 8-12 reps on Heavy days when heavyCompoundOnly=true', () => {
      const compound = makeEx({ id: 'bench-press', estimated1RM: 100 });
      const isolation = makeEx({ id: 'cable-crossover', name: 'Кроссовер', equipment: 'cable', weightStep: 4.5, estimated1RM: 45 });

      const planComp = buildModeExercisePlan(compound, 'heavy', 'optimal', undefined, undefined, undefined, { heavyCompoundOnly: true });
      const planIso = buildModeExercisePlan(isolation, 'heavy', 'optimal', undefined, undefined, undefined, { heavyCompoundOnly: true });
      const planIsoHeavyAll = buildModeExercisePlan(isolation, 'heavy', 'optimal', undefined, undefined, undefined, { heavyCompoundOnly: false });

      expect(planComp.minReps).toBe(3);
      expect(planComp.maxReps).toBe(6);
      expect(planIso.minReps).toBe(8);
      expect(planIso.maxReps).toBe(12);
      expect(planIso.restSeconds).toBe(90);
      expect(planIsoHeavyAll.minReps).toBe(3);
      expect(planIsoHeavyAll.maxReps).toBe(6);
    });

    it('creates progressive warmup pyramid for heavy compounds >= 60 kg and keeps single trial set in normal mode', () => {
      const heavyWarmups = createProgressiveWarmupSets(
        { equipment: 'barbell', category: 'Chest', trackingMode: 'reps', targetWeight: 100, weightStep: 2.5, minReps: 5 },
        true,
        'pyr',
        20
      );
      expect(heavyWarmups.length).toBeGreaterThanOrEqual(2);
      expect(heavyWarmups[0].weight).toBeLessThan(heavyWarmups[heavyWarmups.length - 1].weight);

      const template: WorkoutTemplate = {
        id: 't-warm',
        name: 'Тяжёлый жим',
        description: '',
        exercises: [
          makeEx({
            id: 'bench-press',
            targetSets: 4,
            currentWeight: 100,
            estimated1RM: 120
          })
        ]
      };

      const heavyOptimal = buildActiveExercises(template, 'optimal', 'base', 'heavy', undefined, {
        heavyCompoundOnly: true,
        barbellWeightKg: 20
      });
      const heavySleepDeprived = buildActiveExercises(template, 'sleep_deprived', 'base', 'heavy', undefined, {
        heavyCompoundOnly: true,
        barbellWeightKg: 20
      });

      const optWorking = heavyOptimal[0].sets.filter(s => !s.isWarmup);
      const sleepWorking = heavySleepDeprived[0].sets.filter(s => !s.isWarmup);
      expect(heavyOptimal[0].sets.filter(s => s.isWarmup).length).toBeGreaterThanOrEqual(2);
      expect(optWorking).toHaveLength(4);
      expect(sleepWorking).toHaveLength(3); // sleep_deprived reduces working sets by 1 (min 2)
    });
  });

  describe('Weekly Muscle Volume Analytics', () => {
    it('counts completed working sets in the current Monday-Sunday week accurately', () => {
      // Wednesday noon UTC
      const wednesday = new Date(2026, 9, 14, 12, 0, 0).getTime();
      const prevWeek = new Date(2026, 9, 10, 12, 0, 0).getTime();
      const history: CompletedWorkout[] = [
        {
          id: 'old',
          templateId: 't1',
          templateName: 'Old',
          startTime: prevWeek,
          endTime: prevWeek,
          durationMinutes: 40,
          totalVolumeKg: 1000,
          totalSets: 4,
          exercises: [
            {
              exerciseId: 'bench-press',
              name: 'Жим',
              category: 'Chest',
              targetSets: 4,
              minReps: 8,
              maxReps: 10,
              workingWeight: 80,
              sets: Array.from({ length: 4 }, (_, i) => ({ setNumber: i + 1, weight: 80, reps: 8 })),
              progression: {} as ActiveExerciseSession['recommendation']
            }
          ]
        },
        {
          id: 'cur',
          templateId: 't1',
          templateName: 'Current',
          startTime: wednesday - 3600_000,
          endTime: wednesday,
          durationMinutes: 45,
          totalVolumeKg: 2500,
          totalSets: 11,
          exercises: [
            {
              exerciseId: 'bench-press',
              name: 'Жим',
              category: 'Chest',
              targetSets: 10,
              minReps: 8,
              maxReps: 10,
              workingWeight: 80,
              sets: [
                { setNumber: 0, weight: 40, reps: 5, isWarmup: true, type: 'warmup' },
                ...Array.from({ length: 10 }, (_, i) => ({ setNumber: i + 1, weight: 80, reps: 8, completed: true }))
              ],
              progression: {} as ActiveExerciseSession['recommendation']
            },
            {
              exerciseId: 'treadmill',
              name: 'Дорожка',
              category: 'Cardio',
              targetSets: 1,
              minReps: 1,
              maxReps: 1,
              workingWeight: 0,
              sets: [{ setNumber: 1, weight: 0, reps: 1, durationSeconds: 1200 }],
              progression: {} as ActiveExerciseSession['recommendation']
            }
          ]
        }
      ];

      const summary = computeWeeklyMuscleVolume(history, wednesday);
      const chest = summary.find(s => s.category === 'Chest')!;
      const back = summary.find(s => s.category === 'Back')!;
      expect(chest.sets).toBe(10);
      expect(chest.minTarget).toBe(WEEKLY_SET_TARGETS.Chest.min);
      expect(chest.status).toBe('optimal');
      expect(back.sets).toBe(0);
      expect(back.status).toBe('low');
    });
  });

  describe('UI Rendering for Phase 2 Features', () => {
    it('renders QuickCalibrationModal, ProgramSetupFlow, HomeView, ProgramEditorModal & SettingsModal', () => {
      const built = buildProgramTemplates('bulk', 3, [], 'full', 1, 0, true);
      const settings = makeSettings({ activeProgram: built.program });

      const modalHtml = renderToString(
        React.createElement(QuickCalibrationModal, {
          isOpen: true,
          gymProfile: 'full',
          templates: built.templates,
          onClose: () => {},
          onApply: () => {}
        })
      );
      expect(modalHtml).toContain('Быстрая калибровка весов');
      expect(modalHtml).toContain('Жим (горизонтальный)');
      expect(modalHtml).toContain('Применить к программе');

      const setupHtml = renderToString(
        React.createElement(ProgramSetupFlow, {
          existingTemplates: built.templates,
          onConfirm: () => {}
        })
      );
      expect(setupHtml).toContain('Стартовые веса (калибровка)');
      expect(setupHtml).toContain('Обычный старт');
      expect(setupHtml).toContain('Ввести веса');
      expect(setupHtml).toContain('Тест в зале');

      const homeHtml = renderToString(
        React.createElement(HomeView, {
          templates: built.templates,
          history: [],
          settings,
          activeProgram: built.program,
          onUpdateSettings: () => {},
          onApplyProgram: () => {},
          onStartWorkout: () => {},
          onSaveProgram: () => {},
          onStartCalibration: () => {},
          onApplyQuickCalibration: () => 0
        })
      );
      expect(homeHtml).toContain('Быстрая калибровка');
      expect(homeHtml).toContain('Калибровка в зале');

      const editorHtml = renderToString(
        React.createElement(ProgramEditorModal, {
          isOpen: true,
          templates: built.templates,
          program: built.program,
          onOpenHeavyLightSettings: () => {},
          onClose: () => {},
          onSave: () => {}
        })
      );
      expect(editorHtml).toContain('Настройки тяжёлых и лёгких дней');

      const settingsHtml = renderToString(
        React.createElement(SettingsModal, {
          isOpen: true,
          onClose: () => {},
          settings,
          history: [],
          onUpdateSettings: () => {},
          onDataReload: () => {}
        })
      );
      expect(settingsHtml).toContain('Тяжёлая только для базы');
    });

    it('renders ExerciseHistoryChart e1RM & Heavy/Light filters, ActiveWorkout calibration banner, FocusSetOverlay pyramid label, Analytics volume & Summary Rep PR', () => {
      const chartHtml = renderToString(
        React.createElement(ExerciseHistoryChart, {
          history: [
            {
              id: '1',
              workoutId: 'w1',
              date: new Date(Date.now() - 6 * 86400000).toISOString(),
              targetSets: 3,
              minReps: 4,
              maxReps: 6,
              weight: 85,
              sets: [],
              totalVolume: 1275,
              estimated1RM: 99.2,
              dayType: 'heavy'
            },
            {
              id: '2',
              workoutId: 'w2',
              date: new Date(Date.now() - 2 * 86400000).toISOString(),
              targetSets: 3,
              minReps: 10,
              maxReps: 14,
              weight: 65,
              sets: [],
              totalVolume: 2340,
              estimated1RM: 91,
              dayType: 'light'
            }
          ]
        })
      );
      expect(chartHtml).toContain('e1RM');
      expect(chartHtml).toContain('Тяжёлые');
      expect(chartHtml).toContain('Лёгкие');

      const calEx = buildCalibrationWorkoutExercises('full', []);
      const activeCalHtml = renderToString(
        React.createElement(ActiveWorkoutView, {
          workoutName: 'Калибровка весов',
          templateId: 'calibration',
          workoutMode: 'calibration',
          startTime: Date.now() - 60000,
          exercises: calEx,
          settings: makeSettings(),
          onUpdateExercises: () => {},
          onFinishWorkout: () => true,
          onCancelWorkout: () => {},
          onTriggerRestTimer: () => {}
        })
      );
      expect(activeCalHtml).toContain('Калибровка весов:');

      const pyramidPhase = getFocusSetPhaseLabel({
        isWarmup: true,
        warmupCount: 2,
        setIndex: 0,
        category: 'Chest',
        setNumber: 0
      });
      expect(pyramidPhase.headerLabel).toBe('Разминка · шаг 1 из 2');
      expect(pyramidPhase.hintText).toBe('Плавный разогрев перед тяжёлым рабочим весом.');

      const singleTrialPhase = getFocusSetPhaseLabel({
        isWarmup: true,
        warmupCount: 1,
        setIndex: 0,
        category: 'Chest',
        setNumber: 0
      });
      expect(singleTrialPhase.headerLabel).toBe('Пробный подход');

      expect(renderToString(
        React.createElement(FocusSetOverlay, {
          exercise: {
            ...calEx[0],
            sets: [
              { id: 'w1', setNumber: 0, weight: 20, reps: 5, completed: false, isWarmup: true, type: 'warmup' },
              { id: 'w2', setNumber: 0, weight: 50, reps: 3, completed: false, isWarmup: true, type: 'warmup' },
              { id: 's1', setNumber: 1, weight: 80, reps: 5, completed: false, type: 'working' }
            ]
          },
          set: { id: 'w1', setNumber: 0, weight: 20, reps: 5, completed: false, isWarmup: true, type: 'warmup' },
          setIndex: 0,
          exerciseNumber: 1,
          exerciseCount: 4,
          showIntroduction: false,
          barbellWeight: 20,
          onConfirmIntroduction: () => {},
          onClose: () => {},
          onWeightDelta: () => {},
          onRepsDelta: () => {},
          onDurationDelta: () => {},
          onComplete: () => {}
        })
      )).toBe('');

      const priorWorkout: CompletedWorkout = {
        id: 'w-prev',
        templateId: 't1',
        templateName: 'День А',
        dayType: 'light',
        startTime: Date.now() - 4 * 86400000,
        endTime: Date.now() - 4 * 86400000,
        durationMinutes: 45,
        totalVolumeKg: 2000,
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
            sets: [{ setNumber: 1, weight: 65, reps: 12 }],
            progression: calEx[0].recommendation
          }
        ]
      };

      const todayWorkout: CompletedWorkout = {
        ...priorWorkout,
        id: 'w-now',
        startTime: Date.now() - 3600_000,
        endTime: Date.now(),
        totalVolumeKg: 2275,
        exercises: [
          {
            ...priorWorkout.exercises[0],
            sets: [{ setNumber: 1, weight: 65, reps: 14 }]
          }
        ]
      };

      const summaryHtml = renderToString(
        React.createElement(WorkoutSummaryView, {
          workout: todayWorkout,
          history: [priorWorkout, todayWorkout],
          previousVolumeKg: 2000,
          onDone: () => {}
        })
      );
      expect(summaryHtml).toContain('Рекорды повторений (Rep PR)');
      expect(summaryHtml).toContain('+2 к прошлому 12');

      const calSummaryHtml = renderToString(
        React.createElement(WorkoutSummaryView, {
          workout: { ...todayWorkout, id: 'w-cal', templateId: 'calibration', workoutMode: 'calibration' },
          onDone: () => {}
        })
      );
      expect(calSummaryHtml).toContain('Калибровка завершена');
      expect(calSummaryHtml).toContain('Веса программы настроены');

      const analyticsHtml = renderToString(
        React.createElement(AnalyticsView, {
          history: [
            todayWorkout,
            { ...todayWorkout, id: 'w-cal', templateId: 'calibration', templateName: 'Калибровка весов', workoutMode: 'calibration' }
          ],
          templates: []
        })
      );
      expect(analyticsHtml).toContain('Объём по мышцам за неделю');
      expect(analyticsHtml).toContain('Калибровка');

      expect(typeof ReadinessCheckinModal).toBe('function');
    });
  });
});
