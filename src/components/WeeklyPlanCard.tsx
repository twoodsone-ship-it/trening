import React from 'react';
import { Flame, CalendarDays } from 'lucide-react';
import type { CompletedWorkout, WorkoutTemplate } from '../types';
import { calculateStreak, workoutsThisWeek, WEEKDAY_LABELS_RU } from '../utils/streak';
import { cn } from '../utils/cn';

interface WeeklyPlanCardProps {
  templates: WorkoutTemplate[];
  history: CompletedWorkout[];
  currentWeek: 'A' | 'B';
  onStartSuggested?: (template: WorkoutTemplate) => void;
}

export const WeeklyPlanCard: React.FC<WeeklyPlanCardProps> = ({
  templates,
  history,
  currentWeek,
  onStartSuggested
}) => {
  const streak = calculateStreak(history);
  const weekCount = workoutsThisWeek(history);
  const today = new Date().getDay();

  const filtered = templates.filter(
    t => !t.weekVariant || t.weekVariant === currentWeek || t.weekVariant === 'all'
  );

  const suggested =
    filtered.find(t => t.scheduledDays?.includes(today)) ||
    filtered[weekCount % Math.max(filtered.length, 1)] ||
    null;

  const trainedDays = new Set(
    history
      .filter(w => {
        const d = new Date(w.endTime);
        const start = new Date();
        start.setHours(0, 0, 0, 0);
        start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
        return w.endTime >= start.getTime();
      })
      .map(w => new Date(w.endTime).getDay())
  );

  return (
    <div className="surface-panel p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-accent" strokeWidth={1.75} />
            <h2 className="font-bold text-sm text-forge-text">Недельный план</h2>
          </div>
          <p className="text-xs text-muted mt-0.5">
            Неделя {currentWeek} · сегодня {WEEKDAY_LABELS_RU[today]}
          </p>
        </div>
        <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-[3px] bg-[var(--accent-surface)] border border-[var(--accent-border)] text-accent">
          <Flame className="w-3.5 h-3.5" strokeWidth={1.75} />
          <span className="text-xs font-black font-mono tabular-nums">{streak}</span>
          <span className="text-xs font-semibold">дней</span>
        </div>
      </div>

      <div className="flex justify-between gap-1">
        {[1, 2, 3, 4, 5, 6, 0].map(dow => {
          const isToday = dow === today;
          const done = trainedDays.has(dow);
          return (
            <div
              key={dow}
              className={cn(
                'flex-1 text-center py-2 rounded-[3px] text-xs font-bold transition min-h-[44px] flex items-center justify-center border',
                isToday ? 'border-accent' : 'border-[var(--border-subtle)]',
                done
                  ? 'bg-[var(--accent-surface)] text-accent'
                  : 'bg-[var(--bg-surface-inset)] text-muted'
              )}
            >
              {WEEKDAY_LABELS_RU[dow]}
            </div>
          );
        })}
      </div>

      <div className="flex items-center justify-between gap-2 pt-1">
        <div className="min-w-0">
          <p className="text-xs text-muted">Сегодня рекомендовано</p>
          <p className="font-semibold text-sm text-forge-text truncate">
            {suggested?.name || 'Отдых / свободный день'}
          </p>
          <p className="text-xs text-muted">{weekCount} тренировок на этой неделе</p>
        </div>
        {suggested && onStartSuggested && (
          <button
            type="button"
            onClick={() => onStartSuggested(suggested)}
            className="shrink-0 px-3 py-2 btn-accent text-xs font-bold min-h-[44px]"
          >
            Старт
          </button>
        )}
      </div>
    </div>
  );
};
