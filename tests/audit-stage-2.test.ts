import { afterEach, describe, expect, it, vi } from 'vitest';
import { prepareExerciseForWorkout, storageService } from '../src/services/storageService';
import type { ActiveProgram, CompletedWorkout, Exercise, WorkoutTemplate } from '../src/types';
import { normalizeCoachAdvice } from '../src/utils/aiCoachAdvice';
import { applyAiCoachRecommendations, buildAiCoachPreview, parseAiCoachInput, type AiCoachExercisePatch } from '../src/utils/aiCoachSync';
import { buildAiReviewReport } from '../src/utils/aiReview';
import { buildModeExercisePlan, resolveExercise1RM } from '../src/utils/heavyLight';

const bench: Exercise = {
  id: 'bench-press', name: 'Жим', category: 'Chest', equipment: 'barbell', targetSets: 3, minReps: 8, maxReps: 12,
  weightStep: 2.5, currentWeight: 70, heavyWeight: 80, lightWeight: 60, estimated1RM: 100, restSeconds: 90, history: []
};
const templates: WorkoutTemplate[] = [{ id: 'a', name: 'День А', description: '', exercises: [bench] }];
const program: ActiveProgram = {
  title: 'План', goal: 'strength', daysPerWeek: 3, startedAt: '2026-10-01', templateIds: ['a'], gymProfile: 'full'
};
const patch = (exercises: AiCoachExercisePatch[]) => ({ exercises });
const add = (exerciseId: string, values: Partial<AiCoachExercisePatch> = {}): AiCoachExercisePatch =>
  ({ action: 'add', exerciseId, templateId: 'a', suggestedSets: 3, suggestedRepRange: '8-12', ...values });
const remove = (exerciseId: string): AiCoachExercisePatch => ({ action: 'remove', exerciseId });

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Stage 2.1 — weights per mode', () => {
  it('applies each rounded value independently and uses it in the next session', () => {
    const parsed = parseAiCoachInput('{"exercises":[{"exerciseId":"bench-press","heavyWeight":"85,3","lightWeight":55,"estimated1RM":105}]}');
    const applied = applyAiCoachRecommendations(templates, program, parsed.payload!);
    const next = applied.templates[0].exercises[0];
    expect(next).toMatchObject({ heavyWeight: 85, lightWeight: 55, estimated1RM: 105, currentWeight: 70 });
    expect(buildModeExercisePlan(prepareExerciseForWorkout(next, []), 'heavy', 'optimal').targetWeight).toBe(85);
    expect(buildModeExercisePlan(next, 'light', 'optimal').targetWeight).toBe(55);
    expect(resolveExercise1RM(next)).toBe(105);
  });

  it('rejects invalid numbers, snapped changes over 10%, and no step of change', () => {
    const preview = buildAiCoachPreview(templates, program, patch([{
      exerciseId: bench.id, heavyWeight: 90, lightWeight: 60.2, estimated1RM: '???'
    }]));
    expect(preview.items.map(item => item.skipReason)).toEqual([
      expect.stringContaining('±10%'), expect.stringContaining('меньше шага'), expect.stringContaining('Некорректное')
    ]);
  });

  it('uses the working weight for old records with no mode weights', () => {
    const legacy = [{ ...templates[0], exercises: [{ ...bench, heavyWeight: undefined }] }];
    const applied = applyAiCoachRecommendations(legacy, program, patch([{ exerciseId: bench.id, heavyWeight: 75 }]));
    expect(applied.templates[0].exercises[0].heavyWeight).toBe(75);
    expect(buildAiCoachPreview([], program, patch([{ exerciseId: bench.id, heavyWeight: 75 }])).applicableCount).toBe(0);
  });
});

