import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Flame,
  Pause,
  Play,
  SkipForward,
  Sparkles,
  X
} from 'lucide-react';
import type { MobilityExercise, MobilityPhase } from '../data/mobilityCatalog';
import {
  getMobilityExerciseSeconds,
  type GeneratedMobilityPlan
} from '../services/mobilityGenerator';
import { soundService, wakeLockService } from '../services/audioService';
import { remainingRestSeconds } from '../utils/workoutMath';
import { cn } from '../utils/cn';
import { useDialogA11y } from '../hooks/useDialogA11y';
import type { MobilityCompletionRecord } from '../types';
import { MobilityVisual } from './MobilityVisual';

interface MobilityPlayerModalProps {
  isOpen: boolean;
  plan: GeneratedMobilityPlan | null;
  autoAdvanceSeconds?: number;
  soundEnabled?: boolean;
  vibrationEnabled?: boolean;
  voiceEnabled?: boolean;
  audioDuckingEnabled?: boolean;
  savedToWorkout?: boolean;
  onClose: () => void;
  onComplete: (record: MobilityCompletionRecord) => void;
}

const PHASE_LABELS: Record<MobilityPhase, string> = {
  general: 'Общий разогрев',
  mobility: 'Мобилизация суставов',
  activation: 'Активация мышц',
  cooldown: 'Заминка',
  static: 'Статическая растяжка'
};

