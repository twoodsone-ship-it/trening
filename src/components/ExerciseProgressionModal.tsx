import React, { useState, useMemo } from 'react';
import { X, History, Settings2, Zap } from 'lucide-react';
import { Exercise } from '../types';
import { evaluateDoubleProgression } from '../services/progressionEngine';
import { estimate1RM } from '../utils/estimate1RM';
import { storageService, deriveExerciseHistoryFromCompletedWorkouts } from '../services/storageService';
import { cn } from '../utils/cn';
import { pluralize } from '../utils/pluralize';
import { cleanBadgeText } from '../utils/uiLabels';
import { useDialogA11y } from '../hooks/useDialogA11y';
import { DayTypeBadge } from './DayTypeBadge';

interface ExerciseProgressionModalProps {
  exercise: Exercise;
  isOpen: boolean;
  onClose: () => void;
  onUpdateExercise: (updated: Exercise) => void;
}

export const ExerciseProgressionModal: React.FC<ExerciseProgressionModalProps> = ({
  exercise,
  isOpen,
  onClose,
  onUpdateExercise
}) => {
  const [activeTab, setActiveTab] = useState<'progression' | 'history' | 'settings'>('progression');

  const [weight, setWeight] = useState(exercise.currentWeight);
  const [targetSets, setTargetSets] = useState(exercise.targetSets);
  const [minReps, setMinReps] = useState(exercise.minReps);
  const [maxReps, setMaxReps] = useState(exercise.maxReps);
  const [weightStep, setWeightStep] = useState(exercise.weightStep);
  const [restSeconds, setRestSeconds] = useState(exercise.restSeconds);

  const handleSaveSettings = () => {
    onUpdateExercise({
      ...exercise,
      ...(weight !== exercise.currentWeight && {
        manualWeightUpdatedAt: Date.now(),
        heavyWeight: undefined,
        lightWeight: undefined
      }),
      currentWeight: weight,
      targetSets,
      minReps,
      maxReps,
      weightStep,
      restSeconds
    });
    onClose();
  };

  const fullHistorySessions = useMemo(() => {
    if (typeof localStorage === 'undefined') return exercise.history;
    try {
      return deriveExerciseHistoryFromCompletedWorkouts(exercise.id, storageService.getHistory(), exercise.history);
    } catch {
      return exercise.history;
    }
  }, [exercise.id, exercise.history]);

  const recommendation = evaluateDoubleProgression(
    exercise.targetSets,
    exercise.minReps,
    exercise.maxReps,
    exercise.weightStep,
    exercise.currentWeight,
    fullHistorySessions,
    undefined,
    undefined,
    { isCounterweight: exercise.isCounterweight, manualWeightUpdatedAt: exercise.manualWeightUpdatedAt }
  );

  const historyPoints = fullHistorySessions.map((h, idx) => ({
    session: idx + 1,
    date: new Date(h.date).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }),
    weight: h.weight,
    oneRM: h.estimated1RM,
    volume: h.totalVolume
  }));

  const maxOneRM = historyPoints.length > 0
    ? Math.max(...historyPoints.map(p => p.oneRM), 1)
    : estimate1RM(exercise.currentWeight, exercise.maxReps);

  const badgeTone =
    recommendation.badgeColor === 'emerald'
      ? 'bg-[var(--accent-surface)] border-accent text-accent'
      : recommendation.badgeColor === 'amber'
      ? 'bg-[var(--warning-bg)] border-[var(--warning-border)] text-[var(--warning-text)]'
      : recommendation.badgeColor === 'purple' || recommendation.badgeColor === 'red'
      ? 'bg-[var(--danger-bg)] border-[var(--danger-border)] text-[var(--danger-text)]'
      : 'bg-[var(--light-bg)] border-[var(--light-border)] text-[var(--light-text)]';

  const tabs = [
    { id: 'progression' as const, label: 'Прогрессия', icon: Zap },
    { id: 'history' as const, label: `История (${fullHistorySessions.length})`, icon: History },
    { id: 'settings' as const, label: 'Параметры', icon: Settings2 }
  ];

  const { containerRef, dialogProps } = useDialogA11y({
    isOpen,
    onClose,
    titleId: 'exercise-progression-title'
  });

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-2.5 sm:p-4 bg-forge-base/90 animate-fade-in">
      <div ref={containerRef} {...dialogProps} className="w-full max-w-lg surface-panel border-2 border-[var(--border-strong)] shadow-[var(--shadow-hard-md)] text-forge-text max-h-[min(92dvh,calc(100dvh-1.5rem))] flex flex-col overflow-hidden animate-slide-up">
        <div className="flex items-center justify-between p-3.5 sm:p-4 border-b border-[var(--border-subtle)] gap-2 shrink-0">
          <div className="min-w-0 flex-1">
            <span className="text-xs font-bold tracking-wider uppercase text-accent bg-[var(--accent-surface)] border border-accent px-2 py-0.5 rounded-[3px]">
              {exercise.category}
            </span>
            <h3 id="exercise-progression-title" className="font-display uppercase font-extrabold text-lg text-forge-text mt-1 truncate">{exercise.name}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-11 h-11 flex items-center justify-center text-muted hover:text-forge-text rounded border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] shrink-0"
            aria-label="Закрыть"
          >
            <X className="w-5 h-5" strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex border-b border-[var(--border-subtle)] bg-[var(--bg-surface-inset)] px-2 shrink-0">
          {tabs.map(t => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={cn(
                  'flex-1 py-3 text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 transition min-h-[44px]',
                  active ? 'border-accent text-accent' : 'border-transparent text-muted hover:text-forge-text'
                )}
              >
                <Icon className="w-4 h-4" strokeWidth={1.75} /> {t.label}
              </button>
            );
          })}
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1 min-h-0">
          {activeTab === 'progression' && (
            <div className="space-y-4">
              <div className={cn('p-4 rounded border', badgeTone)}>
                <div className="flex items-center justify-between mb-2 gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider">
                    Статус умной прогрессии
                  </span>
                  <span className="text-xs font-mono font-bold px-2 py-0.5 rounded-[3px] bg-forge-base border border-current">
                    {cleanBadgeText(recommendation.badgeText)}
                  </span>
                </div>
                <h4 className="font-bold text-base text-forge-text mb-1.5 tabular-nums">
                  Цель: {recommendation.nextWeight} кг × {recommendation.targetRepRange} повт.
                </h4>
                <p className="text-xs leading-relaxed text-muted">
                  <span className="analysis-text">{cleanBadgeText(recommendation.analysis)}</span>
                </p>
                <div className="mt-3 pt-3 border-t border-[var(--border-subtle)] text-xs font-medium text-forge-text flex items-center gap-2">
                  <span className="text-accent inline-flex items-center gap-1 shrink-0"><Zap className="w-3.5 h-3.5" strokeWidth={1.75} /> План:</span> <span className="recommendation-text">{recommendation.suggestedAction}</span>
                </div>
              </div>

              <div className="bg-[var(--bg-surface-inset)] p-4 rounded border border-[var(--border-subtle)] space-y-2">
                <span className="text-xs font-bold text-muted uppercase tracking-wider block mb-2">
                  Параметры двойной прогрессии
                </span>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="bg-[var(--bg-surface)] p-2.5 rounded border border-[var(--border-subtle)]">
                    <span className="text-muted block">Диапазон повторений:</span>
                    <span className="font-mono font-bold text-sm text-forge-text tabular-nums">
                      {exercise.minReps} - {exercise.maxReps} повт.
                    </span>
                  </div>
                  <div className="bg-[var(--bg-surface)] p-2.5 rounded border border-[var(--border-subtle)]">
                    <span className="text-muted block">Рабочих подходов:</span>
                    <span className="font-mono font-bold text-sm text-forge-text tabular-nums">
                      {exercise.targetSets} {pluralize(exercise.targetSets, ['подход', 'подхода', 'подходов'])}
                    </span>
                  </div>
                  <div className="bg-[var(--bg-surface)] p-2.5 rounded border border-[var(--border-subtle)]">
                    <span className="text-muted block">Шаг веса (+ΔW):</span>
                    <span className="font-mono font-bold text-sm text-accent tabular-nums">
                      +{exercise.weightStep} кг
                    </span>
                  </div>
                  <div className="bg-[var(--bg-surface)] p-2.5 rounded border border-[var(--border-subtle)]">
                    <span className="text-muted block">Отдых между сетами:</span>
                    <span className="font-mono font-bold text-sm text-forge-text tabular-nums">
                      {exercise.restSeconds} сек.
                    </span>
                  </div>
                </div>
              </div>

              <div className="bg-[var(--bg-surface-inset)] p-4 rounded border border-[var(--border-subtle)]">
                <div className="flex justify-between items-center mb-3 gap-2">
                  <span className="text-xs font-bold text-muted uppercase tracking-wider">
                    Оценка 1RM (Расчетный максимум)
                  </span>
                  <span className="text-xs font-mono font-bold text-accent tabular-nums">
                    ~{exercise.estimated1RM && exercise.estimated1RM > 0
                      ? exercise.estimated1RM
                      : Math.round(estimate1RM(exercise.currentWeight, exercise.minReps))} кг
                  </span>
                </div>

                {historyPoints.length === 0 ? (
                  <p className="text-muted text-xs text-center py-4">
                    Завершите первую тренировку для построения графика прогресса.
                  </p>
                ) : (
                  <div className="flex items-end gap-2 h-24 pt-4 border-b border-[var(--border-subtle)]">
                    {historyPoints.map((pt, i) => {
                      const heightPct = Math.max(15, Math.min(100, (pt.oneRM / maxOneRM) * 100));
                      return (
                        <div key={i} className="flex-1 flex flex-col items-center gap-1 group relative">
                          <div className="absolute -top-7 hidden group-hover:block bg-[var(--bg-surface-elevated)] text-xs font-mono tabular-nums px-1.5 py-0.5 rounded-[2px] z-10 whitespace-nowrap border border-[var(--border-strong)]">
                            {pt.oneRM} кг ({pt.date})
                          </div>
                          <div
                            style={{ height: `${heightPct}%` }}
                            className="w-full bg-accent rounded-t-[2px] transition-all"
                          />
                          <span className="text-xs text-muted truncate w-full text-center">
                            {pt.date}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'history' && (
            <div className="space-y-3">
              {fullHistorySessions.length === 0 ? (
                <p className="text-muted text-sm text-center py-8">
                  История подходов пуста. Начните тренировку!
                </p>
              ) : (
                [...fullHistorySessions].reverse().map(session => (
                  <div key={session.id} className="bg-[var(--bg-surface-inset)] border border-[var(--border-subtle)] rounded p-3.5 space-y-2">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-forge-text">
                          {new Date(session.date).toLocaleDateString('ru-RU', {
                            day: 'numeric',
                            month: 'long',
                            year: 'numeric'
                          })}
                        </span>
                        {session.dayType && <DayTypeBadge dayType={session.dayType} />}
                      </div>
                      <span className="font-mono font-bold text-accent tabular-nums">
                        Вес: {session.weight} кг
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2 pt-1">
                      {session.sets.map((s: { setNumber: number; reps: number; rpe?: number }) => (
                        <div
                          key={s.setNumber}
                          className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-2.5 py-1 rounded-[2px] text-xs font-mono tabular-nums text-muted"
                        >
                          Сет {s.setNumber}: <span className="font-bold text-accent">{s.reps}</span> повт.
                          {s.rpe && <span className="text-muted text-xs ml-1">@RPE{s.rpe}</span>}
                        </div>
                      ))}
                    </div>

                    <div className="flex items-center justify-between text-xs text-muted font-mono tabular-nums pt-1 border-t border-[var(--border-subtle)]">
                      <span>Общий тоннаж: {session.totalVolume} кг</span>
                      <span>1RM: ~{session.estimated1RM} кг</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === 'settings' && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs uppercase tracking-wider text-muted font-semibold mb-1">
                  Текущий рабочий вес (кг)
                </label>
                <input
                  type="number"
                  step="0.5"
                  value={weight}
                  onChange={e => setWeight(parseFloat(e.target.value) || 0)}
                  className="w-full bg-[var(--bg-surface-inset)] border border-[var(--border-strong)] rounded px-4 py-2.5 font-mono tabular-nums text-lg font-bold text-accent focus:outline-none focus:border-accent min-h-[48px]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs uppercase tracking-wider text-muted font-semibold mb-1">
                    Мин. повторений
                  </label>
                  <input
                    type="number"
                    value={minReps}
                    onChange={e => setMinReps(parseInt(e.target.value, 10) || 1)}
                    className="w-full bg-[var(--bg-surface-inset)] border border-[var(--border-strong)] rounded px-3 py-2 font-mono tabular-nums text-base text-forge-text min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-xs uppercase tracking-wider text-muted font-semibold mb-1">
                    Макс. повторений
                  </label>
                  <input
                    type="number"
                    value={maxReps}
                    onChange={e => setMaxReps(parseInt(e.target.value, 10) || 1)}
                    className="w-full bg-[var(--bg-surface-inset)] border border-[var(--border-strong)] rounded px-3 py-2 font-mono tabular-nums text-base text-forge-text min-h-[44px]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs uppercase tracking-wider text-muted font-semibold mb-1">
                    Кол-во подходов
                  </label>
                  <input
                    type="number"
                    value={targetSets}
                    onChange={e => setTargetSets(parseInt(e.target.value, 10) || 1)}
                    className="w-full bg-[var(--bg-surface-inset)] border border-[var(--border-strong)] rounded px-3 py-2 font-mono tabular-nums text-base text-forge-text min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-xs uppercase tracking-wider text-muted font-semibold mb-1">
                    Шаг веса (+кг)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    value={weightStep}
                    onChange={e => setWeightStep(parseFloat(e.target.value) || 0.5)}
                    className="w-full bg-[var(--bg-surface-inset)] border border-[var(--border-strong)] rounded px-3 py-2 font-mono tabular-nums text-base text-forge-text min-h-[44px]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs uppercase tracking-wider text-muted font-semibold mb-1">
                  Отдых между подходами (сек.)
                </label>
                <div className="flex gap-2">
                  {[60, 90, 120, 180].map(sec => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => setRestSeconds(sec)}
                      className={cn(
                        'flex-1 py-2.5 rounded text-xs font-semibold font-mono tabular-nums border min-h-[44px]',
                        restSeconds === sec
                          ? 'btn-accent'
                          : 'bg-[var(--bg-surface)] text-muted border-[var(--border-subtle)]'
                      )}
                    >
                      {sec}с
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={handleSaveSettings}
                className="w-full mt-4 py-3.5 btn-accent font-bold min-h-[52px]"
              >
                Сохранить настройки упражнения
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
