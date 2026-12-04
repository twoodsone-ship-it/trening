import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Check, Clock, Minus, Pause, Plus, Play, RotateCcw, X } from 'lucide-react';
import { EXERCISE_GIF_MAP } from '../data/exerciseCatalog';
import { soundService } from '../services/audioService';
import type { ActiveExerciseSession, DayType, WorkoutSet } from '../types';
import { muscleCategoryLabel } from '../utils/uiLabels';
import { isWarmupSet, previousSetFor } from '../utils/workoutHelpers';
import { cn } from '../utils/cn';
import { calculatePlates } from '../utils/workoutMath';
import { DayTypeBadge } from './DayTypeBadge';
import { useDialogA11y } from '../hooks/useDialogA11y';

interface FocusSetOverlayProps {
  exercise: ActiveExerciseSession;
  set: WorkoutSet;
  setIndex: number;
  exerciseNumber: number;
  exerciseCount: number;
  dayType?: DayType;
  showIntroduction: boolean;
  barbellWeight: number;
  onConfirmIntroduction: () => void;
  onClose: () => void;
  onWeightDelta: (delta: number) => void;
  onRepsDelta: (delta: number) => void;
  onDurationDelta: (deltaSeconds: number) => void;
  onReportDiscomfort?: (area?: string) => void;
  onComplete: () => void;
}

