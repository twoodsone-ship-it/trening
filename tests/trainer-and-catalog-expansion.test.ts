import { beforeEach, describe, expect, it } from 'vitest';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { EXERCISE_CATALOG } from '../src/data/exerciseCatalog';
import { getEffectiveProgramCycle } from '../src/data/programBuilder';
import { buildActiveExercises } from '../src/hooks/useWorkoutSession';
import { calculateInSessionSetAdjustment } from '../src/services/inSessionAdjust';
import { evaluateDoubleProgression } from '../src/services/progressionEngine';
import { applyAiCoachRecommendations, exportProgramOnlyJson, importProgramOnlyJson, parseAiCoachPayload } from '../src/utils/aiCoachSync';
import { buildAiReviewReport, buildWeeklyCoachSummary } from '../src/utils/aiReview';
import { applyCalibrationToTemplates } from '../src/utils/calibration';
import { DEFAULT_HEAVY_LIGHT_CONFIG, buildModeExercisePlan, isCompoundExercise, isModeWeightExempt } from '../src/utils/heavyLight';
import { applyPermanentSwapToProgram, getFrequentSwapSuggestion, getRecentBreakDays, resolveAutoCoachNote, trackProgramSwaps } from '../src/utils/workoutNotes';
import { RpePickerModal } from '../src/components/RpePickerModal';
import { ActiveExerciseCard } from '../src/components/workout/ActiveExerciseCard';
import type { ActiveExerciseSession, ActiveProgram, AppSettings, CompletedWorkout, Exercise, ExerciseSession, WorkoutTemplate } from '../src/types';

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
    currentWeight: cat?.defaultWeight ?? 40,
    restSeconds: cat?.restSeconds ?? 90,
    trackingMode: cat?.trackingMode || 'reps',
    defaultDurationSeconds: cat?.defaultDurationSeconds,
    isCounterweight: cat?.isCounterweight,
    unilateral: cat?.unilateral,
    history: [],
    ...overrides
  };
}

const baseProgram: ActiveProgram = {
  goal: 'recomp',
  daysPerWeek: 3,
  gymProfile: 'full',
  title: 'Рекомпозиция · 3×/нед',
  startedAt: new Date(Date.now() - 2 * 86400000).toISOString(),
  templateIds: ['t1']
};

