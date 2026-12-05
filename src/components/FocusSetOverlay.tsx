import React, { useEffect, useMemo, useState } from 'react';
import { getFocusIntervalProgress, startFocusInterval, toggleFocusIntervalPause, type FocusInterval } from '../utils/focusInterval';
import { DISCOMFORT_AREAS } from '../utils/workoutAnalytics';
import { parseFocusSetInput, type FocusSetEdits } from '../utils/focusSetInput';
import { createPortal } from 'react-dom';
import { AlertTriangle, Check, ChevronDown, Clock, Minus, Minimize2, Pause, Plus, Play, RotateCcw, X } from 'lucide-react';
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
  isVisible?: boolean;
  barbellWeight: number;
  onConfirmIntroduction: () => void;
  onClose: () => void;
  onMinimize?: () => void;
  onCopyPrevious?: () => void;
  skipRpePrompt?: boolean;
  onWeightDelta: (delta: number) => void;
  onRepsDelta: (delta: number) => void;
  onDurationDelta: (deltaSeconds: number) => void;
  onReportDiscomfort?: (area?: string) => void;
  onComplete: (rpe?: number, edits?: FocusSetEdits) => void;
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
  isVisible = true,
  barbellWeight,
  onConfirmIntroduction,
  onClose,
  onMinimize,
  onCopyPrevious,
  skipRpePrompt,
  onWeightDelta,
  onRepsDelta,
  onDurationDelta,
  onReportDiscomfort,
  onComplete
}) => {
  const prev = previousSetFor(set, exercise.previousPerformance?.sets);
  const [quickRpe, setQuickRpe] = useState<number>();
  const edits = React.useRef<FocusSetEdits>({});
  const directEdit = (field: keyof FocusSetEdits, value: number, current: number, update: (delta: number) => void) => {
    edits.current[field] = value;
    update(value - current);
  };
  const step = (field: keyof FocusSetEdits, delta: number, update: (delta: number) => void) => {
    delete edits.current[field];
    update(delta);
  };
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
  const [timer, setTimer] = useState<FocusInterval | null>(null);
  const [timerNow, setTimerNow] = useState(Date.now);
  const { phase: timedPhase, remaining } = getFocusIntervalProgress(timer, targetDuration, timerNow);
  const paused = timer?.pausedAt !== undefined;
  const running = Boolean(timer) && !paused && timedPhase !== 'done';
  const lastPhase = React.useRef(timedPhase);
  const [discomfortOpen, setDiscomfortOpen] = useState(false);

  useEffect(() => {
    if (!running) return;
    const tick = () => setTimerNow(Date.now());
    const id = window.setInterval(tick, 200);
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('pageshow', tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('pageshow', tick);
    };
  }, [running]);

  useEffect(() => {
    const previous = lastPhase.current;
    lastPhase.current = timedPhase;
    if (paused) return;
    if (timedPhase === 'done' && previous !== 'done') {
      soundService.playRestFinishedChime();
      soundService.haptic('timerDone');
    } else if ((timedPhase === 'work' && previous === 'prep') ||
      ((timedPhase === 'prep' || timedPhase === 'work') && remaining <= 3)) {
      soundService.playCountdownBeep();
    }
  }, [timedPhase, remaining, paused]);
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
    isOpen: isVisible && typeof document !== 'undefined',
    onClose,
    titleId: 'focus-set-title'
  });

  const { containerRef: animContainerRef, dialogProps: animDialogProps } = useDialogA11y({
    isOpen: isVisible && typeof document !== 'undefined' && animationOpen,
    onClose: () => setAnimationOpen(false),
    titleId: 'focus-animation-title'
  });

  useEffect(() => {
    if (showIntroduction || animationOpen) return;
    const id = setInterval(() => setElapsed(e => e + 1), 1000);
    return () => clearInterval(id);
  }, [showIntroduction, animationOpen]);

  if (!isVisible || typeof document === 'undefined') return null;

  return createPortal(
    <div ref={containerRef} {...dialogProps} className="focus-workout fixed inset-0 z-[220] h-[100dvh] bg-forge-base flex flex-col text-forge-text animate-fade-in">
      <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 pt-[max(0.85rem,env(safe-area-inset-top))] pb-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            className="btn-secondary min-h-[44px] min-w-[44px] flex items-center justify-center"
            aria-label="Закрыть"
          >
            <X className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />
          </button>
          <div className="surface-inset px-3 py-1.5 flex items-center gap-2 font-mono text-2xl text-accent tabular-nums">
            <Clock className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden="true" />
            <span className="font-black tabular-nums leading-none">{formatMmSs(elapsed)}</span>
          </div>
          <div className="surface-inset px-2.5 py-1.5 text-right leading-tight">
            <span className="block text-[10px] font-mono uppercase tracking-wider text-muted">отдых</span>
            <span className="text-xs text-forge-text font-mono font-bold tabular-nums">{restHint}с</span>
          </div>
          {onMinimize && <button type="button" aria-label="Свернуть тренировку" onClick={onMinimize}
            className="btn-secondary min-h-[44px] min-w-[44px] flex items-center justify-center">
            <Minimize2 className="h-5 w-5" aria-hidden="true" />
          </button>}
        </div>
        <div
          className="flex items-center gap-1"
          role="img"
          aria-label={`Подход ${setIndex + 1} из ${exercise.sets.length}`}
        >
          {exercise.sets.map((s, idx) => (
            <span
              key={s.id}
              className={cn(
                'h-1.5 flex-1 rounded-[1px]',
                s.completed
                  ? 'bg-[var(--success-border)]'
                  : idx === setIndex
                    ? 'bg-accent'
                    : 'bg-[var(--border-subtle)]'
              )}
            />
          ))}
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-4 pb-4">
        <div className="max-w-md mx-auto py-2.5">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 text-xs text-muted border-b border-[var(--border-subtle)] pb-2.5 tabular-nums">
              <span>Упражнение <strong className="text-forge-text font-mono">{exerciseNumber}/{exerciseCount}</strong></span>
              <div className="flex items-center gap-2">
                {dayType && <DayTypeBadge dayType={dayType} />}
                <span>{muscleCategoryLabel(exercise.category)}</span>
              </div>
            </div>
            {showIntroduction && <p role="status" className="text-accent font-bold text-center text-lg uppercase font-display">Следующее упражнение</p>}
            <div className="text-center space-y-1">
              <p className="text-sm font-semibold text-accent">
                {phaseLabel.headerLabel}
              </p>
              <h2 id="focus-set-title" className="text-3xl sm:text-4xl font-bold text-forge-text leading-tight">
                {exercise.name}
              </h2>
              {showIntroduction && <p className="text-sm text-forge-secondary pt-1">Подготовь оборудование и посмотри технику перед стартом.</p>}
              {phaseLabel.hintText && (
                <p className="text-xs text-muted">{phaseLabel.hintText}</p>
              )}
              {!isTrial && prev && (
                <p className="text-xs text-muted font-mono tabular-nums">Прошлый: {isTimed ? formatDuration(prev.durationSeconds || 0) : `${prev.weight} кг × ${prev.reps}`}</p>
              )}
            </div>

            {!showIntroduction && (
              <div className="space-y-2.5">
                <p className="text-xs text-forge-secondary">Нажми на число, чтобы ввести значение вручную.</p>
                {prev && onCopyPrevious && <button type="button" onClick={() => {
                  edits.current = {};
                  onCopyPrevious();
                }} className="min-h-[48px] w-full px-3 btn-secondary text-xs font-semibold">
                  Как прошлый подход
                </button>}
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
                    onCommitDirect={value => directEdit('weight', value, set.weight, onWeightDelta)}
                    onMinus={() => step('weight', -exercise.weightStep || -2.5, onWeightDelta)}
                    onPlus={() => step('weight', exercise.weightStep || 2.5, onWeightDelta)}
                  />
                )}
                {exercise.cardioIntensity && (
                  <p className="text-xs text-accent font-semibold">
                    {exercise.cardioIntensity === 'intervals' ? 'Интервалы' : exercise.cardioIntensity === 'easy' ? 'Лёгкий темп' : 'Умеренный темп'}
                  </p>
                )}
                {isTimed ? (
                  <>
                    <div className="surface-card p-3 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span role="status" aria-live="polite" className="forge-section-label">
                          {paused ? 'На паузе' : timedPhase === 'prep'
                            ? 'Приготовься'
                            : timedPhase === 'work'
                              ? 'Держи интервал'
                              : timedPhase === 'done'
                                ? 'Интервал завершён'
                                : 'Обратный отсчёт (5с старт)'}
                        </span>
                        <span className={cn('font-mono text-2xl font-black tabular-nums', timedPhase === 'prep' ? 'text-[var(--warning-text)]' : timedPhase === 'done' ? 'text-accent' : 'text-forge-text')}>
                          {formatDuration(remaining)}
                        </span>
                      </div>
                      <div className="flex gap-2">
                        {timedPhase === 'idle' || timedPhase === 'done' ? (
                          <button
                            type="button"
                            onClick={() => {
                              const now = Date.now();
                              setTimerNow(now);
                              setTimer(startFocusInterval(targetDuration, now));
                            }}
                            className="flex-1 min-h-[44px] btn-accent text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5"
                          >
                            <Play className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" /> Старт (5с подготовка)
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              const now = Date.now();
                              setTimerNow(now);
                              setTimer(current => current && toggleFocusIntervalPause(current, now));
                            }}
                            className="flex-1 min-h-[44px] rounded border border-[var(--warning-border)] bg-[var(--warning-bg)] text-[var(--warning-text)] text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5"
                          >
                            {paused ? <Play className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" /> : <Pause className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />}
                            {paused ? 'Продолжить' : 'Пауза'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setTimer(null)}
                          aria-label="Сбросить таймер интервала"
                          className="min-w-[44px] min-h-[44px] btn-secondary flex items-center justify-center text-muted"
                        >
                          <RotateCcw className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                    <FocusStepper
                      label="Длительность"
                      value={set.durationSeconds ?? exercise.defaultDurationSeconds ?? 60}
                      displayValue={formatDuration(set.durationSeconds ?? exercise.defaultDurationSeconds ?? 60)}
                      integerOnly
                      onCommitDirect={value => directEdit('durationSeconds', value, set.durationSeconds ?? exercise.defaultDurationSeconds ?? 60, onDurationDelta)}
                      onMinus={() => step('durationSeconds', -durationStep, onDurationDelta)}
                      onPlus={() => step('durationSeconds', durationStep, onDurationDelta)}
                    />
                  </>
                ) : (
                  <FocusStepper
                    label="Повторения"
                    value={set.reps}
                    integerOnly
                    onCommitDirect={value => directEdit('reps', value, set.reps, onRepsDelta)}
                    onMinus={() => step('reps', -1, onRepsDelta)}
                    onPlus={() => step('reps', 1, onRepsDelta)}
                  />
                )}
              </div>
            )}

            <details open={showIntroduction} className="exercise-tools surface-panel px-3">
              <summary><ChevronDown className="w-4 h-4" aria-hidden="true" /> Техника и оборудование</summary>
              <div className="space-y-2 pb-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={() => setAnimationOpen(true)} className="flex-1 min-h-[44px] px-3 btn-secondary flex items-center justify-center gap-2 text-xs">
                    <Play className="w-4 h-4 text-accent" strokeWidth={1.75} aria-hidden="true" /> Анимация
                  </button>
                  {onReportDiscomfort && (
                    <button
                      type="button"
                      onClick={() => setDiscomfortOpen(v => !v)}
                      aria-expanded={discomfortOpen}
                      className={cn(
                        'min-h-[44px] px-3 rounded border flex items-center justify-center gap-1.5 text-xs font-bold',
                        exercise.discomfort
                          ? 'bg-[var(--danger-bg)] text-[var(--danger-text)] border-[var(--danger-border)]'
                          : 'btn-secondary text-forge-secondary hover:text-[var(--warning-text)]'
                      )}
                    >
                      <AlertTriangle className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" /> Дискомфорт
                    </button>
                  )}
                </div>

                {discomfortOpen && onReportDiscomfort && (
                  <div className="p-3 rounded border border-[var(--warning-border)] rail-warning bg-[var(--warning-bg)] space-y-2">
                    <p className="text-xs font-bold text-[var(--warning-text)]">Выберите зону — подберём безопасную замену и запишем в отчёт:</p>
                    <div className="flex flex-wrap gap-1.5">
                      {DISCOMFORT_AREAS.map(area => (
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
                  <div className="p-2.5 surface-inset rail-accent text-xs text-forge-text leading-snug">
                    <span className="font-mono font-bold text-accent uppercase tracking-wider mr-1.5">Тренер:</span>
                    <span>{exercise.coachNote}</span>
                  </div>
                )}

                {(exercise.unilateral || exercise.isCounterweight || (exercise.equipment === 'bodyweight' && exercise.weightStep > 0)) && (
                  <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold text-forge-secondary">
                    {exercise.unilateral && (
                      <span className="px-2 py-0.5 surface-inset">
                        {exercise.equipment === 'dumbbell' ? 'Укажите вес 1 гантели' : 'На 1 сторону'}
                      </span>
                    )}
                    {exercise.isCounterweight && (
                      <span className="px-2 py-0.5 surface-inset">
                        Противовес (меньше = тяжелее)
                      </span>
                    )}
                    {exercise.equipment === 'bodyweight' && exercise.weightStep > 0 && (
                      <span className="px-2 py-0.5 surface-inset">
                        0 = свой вес · &gt;0 = доп. вес на поясе
                      </span>
                    )}
                  </div>
                )}

                <details open={showIntroduction} className="surface-inset rail-accent px-3 py-1 text-xs leading-snug text-forge-text group">
                  <summary className="cursor-pointer min-h-[44px] flex items-center justify-between list-none font-bold">
                    <span>Техника: {shortCue(setupTip)}</span>
                    <span className="font-mono text-accent uppercase ml-2 shrink-0 group-open:hidden">Открыть</span>
                    <span className="font-mono text-muted uppercase ml-2 shrink-0 hidden group-open:inline">Свернуть</span>
                  </summary>
                  <div className="pb-2.5 pt-1 space-y-1.5 border-t border-[var(--border-subtle)] text-forge-secondary">
                    <p><span className="text-accent font-semibold">Старт:</span> {setupTip}</p>
                    <p><span className="text-accent font-semibold">Движение:</span> {executionTip}</p>
                    {exercise.technique?.breathing && <p><span className="text-accent font-semibold">Дыхание:</span> {exercise.technique.breathing}</p>}
                  </div>
                </details>
                {plateResult && <PlateLoadingGuide result={plateResult} targetWeight={set.weight} barbellWeight={barbellWeight} />}
              </div>
            </details>
          </div>
        </div>
      </div>
      <footer className="focus-workout-footer">
        <div className="max-w-md mx-auto space-y-2">
          {!showIntroduction && !isTrial && !skipRpePrompt && (
            <div className="surface-inset p-2" role="group" aria-label="Быстрый выбор RPE">
              <p className="px-1 text-xs text-forge-secondary">RPE</p>
              <div className="mt-1 grid grid-cols-5 gap-1">
                {[6, 7, 8, 9, 10].map(rpe => (
                  <button type="button" key={rpe} aria-label={`RPE ${rpe}`} aria-pressed={quickRpe === rpe}
                    className={cn('min-h-[48px] min-w-[48px] text-sm font-bold', quickRpe === rpe ? 'btn-accent' : 'btn-secondary')}
                    onClick={() => setQuickRpe(value => value === rpe ? undefined : rpe)}>{rpe}</button>
                ))}
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={() => showIntroduction ? onConfirmIntroduction() : onComplete(quickRpe, edits.current)}
            className={cn(
              'w-full px-3 py-2 font-bold text-base sm:text-lg flex items-center justify-center gap-2 min-h-[54px]',
              set.completed ? 'btn-secondary text-muted' : 'btn-accent'
            )}
          >
            <Check className="w-6 h-6" strokeWidth={2.2} aria-hidden="true" />
            {showIntroduction ? 'Готов, начать упражнение' : set.completed ? 'Подход отмечен' : isTrial ? 'Пробный подход выполнен' : isTimed ? 'Интервал выполнен' : 'Подход выполнен'}
          </button>
        </div>
      </footer>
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
    <div className="surface-inset rail-accent p-3" aria-label="Раскладка блинов на штанге">
      <div className="flex items-center justify-between gap-2">
        <p className="forge-section-label text-accent">Блины на каждую сторону</p>
        <p className="text-xs text-muted font-mono tabular-nums">гриф {barbellWeight} кг</p>
      </div>
      <p className="text-xs text-forge-text font-mono tabular-nums mt-1.5 font-semibold">
        {breakdown.length ? breakdown.map(({ weight, count }) => `${weight.toLocaleString('ru-RU')} кг × ${count}`).join(' + ') : 'без блинов'}
        <span className="text-muted font-normal ml-2">({((result.achievableWeight - barbellWeight) / 2).toLocaleString('ru-RU')} кг/сторона)</span>
      </p>
      {!result.exact && (
        <p role="status" className="text-xs text-[var(--warning-text)] mt-1.5">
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
  integerOnly = false,
  onCommitDirect,
  onMinus,
  onPlus
}: {
  label: string;
  value?: number;
  displayValue?: string;
  integerOnly?: boolean;
  onCommitDirect?: (nextVal: number) => void;
  onMinus: () => void;
  onPlus: () => void;
}) {
  const [editingDirect, setEditingDirect] = useState(false);
  const [draft, setDraft] = useState('');

  return (
    <div className="surface-card p-2 flex items-center justify-between gap-2">
      <button
        type="button"
        onClick={onMinus}
        className="w-12 h-12 shrink-0 btn-secondary flex items-center justify-center"
        aria-label={`Уменьшить ${label}`}
      >
        <Minus className="w-6 h-6" strokeWidth={2} aria-hidden="true" />
      </button>
      <div className="flex-1 min-w-0 px-2 text-center">
        <p className="text-xs font-medium text-forge-secondary truncate">{label}</p>
        {editingDirect && onCommitDirect && value !== undefined ? (
          <input
            type="text"
            inputMode={integerOnly ? 'numeric' : 'decimal'}
            autoFocus
            value={draft}
            onChange={e => {
              const next = e.target.value;
              setDraft(next);
              const normalized = parseFocusSetInput(next, integerOnly);
              if (normalized !== undefined && normalized !== value) onCommitDirect(normalized);
            }}
            onBlur={() => setEditingDirect(false)}
            onKeyDown={e => {
              if (e.key === 'Enter') setEditingDirect(false);
            }}
            aria-label={`Точное значение: ${label}`}
            className="w-full min-h-[44px] mt-0.5 text-center font-mono text-3xl font-black bg-forge-base border border-accent rounded text-forge-text tabular-nums"
          />
        ) : onCommitDirect && value !== undefined ? (
          <button
            type="button"
            onClick={() => {
              setDraft(String(value));
              setEditingDirect(true);
            }}
            aria-label={`Ввести ${label} вручную`}
            className="w-full text-4xl font-bold text-forge-text tabular-nums leading-none min-h-[48px] flex items-center justify-center"
          >
            {displayValue ?? value}
          </button>
        ) : (
          <p className="font-mono text-4xl font-black text-forge-text tabular-nums leading-none mt-1">
            {displayValue ?? value}
          </p>
        )}
      </div>
      <button
        type="button"
        onClick={onPlus}
        className="w-12 h-12 shrink-0 btn-secondary flex items-center justify-center"
        aria-label={`Увеличить ${label}`}
      >
        <Plus className="w-6 h-6" strokeWidth={2} aria-hidden="true" />
      </button>
    </div>
  );
}
