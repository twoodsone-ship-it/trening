import { beforeEach, describe, expect, it } from 'vitest';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { EXERCISE_CATALOG } from '../src/data/exerciseCatalog';
import {
  AI_COACH_BACKUPS_STORAGE_KEY,
  applyAiCoachRecommendations,
  buildAiCoachPreview,
  getAiCoachBackups,
  parseAiCoachInput,
  popLatestAiCoachBackup,
  saveAiCoachBackup
} from '../src/utils/aiCoachSync';
import { storageService } from '../src/services/storageService';
import { AiReviewModal } from '../src/components/AiReviewModal';
import type { ActiveProgram, AppSettings, CompletedWorkout, Exercise, ExerciseSession, WorkoutTemplate } from '../src/types';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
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

const sampleHistorySession: ExerciseSession = {
  id: 'hist-s1',
  workoutId: 'w-100',
  date: '2026-11-15T10:00:00.000Z',
  targetSets: 3,
  minReps: 8,
  maxReps: 12,
  weight: 80,
  sets: [
    { setNumber: 1, weight: 80, reps: 10, rpe: 8, completed: true, type: 'working' },
    { setNumber: 2, weight: 80, reps: 10, rpe: 8, completed: true, type: 'working' }
  ],
  totalVolume: 1600,
  estimated1RM: 107
};

const baseProgram: ActiveProgram = {
  goal: 'recomp',
  daysPerWeek: 3,
  gymProfile: 'full',
  title: 'Рекомпозиция · 3×/нед',
  startedAt: '2026-11-01T10:00:00.000Z',
  templateIds: ['t1']
};

