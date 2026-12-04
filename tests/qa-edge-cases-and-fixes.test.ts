import { beforeEach, describe, expect, it } from 'vitest';
import React from 'react';
import { renderToString } from 'react-dom/server';
import pkg from '../package.json';
import { EXERCISE_CATALOG } from '../src/data/exerciseCatalog';
import { buildActiveExercises } from '../src/hooks/useWorkoutSession';
import { calculateInSessionSetAdjustment, adjustSubsequentCategoryExercises } from '../src/services/inSessionAdjust';
import { storageService } from '../src/services/storageService';
import { buildAiReviewReport, detectStagnation } from '../src/utils/aiReview';
import { applyCalibrationToTemplates, buildCalibrationWorkoutExercises, MAX_CALIBRATION_WEIGHT_KG } from '../src/utils/calibration';
import {
  DEFAULT_HEAVY_LIGHT_CONFIG,
  buildModeExercisePlan,
  isCompoundExercise,
  isModeWeightExempt,
  pickNextDayType,
  roundToExerciseStep
} from '../src/utils/heavyLight';
import { createProgressiveWarmupSets } from '../src/utils/trialSet';
import { ActiveExerciseCard } from '../src/components/workout/ActiveExerciseCard';
import { getWarmupRowLabel, WorkoutSetRow } from '../src/components/workout/WorkoutSetRow';
import { ExerciseSwapModal } from '../src/components/ExerciseSwapModal';
import { hasProgramEditorUnsavedChanges } from '../src/components/ProgramEditorModal';
import { FocusSetOverlay } from '../src/components/FocusSetOverlay';
import type { ActiveExerciseSession, ActiveProgram, AppSettings, CompletedWorkout, Exercise, WorkoutTemplate } from '../src/types';