describe('Coach-client enhancements, AI JSON sync, counterweight & catalog expansion', () => {
  beforeEach(() => {
    // Pure tests without global storage dependency
  });

  it('includes all 16 newly recommended exercises with valid metadata, alternatives, and compound/exempt rules', () => {
    const expectedIds = [
      'hip-abduction-machine',
      'hip-adduction-machine',
      'cable-glute-kickback',
      'step-ups',
      'front-squat',
      'pull-ups-assisted',
      'hammer-seated-row',
      'barbell-shrugs',
      'db-shrugs',
      'barbell-overhead-press',
      'cable-rear-delt-fly',
      'pallof-press',
      'side-plank',
      'dead-bug',
      'treadmill-incline',
      'elliptical'
    ];

    for (const id of expectedIds) {
      const item = EXERCISE_CATALOG[id];
      expect(item).toBeDefined();
      expect(item.alternatives.length).toBeGreaterThan(0);
      for (const altId of item.alternatives) {
        expect(EXERCISE_CATALOG[altId]).toBeDefined();
      }
      expect(item.technique.setup.length).toBeGreaterThan(5);
    }

    expect(isModeWeightExempt(EXERCISE_CATALOG['pull-ups-assisted'])).toBe(true);
    expect(EXERCISE_CATALOG['pull-ups-assisted'].isCounterweight).toBe(true);
    expect(EXERCISE_CATALOG['step-ups'].unilateral).toBe(true);
    expect(EXERCISE_CATALOG['pallof-press'].weightStep).toBe(4.5);
    expect(isCompoundExercise(EXERCISE_CATALOG['front-squat'])).toBe(true);
    expect(isCompoundExercise(EXERCISE_CATALOG['barbell-overhead-press'])).toBe(true);
    expect(isCompoundExercise(EXERCISE_CATALOG['hammer-seated-row'])).toBe(true);
  });

  it('runs reverse progression on counterweight machines (reduces assistance when progressing)', () => {
    const successSession: ExerciseSession = {
      id: 'cw-1',
      workoutId: 'w-1',
      date: new Date().toISOString(),
      targetSets: 3,
      minReps: 8,
      maxReps: 12,
      weight: 30,
      sets: [
        { setNumber: 1, weight: 30, reps: 12, rpe: 8, completed: true, type: 'working' },
        { setNumber: 2, weight: 30, reps: 12, rpe: 8, completed: true, type: 'working' },
        { setNumber: 3, weight: 30, reps: 12, rpe: 8, completed: true, type: 'working' }
      ],
      totalVolume: 1080,
      estimated1RM: 42
    };

    const rec = evaluateDoubleProgression(3, 8, 12, 5, 30, [successSession], 'optimal', new Date(), { isCounterweight: true });
    expect(rec.decision).toBe('INCREASE_WEIGHT');
    expect(rec.nextWeight).toBe(25); // 30 - 5 kg assistance
    expect(rec.badgeText).toContain('−5 кг помощи');

    // Heavy/Light mode preserves counterweight reverse progression without % e1RM scaling
    const heavyCwSession: ExerciseSession = {
      ...successSession,
      targetSets: 4,
      minReps: 3,
      maxReps: 6,
      dayType: 'heavy',
      sets: [
        { setNumber: 1, weight: 30, reps: 6, rpe: 8, completed: true, type: 'working' },
        { setNumber: 2, weight: 30, reps: 6, rpe: 8, completed: true, type: 'working' },
        { setNumber: 3, weight: 30, reps: 6, rpe: 8, completed: true, type: 'working' },
        { setNumber: 4, weight: 30, reps: 6, rpe: 8, completed: true, type: 'working' }
      ]
    };
    const gravitron = makeExercise('pull-ups-assisted', { currentWeight: 30, estimated1RM: 100, history: [heavyCwSession] });
    const hlPlan = buildModeExercisePlan(gravitron, 'heavy', 'optimal', DEFAULT_HEAVY_LIGHT_CONFIG, undefined, new Date());
    expect(hlPlan.targetWeight).toBe(25);

    // In-session RPE <= 6 on counterweight reduces assistance on upcoming sets
    const activeCw: ActiveExerciseSession = {
      exerciseId: 'pull-ups-assisted',
      name: 'Подтягивания в гравитроне',
      category: 'Back',
      equipment: 'machine',
      isCounterweight: true,
      targetSets: 3,
      minReps: 8,
      maxReps: 12,
      weightStep: 5,
      targetWeight: 30,
      restSeconds: 90,
      sets: [
        { id: '1', setNumber: 1, weight: 30, reps: 12, completed: false },
        { id: '2', setNumber: 2, weight: 30, reps: 12, completed: false }
      ],
      recommendation: {} as any
    };
    const adjust = calculateInSessionSetAdjustment(activeCw, 0, 6, 12);
    expect(adjust.deltaWeight).toBe(-5);
    expect(adjust.updatedSets[1].weight).toBe(25);
  });

  it('parses and applies two-way AI Coach JSON blocks cleanly without erasing history', () => {
    const rawReply = `Отличная неделя! Держим жим уверенно, тягу меняем на Хаммер из-за поясницы.
\`\`\`json
{
  "programNote": "Фокус на контроле эксцентрики 2 секунды.",
  "deloadAction": "force",
  "exercises": [
    {
      "exerciseId": "bench-press",
      "suggestedWeightKg": 83.2,
      "suggestedSets": 4,
      "suggestedRepRange": "6-8",
      "comment": "Локти 45°, пауза у груди 1 с."
    },
    {
      "exerciseId": "barbell-row",
      "replaceWithExerciseId": "hammer-seated-row",
      "comment": "Бережём поясницу на этой неделе."
    },
    {
      "exerciseId": "lat-pulldown",
      "suggestedWeightKg": 50,
      "comment": "Тяни локтями вниз."
    }
  ]
}
\`\`\``;

    const parsed = parseAiCoachPayload(rawReply);
    expect(parsed).not.toBeNull();
    expect(parsed!.exercises).toHaveLength(3);

    const bench = makeExercise('bench-press', {
      currentWeight: 80,
      heavyWeight: 85,
      history: [{ id: 's1', workoutId: 'w1', date: '2026-10-01', targetSets: 3, minReps: 8, maxReps: 12, weight: 80, sets: [{ setNumber: 1, weight: 80, reps: 10, completed: true }], totalVolume: 800, estimated1RM: 106 }]
    });
    const row = makeExercise('barbell-row', { currentWeight: 70 });
    const pulldown = makeExercise('lat-pulldown', { currentWeight: 45 });
    const tpl: WorkoutTemplate = { id: 't1', name: 'Верх', description: '', exercises: [bench, row, pulldown] };

    const applied = applyAiCoachRecommendations([tpl], baseProgram, parsed!, { currentCycleBlock: 1 });
    expect(applied.commentsCount).toBe(3);
    expect(applied.swappedCount).toBe(1);
    expect(applied.deloadUpdated).toBe(true);
    expect(applied.program?.deloadOverride).toBe('force');
    expect(applied.program?.coachSummaryNote).toContain('эксцентрики');

    const [newBench, newRow, newPulldown] = applied.templates[0].exercises;
    expect(newBench.currentWeight).toBe(82.5); // rounded to 2.5kg
    expect(newBench.targetSets).toBe(4);
    expect(newBench.minReps).toBe(6);
    expect(newBench.maxReps).toBe(8);
    expect(newBench.coachNote).toContain('Локти 45°');
    expect(newBench.history).toHaveLength(1); // history preserved!
    expect(newBench.heavyWeight).toBeUndefined(); // cleared to recalc cleanly

    expect(newRow.id).toBe('hammer-seated-row');
    expect(newRow.coachNote).toContain('поясницу');
    expect(newPulldown.currentWeight).toBe(49.5); // snapped to 4.5kg cable stack!
  });

  it('exports & imports program templates separately without wiping personal history', () => {
    const coachBench = makeExercise('bench-press', { currentWeight: 60, coachNote: 'Пауза на груди' });
    const clientBench = makeExercise('bench-press', {
      currentWeight: 90,
      estimated1RM: 115,
      history: [{ id: 'h1', workoutId: 'w1', date: '2026-11-01', targetSets: 3, minReps: 8, maxReps: 10, weight: 90, sets: [{ setNumber: 1, weight: 90, reps: 8, completed: true }], totalVolume: 720, estimated1RM: 114 }]
    });

    const json = exportProgramOnlyJson(
      [{ id: 't1', name: 'Сила А', description: 'Жим', exercises: [coachBench] }],
      { ...baseProgram, coachSummaryNote: 'Держим ритм 3 раза в неделю' }
    );
    expect(json).toContain('ironforge_program_template_v1');

    const imported = importProgramOnlyJson(json, [{ id: 'client-old', name: 'Старая', description: '', exercises: [clientBench] }]);
    expect(imported).not.toBeNull();
    expect(imported!.program.coachSummaryNote).toContain('3 раза');
    const mergedBench = imported!.templates[0].exercises[0];
    expect(mergedBench.coachNote).toBe('Пауза на груди');
    expect(mergedBench.history).toHaveLength(1);
    expect(mergedBench.currentWeight).toBe(90); // client's real history preserved!
  });

  it('renders RIR labels in RpePickerModal, discomfort/coachNote in ActiveExerciseCard, and weekly summary + discomfort in AI review', () => {
    const rpeHtml = renderToString(
      React.createElement(RpePickerModal, {
        isOpen: true,
        initialRpe: 8,
        exerciseName: 'Жим лёжа',
        setLabel: 'Сет 1',
        onConfirm: () => {},
        onSkip: () => {}
      })
    );
    expect(rpeHtml).toContain('4+ в зап.');
    expect(rpeHtml).toContain('2 в зап.');
    expect(rpeHtml).toContain('Отказ');

    const cardSession: ActiveExerciseSession = {
      exerciseId: 'db-bench-press',
      name: 'Жим гантелей лёжа',
      category: 'Chest',
      equipment: 'dumbbell',
      unilateral: true,
      coachNote: 'Не разводи локти шире 60°',
      targetSets: 3,
      minReps: 8,
      maxReps: 12,
      weightStep: 2,
      targetWeight: 24,
      restSeconds: 90,
      sets: [{ id: '1', setNumber: 1, weight: 24, reps: 10, completed: false, type: 'working' }],
      recommendation: {
        decision: 'INCREASE_REPS',
        nextWeight: 24,
        targetRepRange: '8-12',
        badgeText: 'Набор',
        badgeColor: 'blue',
        analysis: '',
        suggestedAction: '',
        consecutivePlateauCount: 0
      }
    };
    const cardHtml = renderToString(
      React.createElement(ActiveExerciseCard, {
        exercise: cardSession,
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
        onRemoveLastSet: () => {},
        onReportDiscomfort: () => {}
      })
    );
    expect(cardHtml).toContain('Не разводи локти шире 60°');
    expect(cardHtml).toContain('Вес 1 гантели');
    expect(cardHtml).toContain('Дискомфорт');

    const now = new Date('2026-11-12T12:00:00Z').getTime();
    const w: CompletedWorkout = {
      id: 'w-disc',
      templateId: 't1',
      templateName: 'Верх',
      startTime: now - 3600000,
      endTime: now - 1000,
      durationMinutes: 60,
      totalVolumeKg: 2400,
      totalSets: 3,
      exercises: [
        {
          exerciseId: 'db-bench-press',
          name: 'Жим гантелей лёжа',
          category: 'Chest',
          targetSets: 3,
          minReps: 8,
          maxReps: 12,
          workingWeight: 24,
          discomfort: true,
          discomfortNote: 'Плечо',
          swappedFromId: 'bench-press',
          sets: [{ setNumber: 1, weight: 24, reps: 10, rpe: 9.5, completed: true, type: 'working' }],
          progression: cardSession.recommendation
        }
      ]
    };
    const settings = { activeProgram: baseProgram } as AppSettings;
    const weekly = buildWeeklyCoachSummary([w], settings, { now, userNote: 'Плечо ноет на жиме' });
    expect(weekly).toContain('Дискомфорт / жалобы:');
    expect(weekly).toContain('Плечо');
    expect(weekly).toContain('bench-press → Жим гантелей лёжа');
    expect(weekly).toContain('RPE 9.5');

    const fullReport = buildAiReviewReport([w], settings, { period: '2w', now });
    expect(fullReport).toContain('[ДИСКОМФОРТ: Плечо]');
    expect(fullReport).toContain('[замена с bench-press]');
  });

  it('handles 14+ day break intro reduction (-15%), dumbbell calibration steps, manual deload overrides, and frequent swaps', () => {
    const now = Date.UTC(2026, 10, 20, 12);
    const oldEnd = now - 16 * 86400000;
    const breakDays = getRecentBreakDays([{ endTime: oldEnd, workoutMode: 'standard' }], now);
    expect(breakDays).toBe(16);

    const bench = makeExercise('bench-press', { currentWeight: 100 });
    const sessions = buildActiveExercises(
      { id: 't1', name: 'Верх', description: '', exercises: [bench] },
      'optimal',
      'progress',
      undefined,
      undefined,
      { breakDays, applyBreakIntro: true }
    );
    expect(sessions[0].targetWeight).toBe(85); // 100 * 0.85
    expect(sessions[0].coachNote).toContain('Перерыв 16 дн.');

    const dbBench = makeExercise('db-bench-press', { weightStep: 2 });
    const cal1 = applyCalibrationToTemplates(
      [{ id: 't1', name: 'Верх', description: '', exercises: [dbBench] }],
      [{ pattern: 'horizontal_push', exerciseId: 'bench-press', weight: 75, reps: 8, rpe: 8 }],
      { overwriteExisting: true, dumbbellStepKg: 1 }
    );
    expect(cal1.templates[0].exercises[0].weightStep).toBe(1);

    const cal25 = applyCalibrationToTemplates(
      [{ id: 't1', name: 'Верх', description: '', exercises: [dbBench] }],
      [{ pattern: 'horizontal_push', exerciseId: 'bench-press', weight: 75, reps: 8, rpe: 8 }],
      { overwriteExisting: true, dumbbellStepKg: 2.5 }
    );
    expect(cal25.templates[0].exercises[0].weightStep).toBe(2.5);
    expect(cal25.templates[0].exercises[0].currentWeight % 2.5).toBe(0);

    // Manual deload override works only for the target block
    const forced = getEffectiveProgramCycle({
      startedAt: new Date(now - 2 * 86400000).toISOString(),
      daysPerWeek: 3,
      templateIds: ['t1'],
      deloadOverride: 'force',
      deloadOverrideBlock: 1
    }, [], now);
    expect(forced.phase).toBe('deload');

    const skipped = getEffectiveProgramCycle({
      startedAt: new Date(now - 22 * 86400000).toISOString(),
      daysPerWeek: 3,
      templateIds: ['t1'],
      deloadOverride: 'skip',
      deloadOverrideBlock: 1
    }, Array.from({ length: 9 }, (_, i): CompletedWorkout => ({
      id: `cycle-${i}`, templateId: 't1', templateName: 'Верх', startTime: now - 86400000 * (i + 1),
      endTime: now - 86400000 * (i + 1) + 3600000, durationMinutes: 60, totalVolumeKg: 100, totalSets: 1, exercises: []
    })), now);
    expect(skipped.week).toBe(4);
    expect(skipped.phase).toBe('progress');

    // Consecutive swaps >= 2 trigger permanent consolidation prompt
    const tpl: WorkoutTemplate = { id: 't1', name: 'Верх', description: '', exercises: [bench] };
    const swapEx = [{
      exerciseId: 'db-bench-press',
      name: 'Жим гантелей лёжа',
      category: 'Chest' as const,
      targetSets: 3,
      minReps: 8,
      maxReps: 12,
      workingWeight: 26,
      swappedFromId: 'bench-press',
      sets: [],
      progression: {} as any
    }];
    const after1 = trackProgramSwaps(baseProgram, swapEx);
    expect(getFrequentSwapSuggestion(after1, [tpl])).toBeNull();
    const after2 = trackProgramSwaps(after1, swapEx);
    const suggestion = getFrequentSwapSuggestion(after2, [tpl]);
    expect(suggestion?.fromId).toBe('bench-press');
    expect(suggestion?.toId).toBe('db-bench-press');
    expect(suggestion?.count).toBe(2);

    const consolidated = applyPermanentSwapToProgram([tpl], after2!, 'bench-press', 'db-bench-press');
    expect(consolidated.templates[0].exercises[0].id).toBe('db-bench-press');
    expect(getFrequentSwapSuggestion(consolidated.program, consolidated.templates)).toBeNull();

    // Auto coach note defaults cleanly
    expect(resolveAutoCoachNote(makeExercise('db-bench-press'))).toContain('ОДНОЙ гантели');
  });
});