function formatTime(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatExerciseDuration(ex: MobilityExercise): string {
  return ex.perSide ? `${ex.seconds}+${ex.seconds} с` : `${ex.seconds} с`;
}

export const MobilityPlayerModal: React.FC<MobilityPlayerModalProps> = ({
  isOpen,
  plan,
  autoAdvanceSeconds = 4,
  soundEnabled = true,
  vibrationEnabled = true,
  voiceEnabled = true,
  audioDuckingEnabled = true,
  savedToWorkout = true,
  onClose,
  onComplete
}) => {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [phaseMode, setPhaseMode] = useState<'exercise' | 'transition' | 'finished'>('exercise');
  const [timeLeft, setTimeLeft] = useState(0);
  const [isRunning, setIsRunning] = useState(true);
  const [sideSwitched, setSideSwitched] = useState(false);

  const deadlineRef = useRef<number>(Date.now());
  const lastBeepRef = useRef<number>(-1);
  const sideCueFiredRef = useRef<boolean>(false);
  const exerciseFinishedRef = useRef<boolean>(false);
  const completionRecordedRef = useRef<boolean>(false);
  const startedAtRef = useRef<number>(Date.now());

  const { containerRef, dialogProps } = useDialogA11y({
    isOpen,
    onClose,
    titleId: 'mobility-player-title'
  });

  const exercises = plan?.exercises ?? [];
  const currentExercise = exercises[currentIndex];
  const nextExercise = exercises[currentIndex + 1];

  const startExerciseAt = useCallback((idx: number, autoStart = true) => {
    const ex = exercises[idx];
    if (!ex) return;
    const total = getMobilityExerciseSeconds(ex);
    setCurrentIndex(idx);
    setPhaseMode('exercise');
    setTimeLeft(total);
    setIsRunning(autoStart);
    setSideSwitched(false);
    sideCueFiredRef.current = false;
    exerciseFinishedRef.current = false;
    lastBeepRef.current = -1;
    deadlineRef.current = Date.now() + total * 1000;
  }, [exercises]);

  const finishProgram = useCallback(() => {
    if (!plan) return;
    setPhaseMode('finished');
    setIsRunning(false);
    if (!completionRecordedRef.current) {
      completionRecordedRef.current = true;
      const elapsedSec = Math.max(
        1,
        Math.round((Date.now() - startedAtRef.current) / 1000)
      );
      onComplete({
        completedAt: Date.now(),
        durationSeconds: Math.min(plan.totalSeconds, Math.max(1, elapsedSec)),
        exerciseCount: exercises.length,
        length: plan.length
      });
    }
  }, [plan, exercises.length, onComplete]);

  // Initialize when opened with a plan
  useEffect(() => {
    if (!isOpen || !plan || plan.exercises.length === 0) return;
    startedAtRef.current = Date.now();
    completionRecordedRef.current = false;
    startExerciseAt(0, true);
  }, [isOpen, plan, startExerciseAt]);

  // Keep screen awake during mobility session
  useEffect(() => {
    if (!isOpen) return;
    void wakeLockService.requestWakeLock('mobility-player');
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void wakeLockService.requestWakeLock('mobility-player');
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      void wakeLockService.releaseWakeLock('mobility-player');
    };
  }, [isOpen]);

  const advanceAfterExercise = useCallback(() => {
    if (exerciseFinishedRef.current) return;
    exerciseFinishedRef.current = true;
    if (soundEnabled) soundService.playRestFinishedChime(audioDuckingEnabled);
    if (vibrationEnabled) soundService.haptic('timerDone');

    if (currentIndex + 1 >= exercises.length) {
      if (voiceEnabled) {
        soundService.speakCue(
          plan?.mode === 'warmup' ? 'Разминка выполнена' : 'Растяжка выполнена',
          true,
          audioDuckingEnabled
        );
      }
      finishProgram();
      return;
    }

    if (autoAdvanceSeconds > 0) {
      setPhaseMode('transition');
      setTimeLeft(autoAdvanceSeconds);
      setIsRunning(true);
      lastBeepRef.current = -1;
      deadlineRef.current = Date.now() + autoAdvanceSeconds * 1000;
      if (voiceEnabled && exercises[currentIndex + 1]) {
        soundService.speakCue(
          `Далее: ${exercises[currentIndex + 1].name}`,
          true,
          audioDuckingEnabled
        );
      }
    } else {
      setPhaseMode('transition');
      setTimeLeft(0);
      setIsRunning(false);
    }
  }, [
    audioDuckingEnabled,
    autoAdvanceSeconds,
    currentIndex,
    exercises,
    finishProgram,
    plan?.mode,
    soundEnabled,
    vibrationEnabled,
    voiceEnabled
  ]);

  // Wall-clock ticker (reuses remainingRestSeconds from workoutMath)
  useEffect(() => {
    if (!isOpen || !isRunning || phaseMode === 'finished') return;
    if (phaseMode === 'transition' && autoAdvanceSeconds <= 0) return;

    const tick = () => {
      const remaining = remainingRestSeconds(deadlineRef.current, Date.now());
      setTimeLeft(prev => (prev === remaining ? prev : remaining));

      if (phaseMode === 'exercise' && currentExercise) {
        if (
          currentExercise.perSide &&
          !sideCueFiredRef.current &&
          remaining > 0 &&
          remaining <= currentExercise.seconds
        ) {
          sideCueFiredRef.current = true;
          setSideSwitched(true);
          if (soundEnabled) soundService.playCountdownBeep(audioDuckingEnabled);
          if (vibrationEnabled) soundService.haptic('setComplete');
          if (voiceEnabled) soundService.speakCue('Смени сторону', true, audioDuckingEnabled);
        }

        if (remaining > 0 && remaining <= 3 && remaining !== lastBeepRef.current) {
          lastBeepRef.current = remaining;
          if (soundEnabled) soundService.playCountdownBeep(audioDuckingEnabled);
          if (vibrationEnabled) soundService.haptic('timerTick');
        }

        if (remaining <= 0) {
          advanceAfterExercise();
        }
      } else if (phaseMode === 'transition') {
        if (remaining <= 0) {
          startExerciseAt(currentIndex + 1, true);
        }
      }
    };

    tick();
    const timer = window.setInterval(tick, 200);
    return () => window.clearInterval(timer);
  }, [
    isOpen,
    isRunning,
    phaseMode,
    currentExercise,
    currentIndex,
    autoAdvanceSeconds,
    soundEnabled,
    vibrationEnabled,
    voiceEnabled,
    audioDuckingEnabled,
    advanceAfterExercise,
    startExerciseAt
  ]);

  // Reconcile wall-clock time on unlock / visibility return
  useEffect(() => {
    if (!isOpen || !isRunning || phaseMode === 'finished') return;
    const handleReconcile = () => {
      if (document.visibilityState !== 'visible') return;
      const remaining = remainingRestSeconds(deadlineRef.current, Date.now());
      setTimeLeft(remaining);
      if (remaining <= 0) {
        if (phaseMode === 'exercise') {
          advanceAfterExercise();
        } else if (phaseMode === 'transition' && autoAdvanceSeconds > 0) {
          startExerciseAt(currentIndex + 1, true);
        }
      }
    };
    document.addEventListener('visibilitychange', handleReconcile);
    return () => document.removeEventListener('visibilitychange', handleReconcile);
  }, [isOpen, isRunning, phaseMode, autoAdvanceSeconds, currentIndex, advanceAfterExercise, startExerciseAt]);

  if (!isOpen || !plan || exercises.length === 0) return null;

  const togglePause = () => {
    if (isRunning) {
      setIsRunning(false);
    } else {
      deadlineRef.current = Date.now() + timeLeft * 1000;
      setIsRunning(true);
    }
  };

  const handleSkip = () => {
    soundService.haptic('button', vibrationEnabled);
    if (phaseMode === 'transition') {
      startExerciseAt(currentIndex + 1, true);
      return;
    }
    if (currentIndex + 1 >= exercises.length) {
      finishProgram();
    } else {
      startExerciseAt(currentIndex + 1, true);
    }
  };

  const handlePrev = () => {
    if (currentIndex <= 0) return;
    soundService.haptic('button', vibrationEnabled);
    startExerciseAt(currentIndex - 1, true);
  };

  const isWarmup = plan.mode === 'warmup';
  const totalForCurrent = currentExercise ? getMobilityExerciseSeconds(currentExercise) : 1;
  const progressPct =
    phaseMode === 'exercise' && totalForCurrent > 0
      ? Math.min(100, Math.max(0, ((totalForCurrent - timeLeft) / totalForCurrent) * 100))
      : 100;

  return (
    <div className="fixed inset-0 z-[130] flex flex-col bg-forge-base text-forge-text animate-fade-in">
      <div
        ref={containerRef}
        {...dialogProps}
        className="flex-1 min-h-0 flex flex-col max-w-lg w-full mx-auto px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] overflow-y-auto"
      >
        {/* Top bar */}
        <header className="flex items-center justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded border border-accent bg-[var(--accent-surface)] text-accent shrink-0">
              {isWarmup ? <Flame className="h-5 w-5" aria-hidden="true" /> : <Sparkles className="h-5 w-5" aria-hidden="true" />}
            </span>
            <div className="min-w-0">
              <p className="forge-eyebrow">{isWarmup ? 'Разминка перед тренировкой' : 'Растяжка после тренировки'}</p>
              <h2 id="mobility-player-title" className="font-display text-base sm:text-lg font-bold uppercase truncate">
                {phaseMode === 'finished'
                  ? 'Готово'
                  : `${currentIndex + 1} из ${exercises.length}`}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[48px] px-3 btn-secondary text-xs font-bold flex items-center gap-1.5 shrink-0"
            aria-label="Закончить"
          >
            <X className="h-4 w-4" aria-hidden="true" />
            <span>Закончить</span>
          </button>
        </header>

        {plan.adaptedForPainAreas.length > 0 && phaseMode !== 'finished' && (
          <div className="mt-3 px-3 py-2 rounded border border-[var(--warning-border)] bg-[var(--warning-bg)] text-xs text-[var(--warning-text)]">
            Щадящий подбор: учтён дискомфорт ({plan.adaptedForPainAreas.join(', ')})
          </div>
        )}

        {/* Main stage */}
        {phaseMode === 'finished' ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center gap-5 py-6">
            <div className="inline-flex h-20 w-20 items-center justify-center rounded-full border-2 border-accent bg-[var(--accent-surface)] text-accent">
              <CheckCircle2 className="h-10 w-10" aria-hidden="true" />
            </div>
            <div className="space-y-2">
              <h3 className="font-display text-3xl font-bold uppercase text-forge-text">
                {isWarmup ? 'Разминка выполнена' : 'Растяжка выполнена'}
              </h3>
              <p className="text-sm text-forge-secondary">
                {exercises.length} упр. · ~{Math.max(1, Math.round(plan.totalSeconds / 60))} мин
                {savedToWorkout ? ' · запись сохранена в тренировку' : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-full max-w-xs min-h-[54px] btn-accent font-bold text-base"
            >
              {isWarmup ? 'К тренировке' : 'Готово'}
            </button>
          </div>
        ) : phaseMode === 'transition' ? (
          <div className="flex-1 min-h-0 flex flex-col justify-between py-3 sm:py-5 gap-3">
            <div className="flex-1 flex flex-col items-center justify-center text-center gap-3">
              <span className="text-xs font-mono uppercase tracking-wider px-3 py-1 rounded bg-[var(--bg-surface-elevated)] border border-[var(--border-strong)] text-accent">
                {autoAdvanceSeconds > 0 ? 'Пауза перехода' : 'Следующее упражнение'}
              </span>
              {autoAdvanceSeconds > 0 && (
                <div className="font-mono text-5xl sm:text-7xl font-black tabular-nums text-accent leading-none">
                  {timeLeft}
                </div>
              )}
              {nextExercise && (
                <MobilityVisual
                  exercise={nextExercise}
                  className="mx-auto h-32 max-h-[20vh] w-full max-w-[220px]"
                />
              )}
              {nextExercise && (
                <div className="space-y-1.5 max-w-md">
                  <p className="text-xs text-muted uppercase tracking-wider">Далее ({currentIndex + 2} из {exercises.length})</p>
                  <h3 className="font-display text-xl sm:text-3xl font-bold text-forge-text">
                    {nextExercise.name}
                  </h3>
                  <p className="text-sm text-forge-secondary leading-snug line-clamp-3">{nextExercise.hint}</p>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 shrink-0">
              <button
                type="button"
                onClick={togglePause}
                disabled={autoAdvanceSeconds <= 0}
                className="min-h-[48px] sm:min-h-[54px] btn-secondary font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-40"
              >
                {isRunning ? <Pause className="h-5 w-5" aria-hidden="true" /> : <Play className="h-5 w-5" aria-hidden="true" />}
                <span>{isRunning ? 'Пауза' : 'Продолжить'}</span>
              </button>
              <button
                type="button"
                onClick={handleSkip}
                className="min-h-[48px] sm:min-h-[54px] btn-accent font-bold text-sm flex items-center justify-center gap-2"
              >
                <Play className="h-5 w-5" aria-hidden="true" />
                <span>Начать сразу</span>
              </button>
            </div>
          </div>
        ) : (
          currentExercise && (
            <div className="flex-1 min-h-0 flex flex-col justify-between py-2.5 sm:py-4 gap-2.5 sm:gap-3">
              {/* Exercise header & hint */}
              <div className="space-y-1.5 sm:space-y-2 text-center">
                <div className="flex items-center justify-center gap-2 flex-wrap">
                  <span className="text-xs font-mono font-bold uppercase tracking-wider px-2.5 py-0.5 rounded bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] text-accent">
                    {PHASE_LABELS[currentExercise.phase]}
                  </span>
                  {currentExercise.perSide && (
                    <span
                      className={cn(
                        'text-xs font-mono font-bold uppercase tracking-wider px-2.5 py-0.5 rounded border',
                        sideSwitched
                          ? 'bg-[var(--accent-surface)] border-accent text-accent animate-pulse'
                          : 'bg-[var(--bg-surface-elevated)] border-[var(--border-subtle)] text-forge-secondary'
                      )}
                    >
                      {sideSwitched ? 'Смени сторону · 2/2' : 'Сторона 1/2'}
                    </span>
                  )}
                </div>

                <h3 className="font-display text-xl sm:text-3xl font-bold text-forge-text leading-tight">
                  {currentExercise.name}
                </h3>
                <p className="text-sm text-forge-secondary leading-snug max-w-md mx-auto line-clamp-3">
                  {currentExercise.hint}
                </p>
              </div>

              <MobilityVisual
                exercise={currentExercise}
                mirrored={Boolean(currentExercise.perSide && sideSwitched)}
                className="mx-auto h-44 max-h-[24vh] w-full max-w-xs shrink-0"
              />

              {/* Big timer */}
              <div className="flex flex-col items-center justify-center gap-2 my-auto">
                {currentExercise.perSide && sideSwitched && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="px-3 py-1 rounded-full bg-[var(--accent-surface)] border-2 border-accent text-accent font-display font-bold uppercase text-xs tracking-wide"
                  >
                    Смени сторону
                  </div>
                )}
                <div
                  className={cn(
                    'font-mono text-5xl sm:text-6xl font-black tabular-nums leading-none',
                    timeLeft <= 3 ? 'text-accent' : 'text-forge-text'
                  )}
                >
                  {formatTime(timeLeft)}
                </div>
                <div className="w-full max-w-sm h-2 rounded-full bg-[var(--bg-surface-elevated)] overflow-hidden border border-[var(--border-subtle)]">
                  <div
                    className="h-full bg-accent transition-[width] duration-200"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>

              {/* Next up preview */}
              <div className="surface-panel p-2.5 sm:p-3.5 flex items-center justify-between gap-3 shrink-0">
                <div className="min-w-0">
                  <p className="text-[11px] font-mono uppercase tracking-wider text-muted">
                    Что дальше
                  </p>
                  <p className="text-sm font-semibold text-forge-text truncate">
                    {nextExercise ? nextExercise.name : 'Финиш программы'}
                  </p>
                </div>
                <span className="text-xs font-mono font-bold text-accent shrink-0 tabular-nums">
                  {nextExercise ? formatExerciseDuration(nextExercise) : 'Конец'}
                </span>
              </div>

              {/* Controls */}
              <div className="grid grid-cols-3 gap-2 sm:gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={handlePrev}
                  disabled={currentIndex === 0}
                  className="min-h-[48px] sm:min-h-[54px] px-2 btn-secondary font-bold text-xs sm:text-sm flex items-center justify-center gap-1 disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4 sm:h-5 sm:w-5 shrink-0" aria-hidden="true" />
                  <span>Назад</span>
                </button>
                <button
                  type="button"
                  onClick={togglePause}
                  className="min-h-[48px] sm:min-h-[54px] px-2 btn-accent font-bold text-xs sm:text-sm flex items-center justify-center gap-1"
                >
                  {isRunning ? <Pause className="h-4 w-4 sm:h-5 sm:w-5 shrink-0" aria-hidden="true" /> : <Play className="h-4 w-4 sm:h-5 sm:w-5 shrink-0" aria-hidden="true" />}
                  <span>{isRunning ? 'Пауза' : 'Старт'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleSkip}
                  className="min-h-[48px] sm:min-h-[54px] px-2 btn-secondary font-bold text-xs sm:text-sm flex items-center justify-center gap-1"
                >
                  <span>Пропустить</span>
                  <SkipForward className="h-4 w-4 sm:h-5 sm:w-5 shrink-0" aria-hidden="true" />
                </button>
              </div>
            </div>
          )
        )}
      </div>
    </div>
  );
};