function formatMmSs(total: number): string {
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

export function shouldShowPlateGuide(equipment: string | undefined, isTrial: boolean, weight: number, barbellWeight: number): boolean {
  return equipment === 'barbell' && !(isTrial && weight < barbellWeight);
}

function tipForExercise(exercise: ActiveExerciseSession): string {
  if (exercise.technique?.setup) return exercise.technique.setup;
  if (exercise.technique?.execution) return exercise.technique.execution;
  if (exercise.category === 'Cardio') return 'Начни спокойно, держи ровное дыхание и темп, который можешь контролировать.';
  return 'Двигайся плавно, сохраняй устойчивое положение и прекращай подход при боли.';
}

function shortCue(text: string): string {
  const firstSentence = text.split(/(?<=[.!?])\s/)[0];
  return firstSentence.length > 105 ? `${firstSentence.slice(0, 102).trimEnd()}…` : firstSentence;
}

export function getFocusSetPhaseLabel(options: {
  isWarmup: boolean;
  warmupCount: number;
  setIndex: number;
  category: ActiveExerciseSession['category'];
  setNumber: number;
}): { headerLabel: string; hintText: string | null } {
  const { isWarmup, warmupCount, setIndex, category, setNumber } = options;
  if (isWarmup && warmupCount > 1) {
    return {
      headerLabel: `Разминка · шаг ${setIndex + 1} из ${warmupCount}`,
      hintText: 'Плавный разогрев перед тяжёлым рабочим весом.'
    };
  }
  if (isWarmup) {
    return {
      headerLabel: 'Пробный подход',
      hintText: 'Лёгкий вес для знакомства с движением.'
    };
  }
  return {
    headerLabel: `${muscleCategoryLabel(category)} · подход ${setNumber || setIndex + 1}`,
    hintText: null
  };
}

export const FocusSetOverlay: React.FC<FocusSetOverlayProps> = ({
  exercise,
  set,
  setIndex,
  exerciseNumber,
  exerciseCount,
  dayType,
  showIntroduction,
  barbellWeight,
  onConfirmIntroduction,
  onClose,
  onWeightDelta,
  onRepsDelta,
  onDurationDelta,
  onReportDiscomfort,
  onComplete
}) => {
  const prev = previousSetFor(set, exercise.previousPerformance?.sets);
  const isTrial = isWarmupSet(set);
  const warmupCount = exercise.sets.filter(isWarmupSet).length;
  const phaseLabel = getFocusSetPhaseLabel({
    isWarmup: isTrial,
    warmupCount,
    setIndex,
    category: exercise.category,
    setNumber: set.setNumber
  });
  const [elapsed, setElapsed] = useState(0);
  const [animationOpen, setAnimationOpen] = useState(false);
  const [animationFailed, setAnimationFailed] = useState(false);
  const [animationLoaded, setAnimationLoaded] = useState(false);
  const animationUrl = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? undefined : exercise.gifUrl || EXERCISE_GIF_MAP[exercise.exerciseId];
  const setupTip = exercise.technique?.setup || tipForExercise(exercise);
  const executionTip = exercise.technique?.execution || (exercise.category === 'Cardio'
    ? 'Держи ровный темп и дыхание. При необходимости снизь скорость.'
    : 'Контролируй движение в обе стороны. Не используй рывок и не продолжай через боль.');
  const restHint = isTrial ? 30 : exercise.restSeconds || 90;
  const isBodyweight = exercise.weightStep === 0 || (exercise.targetWeight === 0 && exercise.category === 'Cardio');
  const isTimed = exercise.trackingMode === 'duration';
  const targetDuration = Math.max(5, set.durationSeconds ?? exercise.defaultDurationSeconds ?? 60);
  const [timedPhase, setTimedPhase] = useState<'idle' | 'prep' | 'work' | 'done'>('idle');
  const [prepLeft, setPrepLeft] = useState(5);
  const [workLeft, setWorkLeft] = useState(targetDuration);
  const [discomfortOpen, setDiscomfortOpen] = useState(false);

  useEffect(() => {
    if (timedPhase === 'idle') {
      setWorkLeft(targetDuration);
    }
  }, [targetDuration, timedPhase]);

  useEffect(() => {
    if (timedPhase !== 'prep' && timedPhase !== 'work') return;
    const id = window.setInterval(() => {
      if (timedPhase === 'prep') {
        setPrepLeft(prev => {
          if (prev <= 1) {
            soundService.playCountdownBeep();
            setTimedPhase('work');
            return 0;
          }
          if (prev - 1 <= 3) soundService.playCountdownBeep();
          return prev - 1;
        });
      } else {
        setWorkLeft(prev => {
          if (prev <= 1) {
            soundService.playRestFinishedChime();
            soundService.haptic('timerDone');
            setTimedPhase('done');
            return 0;
          }
          if (prev - 1 <= 3) soundService.playCountdownBeep();
          return prev - 1;
        });
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [timedPhase]);
  const plateResult = useMemo(
    () => shouldShowPlateGuide(exercise.equipment, isTrial, set.weight, barbellWeight) ? calculatePlates(set.weight, barbellWeight) : null,
    [exercise.equipment, isTrial, set.weight, barbellWeight]
  );
  const durationStep = (exercise.defaultDurationSeconds || 60) < 90 ? 15 : 60;
  const formatDuration = (value: number) => {
    const safe = Math.max(0, value);
    return `${Math.floor(safe / 60).toString().padStart(2, '0')}:${(safe % 60).toString().padStart(2, '0')}`;
  };

  const { containerRef, dialogProps } = useDialogA11y({
    isOpen: typeof document !== 'undefined',
    onClose,
    titleId: 'focus-set-title'
  });

  const { containerRef: animContainerRef, dialogProps: animDialogProps } = useDialogA11y({
    isOpen: typeof document !== 'undefined' && animationOpen,
    onClose: () => setAnimationOpen(false),
    titleId: 'focus-animation-title'
  });

  useEffect(() => {
    if (showIntroduction || animationOpen) return;
    const id = setInterval(() => setElapsed(e => e + 1), 1000);
    return () => clearInterval(id);
  }, [showIntroduction, animationOpen]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div ref={containerRef} {...dialogProps} className="fixed inset-0 z-[220] h-[100dvh] bg-forge-base flex flex-col text-forge-text animate-fade-in">
      <div className="flex items-center justify-between px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-2">
        <button
          type="button"
          onClick={onClose}
          className="p-2.5 rounded surface-panel min-h-[44px] min-w-[44px] flex items-center justify-center"
          aria-label="Закрыть"
        >
          <X className="w-5 h-5" strokeWidth={1.75} />
        </button>
        <div className="flex items-center gap-2 font-mono text-2xl text-accent tabular-nums">
          <Clock className="w-5 h-5" strokeWidth={1.75} />
          <span className="font-bold tabular-nums">{formatMmSs(elapsed)}</span>
        </div>
        <div className="text-xs font-bold uppercase tracking-wider text-muted text-right leading-tight">
          отдых
          <br />
          <span className="text-forge-text font-mono tabular-nums">{restHint}с</span>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="max-w-md mx-auto flex flex-col gap-4 min-h-full justify-center py-2">
          <div className="flex items-center justify-between gap-2 text-xs text-muted border-b border-[var(--border-subtle)] pb-3 tabular-nums">
            <span>Упражнение <strong className="text-forge-text">{exerciseNumber} из {exerciseCount}</strong></span>
            <div className="flex items-center gap-2">
              {dayType && <DayTypeBadge dayType={dayType} />}
              <span>{muscleCategoryLabel(exercise.category)}</span>
            </div>
          </div>
          {showIntroduction && <p role="status" className="text-accent font-bold text-center text-lg uppercase font-display">Следующее упражнение</p>}
          <div className="text-center space-y-1">
            <p className="text-xs font-bold uppercase tracking-wider text-accent">
              {phaseLabel.headerLabel}
            </p>
            <h2 id="focus-set-title" className="font-display text-3xl sm:text-4xl font-bold text-forge-text uppercase leading-[0.98]">
              {exercise.name}
            </h2>
            {showIntroduction && <p className="text-sm text-muted pt-2">Подготовь оборудование и посмотри технику перед стартом.</p>}
            {phaseLabel.hintText && (
              <p className="text-sm text-muted">{phaseLabel.hintText}</p>
            )}
            {!isTrial && prev && (
              <p className="text-sm text-muted font-mono tabular-nums">Прошлый: {isTimed ? formatDuration(prev.durationSeconds || 0) : `${prev.weight} кг × ${prev.reps}`}</p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => setAnimationOpen(true)} className="flex-1 min-h-[48px] px-3 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] flex items-center justify-center gap-2 text-sm font-semibold"><Play className="w-4 h-4 text-accent" strokeWidth={1.75} /> Посмотреть анимацию</button>
            {onReportDiscomfort && (
              <button
                type="button"
                onClick={() => setDiscomfortOpen(v => !v)}
                className={cn(
                  'min-h-[48px] px-3 rounded border flex items-center justify-center gap-1.5 text-xs font-bold',
                  exercise.discomfort
                    ? 'bg-[var(--danger-bg)] text-[var(--danger-text)] border-[var(--danger-border)]'
                    : 'bg-[var(--bg-surface)] text-muted hover:text-[var(--warning-text)] border-[var(--border-strong)]'
                )}
              >
                <AlertTriangle className="w-4 h-4" strokeWidth={1.75} /> Дискомфорт
              </button>
            )}
          </div>

          {discomfortOpen && onReportDiscomfort && (
            <div className="p-3 rounded border border-[var(--warning-border)] bg-[var(--warning-bg)] space-y-2">
              <p className="text-xs font-bold text-[var(--warning-text)]">Выберите зону — подберём безопасную замену и запишем в отчёт:</p>
              <div className="flex flex-wrap gap-1.5">
                {['Плечо', 'Поясница', 'Колено', 'Локоть', 'Кисть'].map(area => (
                  <button
                    key={area}
                    type="button"
                    onClick={() => {
                      setDiscomfortOpen(false);
                      onReportDiscomfort(area);
                    }}
                    className="min-h-[44px] px-3 rounded border border-[var(--warning-border)] bg-[var(--bg-surface)] text-xs font-bold text-forge-text hover:border-accent"
                  >
                    {area}
                  </button>
                ))}
              </div>
            </div>
          )}

          {exercise.coachNote && (
            <div className="p-2.5 rounded border border-accent bg-[var(--accent-surface)] text-xs text-forge-text leading-snug">
              <span className="font-bold text-accent uppercase tracking-wider mr-1.5">Тренер:</span>
              <span>{exercise.coachNote}</span>
            </div>
          )}

          {(exercise.unilateral || exercise.isCounterweight || (exercise.equipment === 'bodyweight' && exercise.weightStep > 0)) && (
            <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold text-muted">
              {exercise.unilateral && (
                <span className="px-2 py-0.5 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                  {exercise.equipment === 'dumbbell' ? 'Укажите вес 1 гантели' : 'На 1 сторону'}
                </span>
              )}
              {exercise.isCounterweight && (
                <span className="px-2 py-0.5 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                  Противовес (меньше = тяжелее)
                </span>
              )}
              {exercise.equipment === 'bodyweight' && exercise.weightStep > 0 && (
                <span className="px-2 py-0.5 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                  0 = свой вес · &gt;0 = доп. вес на поясе
                </span>
              )}
            </div>
          )}

          <div className="border-l-2 border-accent pl-3 text-sm leading-snug text-forge-text">
            <p><span className="text-accent font-semibold">Старт:</span> {shortCue(setupTip)}</p>
            <p className="mt-1"><span className="text-accent font-semibold">Движение:</span> {shortCue(executionTip)}</p>
            <details className="mt-2 text-xs text-muted">
              <summary className="cursor-pointer min-h-[44px] flex items-center">Подробная техника</summary>
              <p className="mt-1">{setupTip}</p>
              <p className="mt-2">{executionTip}</p>
              {exercise.technique?.breathing && <p className="mt-2">Дыхание: {exercise.technique.breathing}</p>}
            </details>
          </div>

          {!showIntroduction && <div className="space-y-3">
            {!isBodyweight && (
              <FocusStepper
                label={
                  exercise.isCounterweight
                    ? 'Противовес · кг'
                    : exercise.equipment === 'bodyweight'
                      ? 'Доп. вес · кг'
                      : exercise.unilateral
                        ? 'Вес 1 стороны · кг'
                        : 'Вес · кг'
                }
                value={set.weight}
                onMinus={() => onWeightDelta(-exercise.weightStep || -2.5)}
                onPlus={() => onWeightDelta(+(exercise.weightStep || 2.5))}
              />
            )}
            {plateResult && <PlateLoadingGuide result={plateResult} targetWeight={set.weight} barbellWeight={barbellWeight} />}
            {exercise.cardioIntensity && (
              <p className="text-xs text-accent font-semibold uppercase tracking-wider">
                {exercise.cardioIntensity === 'intervals' ? 'Интервалы' : exercise.cardioIntensity === 'easy' ? 'Лёгкий темп' : 'Умеренный темп'}
              </p>
            )}
            {isTimed ? (
              <>
                <div className="surface-panel p-3 space-y-2.5 border border-[var(--border-strong)]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-muted">
                      {timedPhase === 'prep'
                        ? 'Приготовься'
                        : timedPhase === 'work'
                          ? 'Держи интервал'
                          : timedPhase === 'done'
                            ? 'Интервал завершён'
                            : 'Обратный отсчёт (5с старт)'}
                    </span>
                    <span className={cn('font-mono text-2xl font-black tabular-nums', timedPhase === 'prep' ? 'text-[var(--warning-text)]' : timedPhase === 'done' ? 'text-accent' : 'text-forge-text')}>
                      {timedPhase === 'prep' ? `00:0${prepLeft}` : formatDuration(workLeft)}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    {timedPhase === 'idle' || timedPhase === 'done' ? (
                      <button
                        type="button"
                        onClick={() => {
                          setPrepLeft(5);
                          setWorkLeft(targetDuration);
                          setTimedPhase('prep');
                        }}
                        className="flex-1 min-h-[44px] btn-accent text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5"
                      >
                        <Play className="w-4 h-4" strokeWidth={1.75} /> Старт (5с подготовка)
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setTimedPhase('idle')}
                        className="flex-1 min-h-[44px] rounded border border-[var(--warning-border)] bg-[var(--warning-bg)] text-[var(--warning-text)] text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5"
                      >
                        <Pause className="w-4 h-4" strokeWidth={1.75} /> Сброс / пауза
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setTimedPhase('idle');
                        setPrepLeft(5);
                        setWorkLeft(targetDuration);
                      }}
                      aria-label="Сбросить таймер интервала"
                      className="min-w-[44px] min-h-[44px] rounded border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] flex items-center justify-center text-muted"
                    >
                      <RotateCcw className="w-4 h-4" strokeWidth={1.75} />
                    </button>
                  </div>
                </div>
                <FocusStepper
                  label="Длительность"
                  displayValue={formatDuration(set.durationSeconds ?? exercise.defaultDurationSeconds ?? 60)}
                  onMinus={() => onDurationDelta(-durationStep)}
                  onPlus={() => onDurationDelta(durationStep)}
                />
              </>
            ) : (
              <FocusStepper
                label="Повторения"
                value={set.reps}
                onMinus={() => onRepsDelta(-1)}
                onPlus={() => onRepsDelta(+1)}
              />
            )}
          </div>}

          <button
            type="button"
            onClick={showIntroduction ? onConfirmIntroduction : onComplete}
            className={cn(
              'sticky bottom-0 z-10 w-full py-5 font-black text-lg uppercase tracking-wide flex items-center justify-center gap-2 min-h-[64px]',
              set.completed ? 'bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] rounded text-muted' : 'btn-accent'
            )}
          >
            <Check className="w-6 h-6" strokeWidth={2} />
            {showIntroduction ? 'Готов, начать упражнение' : set.completed ? 'Подход отмечен' : isTrial ? 'Пробный подход выполнен' : isTimed ? 'Интервал выполнен' : 'Подход выполнен'}
          </button>
        </div>
      </div>
      {animationOpen && <div ref={animContainerRef} {...animDialogProps} className="fixed inset-0 z-[230] bg-forge-base p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] flex flex-col gap-4">
        <header className="flex items-center justify-between gap-3"><h3 id="focus-animation-title" className="font-bold text-base">{exercise.name}</h3><button autoFocus type="button" onClick={() => setAnimationOpen(false)} aria-label="Закрыть анимацию" className="w-12 h-12 shrink-0 rounded border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] flex items-center justify-center"><X strokeWidth={1.75} /></button></header>
        <div className="flex-1 min-h-0 flex items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden relative">
          {animationUrl && !animationFailed ? <><img src={animationUrl} alt={`Техника выполнения: ${exercise.name}`} onLoad={() => setAnimationLoaded(true)} onError={() => setAnimationFailed(true)} className="w-full h-full object-contain" />{!animationLoaded && <p className="absolute text-sm text-muted">Загрузка анимации…</p>}</> : <div className="p-5 text-sm text-muted"><p className="font-semibold text-forge-text mb-3">{animationUrl ? 'Анимация не загрузилась. Проверь подключение к интернету.' : 'Для этого упражнения анимации пока нет.'}</p><p>{setupTip}</p><p className="mt-3">{executionTip}</p></div>}
        </div>
        <button type="button" onClick={() => setAnimationOpen(false)} className="btn-accent min-h-[52px] font-bold">Вернуться к упражнению</button>
      </div>}
    </div>,
    document.body
  );
};

function PlateLoadingGuide({
  result,
  targetWeight,
  barbellWeight
}: {
  result: ReturnType<typeof calculatePlates>;
  targetWeight: number;
  barbellWeight: number;
}) {
  const breakdown = result.platesPerSide.reduce<{ weight: number; count: number }[]>((items, weight) => {
    const last = items[items.length - 1];
    if (last?.weight === weight) last.count += 1;
    else items.push({ weight, count: 1 });
    return items;
  }, []);

  return (
    <div className="rounded border border-accent bg-[var(--accent-surface)] p-3" aria-label="Раскладка блинов на штанге">
      <div className="flex items-center justify-between gap-2 mb-2">
        <p className="text-xs font-bold text-accent uppercase tracking-wider">Блины на штангу</p>
        <p className="text-xs text-muted font-mono tabular-nums">гриф {barbellWeight} кг</p>
      </div>
      <p className="text-xs text-muted mb-2 tabular-nums">На каждую сторону: {result.platesPerSide.length} шт. · {((result.achievableWeight - barbellWeight) / 2).toLocaleString('ru-RU')} кг</p>
      {(['Левая', 'Правая'] as const).map(side => (
        <div key={side} className="flex items-start gap-2 py-1.5 border-t border-[var(--border-subtle)]">
          <span className="w-14 shrink-0 text-xs font-semibold text-forge-text">{side}</span>
          <span className="text-xs text-forge-text font-mono tabular-nums">
            {breakdown.length ? breakdown.map(({ weight, count }) => `${weight.toLocaleString('ru-RU')} кг × ${count}`).join(' → ') : 'без блинов'}
          </span>
        </div>
      ))}
      {breakdown.length > 0 && <p className="text-xs text-muted mt-1">Порядок: от грифа к краю</p>}
      {!result.exact && (
        <p role="status" className="text-xs text-[var(--warning-text)] mt-2">
          {targetWeight < barbellWeight
            ? `Вес ${targetWeight} кг меньше веса грифа.`
            : `Точно ${targetWeight} кг не собрать. Показана раскладка на ${result.achievableWeight} кг.`}
        </p>
      )}
    </div>
  );
}

function FocusStepper({
  label,
  value,
  displayValue,
  onMinus,
  onPlus
}: {
  label: string;
  value?: number;
  displayValue?: string;
  onMinus: () => void;
  onPlus: () => void;
}) {
  return (
    <div className="surface-panel p-3 flex items-center justify-between gap-3">
      <button
        type="button"
        onClick={onMinus}
        className="w-14 h-14 rounded border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] flex items-center justify-center"
        aria-label={`Уменьшить ${label}`}
      >
        <Minus className="w-6 h-6" strokeWidth={1.75} />
      </button>
      <div className="text-center">
        <p className="text-xs font-bold uppercase tracking-wider text-muted">{label}</p>
        <p className="font-mono text-4xl font-black text-forge-text tabular-nums">{displayValue ?? value}</p>
      </div>
      <button
        type="button"
        onClick={onPlus}
        className="w-14 h-14 rounded border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] flex items-center justify-center"
        aria-label={`Увеличить ${label}`}
      >
        <Plus className="w-6 h-6" strokeWidth={1.75} />
      </button>
    </div>
  );
}