describe('AI Coach sync safety, preview diff, validation, swap checks & multi-slot backups', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: new MemoryStorage(),
      writable: true,
      configurable: true
    });
  });

  it('builds a "before -> after" preview and respects selective checkbox toggling (selectedIds)', () => {
    const bench = makeExercise('bench-press', {
      currentWeight: 80,
      targetSets: 3,
      minReps: 8,
      maxReps: 12,
      coachNote: 'Старая заметка ИИ'
    });
    const row = makeExercise('barbell-row', { currentWeight: 70 });
    const tpl: WorkoutTemplate = { id: 't1', name: 'Верх', description: '', exercises: [bench, row] };

    const parsed = parseAiCoachInput(
      JSON.stringify({
        deloadAction: 'force',
        programNote: 'Сфокусируйся на контроле негативной фазы',
        exercises: [
          {
            exerciseId: 'bench-press',
            suggestedWeightKg: 85,
            suggestedSets: 4,
            suggestedRepRange: '6-10',
            comment: 'Пауза 1 с внизу'
          },
          {
            exerciseId: 'barbell-row',
            replaceWithExerciseId: 'hammer-seated-row'
          }
        ]
      })
    );

    expect(parsed.error).toBeNull();
    expect(parsed.payload).not.toBeNull();

    const preview = buildAiCoachPreview([tpl], baseProgram, parsed.payload!);
    expect(preview.skippedCount).toBe(0);
    expect(preview.applicableCount).toBe(7); // weight, sets, reps, comment, swap, deload, programNote

    const weightItem = preview.items.find(i => i.kind === 'weight');
    expect(weightItem).toBeDefined();
    expect(weightItem!.beforeLabel).toBe('80 кг');
    expect(weightItem!.afterLabel).toBe('85 кг');

    const deloadItem = preview.items.find(i => i.kind === 'deload');
    expect(deloadItem?.exerciseName).toBe('Разгрузка');
    expect(deloadItem?.afterLabel).toContain('разгруз');

    // Original templates & program remain completely untouched during preview!
    expect(tpl.exercises[0].currentWeight).toBe(80);
    expect(baseProgram.deloadOverride).toBeUndefined();

    // Uncheck the weight & swap changes; apply everything else
    const uncheckedIds = new Set(
      preview.items
        .filter(i => i.status === 'applicable' && i.kind !== 'weight' && i.kind !== 'swap')
        .map(i => i.id)
    );

    const applied = applyAiCoachRecommendations([tpl], baseProgram, parsed.payload!, {
      currentCycleBlock: 2,
      selectedIds: uncheckedIds
    });

    expect(applied.templates[0].exercises[0].currentWeight).toBe(80); // unchecked -> NOT changed
    expect(applied.templates[0].exercises[0].targetSets).toBe(4); // checked -> changed
    expect(applied.templates[0].exercises[0].minReps).toBe(6);
    expect(applied.templates[0].exercises[0].maxReps).toBe(10);
    expect(applied.templates[0].exercises[0].coachNote).toBe('Пауза 1 с внизу');
    expect(applied.templates[0].exercises[1].id).toBe('barbell-row'); // swap unchecked -> kept
    expect(applied.program?.deloadOverride).toBe('force');
    expect(applied.program?.coachSummaryNote).toContain('негативной фазы');
  });

  it('enforces safety limits (±10% weight, >= step, 1-6 sets, 1-30 reps) by skipping instead of clamping', () => {
    const bench = makeExercise('bench-press', { currentWeight: 80, weightStep: 2.5, targetSets: 3, minReps: 8, maxReps: 12 });
    const pulldown = makeExercise('lat-pulldown', { currentWeight: 45, weightStep: 4.5, targetSets: 3, minReps: 10, maxReps: 12 });
    const curl = makeExercise('db-bicep-curl', { currentWeight: 14, weightStep: 2, targetSets: 3, minReps: 10, maxReps: 15 });
    const tpl: WorkoutTemplate = { id: 't1', name: 'Верх', description: '', exercises: [bench, pulldown, curl] };

    const parsed = parseAiCoachInput(
      JSON.stringify({
        exercises: [
          {
            exerciseId: 'bench-press',
            suggestedWeightKg: 100, // +25% > ±10% -> SKIP
            suggestedSets: 8, // > 6 -> SKIP
            suggestedRepRange: '35-45' // > 30 -> SKIP
          },
          {
            exerciseId: 'lat-pulldown',
            suggestedWeightKg: 46, // snaps to 45 -> delta < 4.5 step -> SKIP
            suggestedSets: 0, // < 1 -> SKIP
            suggestedRepRange: '0-8' // < 1 -> SKIP
          },
          {
            exerciseId: 'db-bicep-curl',
            suggestedWeightKg: 12.6, // snaps to 12 (-2 kg from 14 = -14.2%) -> > ±10% -> SKIP
            suggestedSets: 6, // valid boundary 6 -> APPLY
            suggestedRepRange: '1-30' // valid boundary 1..30 -> APPLY
          }
        ]
      })
    );

    expect(parsed.payload).not.toBeNull();
    const preview = buildAiCoachPreview([tpl], baseProgram, parsed.payload!);

    const benchWeight = preview.items.find(i => i.exerciseId === 'bench-press' && i.kind === 'weight');
    expect(benchWeight?.status).toBe('skipped');
    expect(benchWeight?.skipReason).toContain('±10%');

    const benchSets = preview.items.find(i => i.exerciseId === 'bench-press' && i.kind === 'sets');
    expect(benchSets?.status).toBe('skipped');
    expect(benchSets?.skipReason).toContain('1');

    const benchReps = preview.items.find(i => i.exerciseId === 'bench-press' && i.kind === 'reps');
    expect(benchReps?.status).toBe('skipped');
    expect(benchReps?.skipReason).toContain('30');

    const pulldownWeight = preview.items.find(i => i.exerciseId === 'lat-pulldown' && i.kind === 'weight');
    expect(pulldownWeight?.status).toBe('skipped');
    expect(pulldownWeight?.skipReason).toContain('шага');

    const pulldownSets = preview.items.find(i => i.exerciseId === 'lat-pulldown' && i.kind === 'sets');
    expect(pulldownSets?.status).toBe('skipped');

    const pulldownReps = preview.items.find(i => i.exerciseId === 'lat-pulldown' && i.kind === 'reps');
    expect(pulldownReps?.status).toBe('skipped');

    const curlSets = preview.items.find(i => i.exerciseId === 'db-bicep-curl' && i.kind === 'sets');
    expect(curlSets?.status).toBe('applicable');

    const curlReps = preview.items.find(i => i.exerciseId === 'db-bicep-curl' && i.kind === 'reps');
    expect(curlReps?.status).toBe('applicable');

    const applied = applyAiCoachRecommendations([tpl], baseProgram, parsed.payload!);
    const [newBench, newPulldown, newCurl] = applied.templates[0].exercises;
    expect(newBench.currentWeight).toBe(80);
    expect(newBench.targetSets).toBe(3);
    expect(newBench.minReps).toBe(8);
    expect(newBench.maxReps).toBe(12);
    expect(newPulldown.currentWeight).toBe(45);
    expect(newPulldown.targetSets).toBe(3);
    expect(newCurl.currentWeight).toBe(14);
    expect(newCurl.targetSets).toBe(6);
    expect(newCurl.minReps).toBe(1);
    expect(newCurl.maxReps).toBe(30);
  });

  it('handles broken JSON, empty fields, foreign fields, unknown exerciseId, and non-catalog swaps gracefully', () => {
    expect(parseAiCoachInput('').error).toBeTruthy();
    expect(parseAiCoachInput('   ').error).toBeTruthy();
    expect(parseAiCoachInput('{"exercises": [{"exerciseId": "bench-press",').error).toContain('Битый JSON');
    expect(parseAiCoachInput('Просто текст без JSON').error).toBeTruthy();
    expect(parseAiCoachInput('{"foo": 123, "bar": "baz"}').error).toBeTruthy();

    const bench = makeExercise('bench-press', { currentWeight: 80 });
    const tpl: WorkoutTemplate = { id: 't1', name: 'Верх', description: '', exercises: [bench] };

    const parsed = parseAiCoachInput(
      JSON.stringify({
        unknownRootField: { nested: [1, 2, 3] },
        exercises: [
          {
            exerciseId: 'unknown-exercise-xyz',
            suggestedWeightKg: 50,
            foreignProp: 'ignored'
          },
          {
            exerciseId: 'bench-press',
            replaceWithExerciseId: 'non-existent-catalog-id',
            comment: '',
            suggestedWeightKg: null,
            suggestedRepRange: '',
            extraWeirdArray: [true, false]
          }
        ]
      })
    );

    expect(parsed.error).toBeNull();
    const preview = buildAiCoachPreview([tpl], baseProgram, parsed.payload!);
    const unknownItem = preview.items.find(i => i.kind === 'unknown_exercise');
    expect(unknownItem?.status).toBe('skipped');
    expect(unknownItem?.skipReason).toContain('unknown-exercise-xyz');

    const badSwap = preview.items.find(i => i.exerciseId === 'bench-press' && i.kind === 'swap');
    expect(badSwap?.status).toBe('skipped');
    expect(badSwap?.skipReason).toContain('нет в каталоге');

    const applied = applyAiCoachRecommendations([tpl], baseProgram, parsed.payload!);
    expect(applied.templates[0].exercises[0].id).toBe('bench-press');
    expect(applied.swappedCount).toBe(0);
  });

  it('rejects swaps with mismatched muscle category or disallowed gym-profile equipment', () => {
    const bench = makeExercise('bench-press', { category: 'Chest', equipment: 'barbell', currentWeight: 80 });
    const dbBench = makeExercise('db-bench-press', { category: 'Chest', equipment: 'dumbbell', currentWeight: 24 });
    const row = makeExercise('db-row', { category: 'Back', equipment: 'dumbbell', currentWeight: 24 });
    const tpl: WorkoutTemplate = { id: 't1', name: 'Тест', description: '', exercises: [bench, dbBench, row] };

    const parsed = parseAiCoachInput(
      JSON.stringify({
        exercises: [
          {
            exerciseId: 'bench-press',
            replaceWithExerciseId: 'barbell-row' // Back != Chest -> SKIP
          },
          {
            exerciseId: 'db-bench-press',
            replaceWithExerciseId: 'hammer-chest-press' // machine NOT allowed in 'dumbbells' profile -> SKIP
          },
          {
            exerciseId: 'db-row',
            replaceWithExerciseId: 'chest-supported-db-row' // Back + dumbbell IS allowed in 'dumbbells' -> APPLY
          }
        ]
      })
    );

    const dumbbellsProgram: ActiveProgram = { ...baseProgram, gymProfile: 'dumbbells' };
    const preview = buildAiCoachPreview([tpl], dumbbellsProgram, parsed.payload!, { gymProfile: 'dumbbells' });

    const crossMuscle = preview.items.find(i => i.exerciseId === 'bench-press' && i.kind === 'swap');
    expect(crossMuscle?.status).toBe('skipped');
    expect(crossMuscle?.skipReason).toContain('Другая группа мышц');

    const blockedEquip = preview.items.find(i => i.exerciseId === 'db-bench-press' && i.kind === 'swap');
    expect(blockedEquip?.status).toBe('skipped');
    expect(blockedEquip?.skipReason).toContain('недоступно в профиле зала');

    const validSwap = preview.items.find(i => i.exerciseId === 'db-row' && i.kind === 'swap');
    expect(validSwap?.status).toBe('applicable');

    const applied = applyAiCoachRecommendations([tpl], dumbbellsProgram, parsed.payload!, { gymProfile: 'dumbbells' });
    expect(applied.templates[0].exercises[0].id).toBe('bench-press');
    expect(applied.templates[0].exercises[1].id).toBe('db-bench-press');
    expect(applied.templates[0].exercises[2].id).toBe('chest-supported-db-row');
  });

  it('never erases workout history or manual user notes on apply, swap, or undo', () => {
    const completedWorkout: CompletedWorkout = {
      id: 'w-keep-1',
      templateId: 't1',
      templateName: 'Верх',
      startTime: 1000,
      endTime: 4000,
      durationMinutes: 50,
      totalVolumeKg: 3200,
      totalSets: 6,
      exercises: []
    };
    storageService.saveCompletedWorkout(completedWorkout);

    const bench = makeExercise('bench-press', {
      currentWeight: 80,
      notes: 'Моя ручная заметка: широкий хват',
      coachNote: 'Старая заметка ИИ',
      history: [sampleHistorySession]
    });
    const row = makeExercise('barbell-row', {
      currentWeight: 70,
      notes: 'Тянуть к поясу — личная пометка',
      history: [sampleHistorySession]
    });
    const tpl: WorkoutTemplate = { id: 't1', name: 'Верх', description: '', exercises: [bench, row] };

    const parsed = parseAiCoachInput(
      JSON.stringify({
        exercises: [
          {
            exerciseId: 'bench-press',
            suggestedWeightKg: 82.5,
            comment: 'Новый совет от ИИ'
          },
          {
            exerciseId: 'barbell-row',
            replaceWithExerciseId: 'hammer-seated-row',
            comment: 'Меньше нагрузка на поясницу'
          }
        ]
      })
    );

    const applied = applyAiCoachRecommendations([tpl], baseProgram, parsed.payload!);
    const [nextBench, nextRow] = applied.templates[0].exercises;

    expect(nextBench.notes).toBe('Моя ручная заметка: широкий хват');
    expect(nextBench.coachNote).toBe('Новый совет от ИИ');
    expect(nextBench.history).toHaveLength(1);
    expect(nextBench.history[0].id).toBe('hist-s1');

    // Manual user notes MUST also survive exercise swap
    expect(nextRow.id).toBe('hammer-seated-row');
    expect(nextRow.notes).toBe('Тянуть к поясу — личная пометка');
    expect(nextRow.coachNote).toBe('Меньше нагрузка на поясницу');

    // Global workout history untouched
    expect(storageService.getHistory()).toHaveLength(1);
    expect(storageService.getHistory()[0].id).toBe('w-keep-1');
  });

  it('stores at least 3 backups and restores snapshots one-by-one on undo', () => {
    const settings: AppSettings = {
      ...storageService.getSettings(),
      gymProfile: 'full'
    };

    for (let step = 1; step <= 4; step += 1) {
      const bench = makeExercise('bench-press', { currentWeight: 70 + step * 2.5 });
      saveAiCoachBackup({
        summaryLabel: `Шаг ${step}`,
        templates: [{ id: 't1', name: 'Верх', description: '', exercises: [bench] }],
        program: { ...baseProgram, coachSummaryNote: `Note ${step}` },
        settings
      });
    }

    const stored = getAiCoachBackups();
    expect(stored.length).toBeGreaterThanOrEqual(3);
    expect(stored[0].summaryLabel).toBe('Шаг 4');
    expect(stored[1].summaryLabel).toBe('Шаг 3');
    expect(stored[2].summaryLabel).toBe('Шаг 2');

    const pop1 = popLatestAiCoachBackup();
    expect(pop1.restored?.summaryLabel).toBe('Шаг 4');
    expect(pop1.restored?.templates[0].exercises[0].currentWeight).toBe(80);
    expect(pop1.remaining.length).toBe(3);

    const pop2 = popLatestAiCoachBackup();
    expect(pop2.restored?.summaryLabel).toBe('Шаг 3');
    expect(pop2.restored?.templates[0].exercises[0].currentWeight).toBe(77.5);
    expect(pop2.remaining.length).toBe(2);

    // Corrupted backup JSON in localStorage shouldn't crash
    localStorage.setItem(AI_COACH_BACKUPS_STORAGE_KEY, '{broken');
    expect(getAiCoachBackups()).toEqual([]);
  });

  it('renders AiReviewModal apply & undo controls cleanly without runtime errors', () => {
    const settings: AppSettings = {
      ...storageService.getSettings(),
      activeProgram: baseProgram
    };

    const html = renderToString(
      React.createElement(AiReviewModal, {
        isOpen: true,
        history: [],
        templates: [],
        settings,
        initialMode: 'apply',
        aiCoachBackupCount: 3,
        onApplyAiCoach: () => null,
        onUndoAiCoach: () => ({ restored: true, remainingBackups: 2 }),
        onClose: () => {}
      })
    );

    expect(html).toContain('Вставить ответ');
    expect(html).toContain('Отменить применение');
    expect(html).toContain('Автобэкапов сохранено: 3');
  });
});
