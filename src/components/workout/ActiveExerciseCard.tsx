import React, { useState } from 'react';
import { AlertTriangle, Calculator, ChevronDown, Plus, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import type { ActiveExerciseSession, DayType, SetHistoryEntry } from '../../types';
import { cn } from '../../utils/cn';
import { WorkoutSetRow } from './WorkoutSetRow';
import { ExerciseHistoryChart } from '../ExerciseHistoryChart';
import { cleanBadgeText, muscleCategoryLabel, pluralize } from '../../utils/uiLabels';
import { previousSetFor } from '../../utils/workoutHelpers';
import { DISCOMFORT_AREAS, getTargetEffort } from '../../utils/workoutAnalytics';

interface ActiveExerciseCardProps {
  exercise: ActiveExerciseSession;
  expanded: boolean;
  dayType?: DayType;
  deload?: boolean;
  onToggleExpand: () => void;
  onOpenTechnique: () => void;
  onOpenSwap: () => void;
  onOpenPlateCalc: () => void;
  onCycleSetType: (setIdx: number) => void;
  onCopyPrevious: (setIdx: number) => void;
  onWeightDelta: (setIdx: number, delta: number) => void;
  onRepsDelta: (setIdx: number, delta: number) => void;
  onDurationDelta: (setIdx: number, deltaSeconds: number) => void;
  onToggleComplete: (setIdx: number) => void;
  onStartFocus?: (setIdx: number) => void;
  focusSetIdx?: number | null;
  onAddSet: () => void;
  onAddWarmup: () => void;
  onRemoveLastSet: () => void;
  onReportDiscomfort?: (note?: string) => void;
  historySessions?: {
    date: string;
    weight: number;
    totalVolume: number;
    totalDurationSeconds?: number;
    estimated1RM?: number;
    dayType?: DayType;
  }[];
}

const badgeStyles: Record<string, string> = {
  emerald: 'bg-[var(--accent-surface)] border-[var(--accent-border)] text-accent',
  amber: 'bg-[var(--warning-bg)] border-[var(--warning-border)] text-[var(--warning-text)]',
  purple: 'bg-[var(--calibration-bg)] border-[var(--calibration-border)] text-[var(--calibration-text)]',
  red: 'bg-[var(--danger-bg)] border-[var(--danger-border)] text-[var(--danger-text)]',
  blue: 'bg-[var(--bg-surface-inset)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
};

export const ActiveExerciseCard: React.FC<ActiveExerciseCardProps> = React.memo(({
  exercise: ex,
  expanded,
  dayType,
  deload,
  onToggleExpand,
  onOpenTechnique,
  onOpenSwap,
  onOpenPlateCalc,
  onCycleSetType,
  onCopyPrevious,
  onWeightDelta,
  onRepsDelta,
  onDurationDelta,
  onToggleComplete,
  onStartFocus,
  focusSetIdx,
  onAddSet,
  onAddWarmup,
  onRemoveLastSet,
  onReportDiscomfort,
  historySessions
}) => {
  const [showChart, setShowChart] = useState(false);
  const [discomfortMenuOpen, setDiscomfortMenuOpen] = useState(false);
  const completedCount = ex.sets.filter(s => s.completed).length;
  const badgeClass = badgeStyles[ex.recommendation.badgeColor] || badgeStyles.blue;
  const durationLabel = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  const targetSummary = ex.trackingMode === 'duration'
    ? `${durationLabel(ex.defaultDurationSeconds || 60)} · ${ex.targetSets} ${pluralize(ex.targetSets, ['подход', 'подхода', 'подходов'])}`
    : ex.isCounterweight
      ? `противовес ${ex.targetWeight} кг · ${ex.minReps}–${ex.maxReps} повт.`
      : ex.equipment === 'bodyweight' && ex.weightStep > 0
        ? `${ex.targetWeight > 0 ? `+${ex.targetWeight} кг` : 'свой вес'} · ${ex.minReps}–${ex.maxReps} повт.`
        : `${ex.weightStep === 0 ? 'Свой вес' : `${ex.targetWeight} кг`}${ex.unilateral ? ' (1 ст.)' : ''} · ${ex.minReps}–${ex.maxReps} повт.`;
  const previousSet = ex.previousPerformance?.sets[0];
  const previousSummary = previousSet
    ? ex.trackingMode === 'duration'
      ? durationLabel(previousSet.durationSeconds || 0)
      : `${previousSet.weight} × ${previousSet.reps}`
    : null;

  const allCompleted = ex.sets.length > 0 && completedCount === ex.sets.length;
  const pct = ex.sets.length > 0 ? Math.round((completedCount / ex.sets.length) * 100) : 0;

  return (
    <div
      className={cn(
        'rounded transition-colors overflow-hidden',
        expanded
          ? 'surface-card border-2 border-accent border-l-4'
          : allCompleted
            ? 'surface-inset rail-success'
            : 'surface-panel'
      )}
    >
      <button
        type="button"
        onClick={onToggleExpand}
        aria-expanded={expanded}
        className="w-full text-left p-4 min-h-[64px] flex items-center justify-between gap-3 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-mono text-xs font-bold uppercase tracking-wider text-accent">{muscleCategoryLabel(ex.category)}</span>
            {allCompleted ? (
              <span className="text-[11px] font-mono font-bold px-1.5 py-0.5 rounded-[2px] bg-[var(--success-bg)] text-[var(--success-text)] border border-[var(--success-border)]">
                ГОТОВО {completedCount}/{ex.sets.length}
              </span>
            ) : (
              <span className="text-xs font-mono tabular-nums text-muted">{completedCount}/{ex.sets.length} готово</span>
            )}
          </div>
          <h2 className="font-display font-bold text-xl uppercase text-forge-text mt-0.5 leading-snug">{ex.name}</h2>
          {!expanded && (
            <p className="text-xs text-muted mt-1 font-mono tabular-nums">
              {targetSummary}
              {previousSummary && (
                <span className="text-[var(--text-secondary)]"> · прошлый {previousSummary}</span>
              )}
            </p>
          )}
        </div>
        <ChevronDown strokeWidth={1.75} className={cn('w-5 h-5 text-muted transition shrink-0', expanded && 'rotate-180 text-accent')} aria-hidden="true" />
      </button>
      {ex.sets.length > 0 && (
        <div className="h-[2px] w-full bg-[var(--bg-surface-inset)]" aria-hidden="true">
          <div
            className={cn('h-full transition-[width] duration-200', allCompleted ? 'bg-[var(--success-border)]' : 'bg-accent')}
            style={{ width: `${pct}%` }}
          />
        </div>
      )}

      {expanded && (
        <div className="px-4 pb-4 space-y-3 border-t border-[var(--border-subtle)] pt-3">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={onOpenTechnique}
              className="min-h-[44px] px-3 py-2 surface-inset hover:border-accent text-forge-text text-xs font-semibold flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5 text-accent" strokeWidth={1.75} aria-hidden="true" /> Техника
            </button>
            <button
              type="button"
              onClick={onOpenSwap}
              className="min-h-[44px] px-3 py-2 surface-inset hover:border-accent text-forge-text text-xs font-semibold flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5 text-muted" strokeWidth={1.75} aria-hidden="true" /> Замена
            </button>
            {onReportDiscomfort && (
              <button
                type="button"
                onClick={() => setDiscomfortMenuOpen(v => !v)}
                aria-expanded={discomfortMenuOpen}
                className={cn(
                  'min-h-[44px] px-3 py-2 rounded border text-xs font-semibold flex items-center gap-1.5',
                  ex.discomfort
                    ? 'bg-[var(--danger-bg)] text-[var(--danger-text)] border-[var(--danger-border)]'
                    : 'surface-inset text-forge-secondary hover:text-[var(--warning-text)] hover:border-[var(--warning-border)]'
                )}
              >
                <AlertTriangle className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                {ex.discomfort ? (ex.discomfortNote ? `Дискомфорт: ${ex.discomfortNote}` : 'Дискомфорт') : 'Дискомфорт'}
              </button>
            )}
            {ex.equipment === 'barbell' && (
              <button
                type="button"
                onClick={onOpenPlateCalc}
                className="min-h-[44px] min-w-[44px] p-2 surface-inset hover:border-accent text-forge-text flex items-center justify-center"
                aria-label="Калькулятор блинов"
              >
                <Calculator className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
              </button>
            )}
            {historySessions && historySessions.length > 0 && (
              <button
                type="button"
                onClick={() => setShowChart(v => !v)}
                aria-expanded={showChart}
                className="ml-auto min-h-[44px] px-3 py-2 surface-inset hover:border-accent text-xs font-bold text-accent"
              >
                {showChart ? 'Скрыть график' : 'График'}
              </button>
            )}
          </div>

          {showChart && historySessions && (
            <div className="surface-panel p-3">
              <ExerciseHistoryChart
                history={historySessions.map((h, i) => ({
                  id: String(i),
                  workoutId: '',
                  date: h.date,
                  targetSets: 0,
                  minReps: 0,
                  maxReps: 0,
                  weight: h.weight,
                  sets: [],
                  totalVolume: h.totalVolume,
                  estimated1RM: h.estimated1RM || 0,
                  dayType: h.dayType,
                  totalDurationSeconds: h.totalDurationSeconds
                }))}
                trackingMode={ex.trackingMode || 'reps'}
              />
            </div>
          )}

          {discomfortMenuOpen && onReportDiscomfort && (
            <div className="p-3 rounded border border-[var(--warning-border)] bg-[var(--warning-bg)] space-y-2">
              <p className="text-xs font-bold text-[var(--warning-text)]">Где дискомфорт? Подберём безопасную замену и запишем в отчёт:</p>
              <div className="flex flex-wrap gap-1.5">
                {DISCOMFORT_AREAS.map(area => (
                  <button
                    key={area}
                    type="button"
                    onClick={() => {
                      onReportDiscomfort(area);
                      setDiscomfortMenuOpen(false);
                    }}
                    className="min-h-[44px] px-3 rounded border border-[var(--warning-border)] bg-[var(--bg-surface)] text-xs font-bold text-forge-text hover:border-accent"
                  >
                    {area}
                  </button>
                ))}
                {ex.discomfort && (
                  <button
                    type="button"
                    onClick={() => {
                      onReportDiscomfort(undefined);
                      setDiscomfortMenuOpen(false);
                    }}
                    className="min-h-[44px] px-3 rounded border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] text-xs text-muted"
                  >
                    Снять отметку
                  </button>
                )}
              </div>
            </div>
          )}

          {ex.coachNote && (
            <div className="p-2.5 surface-inset rail-accent text-xs text-forge-text leading-snug">
              <span className="font-mono font-bold text-accent uppercase tracking-wider mr-1.5">Тренер:</span>
              <span>{ex.coachNote}</span>
            </div>
          )}

          {(ex.unilateral || ex.isCounterweight || (ex.equipment === 'bodyweight' && ex.weightStep > 0)) && (
            <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold text-forge-secondary">
              {ex.unilateral && (
                <span className="px-2 py-0.5 surface-inset">
                  {ex.equipment === 'dumbbell' ? 'Вес 1 гантели' : 'На 1 сторону'}
                </span>
              )}
              {ex.isCounterweight && (
                <span className="px-2 py-0.5 surface-inset">
                  Противовес (меньше = тяжелее)
                </span>
              )}
              {ex.equipment === 'bodyweight' && ex.weightStep > 0 && (
                <span className="px-2 py-0.5 surface-inset">
                  0 = свой вес · &gt;0 = на поясе
                </span>
              )}
            </div>
          )}

          <div className={cn('p-3 rounded border border-l-4 text-xs flex items-center justify-between gap-2', badgeClass)}>
            <div className="min-w-0">
              <span className="font-bold text-forge-text block leading-snug">{cleanBadgeText(ex.recommendation.badgeText)}</span>
              <span className="text-xs text-forge-secondary block tabular-nums mt-0.5">
                Цель: {targetSummary}
              </span>
            </div>
            <span className="text-xs px-2 py-1 surface-inset font-mono tabular-nums font-bold shrink-0">
              {ex.weightStep > 0 ? `+${ex.weightStep} кг` : 'техника'}
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="grid grid-cols-[68px_minmax(0,1fr)_48px] gap-2 px-1 forge-section-label">
              <span>Сет</span>
              <span>Вес × повторы</span>
              <span className="text-right">Старт</span>
            </div>
            {(() => {
              const warmupSets = ex.sets.filter(s => s.type === 'warmup' || s.isWarmup);
              return ex.sets.map((set, setIdx) => {
                const prevSet: SetHistoryEntry | undefined = previousSetFor(set, ex.previousPerformance?.sets);
                const warmupIdx = warmupSets.indexOf(set);
                return (
                  <WorkoutSetRow
                    targetEffort={getTargetEffort(dayType, deload)}
                    key={set.id}
                    set={set}
                    previousSet={prevSet}
                    weightStep={ex.weightStep}
                    trackingMode={ex.trackingMode || 'reps'}
                    isBodyweight={ex.equipment === 'bodyweight'}
                    isCounterweight={Boolean(ex.isCounterweight)}
                    unilateral={Boolean(ex.unilateral)}
                    warmupIndex={warmupIdx >= 0 ? warmupIdx : 0}
                    warmupCount={warmupSets.length}
                    onCycleType={() => onCycleSetType(setIdx)}
                  onCopyPrevious={() => onCopyPrevious(setIdx)}
                  onWeightDelta={(delta) => onWeightDelta(setIdx, delta)}
                  onRepsDelta={(delta) => onRepsDelta(setIdx, delta)}
                  onDurationDelta={(delta) => onDurationDelta(setIdx, delta)}
                  onToggleComplete={() => onToggleComplete(setIdx)}
                  onStartFocus={onStartFocus ? () => onStartFocus(setIdx) : undefined}
                  isFocusTarget={focusSetIdx === setIdx}
                />
                );
              });
            })()}
          </div>

          <div className="flex items-center justify-between pt-2 gap-2">
            <div className="flex gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={onAddSet}
                className="min-h-[44px] text-xs font-semibold text-accent px-3 py-2 rounded bg-[var(--accent-surface)] border border-accent flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={1.75} /> Сет
              </button>
              {!(ex.equipment === 'bodyweight' && ex.targetWeight === 0) && (
                <button
                  type="button"
                  onClick={onAddWarmup}
                  className="min-h-[44px] text-xs font-semibold text-[var(--warning-text)] px-3 py-2 rounded bg-[var(--warning-bg)] border border-[var(--warning-border)] flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" strokeWidth={1.75} /> Разминка
                </button>
              )}
            </div>
            {ex.sets.length > 1 && (
              <button
                type="button"
                onClick={onRemoveLastSet}
                className="min-h-[44px] min-w-[44px] text-xs text-muted hover:text-[var(--danger-text)] flex items-center justify-center px-2 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]"
                aria-label="Удалить последний сет"
              >
                <Trash2 className="w-4 h-4" strokeWidth={1.75} />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
});