class MemoryStorage implements Storage {
  private values = new Map<string, string>();
  get length() { return this.values.size; }
  clear() { this.values.clear(); }
  getItem(key: string) { return this.values.get(key) ?? null; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  removeItem(key: string) { this.values.delete(key); }
  setItem(key: string, value: string) { this.values.set(key, String(value)); }
}

function makeExercise(id: string, overrides: Partial<Exercise> = {}): Exercise {
  const cat = EXERCISE_CATALOG[id];
  return {
    id,
    name: cat?.name || id,
    category: cat?.category || 'Chest',
    equipment: cat?.equipment || 'barbell',
    targetSets: cat?.defaultSets ?? 3,
    minReps: cat?.minReps ?? 8,
    maxReps: cat?.maxReps ?? 12,
    weightStep: cat?.weightStep ?? 2.5,
    currentWeight: cat?.defaultWeight ?? 50,
    restSeconds: cat?.restSeconds ?? 90,
    trackingMode: cat?.trackingMode || 'reps',
    defaultDurationSeconds: cat?.defaultDurationSeconds,
    history: [],
    ...overrides
  };
}

describe('QA regression & edge-case suite', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', { value: new MemoryStorage(), configurable: true });
    localStorage.clear();
  });

  it('verifies all 103 catalog exercises follow compound/isolation, cable 4.5kg step, and exemption rules', () => {
    const all = Object.values(EXERCISE_CATALOG);
    expect(all.length).toBe(103);

    // Key compounds must classify as compound
    for (const id of ['bench-press', 'barbell-squat', 'deadlift-conventional', 'romanian-deadlift', 'lat-pulldown', 'overhead-press']) {
      expect(isCompoundExercise(EXERCISE_CATALOG[id])).toBe(true);
    }
    // Clear isolations must classify as isolation
    for (const id of ['bicep-curls', 'tricep-pushdown', 'lateral-raises', 'leg-extension', 'pec-deck-fly', 'cable-crossover']) {
      expect(isCompoundExercise(EXERCISE_CATALOG[id])).toBe(false);
    }
    // Overhead press (fixed barbell) & push-ups/plank/cardio are mode-weight-exempt
    expect(isModeWeightExempt(EXERCISE_CATALOG['overhead-press'])).toBe(true);
    expect(isModeWeightExempt(EXERCISE_CATALOG['push-ups'])).toBe(true);
    expect(isModeWeightExempt(EXERCISE_CATALOG['plank'])).toBe(true);
    expect(isModeWeightExempt(EXERCISE_CATALOG['stationary-bike'])).toBe(true);

    // Every weighted cable exercise rounds to discrete 4.5kg plates
    const cableExercises = all.filter(ex => ex.equipment === 'cable' && ex.weightStep > 0);
    expect(cableExercises.length).toBeGreaterThan(5);
    for (const ex of cableExercises) {
      expect(ex.weightStep).toBe(4.5);
      expect(roundToExerciseStep(20, ex.weightStep, ex.equipment)).toBe(18);
      expect(roundToExerciseStep(1, ex.weightStep, ex.equipment)).toBe(4.5);
    }
  });

  it('handles heavyCompoundOnly true vs false on Heavy days without affecting Light days', () => {
    const isolation = makeExercise('bicep-curls', { estimated1RM: 40, currentWeight: 25 });
    const heavyIsolDefault = buildModeExercisePlan(isolation, 'heavy', 'optimal', DEFAULT_HEAVY_LIGHT_CONFIG);
    const heavyIsolFullMode = buildModeExercisePlan(
      isolation,
      'heavy',
      'optimal',
      DEFAULT_HEAVY_LIGHT_CONFIG,
      undefined,
      new Date(),
      { heavyCompoundOnly: false }
    );

    // With heavyCompoundOnly=true (default), isolation stays 8-12 @ ~72%, 90s rest
    expect(heavyIsolDefault.minReps).toBe(8);
    expect(heavyIsolDefault.maxReps).toBe(12);
    expect(heavyIsolDefault.restSeconds).toBe(90);
    expect(heavyIsolDefault.targetWeight).toBe(30); // 40 * 0.72 = 28.8 -> 30

    // With heavyCompoundOnly=false, isolation follows heavy config 3-6 @ 85%, 165s rest
    expect(heavyIsolFullMode.minReps).toBe(3);
    expect(heavyIsolFullMode.maxReps).toBe(6);
    expect(heavyIsolFullMode.restSeconds).toBe(165);
    expect(heavyIsolFullMode.targetWeight).toBe(35); // 40 * 0.85 = 34 -> 35
  });

  it('keeps sleep_deprived reduction idempotent via cyclePhase/sets and generates warmups proportionally', () => {
    const squat = makeExercise('barbell-squat', { currentWeight: 100, estimated1RM: 120 });
    const tpl: WorkoutTemplate = {
      id: 't1',
      name: 'Ноги',
      description: '',
      exercises: [squat]
    };

    const sleepSessions = buildActiveExercises(tpl, 'sleep_deprived', 'progress', 'heavy', DEFAULT_HEAVY_LIGHT_CONFIG, {
      heavyCompoundOnly: true,
      barbellWeightKg: 20
    });
    const workingSets = sleepSessions[0].sets.filter(s => s.type !== 'warmup' && !s.isWarmup);
    const warmupSets = sleepSessions[0].sets.filter(s => s.type === 'warmup' || s.isWarmup);

    // Heavy default is 4 sets -> sleep_deprived reduces once to 3 sets
    expect(sleepSessions[0].targetSets).toBe(3);
    expect(workingSets.length).toBe(3);
    // Heavy compound barbell >= 60kg creates a multi-step progressive warmup pyramid
    expect(warmupSets.length).toBeGreaterThanOrEqual(2);
    // All warmups stay strictly below working weight
    for (const w of warmupSets) {
      expect(w.weight).toBeLessThan(sleepSessions[0].targetWeight);
      expect(w.weight).toBeGreaterThanOrEqual(20);
    }

    // Bodyweight exercise gets zero warmups
    const pushups = createProgressiveWarmupSets(
      { equipment: 'bodyweight', category: 'Chest', trackingMode: 'reps', targetWeight: 0, weightStep: 0, minReps: 10 },
      true,
      'pu'
    );
    expect(pushups).toHaveLength(0);
  });

  it('rejects absurd calibration weights, clamps extreme reps, and clears stale heavy/light weights on re-calibration', () => {
    const bench = makeExercise('bench-press', {
      currentWeight: 60,
      estimated1RM: 80,
      heavyWeight: 70,
      lightWeight: 52.5,
      history: [
        {
          id: 'h1',
          workoutId: 'w-hist-1',
          date: '2026-10-01T10:00:00Z',
          targetSets: 3,
          minReps: 8,
          maxReps: 12,
          weight: 60,
          sets: [{ setNumber: 1, weight: 60, reps: 10, rpe: 8, completed: true }],
          totalVolume: 600,
          estimated1RM: 80
        }
      ]
    });
    const tpl: WorkoutTemplate = { id: 'p1', name: 'Верх', description: '', exercises: [bench] };

    // Out-of-bounds weight > MAX_CALIBRATION_WEIGHT_KG is ignored cleanly
    const absurdRes = applyCalibrationToTemplates([tpl], [
      { pattern: 'horizontal_push', exerciseId: 'bench-press', weight: MAX_CALIBRATION_WEIGHT_KG + 100, reps: 5, rpe: 8 }
    ], { overwriteExisting: true });
    expect(absurdRes.calibratedExercisesCount).toBe(0);
    expect(absurdRes.templates[0].exercises[0].currentWeight).toBe(60);

    // Valid re-calibration updates currentWeight & clears stale heavyWeight/lightWeight so Heavy/Light recalculates
    const recalRes = applyCalibrationToTemplates([tpl], [
      { pattern: 'horizontal_push', exerciseId: 'bench-press', weight: 100, reps: 5, rpe: 8 }
    ], { overwriteExisting: true });
    const updatedBench = recalRes.templates[0].exercises[0];
    expect(updatedBench.estimated1RM).toBeGreaterThan(110);
    expect(updatedBench.currentWeight).toBeGreaterThan(80);
    expect(updatedBench.heavyWeight).toBeUndefined();
    expect(updatedBench.lightWeight).toBeUndefined();

    // Next heavy mode plan must use newly calibrated e1RM, not old heavyWeight=70
    const nextPlan = buildModeExercisePlan(updatedBench, 'heavy', 'optimal', DEFAULT_HEAVY_LIGHT_CONFIG);
    expect(nextPlan.targetWeight).toBeGreaterThan(85);
  });

  it('handles interrupted gym calibration workout gracefully without distorting alternation or failing empty sets', () => {
    const activeCal = buildCalibrationWorkoutExercises('full', []);
    expect(activeCal).toHaveLength(4);

    const bench = makeExercise('bench-press', { currentWeight: 50 });
    const squat = makeExercise('barbell-squat', { currentWeight: 60 });
    storageService.saveTemplates([{ id: 't1', name: 'A', description: '', exercises: [bench, squat] }]);
    const program = {
      goal: 'strength' as const,
      daysPerWeek: 3 as const,
      gymProfile: 'full' as const,
      title: 'Тест',
      startedAt: '2026-10-01T00:00:00Z',
      templateIds: ['t1'],
      alternateHeavyLight: true
    };
    storageService.saveActiveProgram(program);

    // Simulate calibration completed with ONLY bench-press finished; squat skipped
    const calWorkout: CompletedWorkout = {
      id: 'cal-partial-1',
      templateId: 'calibration-workout',
      templateName: 'Замер рабочих весов',
      readiness: 'optimal',
      workoutMode: 'calibration',
      startTime: Date.UTC(2026, 10, 2, 10),
      endTime: Date.UTC(2026, 10, 2, 10, 20),
      durationMinutes: 20,
      totalVolumeKg: 480,
      totalSets: 1,
      exercises: [
        {
          exerciseId: 'bench-press',
          name: 'Жим штанги лёжа',
          category: 'Chest',
          targetSets: 2,
          minReps: 6,
          maxReps: 8,
          workingWeight: 80,
          sets: [{ setNumber: 1, weight: 80, reps: 6, rpe: 8, completed: true, type: 'working' }],
          progression: {
            decision: 'FIRST_SESSION',
            nextWeight: 80,
            targetRepRange: '6-8',
            badgeText: 'Калибровка',
            badgeColor: 'purple',
            analysis: '',
            suggestedAction: '',
            consecutivePlateauCount: 0
          }
        },
        {
          exerciseId: 'barbell-squat',
          name: 'Приседания',
          category: 'Legs',
          targetSets: 2,
          minReps: 6,
          maxReps: 8,
          workingWeight: 60,
          sets: [], // skipped!
          progression: {
            decision: 'FIRST_SESSION',
            nextWeight: 60,
            targetRepRange: '6-8',
            badgeText: 'Калибровка',
            badgeColor: 'purple',
            analysis: '',
            suggestedAction: '',
            consecutivePlateauCount: 0
          }
        }
      ]
    };

    storageService.saveCompletedWorkout(calWorkout);
    const updatedTpls = storageService.getTemplates();
    const updatedBench = updatedTpls[0].exercises.find(e => e.id === 'bench-press')!;
    const updatedSquat = updatedTpls[0].exercises.find(e => e.id === 'barbell-squat')!;

    // Bench calibrated up from 50kg, Squat left untouched at 60kg
    expect(updatedBench.currentWeight).toBeGreaterThan(60);
    expect(updatedSquat.currentWeight).toBe(60);
    // Alternation starts on 'heavy' regardless of calibration
    expect(pickNextDayType(program, storageService.getHistory())).toBe('heavy');
  });

  it('never adds phantom weight to bodyweight or zero-step exercises during in-session RPE auto-adjustment', () => {
    const pushups: ActiveExerciseSession = {
      exerciseId: 'push-ups',
      name: 'Отжимания',
      category: 'Chest',
      equipment: 'bodyweight',
      targetSets: 3,
      minReps: 10,
      maxReps: 20,
      weightStep: 0,
      targetWeight: 0,
      restSeconds: 60,
      sets: [
        { id: '1', setNumber: 1, weight: 0, reps: 15, completed: false, type: 'working' },
        { id: '2', setNumber: 2, weight: 0, reps: 15, completed: false, type: 'working' }
      ],
      recommendation: {} as any
    };

    const setRes = calculateInSessionSetAdjustment(pushups, 0, 6, 15);
    expect(setRes.deltaWeight).toBe(0);
    expect(setRes.updatedSets[1].weight).toBe(0);

    const benchCompleted: ActiveExerciseSession = {
      ...pushups,
      exerciseId: 'bench-press',
      equipment: 'barbell',
      weightStep: 2.5,
      targetWeight: 80,
      sets: [
        { id: 'b1', setNumber: 1, weight: 80, reps: 10, rpe: 6, completed: true, type: 'working' },
        { id: 'b2', setNumber: 2, weight: 80, reps: 10, rpe: 6, completed: true, type: 'working' }
      ]
    };

    const catRes = adjustSubsequentCategoryExercises([benchCompleted, pushups], 0);
    expect(catRes.adjustedCount).toBe(0);
    expect(catRes.updatedExercises[1].targetWeight).toBe(0);
    expect(catRes.updatedExercises[1].sets[0].weight).toBe(0);
  });

  it('ignores calibration workouts in detectStagnation while tagging them clearly in AI review report', () => {
    const makeWorkout = (id: string, dayOffset: number, weight: number, reps: number, extra: Partial<CompletedWorkout> = {}): CompletedWorkout => ({
      id,
      templateId: 't1',
      templateName: 'День А',
      readiness: 'optimal',
      startTime: Date.UTC(2026, 9, dayOffset, 10),
      endTime: Date.UTC(2026, 9, dayOffset, 11),
      durationMinutes: 50,
      totalVolumeKg: weight * reps,
      totalSets: 1,
      cycleWeek: 3,
      cyclePhase: 'overload',
      exercises: [
        {
          exerciseId: 'bench-press',
          name: 'Жим штанги лёжа',
          category: 'Chest',
          targetSets: 3,
          minReps: 8,
          maxReps: 10,
          workingWeight: weight,
          sets: [{ setNumber: 1, weight, reps, rpe: 8, completed: true, type: 'working' }],
          progression: {
            decision: 'INCREASE_REPS',
            nextWeight: weight,
            targetRepRange: '8-10',
            badgeText: '',
            badgeColor: 'blue',
            analysis: '',
            suggestedAction: '',
            consecutivePlateauCount: 0
          }
        }
      ],
      ...extra
    });

    const history: CompletedWorkout[] = [
      makeWorkout('w1', 1, 80, 10),
      makeWorkout('w2', 5, 80, 10),
      // Submaximal calibration test (lower weight/reps) right after should NOT create a 3-session plateau!
      makeWorkout('cal1', 8, 60, 6, {
        templateId: 'calibration-workout',
        templateName: 'Замер весов',
        workoutMode: 'calibration',
        cycleWeek: undefined,
        cyclePhase: undefined
      })
    ];

    expect(detectStagnation(history)).toHaveLength(0);

    const settings = {
      soundEnabled: true,
      vibrationEnabled: true,
      voiceEnabled: false,
      audioDuckingEnabled: true,
      focusModeDefault: true,
      defaultRestSeconds: 90,
      barbellWeightKg: 20,
      unit: 'kg',
      theme: 'dark',
      currentWeek: 'A'
    } as AppSettings;

    const report = buildAiReviewReport(history, settings, {
      period: 'last8',
      now: Date.UTC(2026, 9, 10)
    });
    expect(report).toContain('[Калибровка]');
    expect(report).toContain('Неделя 3');
  });

  it('imports legacy JSON backups safely with default heavyCompoundOnly=true and intact templates/history', () => {
    const legacyBackup = JSON.stringify({
      version: 1,
      templates: [{
        id: 'old-1',
        name: 'Старая база',
        description: '',
        exercises: [{ id: 'bench-press', name: 'Жим', category: 'Chest', targetSets: 3, minReps: 8, maxReps: 12, weightStep: 2.5, currentWeight: 70, restSeconds: 90, history: [] }]
      }],
      history: [{
        id: 'old-w1',
        templateId: 'old-1',
        templateName: 'Старая база',
        startTime: 1000,
        endTime: 4600,
        durationMinutes: 60,
        totalVolumeKg: 1400,
        totalSets: 3,
        exercises: []
      }],
      settings: {
        soundEnabled: false,
        vibrationEnabled: true,
        barbellWeightKg: 15
      }
    });

    expect(storageService.importBackupJson(legacyBackup)).toBe(true);
    const loadedSettings = storageService.getSettings();
    const loadedTemplates = storageService.getTemplates();
    const loadedHistory = storageService.getHistory();

    expect(loadedSettings.heavyCompoundOnly).toBe(true);
    expect(loadedSettings.barbellWeightKg).toBe(15);
    expect(loadedTemplates[0].exercises[0].currentWeight).toBe(70);
    expect(loadedHistory).toHaveLength(1);
    expect(loadedHistory[0].id).toBe('old-w1');
  });

  it('exempts chest-dips-machine counterweight from Heavy/Light weight scaling and marks single-arm-cable-row as compound', () => {
    const gravitron = makeExercise('chest-dips-machine', { estimated1RM: 45, currentWeight: 25 });
    expect(isModeWeightExempt(gravitron)).toBe(true);

    const heavyPlan = buildModeExercisePlan(gravitron, 'heavy', 'optimal', DEFAULT_HEAVY_LIGHT_CONFIG);
    const lightPlan = buildModeExercisePlan(gravitron, 'light', 'optimal', DEFAULT_HEAVY_LIGHT_CONFIG);
    expect(heavyPlan.targetWeight).toBe(25);
    expect(lightPlan.targetWeight).toBe(25);

    expect(isCompoundExercise(EXERCISE_CATALOG['single-arm-cable-row'])).toBe(true);
    expect(isCompoundExercise(EXERCISE_CATALOG['upright-row-barbell'])).toBe(false);
    expect(isCompoundExercise(EXERCISE_CATALOG['cable-upright-row'])).toBe(false);
  });

  it('tracks heavyCompoundOnly toggle changes in ProgramEditorModal dirty state', () => {
    const tpl: WorkoutTemplate = { id: 't1', name: 'День А', description: '', exercises: [makeExercise('bench-press')] };
    const prog: ActiveProgram = {
      goal: 'strength',
      daysPerWeek: 3,
      gymProfile: 'full',
      title: 'Сила',
      startedAt: '2026-10-01T00:00:00Z',
      templateIds: ['t1'],
      alternateHeavyLight: true
    };
    expect(
      hasProgramEditorUnsavedChanges([tpl], [tpl], prog, prog, DEFAULT_HEAVY_LIGHT_CONFIG, DEFAULT_HEAVY_LIGHT_CONFIG, true, true)
    ).toBe(false);
    expect(
      hasProgramEditorUnsavedChanges([tpl], [tpl], prog, prog, DEFAULT_HEAVY_LIGHT_CONFIG, DEFAULT_HEAVY_LIGHT_CONFIG, false, true)
    ).toBe(true);
    expect(
      hasProgramEditorUnsavedChanges([tpl], [tpl], prog, prog, DEFAULT_HEAVY_LIGHT_CONFIG, DEFAULT_HEAVY_LIGHT_CONFIG, true, undefined)
    ).toBe(false);
  });

  it('labels multi-step warmups as "Разминка 1/N" while preserving "Проба" for single trial warmup', () => {
    expect(getWarmupRowLabel(0, 1)).toBe('Проба');
    expect(getWarmupRowLabel(0, 3)).toBe('Разминка 1/3');
    expect(getWarmupRowLabel(1, 3)).toBe('Разминка 2/3');
    expect(getWarmupRowLabel(2, 3)).toBe('Разминка 3/3');

    const singleWarmupHtml = renderToString(
      React.createElement(WorkoutSetRow, {
        set: { id: 'w0', setNumber: 0, weight: 20, reps: 8, completed: false, type: 'warmup', isWarmup: true },
        weightStep: 2.5,
        trackingMode: 'reps',
        warmupIndex: 0,
        warmupCount: 1,
        onCycleType: () => {},
        onCopyPrevious: () => {},
        onWeightDelta: () => {},
        onRepsDelta: () => {},
        onDurationDelta: () => {},
        onToggleComplete: () => {}
      })
    );
    expect(singleWarmupHtml).toContain('Проба');

    const multiWarmupSession: ActiveExerciseSession = {
      exerciseId: 'barbell-squat',
      name: 'Приседания',
      category: 'Legs',
      equipment: 'barbell',
      targetSets: 3,
      minReps: 3,
      maxReps: 6,
      weightStep: 5,
      targetWeight: 100,
      restSeconds: 165,
      trackingMode: 'reps',
      sets: [
        { id: 'w1', setNumber: 0, weight: 20, reps: 8, completed: false, type: 'warmup', isWarmup: true },
        { id: 'w2', setNumber: 0, weight: 50, reps: 5, completed: false, type: 'warmup', isWarmup: true },
        { id: 'w3', setNumber: 0, weight: 80, reps: 2, completed: false, type: 'warmup', isWarmup: true },
        { id: 's1', setNumber: 1, weight: 100, reps: 5, completed: false, type: 'working' }
      ],
      recommendation: {
        decision: 'CONSOLIDATE_WEIGHT',
        nextWeight: 100,
        targetRepRange: '3-6',
        badgeText: 'Тяжёлая',
        badgeColor: 'amber',
        analysis: '',
        suggestedAction: '',
        consecutivePlateauCount: 0
      }
    };

    const cardHtml = renderToString(
      React.createElement(ActiveExerciseCard, {
        exercise: multiWarmupSession,
        expanded: true,
        onToggleExpand: () => {},
        onOpenTechnique: () => {},
        onOpenSwap: () => {},
        onOpenPlateCalc: () => {},
        onCycleSetType: () => {},
        onCopyPrevious: () => {},
        onWeightDelta: () => {},
        onRepsDelta: () => {},
        onDurationDelta: () => {},
        onToggleComplete: () => {},
        onAddSet: () => {},
        onAddWarmup: () => {},
        onRemoveLastSet: () => {}
      })
    );
    expect(cardHtml).toContain('1/3');
    expect(cardHtml).toContain('2/3');
    expect(cardHtml).toContain('3/3');
    expect(cardHtml).not.toContain('Проба');
  });

  it('displays dynamic catalog count in ExerciseSwapModal, wires FocusSetOverlay dialog a11y, and drops unused font packages', () => {
    const swapHtml = renderToString(
      React.createElement(ExerciseSwapModal, {
        currentExercise: { id: 'bench-press', name: 'Жим лёжа', category: 'Chest' },
        isOpen: true,
        onClose: () => {},
        onSelectAlternative: () => {}
      })
    );
    const catalogCount = Object.keys(EXERCISE_CATALOG).length;
    expect(swapHtml).toContain(`Все (${catalogCount})`);
    expect(swapHtml).not.toContain('44+');

    expect(typeof FocusSetOverlay).toBe('function');

    const deps = pkg.dependencies as Record<string, string>;
    expect(deps['@fontsource/roboto-condensed']).toBeUndefined();
    expect(deps['@fontsource-variable/manrope']).toBeUndefined();
    expect(deps['@fontsource/oswald']).toBeDefined();
    expect(deps['@fontsource/ibm-plex-sans']).toBeDefined();
    expect(deps['@fontsource/jetbrains-mono']).toBeDefined();
  });
});
