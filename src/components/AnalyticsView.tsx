import React, { useState, useEffect } from 'react';
import { 
  Trophy, 
  Flame, 
  Calendar, 
  ChevronDown, 
  ChevronUp,
  Sparkles,
  BarChart3
} from 'lucide-react';
import { CompletedWorkout, WorkoutTemplate } from '../types';
import { calculate1RM } from '../services/progressionEngine';
import { calculateStreak, workoutsThisWeek } from '../utils/streak';
import { computeWeeklyMuscleVolume } from '../utils/muscleBalance';
import { storageService } from '../services/storageService';
import { pluralize } from '../utils/pluralize';
import { WorkoutTrendChart } from './WorkoutTrendChart';
import { WorkoutEditModal } from './WorkoutEditModal';
import { AiReviewModal } from './AiReviewModal';
import type { AiCoachApplyResult } from '../utils/aiCoachSync';
import { DayTypeBadge } from './DayTypeBadge';
import { cleanBadgeText } from '../utils/uiLabels';
import { cn } from '../utils/cn';

interface AnalyticsViewProps {
  history: CompletedWorkout[];
  templates: WorkoutTemplate[];
  onDataReload?: () => void;
  onApplyAiCoach?: (rawReplyText: string) => AiCoachApplyResult | null;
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
  history,
  onDataReload,
  onApplyAiCoach,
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

  const cutoff = Date.now() - periodWeeks * 7 * 86400000;
  const periodHistory = history.filter(w => w.endTime >= cutoff);
  const visibleWorkouts = periodHistory.slice(0, visibleCount);

  // Compute aggregated stats
  const totalWorkouts = periodHistory.length;
  const totalVolumeKg = periodHistory.reduce((sum, w) => sum + w.totalVolumeKg, 0);
  const totalSets = periodHistory.reduce((sum, w) => sum + w.exercises.reduce(
    (exerciseSum, exercise) => exerciseSum + exercise.sets.filter(s => !s.isWarmup && s.type !== 'warmup').length,
    0
  ), 0);
  const totalVolumeTons = (totalVolumeKg / 1000).toFixed(1);
  const streak = calculateStreak(history);
  const weekCount = workoutsThisWeek(history);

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
        if (undoState.prevTemplatesRaw == null) localStorage.removeItem('ironforge_templates_v1');
        else localStorage.setItem('ironforge_templates_v1', undoState.prevTemplatesRaw);
        if (undoState.prevHistoryRaw == null) localStorage.removeItem('ironforge_history_v1');
        else localStorage.setItem('ironforge_history_v1', undoState.prevHistoryRaw);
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

  // Find Personal Records (Max 1RM per exercise across history)
  const prMap = new Map<string, { exerciseName: string; category: string; maxWeight: number; max1RM: number; date: string }>();

