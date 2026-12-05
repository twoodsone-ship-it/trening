import React, { useEffect, useMemo, useState } from 'react';
import { 
  Trophy, 
  Flame, 
  Calendar, 
  ChevronDown, 
  ChevronUp,
  Sparkles,
  BarChart3,
  Settings
} from 'lucide-react';
import type { AppSettings, CompletedWorkout, WorkoutTemplate } from '../types';
import { collectPersonalRecords, summarizeDiscomfort } from '../utils/workoutAnalytics';
import { calculateStreak, workoutsThisWeek } from '../utils/streak';
import { computeWeeklyMuscleVolume } from '../utils/muscleBalance';
import { deriveExerciseHistoryFromCompletedWorkouts, storageService } from '../services/storageService';
import { pluralize } from '../utils/pluralize';
import { ExerciseHistoryChart } from './ExerciseHistoryChart';
import { WorkoutTrendChart } from './WorkoutTrendChart';
import { BodyWeightPanel } from './BodyWeightPanel';
import { WorkoutEditModal } from './WorkoutEditModal';
import { AiReviewModal } from './AiReviewModal';
import type { AiCoachApplyResult, AiCoachPreviewResult } from '../utils/aiCoachSync';
import { DayTypeBadge } from './DayTypeBadge';
import { cleanBadgeText, muscleCategoryLabel } from '../utils/uiLabels';
import { cn } from '../utils/cn';

interface AnalyticsViewProps {
  view?: 'all' | 'history' | 'progress';
  onOpenSettings?: () => void;
  history: CompletedWorkout[];
  templates: WorkoutTemplate[];
  settings?: AppSettings;
  onUpdateSettings?: (settings: AppSettings) => boolean;
  onDataReload?: () => void;
  onPreviewAiCoach?: (rawReplyText: string) => { preview: AiCoachPreviewResult | null; error: string | null };
  onApplyAiCoach?: (rawReplyText: string, selectedIds?: Set<string>) => AiCoachApplyResult | null;
  onUndoAiCoach?: () => { restored: boolean; remainingBackups: number; summaryLabel?: string };
  aiCoachBackupCount?: number;
  initialExpandedWorkoutId?: string | null;
  initialEditingWorkout?: CompletedWorkout | null;
}

