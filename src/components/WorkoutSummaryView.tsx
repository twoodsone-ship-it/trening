import React, { useMemo } from 'react';
import { Activity, Award, CheckCircle2, Clock, Dumbbell, Share2, Sparkles, Target, TrendingUp, Zap } from 'lucide-react';
import type { CompletedWorkout } from '../types';
import { estimate1RM } from '../utils/estimate1RM';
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
  onStartStretch?: () => void;
  onDone: () => void;
}

export const WorkoutSummaryView: React.FC<WorkoutSummaryViewProps> = ({
  workout,
  history = [],
  previousVolumeKg,
  onStartStretch,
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
        (best, s) => Math.max(best, estimate1RM(s.weight, s.reps)),
        0
      );

      let bestRepPrForEx: (typeof repHits)[number] | null = null;

      ex.sets.forEach(s => {
        if (s.reps <= 0 || s.weight <= 0 || s.isWarmup || s.type === 'warmup') return;
        const est = isCalibration
          ? calculateCalibrated1RM(s.weight, s.reps, s.rpe)
          : estimate1RM(s.weight, s.reps);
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

  const cardioMinutes = Math.round((workout.totalCardioSeconds || 0) / 60);

  return (
    <div className="min-h-screen bg-forge-base text-forge-text pb-[calc(6rem+env(safe-area-inset-bottom))] animate-fade-in">
      <div className="max-w-lg mx-auto px-5 pt-[max(1.5rem,env(safe-area-inset-top))] space-y-5">
        <div className="text-center space-y-2 pt-3">
          <div className={cn(
            'inline-flex items-center justify-center w-14 h-14 surface-card border-2',
            isCalibration
              ? 'bg-[var(--calibration-bg)] border-[var(--calibration-border)]'
              : 'bg-[var(--accent-surface)] border-accent'
          )}>
            {isCalibration
              ? <Target className="w-7 h-7 text-[var(--calibration-text)]" strokeWidth={1.75} aria-hidden="true" />
              : <Award className="w-7 h-7 text-accent" strokeWidth={1.75} aria-hidden="true" />}
          </div>
          <p className={cn('forge-eyebrow justify-center', isCalibration && 'text-[var(--calibration-text)]')}>
            {isCalibration ? 'Калибровка завершена' : 'IronForge · отчёт'}
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold uppercase text-forge-text">
            {isCalibration ? 'Веса программы настроены' : 'Тренировка завершена'}
          </h1>
          <div className="flex items-center justify-center gap-2 flex-wrap">
            <p className="text-sm text-forge-secondary">{workout.templateName}</p>
            {workout.dayType && <DayTypeBadge dayType={workout.dayType} />}
          </div>
        </div>

        {isCalibration && (
          <div className="surface-panel rail-calibration p-3.5 border-[var(--calibration-border)] bg-[var(--calibration-bg)] text-xs text-[var(--calibration-text)] leading-relaxed">
            Стартовые веса пересчитаны по вашим рабочим показателям (с учётом RPE). Сама калибровка не меняет очередь дней и не портит историю прогрессии.
          </div>
        )}

        {workout.cycleWeek && <p className="text-center text-xs font-mono text-muted tabular-nums">Месячный цикл · неделя {workout.cycleWeek} из 4</p>}

        <div className={cn('grid gap-2', cardioMinutes > 0 ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3')}>
          <Stat icon={<Clock className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />} label="Время" value={`${workout.durationMinutes}`} unit="мин" />
          <Stat icon={<Dumbbell className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />} label="Объём" value={`${workout.totalVolumeKg}`} unit="кг" />
          <Stat icon={<Zap className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />} label="Сеты" value={`${workout.totalSets}`} unit="" />
          {cardioMinutes > 0 && (
            <Stat icon={<Activity className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />} label="Кардио" value={`${cardioMinutes}`} unit="мин" />
          )}
        </div>

        {(workout.warmup || workout.stretch || onStartStretch) && (
          <div className="surface-panel p-3.5 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {workout.warmup && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[var(--accent-surface)] border border-accent text-accent font-mono font-bold">
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  Разминка · {Math.max(1, Math.round(workout.warmup.durationSeconds / 60))} мин
                </span>
              )}
              {workout.stretch && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[var(--accent-surface)] border border-accent text-accent font-mono font-bold">
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  Растяжка · {Math.max(1, Math.round(workout.stretch.durationSeconds / 60))} мин
                </span>
              )}
              {!workout.stretch && (
                <span className="text-forge-secondary">Завершите тренировку мягкой растяжкой по работавшим мышцам</span>
              )}
            </div>
            {onStartStretch && (
              <button
                type="button"
                onClick={onStartStretch}
                className="min-h-[48px] px-4 btn-secondary text-xs font-bold flex items-center gap-2 shrink-0"
              >
                <Sparkles className="w-4 h-4 text-accent" aria-hidden="true" />
                <span>{workout.stretch ? 'Повторить растяжку' : 'Растяжка'}</span>
              </button>
            )}
          </div>
        )}

        {volumeDelta != null && (
          <div className={cn(
            'p-4 flex items-center justify-between gap-3',
            volumeDelta >= 0 ? 'surface-hero' : 'surface-panel rail-warning'
          )}>
            <div className="flex items-center gap-3 min-w-0">
              <TrendingUp strokeWidth={1.75} className={cn('w-5 h-5 shrink-0', volumeDelta >= 0 ? 'text-accent' : 'text-[var(--warning-text)]')} aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-sm font-bold text-forge-text">Динамика объёма</p>
                <p className="text-xs text-muted">К прошлой сессии этой программы</p>
              </div>
            </div>
            <span className={cn('font-mono text-xl font-black tabular-nums shrink-0', volumeDelta >= 0 ? 'text-accent' : 'text-[var(--warning-text)]')}>
              {volumeDelta >= 0 ? '+' : ''}{volumeDelta}%
            </span>
          </div>
        )}

        {repPrs.length > 0 && (
          <div className="space-y-2">
            <h2 className="forge-section-label text-accent px-1">Рекорды повторений (Rep PR)</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {repPrs.map(rpr => (
                <div key={rpr.exerciseId} className="surface-card rail-accent p-3 border-2 border-accent bg-[var(--accent-surface)]">
                  <p className="text-xs font-bold text-forge-text">{rpr.name}</p>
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

        {!isCalibration && workout.exercises.length > 0 && (
          <div className="space-y-2">
            <h2 className="forge-section-label px-1">Прогрессия</h2>
            <div className="surface-panel divide-y divide-[var(--border-subtle)]">
              {workout.exercises.map(ex => (
                <div key={ex.exerciseId} className="p-3.5 flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-sm text-forge-text">{ex.name}</p>
                    <p className="text-xs text-forge-secondary mt-0.5 leading-snug">{ex.progression.suggestedAction}</p>
                  </div>
                  <span className="shrink-0 text-xs font-mono font-bold px-2 py-1 rounded-[3px] bg-[var(--accent-surface)] text-accent border border-accent">
                    {cleanBadgeText(ex.progression.badgeText)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {prs.length > 0 && (
          <div className="space-y-2">
            <h2 className="forge-section-label px-1">
              {isCalibration ? 'Зафиксированные показатели (e1RM)' : 'Лучшие подходы (e1RM)'}
            </h2>
            <div className="grid grid-cols-2 gap-2">
              {prs.map(pr => (
                <div key={pr.name} className={cn('p-3', pr.isE1rmPr ? 'surface-card rail-accent border-accent' : 'surface-panel')}>
                  <div className="flex items-start justify-between gap-1">
                    <p className="text-xs text-forge-secondary leading-snug">{pr.name}</p>
                    {pr.isE1rmPr && (
                      <span className="text-[11px] font-mono font-bold text-accent shrink-0">PR</span>
                    )}
                  </div>
                  <p className="font-mono font-bold text-lg text-accent tabular-nums mt-1">
                    {pr.weight}×{pr.reps}
                  </p>
                  <p className="text-xs text-muted font-mono tabular-nums">≈ {pr.est1RM} кг 1RM</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="fixed inset-x-0 bottom-0 z-40 border-t-2 border-[var(--border-strong)] bg-forge-base px-5 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="max-w-lg mx-auto flex gap-2">
          <button
            type="button"
            onClick={handleShare}
            className="flex-1 py-3 btn-secondary text-sm flex items-center justify-center gap-2 min-h-[52px]"
          >
            <Share2 className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" /> Поделиться
          </button>
          <button
            type="button"
            onClick={onDone}
            className="flex-[1.4] py-3 btn-accent font-bold text-sm min-h-[52px]"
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
    <div className="surface-card p-3 flex flex-col justify-between gap-1.5">
      <div className="flex items-center justify-between gap-1">
        <span className="forge-section-label">{label}</span>
        <span className="text-accent shrink-0">{icon}</span>
      </div>
      <span className="font-mono font-black text-2xl text-forge-text tabular-nums leading-none">
        {value}
        {unit && <span className="text-xs font-semibold text-muted ml-0.5">{unit}</span>}
      </span>
    </div>
  );
}
