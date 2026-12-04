import React, { useMemo } from 'react';
import { Activity, Award, Clock, Dumbbell, Share2, Target, TrendingUp, Zap } from 'lucide-react';
import type { CompletedWorkout } from '../types';
import { calculate1RM } from '../services/progressionEngine';
import { calculateCalibrated1RM } from '../utils/calibration';
import { shareWorkoutSummary } from '../utils/healthExport';
import { soundService } from '../services/audioService';
import { cn } from '../utils/cn';
import { cleanBadgeText } from '../utils/uiLabels';
import { DayTypeBadge } from './DayTypeBadge';

interface WorkoutSummaryViewProps {
  workout: CompletedWorkout;
  history?: CompletedWorkout[];
  previousVolumeKg?: number;
  onDone: () => void;
}

export const WorkoutSummaryView: React.FC<WorkoutSummaryViewProps> = ({
  workout,
  history = [],
  previousVolumeKg,
  onDone
}) => {
  const isCalibration = workout.workoutMode === 'calibration';

  const volumeDelta = !isCalibration && previousVolumeKg != null && previousVolumeKg > 0
    ? Math.round(((workout.totalVolumeKg - previousVolumeKg) / previousVolumeKg) * 100)
    : null;

  const { prs, repPrs } = useMemo(() => {
    const priorWorkouts = history.filter(
      h => h.id !== workout.id && h.workoutMode !== 'calibration' && h.endTime < workout.endTime
    );

    const hits: {
      name: string;
      est1RM: number;
      weight: number;
      reps: number;
      isE1rmPr: boolean;
    }[] = [];

    const repHits: {
      exerciseId: string;
      name: string;
      weight: number;
      reps: number;
      prevReps: number;
    }[] = [];

    workout.exercises.forEach(ex => {
      const priorSets = priorWorkouts
        .filter(pw => !workout.dayType || !pw.dayType || pw.dayType === workout.dayType)
        .flatMap(pw => pw.exercises.filter(pe => pe.exerciseId === ex.exerciseId))
        .flatMap(pe => pe.sets.filter(s => s.reps > 0 && s.weight > 0 && !s.isWarmup && s.type !== 'warmup'));

      const priorAllSets = priorWorkouts
        .flatMap(pw => pw.exercises.filter(pe => pe.exerciseId === ex.exerciseId))
        .flatMap(pe => pe.sets.filter(s => s.reps > 0 && s.weight > 0 && !s.isWarmup && s.type !== 'warmup'));

      const priorBest1RM = priorAllSets.reduce(
        (best, s) => Math.max(best, calculate1RM(s.weight, s.reps)),
        0
      );

      let bestRepPrForEx: (typeof repHits)[number] | null = null;

      ex.sets.forEach(s => {
        if (s.reps <= 0 || s.weight <= 0 || s.isWarmup || s.type === 'warmup') return;
        const est = isCalibration
          ? calculateCalibrated1RM(s.weight, s.reps, s.rpe)
          : calculate1RM(s.weight, s.reps);
        const best = hits.find(h => h.name === ex.name);
        if (!best || est > best.est1RM) {
          const entry = {
            name: ex.name,
            est1RM: est,
            weight: s.weight,
            reps: s.reps,
            isE1rmPr: !isCalibration && priorBest1RM > 0 && est > priorBest1RM
          };
          if (best) Object.assign(best, entry);
          else hits.push(entry);
        }

        if (!isCalibration && priorSets.length > 0) {
          const matchingWeightPrior = priorSets.filter(ps => ps.weight >= s.weight - 0.01);
          if (matchingWeightPrior.length > 0) {
            const maxPriorReps = matchingWeightPrior.reduce((m, ps) => Math.max(m, ps.reps), 0);
            if (s.reps > maxPriorReps) {
              if (
                !bestRepPrForEx ||
                s.reps - maxPriorReps > bestRepPrForEx.reps - bestRepPrForEx.prevReps
              ) {
                bestRepPrForEx = {
                  exerciseId: ex.exerciseId,
                  name: ex.name,
                  weight: s.weight,
                  reps: s.reps,
                  prevReps: maxPriorReps
                };
              }
            }
          }
        }
      });

      if (bestRepPrForEx) {
        repHits.push(bestRepPrForEx);
      }
    });

    return {
      prs: hits.slice(0, 4),
      repPrs: repHits
    };
  }, [workout, history, isCalibration]);

  const handleShare = async () => {
    const ok = await shareWorkoutSummary(workout);
    if (ok) soundService.haptic('button');
  };

  return (
    <div className="min-h-screen bg-forge-base text-forge-text pb-[calc(2rem+env(safe-area-inset-bottom))] animate-fade-in">
      <div className="max-w-lg mx-auto px-5 pt-[max(1.5rem,env(safe-area-inset-top))] space-y-5">
        <div className="text-center space-y-2 pt-4">
          <div className={cn(
            'inline-flex items-center justify-center w-16 h-16 rounded border-2',
            isCalibration
              ? 'bg-[var(--calibration-bg)] border-[var(--calibration-border)]'
              : 'bg-[var(--accent-surface)] border-accent'
          )}>
            {isCalibration
              ? <Target className="w-8 h-8 text-[var(--calibration-text)]" strokeWidth={1.75} />
              : <Award className="w-8 h-8 text-accent" strokeWidth={1.75} />}
          </div>
          <p className={cn('text-xs font-bold uppercase tracking-[0.18em]', isCalibration ? 'text-[var(--calibration-text)]' : 'text-accent')}>
            {isCalibration ? 'Калибровка завершена' : 'Готово'}
          </p>
          <h1 className="font-display text-3xl font-bold uppercase text-forge-text">
            {isCalibration ? 'Веса программы настроены' : 'Тренировка завершена'}
          </h1>
          <div className="flex items-center justify-center gap-2 flex-wrap">
            <p className="text-sm text-muted">{workout.templateName}</p>
            {workout.dayType && <DayTypeBadge dayType={workout.dayType} />}
          </div>
        </div>

        {isCalibration && (
          <div className="surface-panel p-3.5 border-[var(--calibration-border)] bg-[var(--calibration-bg)] text-xs text-[var(--calibration-text)] leading-relaxed">
            Стартовые веса пересчитаны по вашим рабочим показателям (с учётом RPE). Сама калибровка не меняет очередь дней и не портит историю прогрессии.
          </div>
        )}

        {workout.cycleWeek && <p className="text-center text-xs text-muted tabular-nums">Месячный цикл · неделя {workout.cycleWeek} из 4</p>}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <Stat icon={<Clock className="w-4 h-4" strokeWidth={1.75} />} label="Время" value={`${workout.durationMinutes}`} unit="мин" />
          <Stat icon={<Dumbbell className="w-4 h-4" strokeWidth={1.75} />} label="Объём" value={`${workout.totalVolumeKg}`} unit="кг" />
          <Stat icon={<Zap className="w-4 h-4" strokeWidth={1.75} />} label="Сеты" value={`${workout.totalSets}`} unit="" />
          <Stat icon={<Activity className="w-4 h-4" strokeWidth={1.75} />} label="Кардио" value={`${Math.round((workout.totalCardioSeconds || 0) / 60)}`} unit="мин" />
        </div>

        {volumeDelta != null && (
          <div className={cn(
            'surface-panel p-3.5 flex items-center gap-3',
            volumeDelta >= 0 ? 'border-accent' : 'border-[var(--warning-border)]'
          )}>
            <TrendingUp strokeWidth={1.75} className={cn('w-5 h-5', volumeDelta >= 0 ? 'text-accent' : 'text-[var(--warning-text)]')} />
            <div>
              <p className="text-sm font-bold text-forge-text tabular-nums">
                Объём {volumeDelta >= 0 ? '+' : ''}{volumeDelta}% к прошлой
              </p>
              <p className="text-xs text-muted">Сравнение с предыдущей сессией этой программы</p>
            </div>
          </div>
        )}

        {repPrs.length > 0 && (
          <div className="space-y-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-accent px-1">Рекорды повторений (Rep PR)</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {repPrs.map(rpr => (
                <div key={rpr.exerciseId} className="surface-panel p-3 border-2 border-accent bg-[var(--accent-surface)]">
                  <p className="text-xs font-bold text-forge-text truncate">{rpr.name}</p>
                  <p className="font-mono font-bold text-accent mt-0.5 tabular-nums">
                    {rpr.weight} кг × {rpr.reps}
                    <span className="text-xs font-normal text-forge-text ml-1.5">
                      {`(+${rpr.reps - rpr.prevReps} к прошлому ${rpr.prevReps})`}
                    </span>
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {!isCalibration && (
          <div className="space-y-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-muted px-1">Прогрессия</h2>
            {workout.exercises.map(ex => (
              <div key={ex.exerciseId} className="surface-panel p-3.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-sm text-forge-text truncate">{ex.name}</p>
                  <p className="text-xs text-muted truncate">{ex.progression.suggestedAction}</p>
                </div>
                <span className="shrink-0 text-xs font-bold px-2 py-1 rounded-[3px] bg-[var(--accent-surface)] text-accent border border-accent">
                  {cleanBadgeText(ex.progression.badgeText)}
                </span>
              </div>
            ))}
          </div>
        )}

        {prs.length > 0 && (
          <div className="space-y-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-muted px-1">
              {isCalibration ? 'Зафиксированные показатели (e1RM)' : 'Лучшие подходы (e1RM)'}
            </h2>
            <div className="grid grid-cols-2 gap-2">
              {prs.map(pr => (
                <div key={pr.name} className={cn('surface-panel p-3', pr.isE1rmPr && 'border-2 border-accent')}>
                  <div className="flex items-center justify-between gap-1">
                    <p className="text-xs text-muted truncate">{pr.name}</p>
                    {pr.isE1rmPr && (
                      <span className="text-xs font-bold text-accent shrink-0">PR</span>
                    )}
                  </div>
                  <p className="font-mono font-bold text-lg text-accent tabular-nums">
                    {pr.weight}×{pr.reps}
                  </p>
                  <p className="text-xs text-muted font-mono tabular-nums">≈ {pr.est1RM} кг 1RM</p>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex gap-2 pt-2">
          <button
            type="button"
            onClick={handleShare}
            className="flex-1 py-3.5 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] font-bold text-sm flex items-center justify-center gap-2 min-h-[52px] text-forge-text"
          >
            <Share2 className="w-4 h-4" strokeWidth={1.75} /> Поделиться
          </button>
          <button
            type="button"
            onClick={onDone}
            className="flex-[1.4] py-3.5 btn-accent font-bold text-sm min-h-[52px]"
          >
            К аналитике
          </button>
        </div>
      </div>
    </div>
  );
};

function Stat({
  icon,
  label,
  value,
  unit
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  unit: string;
}) {
  return (
    <div className="surface-panel p-3 flex flex-col gap-1">
      <span className="text-accent">{icon}</span>
      <span className="text-xs font-bold uppercase tracking-wider text-muted">{label}</span>
      <span className="font-mono font-black text-2xl text-forge-text tabular-nums">
        {value}
        {unit && <span className="text-xs font-semibold text-muted ml-0.5">{unit}</span>}
      </span>
    </div>
  );
}