describe('Stage 2.2 — adding and removing days’ exercises', () => {
  it('previews both changes, archives the removed slot, and keeps the original unmodified', () => {
    const payload = patch([remove(bench.id), add('db-bench-press')]);
    const preview = buildAiCoachPreview(templates, program, payload);
    expect(preview.applicableCount).toBe(2);
    const applied = applyAiCoachRecommendations(templates, program, payload, { selectedIds: new Set(preview.items.map(i => i.id)) });
    expect(applied).toMatchObject({ addedCount: 1, removedCount: 1, appliedCount: 2 });
    expect(applied.templates[0].exercises).toMatchObject([{ id: 'db-bench-press', targetSets: 3, minReps: 8, maxReps: 12 }]);
    expect(applied.templates[0].archivedExercises).toEqual([bench]);
    expect(templates[0].exercises).toEqual([bench]);
  });

  it('prevents empty days even if the addition enabling removal was unchecked', () => {
    const payload = patch([remove(bench.id), add('db-bench-press')]);
    const preview = buildAiCoachPreview(templates, program, payload);
    const removing = preview.items.find(item => item.kind === 'remove')!;
    expect(applyAiCoachRecommendations(templates, program, payload, { selectedIds: new Set([removing.id]) }).appliedCount).toBe(0);
    expect(buildAiCoachPreview(templates, program, patch([remove(bench.id)])).items[0].skipReason).toMatch(/пустым/);
  });

  it('rejects bad IDs, incompatible gear, missing days and unsafe sets or repetitions', () => {
    const preview = buildAiCoachPreview(templates, program, patch([
      add('imaginary'), remove('unknown'), add('barbell-squat'),
      add('db-bench-press', { templateId: 'other' }), add('db-bench-press', { suggestedSets: 7 }),
      add('db-bench-press', { suggestedRepRange: '20-31' })
    ]), { gymProfile: 'home' });
    expect(preview.applicableCount).toBe(0);
    expect(preview.items.map(item => item.skipReason)).toEqual([
      expect.stringContaining('Неизвестный'), expect.stringContaining('Оборудование'), expect.stringContaining('существующий день'),
      expect.stringContaining('6 подходов'), expect.stringContaining('30 повторений'), expect.stringContaining('Неизвестный')
    ]);
  });

  it('allows at most two of each action and works with the legacy array wrapper', () => {
    const third = add('plank');
    const payload = parseAiCoachInput(JSON.stringify([
      add('push-ups'), add('db-bench-press'), third, remove(bench.id), remove('dips-chest'), remove('pull-ups')
    ])).payload!;
    const existing = [{ ...templates[0], exercises: [bench, { ...bench, id: 'dips-chest' }, { ...bench, id: 'pull-ups' }] }];
    const res = applyAiCoachRecommendations(existing, program, payload);
    expect(res).toMatchObject({ addedCount: 2, removedCount: 2, skippedCount: 2 });
    expect(res.templates[0].exercises.map(ex => ex.id)).toEqual(['pull-ups', 'push-ups', 'db-bench-press']);
  });
});

describe('Stage 2.3 — the last three AI notes', () => {
  it('keeps three dated notes and summarizes only later training before the next note', () => {
    const rows = [1, 2, 4, 6].map(appliedAt => ({ appliedAt, programNote: `Совет ${appliedAt}` }));
    expect(normalizeCoachAdvice(rows).map(row => row.appliedAt)).toEqual([6, 4, 2]);
    const history: CompletedWorkout[] = [{
      id: 'session', templateId: 'a', templateName: 'День A', startTime: 4, endTime: 5,
      exercises: [], totalSets: 3, durationMinutes: 10, totalVolumeKg: 500
    }];
    const settings = { ...storageService.getSettings(), aiCoachAdvice: rows };
    const report = buildAiReviewReport(history, settings, { period: 'last8', now: 7 });
    expect(report).toContain('Совет 4\n  После совета: тренировок: 1, общий тоннаж: 500 кг');
    expect(report).toContain('Совет 6\n  После совета: завершённых тренировок пока нет');
    expect(report).not.toContain('Совет 1');
  });

  it('imports old backups and rejects malformed notes without dropping valid ones', () => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key)
    });
    expect(storageService.importBackupJson(JSON.stringify({ templates, settings: { soundEnabled: false } }))).toBe(true);
    expect(storageService.getSettings().aiCoachAdvice).toEqual([]);
    expect(normalizeCoachAdvice([null, { appliedAt: 0, programNote: 'Bad' }, { appliedAt: 42, programNote: ' Good ' }]))
      .toEqual([{ appliedAt: 42, programNote: 'Good' }]);
  });
});