  periodHistory.forEach(workout => {
    workout.exercises.forEach(ex => {
      ex.sets.forEach(set => {
        if (set.reps <= 0 || set.weight <= 0 || set.isWarmup || set.type === 'warmup' || ex.category === 'Cardio') return;
        const est1RM = calculate1RM(set.weight, set.reps);
        const existing = prMap.get(ex.name);

        if (!existing || est1RM > existing.max1RM) {
          prMap.set(ex.name, {
            exerciseName: ex.name,
            category: ex.category,
            maxWeight: set.weight,
            max1RM: est1RM,
            date: new Date(workout.endTime).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })
          });
        }
      });
    });
  });

  const prList = Array.from(prMap.values()).sort((a, b) => b.max1RM - a.max1RM);

  return (
    <div
      className={cn(
        'max-w-2xl md:max-w-[720px] mx-auto p-3 sm:p-4 pb-36 sm:pb-40 space-y-4 sm:space-y-6 text-forge-text animate-fade-in',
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
          className="fixed bottom-20 sm:bottom-6 inset-x-4 max-w-md mx-auto z-50 flex items-center justify-between gap-3 p-3.5 rounded bg-[var(--bg-surface-elevated)] border-2 border-[var(--border-strong)] shadow-[var(--shadow-hard-md)] animate-fade-in"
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

      {/* Top Title */}
      <div>
        <p className="text-accent text-xs font-bold tracking-[0.28em] uppercase">IronForge</p>
        <h1 className="font-display text-3xl sm:text-4xl font-bold uppercase text-forge-text mt-2">Прогресс и рекорды</h1>
        <p className="text-xs text-muted mt-1">
          Статистика прогресса, тоннаж и расчетные 1RM максимумы
        </p>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-[3px] bg-[var(--accent-surface)] text-accent border border-[var(--accent-border)] tabular-nums">
              <Flame className="w-3.5 h-3.5" strokeWidth={1.75} /> Streak {streak} дн.
            </span>
            <span className="inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-[3px] bg-[var(--bg-surface)] text-forge-text border border-[var(--border-strong)] tabular-nums">
              Эта неделя: {weekCount}
            </span>
          </div>

          <button
            type="button"
            disabled={history.length < 2}
            title={history.length < 2 ? 'Нужно хотя бы 2 тренировки' : 'Собрать отчёт и готовый промт для ИИ'}
            onClick={() => setIsAiReviewOpen(true)}
            className={cn(
              'min-h-[44px] px-3.5 py-2 rounded text-xs font-bold border transition-colors flex items-center gap-2 shrink-0',
              history.length < 2
                ? 'opacity-40 cursor-not-allowed bg-[var(--bg-surface)] border-[var(--border-subtle)] text-muted'
                : 'bg-[var(--accent-surface)] text-accent border-accent hover:bg-accent hover:text-accent-ink'
            )}
          >
            <Sparkles className="w-4 h-4" strokeWidth={1.75} />
            <span>Разбор для ИИ</span>
          </button>
        </div>
      </div>

      <section className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-bold text-sm">Обзор нагрузки</h2>
            <p className="text-xs text-muted">Силовой объём, занятия и кардио</p>
          </div>
          <div className="flex gap-1 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-1">
            {([4, 8, 12] as const).map(weeks => (
              <button key={weeks} type="button" onClick={() => setPeriodWeeks(weeks)}
                className={`min-h-[44px] px-2.5 py-1.5 rounded-[3px] text-xs font-bold font-mono tabular-nums ${periodWeeks === weeks ? 'btn-accent' : 'text-muted'}`}>
                {weeks} нед.
              </button>
            ))}
          </div>
        </div>
        <WorkoutTrendChart history={history} weeks={periodWeeks} />
      </section>

      {/* KPI Cards Grid */}
      <div className="grid grid-cols-3 gap-2 sm:gap-4">
        <div className="surface-panel p-2.5 sm:p-4 flex flex-col justify-between min-w-0">
          <span className="text-xs font-bold uppercase tracking-wider text-muted truncate">
            Тренировки
          </span>
          <div className="mt-1.5 flex items-baseline gap-1">
            <span className="text-2xl sm:text-3xl font-mono font-black text-accent tabular-nums">
              {totalWorkouts}
            </span>
            <span className="text-xs text-muted truncate">сессий</span>
          </div>
        </div>

        <div className="surface-panel p-2.5 sm:p-4 flex flex-col justify-between min-w-0">
          <span className="text-xs font-bold uppercase tracking-wider text-muted truncate">
            Тоннаж
          </span>
          <div className="mt-1.5 flex items-baseline gap-1">
            <span className="text-2xl sm:text-3xl font-mono font-black text-forge-text tabular-nums">
              {totalVolumeTons}
            </span>
            <span className="text-xs text-muted truncate">тонн</span>
          </div>
        </div>

        <div className="surface-panel p-2.5 sm:p-4 flex flex-col justify-between min-w-0">
          <span className="text-xs font-bold uppercase tracking-wider text-muted truncate">
            Подходы
          </span>
          <div className="mt-1.5 flex items-baseline gap-1">
            <span className="text-2xl sm:text-3xl font-mono font-black text-forge-text tabular-nums">
              {totalSets}
            </span>
            <span className="text-xs text-muted truncate">сетов</span>
          </div>
        </div>
      </div>

      {/* Weekly Muscle Volume */}
      {history.length > 0 && (
        <div className="surface-panel p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-accent" strokeWidth={1.75} />
              <h2 className="font-bold text-base text-forge-text">Объём по мышцам за неделю</h2>
            </div>
            <span className="text-xs text-muted">рабочие сеты</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2.5">
            {computeWeeklyMuscleVolume(history).map(item => {
              const pct = Math.min(100, Math.round((item.sets / item.maxTarget) * 100));
              const barClass =
                item.status === 'optimal'
                  ? 'bg-accent'
                  : item.status === 'high'
                    ? 'bg-[var(--warning-text)]'
                    : 'bg-[var(--border-strong)]';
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
                  <div className="h-2 rounded-sm bg-[var(--bg-surface-inset)] border border-[var(--border-subtle)] overflow-hidden">
                    <div className={cn('h-full transition-all', barClass)} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* PR Showcase */}
      <div className="surface-panel p-4 sm:p-5">
        <div className="flex items-center gap-2 mb-4">
          <Trophy className="w-5 h-5 text-accent" strokeWidth={1.75} />
          <h2 className="font-bold text-base text-forge-text">Лучшие результаты за период</h2>
        </div>

        {prList.length === 0 ? <p className="text-sm text-muted">После первой силовой тренировки здесь появятся результаты.</p> : <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {prList.slice(0, 6).map((pr) => (
            <div 
              key={pr.exerciseName}
              className="bg-[var(--bg-surface-inset)] border border-[var(--border-subtle)] p-3.5 rounded flex items-center justify-between"
            >
              <div>
                <span className="text-xs text-muted uppercase tracking-wider block font-bold">
                  {pr.category}
                </span>
                <span className="text-xs sm:text-sm font-bold text-forge-text truncate max-w-[140px] block mt-0.5">
                  {pr.exerciseName}
                </span>
                <span className="text-xs text-muted font-mono tabular-nums">
                  {pr.date}
                </span>
              </div>
              <div className="text-right">
                <span className="text-lg font-mono font-black text-accent tabular-nums">
                  {pr.max1RM} <span className="text-xs text-muted">кг</span>
                </span>
                <span className="text-xs text-muted block font-mono">
                  1RM Epley
                </span>
              </div>
            </div>
          ))}
        </div>}
      </div>

      {/* Workout History Log Feed */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <Calendar className="w-5 h-5 text-accent" strokeWidth={1.75} />
          <h2 className="font-bold text-base text-forge-text">История тренировок</h2>
        </div>

        {periodHistory.length === 0 ? (
          <div className="surface-panel p-8 text-center text-muted text-sm">
            Журнал пуст. Завершите тренировку во вкладке «Программы», чтобы сохранить историю.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {visibleWorkouts.map(workout => {
            const isExpanded = expandedWorkoutId === workout.id;

            return (
              <div 
                key={workout.id}
                className="surface-panel p-4 sm:p-5 transition"
              >
                <button
                  type="button"
                  onClick={() => setExpandedWorkoutId(isExpanded ? null : workout.id)}
                  aria-expanded={isExpanded}
                  className="w-full text-left flex items-center justify-between gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded min-h-[44px]"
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
                      <ChevronUp className="w-5 h-5 text-muted" strokeWidth={1.75} />
                    ) : (
                      <ChevronDown className="w-5 h-5 text-muted" strokeWidth={1.75} />
                    )}
                  </div>
                </button>

                {/* Expanded set breakdown & actions */}
                {isExpanded && (
                  <div className="mt-4 pt-3 border-t border-[var(--border-subtle)] space-y-3">
                    {workout.exercises.map(ex => (
                      <div key={ex.exerciseId} className="bg-[var(--bg-surface-inset)] p-3 rounded border border-[var(--border-subtle)] text-xs">
                        <div className="flex justify-between items-center mb-1.5 gap-2">
                          <span className="font-semibold text-forge-text truncate">{ex.name}</span>
                          <span className="text-xs text-accent font-mono font-bold shrink-0">
                            {cleanBadgeText(ex.progression.badgeText)}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {ex.sets.map(s => (
                            <span 
                              key={s.setNumber}
                              className="px-2 py-0.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[2px] font-mono text-xs text-forge-text tabular-nums"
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

        {periodHistory.length > visibleCount && (
          <button
            type="button"
            onClick={() => setVisibleCount(c => c + 30)}
            className="w-full min-h-[44px] py-3 rounded bg-[var(--bg-surface)] border border-[var(--border-strong)] text-xs font-bold text-muted hover:text-forge-text"
          >
            Показать ещё ({periodHistory.length - visibleCount})
          </button>
        )}
      </div>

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
          settings={storageService.getSettings()}
          onApplyAiCoach={onApplyAiCoach}
          onClose={() => setIsAiReviewOpen(false)}
        />
      )}
    </div>
  );
};