interface DeleteUndoState {
  workoutId: string;
  prevTemplatesRaw: string | null;
  prevHistoryRaw: string | null;
  postTemplatesRaw: string | null;
  postHistoryRaw: string | null;
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  view = 'all',
  onOpenSettings,
  history,
  templates,
  settings = storageService.getSettings(),
  onUpdateSettings,
  onDataReload,
  onPreviewAiCoach,
  onApplyAiCoach,
  onUndoAiCoach,
  aiCoachBackupCount = 0,
  initialExpandedWorkoutId = null,
  initialEditingWorkout = null
}) => {
  const [expandedWorkoutId, setExpandedWorkoutId] = useState<string | null>(initialExpandedWorkoutId);
  const [editingWorkout, setEditingWorkout] = useState<CompletedWorkout | null>(initialEditingWorkout);
  const [periodWeeks, setPeriodWeeks] = useState<4 | 8 | 12>(8);
  const [visibleCount, setVisibleCount] = useState<number>(30);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [undoState, setUndoState] = useState<DeleteUndoState | null>(null);
  const [isAiReviewOpen, setIsAiReviewOpen] = useState(false);
  const [chartExerciseId, setChartExerciseId] = useState('');

  const periodHistory = useMemo(() => {
    const cutoff = Date.now() - periodWeeks * 7 * 86400000;
    return history.filter(w => w.endTime >= cutoff);
  }, [history, periodWeeks]);
  const journalHistory = view === 'history' ? history : periodHistory;
  const visibleWorkouts = journalHistory.slice(0, visibleCount);
  const chartExercises = useMemo(() => {
    const exercises = new Map<string, CompletedWorkout['exercises'][number]>();
    for (const workout of history) {
      if (workout.workoutMode === 'calibration') continue;
      for (const exercise of workout.exercises) {
        if (!exercises.has(exercise.exerciseId)) exercises.set(exercise.exerciseId, exercise);
      }
    }
    return exercises;
  }, [history]);
  const selectedChartExercise = chartExercises.get(chartExerciseId) ?? chartExercises.values().next().value;
  const exerciseHistory = useMemo(
    () => view === 'progress' && selectedChartExercise
      ? deriveExerciseHistoryFromCompletedWorkouts(selectedChartExercise.exerciseId, history)
      : [],
    [history, selectedChartExercise, view]
  );

  // Compute aggregated stats
  const totalWorkouts = periodHistory.length;
  const totalVolumeKg = useMemo(
    () => periodHistory.reduce((sum, w) => sum + w.totalVolumeKg, 0),
    [periodHistory]
  );
  const totalSets = useMemo(
    () =>
      periodHistory.reduce(
        (sum, w) =>
          sum +
          w.exercises.reduce(
            (exerciseSum, exercise) => exerciseSum + exercise.sets.filter(s => !s.isWarmup && s.type !== 'warmup').length,
            0
          ),
        0
      ),
    [periodHistory]
  );
  const totalVolumeTons = (totalVolumeKg / 1000).toFixed(1);
  const streak = useMemo(() => calculateStreak(history), [history]);
  const weekCount = useMemo(() => workoutsThisWeek(history), [history]);
  const weeklyMuscleVolume = useMemo(() => computeWeeklyMuscleVolume(history), [history]);

  // Auto-dismiss undo toast after 8 seconds
  useEffect(() => {
    if (!undoState) return;
    const timer = setTimeout(() => {
      setUndoState(null);
    }, 8000);
    return () => clearTimeout(timer);
  }, [undoState]);

  const canUndo = Boolean(
    undoState &&
    typeof localStorage !== 'undefined' &&
    localStorage.getItem('ironforge_templates_v1') === undoState.postTemplatesRaw &&
    localStorage.getItem('ironforge_history_v1') === undoState.postHistoryRaw
  );

  const handleDeleteWorkout = (workoutId: string) => {
    const prevTemplatesRaw = typeof localStorage !== 'undefined' ? localStorage.getItem('ironforge_templates_v1') : null;
    const prevHistoryRaw = typeof localStorage !== 'undefined' ? localStorage.getItem('ironforge_history_v1') : null;

    try {
      const success = storageService.deleteCompletedWorkout(workoutId);
      if (success) {
        const postTemplatesRaw = typeof localStorage !== 'undefined' ? localStorage.getItem('ironforge_templates_v1') : null;
        const postHistoryRaw = typeof localStorage !== 'undefined' ? localStorage.getItem('ironforge_history_v1') : null;

        setUndoState({
          workoutId,
          prevTemplatesRaw,
          prevHistoryRaw,
          postTemplatesRaw,
          postHistoryRaw
        });
        setConfirmDeleteId(null);
        onDataReload?.();
      }
    } catch (e) {
      console.error('Delete workout failed', e);
      setStorageError('Не удалось удалить тренировку. Попробуйте снова.');
    }
  };

  const handleUndoDelete = () => {
    if (!undoState) return;
    if (typeof localStorage !== 'undefined') {
      const curTemplates = localStorage.getItem('ironforge_templates_v1');
      const curHistory = localStorage.getItem('ironforge_history_v1');
      if (curTemplates === undoState.postTemplatesRaw && curHistory === undoState.postHistoryRaw) {
        const restored = storageService.restoreWorkoutDeletion(undoState.prevTemplatesRaw, undoState.prevHistoryRaw);
        if (!restored) {
          setStorageError('Не удалось восстановить тренировку: недостаточно места в хранилище.');
          return;
        }
        setUndoState(null);
        onDataReload?.();
        return;
      }
    }
    setUndoState(null);
  };

  const handleSaveWorkoutEdit = (updated: CompletedWorkout) => {
    try {
      const ok = storageService.updateCompletedWorkout(updated.id, updated);
      if (ok) {
        setEditingWorkout(null);
        onDataReload?.();
      } else {
        setStorageError('Не удалось обновить тренировку. Проверьте данные.');
      }
    } catch (e) {
      console.error('Update workout failed', e);
      setStorageError('Не удалось сохранить изменения тренировки.');
    }
  };

  const prList = useMemo(() => collectPersonalRecords(periodHistory), [periodHistory]);
  const discomfortLog = useMemo(
    () => summarizeDiscomfort(history, settings.activeProgram?.gymProfile ?? settings.gymProfile ?? 'full'),
    [history, settings.activeProgram?.gymProfile, settings.gymProfile]
  );

  return (
    <div
      className={cn(
        'analytics-screen max-w-lg md:max-w-[720px] mx-auto px-5 pt-[max(1.25rem,env(safe-area-inset-top))] space-y-4 sm:space-y-6 text-forge-text animate-fade-in',
        (editingWorkout || undoState || storageError) && 'relative z-50'
      )}
    >
      {/* Dismissible Error Banner */}
      {storageError && (
        <div role="alert" className="fixed z-[70] inset-x-3 top-3 mx-auto max-w-lg rounded border-2 border-[var(--danger-border)] bg-[var(--danger-bg)] p-4 shadow-[var(--shadow-hard-md)]">
          <button
            type="button"
            onClick={() => setStorageError(null)}
            aria-label="Закрыть ошибку"
            className="absolute right-2 top-2 min-h-[44px] min-w-[44px] rounded text-xl text-[var(--danger-text)]"
          >
            ×
          </button>
          <p className="pr-11 text-sm font-semibold text-[var(--danger-text)]">{storageError}</p>
        </div>
      )}

      {/* Undo Toast */}
      {undoState && (
        <div
          role="status"
          aria-live="polite"
          style={{ bottom: 'calc(var(--bottom-nav-height, 5rem) + 0.75rem)' }}
          className="fixed inset-x-4 max-w-md mx-auto z-50 flex items-center justify-between gap-3 p-3.5 rounded bg-[var(--bg-surface-elevated)] border-2 border-[var(--border-strong)] shadow-[var(--shadow-hard-md)] animate-fade-in"
        >
          <span className="text-sm font-semibold text-forge-text">Тренировка удалена</span>
          {canUndo && (
            <button
              type="button"
              onClick={handleUndoDelete}
              className="min-h-[44px] min-w-[44px] px-4 rounded bg-[var(--accent-surface)] text-accent border border-accent text-xs font-bold"
            >
              Отменить
            </button>
          )}
        </div>
      )}

      <header className="flex items-start justify-between gap-3 pt-2">
        <div>
          <p className="text-sm font-bold text-accent">IronForge</p>
          <h1 className="screen-title">{view === 'history' ? 'История' : 'Прогресс'}</h1>
        </div>
        {onOpenSettings && (
          <button type="button" className="screen-settings btn-secondary" aria-label="Настройки" onClick={onOpenSettings}>
            <Settings className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
      </header>

      {view === 'progress' && (
        <section className="surface-panel p-4 space-y-3" aria-labelledby="exercise-chart-title">
          <h2 id="exercise-chart-title" className="text-lg font-bold">По упражнениям</h2>
          {selectedChartExercise ? (
            <>
              <select aria-label="Упражнение для графика" className="screen-select"
                value={selectedChartExercise.exerciseId} onChange={event => setChartExerciseId(event.target.value)}>
                {[...chartExercises.values()].map(exercise => (
                  <option value={exercise.exerciseId} key={exercise.exerciseId}>{exercise.name}</option>
                ))}
              </select>
              <ExerciseHistoryChart key={selectedChartExercise.exerciseId} history={exerciseHistory}
                trackingMode={selectedChartExercise.trackingMode} weeks={periodWeeks} />
            </>
          ) : <p className="text-sm text-forge-secondary">График появится после завершённой тренировки.</p>}
        </section>
      )}

      {view !== 'history' && <>
      <div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap gap-2">
            <span className="inline-flex items-center gap-1.5 min-h-[32px] text-xs font-mono font-bold px-2.5 py-1 rounded-[3px] bg-[var(--accent-surface)] text-accent border border-[var(--accent-border)] tabular-nums">
              <Flame className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" /> Серия: {streak} дн.
            </span>
            <span className="inline-flex items-center gap-1.5 min-h-[32px] text-xs font-mono font-bold px-2.5 py-1 rounded-[3px] bg-[var(--bg-surface)] text-forge-text border border-[var(--border-strong)] tabular-nums">
              Эта неделя: {weekCount}
            </span>
          </div>

          <div className="flex flex-col items-end gap-1">
            <button
              type="button"
              disabled={history.length < 2}
              onClick={() => setIsAiReviewOpen(true)}
              className={cn(
                'min-h-[44px] px-3.5 py-2 rounded text-xs font-bold border transition-colors flex items-center gap-2 shrink-0',
                history.length < 2
                  ? 'cursor-not-allowed bg-[var(--bg-surface-elevated)] border-[var(--border-strong)] text-muted'
                  : 'bg-[var(--accent-surface)] text-accent border-accent hover:bg-accent hover:text-accent-ink'
              )}
            >
              <Sparkles className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
              <span>Разбор для ИИ</span>
            </button>
            {history.length < 2 && (
              <span className="text-[11px] font-mono text-muted">Нужно хотя бы 2 тренировки</span>
            )}
          </div>
        </div>
      </div>

      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-bold text-sm">Обзор нагрузки</h2>
            <p className="text-xs text-muted">Силовой объём, занятия и кардио</p>
          </div>
          <div role="group" aria-label="Период обзора" className="flex gap-1 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-1">
            {([4, 8, 12] as const).map(weeks => (
              <button
                key={weeks}
                type="button"
                aria-pressed={periodWeeks === weeks}
                onClick={() => setPeriodWeeks(weeks)}
                className={`min-h-[44px] px-2.5 py-1.5 rounded-[3px] text-xs font-bold font-mono tabular-nums ${periodWeeks === weeks ? 'btn-accent' : 'text-muted hover:text-forge-text'}`}
              >
                {weeks} нед.
              </button>
            ))}
          </div>
        </div>
        <WorkoutTrendChart history={history} weeks={periodWeeks} />
      </section>

      {onUpdateSettings && (
        <BodyWeightPanel entries={settings.bodyWeightEntries ?? []} goal={settings.bodyWeightGoal}
          onChange={(bodyWeightEntries, bodyWeightGoal) => onUpdateSettings({ ...settings, bodyWeightEntries, bodyWeightGoal })} />
      )}
      <section className="surface-panel p-4 space-y-3" aria-labelledby="discomfort-journal-title">
        <h2 id="discomfort-journal-title" className="font-bold text-base text-forge-text">Дискомфорт за 30 дней</h2>
        {discomfortLog.length === 0 ? <p className="text-sm text-muted">Отметок за этот период нет.</p> : (
          <ul className="divide-y divide-[var(--border-subtle)]">
            {discomfortLog.map(row => (
              <li key={row.exerciseId} className="py-2 space-y-1">
                <p className="font-semibold text-sm">{row.name} · {row.count}</p>
                <p className="text-xs text-forge-secondary">{Object.entries(row.areas).map(([zone, count]) => `${zone} · ${count}`).join(', ')}</p>
                {row.replacement && <p className="text-xs text-accent">Вариант замены — {row.replacement}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* KPI Cards Grid */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <div className="surface-card rail-accent p-3 sm:p-4 flex flex-col justify-between min-w-0">
          <span className="forge-section-label">Тренировки</span>
          <div className="mt-1.5">
            <span className="text-2xl sm:text-3xl font-mono font-black text-accent tabular-nums block leading-none">
              {totalWorkouts}
            </span>
            <span className="text-[11px] font-mono text-muted uppercase mt-1 block">сессий</span>
          </div>
        </div>

        <div className="surface-panel p-3 sm:p-4 flex flex-col justify-between min-w-0">
          <span className="forge-section-label">Тоннаж</span>
          <div className="mt-1.5">
            <span className="text-2xl sm:text-3xl font-mono font-black text-forge-text tabular-nums block leading-none">
              {totalVolumeTons}
            </span>
            <span className="text-[11px] font-mono text-muted uppercase mt-1 block">тонн</span>
          </div>
        </div>

        <div className="surface-panel p-3 sm:p-4 flex flex-col justify-between min-w-0">
          <span className="forge-section-label">Подходы</span>
          <div className="mt-1.5">
            <span className="text-2xl sm:text-3xl font-mono font-black text-forge-text tabular-nums block leading-none">
              {totalSets}
            </span>
            <span className="text-[11px] font-mono text-muted uppercase mt-1 block">сетов</span>
          </div>
        </div>
      </div>

      {/* Weekly Muscle Volume */}
      {history.length > 0 && (
        <div className="surface-panel p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-accent" strokeWidth={1.75} aria-hidden="true" />
              <h2 className="font-bold text-base text-forge-text">Объём по мышцам за неделю</h2>
            </div>
            <span className="text-xs font-mono text-muted">вторичные мышцы · 0,5 подхода</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2.5">
            {weeklyMuscleVolume.map(item => {
              const pct = Math.min(100, Math.round((item.sets / item.maxTarget) * 100));
              const minPct = Math.min(100, Math.round((item.minTarget / item.maxTarget) * 100));
              const barClass =
                item.status === 'optimal'
                  ? 'bg-accent'
                  : item.status === 'high'
                    ? 'bg-[var(--warning-text)]'
                    : 'bg-[var(--light-border)]';
              return (
                <div key={item.category} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-forge-text">{item.label}</span>
                    <span className="font-mono text-muted tabular-nums">
                      <strong className={item.status === 'optimal' ? 'text-accent' : item.status === 'high' ? 'text-[var(--warning-text)]' : 'text-forge-text'}>
                        {item.sets}
                      </strong>
                      /{item.minTarget}–{item.maxTarget}
                    </span>
                  </div>
                  <div className="h-2.5 rounded-[2px] bg-[var(--bg-surface-inset)] border border-[var(--border-subtle)] relative overflow-hidden">
                    <div className={cn('h-full transition-all', barClass)} style={{ width: `${pct}%` }} />
                    <span
                      aria-hidden="true"
                      className="absolute top-0 bottom-0 w-[2px] bg-forge-secondary/80"
                      style={{ left: `${minPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* PR Showcase */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <Trophy className="w-5 h-5 text-accent" strokeWidth={1.75} aria-hidden="true" />
          <h2 className="font-bold text-base text-forge-text">Лучшие результаты за период</h2>
        </div>

        {prList.length === 0 ? (
          <p className="surface-panel p-4 text-sm text-muted">После первой силовой тренировки здесь появятся результаты.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {prList.slice(0, 6).map(pr => (
              <div
                key={pr.exerciseId}
                className="surface-card rail-accent p-3.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  <span className="forge-section-label block">
                    {muscleCategoryLabel(pr.category)}
                  </span>
                  <span className="text-sm font-bold text-forge-text block mt-0.5 leading-snug">
                    {pr.exerciseName}
                  </span>
                  <span className="text-xs text-muted font-mono tabular-nums">
                    {pr.date}
                  </span>
                </div>
                <div className="text-right shrink-0">
                  <span className="text-lg font-mono font-black text-accent tabular-nums">
                    {pr.max1RM} <span className="text-xs text-muted">кг</span>
                  </span>
                  <span className="text-[11px] text-muted block font-mono">
                    1RM Epley
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      </>}

      {view !== 'progress' && <div className="space-y-3">
        <div className="flex items-center gap-2">
          <Calendar className="w-5 h-5 text-accent" strokeWidth={1.75} aria-hidden="true" />
          <h2 className="font-bold text-base text-forge-text">{view === 'history' ? 'Завершённые тренировки' : 'История тренировок'}</h2>
        </div>

        {journalHistory.length === 0 ? (
          <div className="surface-panel p-8 text-center text-muted text-sm">
            Журнал пуст. Начните тренировку на вкладке «Сегодня» и завершите её, чтобы сохранить историю.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {visibleWorkouts.map(workout => {
            const isExpanded = expandedWorkoutId === workout.id;

            return (
              <div
                key={workout.id}
                className={cn(
                  'surface-card p-4 transition',
                  workout.dayType === 'heavy' && 'rail-accent'
                )}
              >
                <button
                  type="button"
                  onClick={() => setExpandedWorkoutId(isExpanded ? null : workout.id)}
                  aria-expanded={isExpanded}
                  className="w-full text-left flex items-center justify-between gap-2 cursor-pointer rounded min-h-[44px]"
                >
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-bold text-sm sm:text-base text-forge-text">
                        {workout.templateName}
                      </h3>
                      {workout.workoutMode === 'calibration' && (
                        <span className="text-xs font-bold px-2 py-0.5 rounded-[3px] bg-[var(--calibration-bg)] text-[var(--calibration-text)] border border-[var(--calibration-border)] shrink-0">
                          Калибровка
                        </span>
                      )}
                      {workout.dayType && <DayTypeBadge dayType={workout.dayType} />}
                    </div>
                    <div className="flex items-center gap-2 text-xs text-muted font-mono mt-0.5 tabular-nums">
                      <span>{new Date(workout.endTime).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                      <span>•</span>
                      <span>{workout.durationMinutes} мин</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <span className="font-mono font-bold text-xs sm:text-sm text-accent block tabular-nums">
                        {workout.totalVolumeKg} кг
                      </span>
                      <span className="text-xs text-muted tabular-nums">
                        {workout.totalSets} {pluralize(workout.totalSets, ['сет', 'сета', 'сетов'])}
                      </span>
                    </div>
                    {isExpanded ? (
                      <ChevronUp className="w-5 h-5 text-muted" strokeWidth={1.75} aria-hidden="true" />
                    ) : (
                      <ChevronDown className="w-5 h-5 text-muted" strokeWidth={1.75} aria-hidden="true" />
                    )}
                  </div>
                </button>

                {/* Expanded set breakdown & actions */}
                {isExpanded && (
                  <div className="mt-3 pt-2 border-t border-[var(--border-subtle)] space-y-3">
                    <div className="divide-y divide-[var(--border-subtle)]">
                      {workout.exercises.map(ex => (
                        <div key={ex.exerciseId} className="py-2.5 text-xs space-y-1.5">
                          <div className="flex justify-between items-center gap-2">
                            <span className="font-semibold text-forge-text">{ex.name}</span>
                            <span className="text-xs text-accent font-mono font-bold shrink-0">
                              {cleanBadgeText(ex.progression.badgeText)}
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {ex.sets.map(s => (
                              <span
                                key={s.setNumber}
                                className="px-2 py-0.5 bg-forge-base border border-[var(--border-subtle)] rounded-[2px] font-mono text-xs text-forge-text tabular-nums"
                              >
                                {ex.trackingMode === 'duration'
                                  ? `${Math.floor((s.durationSeconds || 0) / 60)}:${String((s.durationSeconds || 0) % 60).padStart(2, '0')}`
                                  : ex.trackingMode === 'distance'
                                    ? `${((s.distanceMeters || 0) / 1000).toFixed(2)} км`
                                    : `${s.weight} кг × ${s.reps}`}
                                {s.rpe ? ` @${s.rpe}` : ''}
                              </span>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Workout Actions (Edit / Delete) */}
                    {confirmDeleteId === workout.id ? (
                      <div className="p-3 rounded border border-[var(--danger-border)] bg-[var(--danger-bg)] space-y-2 mt-3">
                        <p className="text-xs text-[var(--danger-text)]">Удалить эту тренировку из истории?</p>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => handleDeleteWorkout(workout.id)}
                            className="flex-1 min-h-[44px] rounded bg-[var(--danger-border)] text-forge-text font-bold text-xs"
                          >
                            Да, удалить
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="flex-1 min-h-[44px] rounded bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] text-forge-text font-bold text-xs"
                          >
                            Отмена
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-subtle)] mt-3">
                        <button
                          type="button"
                          onClick={() => setEditingWorkout(workout)}
                          className="min-h-[44px] px-3.5 py-2 rounded bg-[var(--bg-surface-elevated)] text-forge-text text-xs font-bold border border-[var(--border-strong)]"
                        >
                          Редактировать
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(workout.id)}
                          className="min-h-[44px] px-3.5 py-2 rounded bg-[var(--danger-bg)] text-[var(--danger-text)] text-xs font-bold border border-[var(--danger-border)]"
                        >
                          Удалить
                        </button>
                      </div>
                    )}
                  </div>
                )}

              </div>
            );
          })}
          </div>
        )}

        {journalHistory.length > visibleCount && (
          <button
            type="button"
            onClick={() => setVisibleCount(c => c + 30)}
            className="w-full min-h-[44px] py-3 rounded bg-[var(--bg-surface)] border border-[var(--border-strong)] text-xs font-bold text-muted hover:text-forge-text"
          >
            Показать ещё ({journalHistory.length - visibleCount})
          </button>
        )}
      </div>}

      {/* Edit Workout Modal */}
      {editingWorkout && (
        <WorkoutEditModal
          isOpen={true}
          workout={editingWorkout}
          onClose={() => setEditingWorkout(null)}
          onSave={handleSaveWorkoutEdit}
        />
      )}

      {/* AI Review Modal */}
      {isAiReviewOpen && (
        <AiReviewModal
          isOpen={isAiReviewOpen}
          history={history}
          templates={templates}
          settings={settings}
          onPreviewAiCoach={onPreviewAiCoach}
          onApplyAiCoach={onApplyAiCoach}
          onUndoAiCoach={onUndoAiCoach}
          aiCoachBackupCount={aiCoachBackupCount}
          onClose={() => setIsAiReviewOpen(false)}
        />
      )}
    </div>
  );
};
