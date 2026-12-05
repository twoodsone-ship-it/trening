import React, { useEffect, useRef, useState } from 'react';
import { Play, Pause, Plus, Minus, Minimize2, Maximize2, Timer } from 'lucide-react';
import { soundService } from '../services/audioService';
import { restTimerStorage } from '../utils/restTimerStorage';
import { cn } from '../utils/cn';
import { remainingRestSeconds, shiftRestDeadline } from '../utils/workoutMath';
import { useDialogA11y } from '../hooks/useDialogA11y';

interface RestTimerProps {
  initialSeconds: number;
  isOpen: boolean;
  onClose: () => void;
  /** Fired once when countdown reaches 0 */
  onFinished?: () => void;
  soundEnabled?: boolean;
  vibrationEnabled?: boolean;
  voiceEnabled?: boolean;
  deadline?: number;
  forceCompact?: boolean;
  nextUp?: string;
}

function notifyRestDone() {
  try {
    if (typeof Notification === 'undefined') return;
    if (Notification.permission !== 'granted') return;
    const options = {
      body: 'Начинайте следующий подход',
      tag: 'ironforge-rest-done',
      silent: false
    };
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker.ready.then(registration => registration.showNotification('IronForge — отдых окончен', options)).catch(() => {
        try {
          const notification = new Notification('IronForge — отдых окончен', options);
          window.setTimeout(() => notification.close(), 8000);
        } catch {
          // Notification APIs can be unavailable in restricted browser contexts.
        }
      });
    } else {
      const notification = new Notification('IronForge — отдых окончен', options);
      window.setTimeout(() => notification.close(), 8000);
    }
  } catch {
    //
  }
}

export const RestTimer: React.FC<RestTimerProps> = ({
  initialSeconds,
  isOpen,
  onClose,
  onFinished,
  soundEnabled = true,
  vibrationEnabled = true,
  voiceEnabled = true,
  deadline,
  forceCompact = false,
  nextUp
}) => {
  const [totalSeconds, setTotalSeconds] = useState(initialSeconds);
  const [timeLeft, setTimeLeft] = useState(initialSeconds);
  const [isRunning, setIsRunning] = useState(true);
  const [done, setDone] = useState(false);
  const [compact, setCompact] = useState(true);

  const targetEndTimeRef = useRef<number>(Date.now() + initialSeconds * 1000);
  const lastBeepSecondsRef = useRef<number>(-1);
  const finishedFiredRef = useRef(false);
  const isRunningRef = useRef(isRunning);
  isRunningRef.current = isRunning;
  const onFinishedRef = useRef(onFinished);
  onFinishedRef.current = onFinished;
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const vibrationEnabledRef = useRef(vibrationEnabled);
  vibrationEnabledRef.current = vibrationEnabled;
  const voiceEnabledRef = useRef(voiceEnabled);
  voiceEnabledRef.current = voiceEnabled;

  const fireFinished = (fromBackground = false) => {
    if (finishedFiredRef.current) return;
    finishedFiredRef.current = true;
    setDone(true);
    setIsRunning(false);
    restTimerStorage.clearEndsAt();
    restTimerStorage.markPendingFocusResume();
    if (fromBackground || document.hidden) notifyRestDone();
    if (soundEnabledRef.current) soundService.playRestFinishedChime();
    if (vibrationEnabledRef.current) soundService.haptic('timerDone');
    if (voiceEnabledRef.current) soundService.speakCountdown(0, true);
    onFinishedRef.current?.();
  };

  // Start / restart when opened
  useEffect(() => {
    if (!isOpen) {
      setCompact(true);
      return;
    }
    const endsAt = deadline ?? Date.now() + initialSeconds * 1000;
    targetEndTimeRef.current = endsAt;
    restTimerStorage.setEndsAt(endsAt);
    setTotalSeconds(initialSeconds);
    setTimeLeft(remainingRestSeconds(endsAt, Date.now()));
    setIsRunning(true);
    setDone(false);
    lastBeepSecondsRef.current = -1;
    finishedFiredRef.current = false;
  }, [initialSeconds, isOpen, deadline]);

  // Absolute-time ticker — works after unlock because deadline is wall-clock
  useEffect(() => {
    if (!isOpen || !isRunning || done) return;

    const tick = () => {
      const remaining = remainingRestSeconds(targetEndTimeRef.current, Date.now());
      setTimeLeft(prev => (prev === remaining ? prev : remaining));

      if (remaining > 0 && remaining <= 3 && remaining !== lastBeepSecondsRef.current) {
        lastBeepSecondsRef.current = remaining;
        if (soundEnabledRef.current) soundService.playCountdownBeep();
        if (vibrationEnabledRef.current) soundService.haptic('timerTick');
        if (voiceEnabledRef.current) soundService.speakCountdown(remaining, true);
      }

      if (remaining <= 0) {
        fireFinished(document.hidden);
      }
    };

    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [isOpen, isRunning, done]);

  // Unlock / tab focus: always reconcile, even if interval was frozen
  useEffect(() => {
    if (!isOpen) return;

    const reconcile = () => {
      if (document.visibilityState !== 'visible') return;
      if (!isRunningRef.current || finishedFiredRef.current) return;
      const stored = restTimerStorage.getEndsAt();
      if (stored != null) targetEndTimeRef.current = stored;
      const remaining = remainingRestSeconds(targetEndTimeRef.current, Date.now());
      setTimeLeft(remaining);
      if (remaining <= 0) {
        fireFinished(false);
      } else if (!done) {
        setIsRunning(true);
      }
    };

    document.addEventListener('visibilitychange', reconcile);
    window.addEventListener('pageshow', reconcile);
    window.addEventListener('focus', reconcile);
    return () => {
      document.removeEventListener('visibilitychange', reconcile);
      window.removeEventListener('pageshow', reconcile);
      window.removeEventListener('focus', reconcile);
    };
  }, [isOpen, done]);

  const goToSet = () => {
    fireFinished(false);
    onClose();
  };

  const { containerRef, dialogProps } = useDialogA11y({
    isOpen: isOpen && !compact && !forceCompact,
    onClose: goToSet,
    titleId: 'rest-timer-title'
  });

  if (!isOpen) return null;

  const minutes = Math.floor(timeLeft / 60);
  const seconds = timeLeft % 60;
  const formattedTime = `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
  const progressPercent = totalSeconds > 0 ? ((totalSeconds - timeLeft) / totalSeconds) * 100 : 0;
  const isDone = done || timeLeft <= 0;

  const addTime = (secs: number) => {
    finishedFiredRef.current = false;
    setDone(false);
    if (isDone) {
      targetEndTimeRef.current = Date.now() + Math.max(secs, 1) * 1000;
    } else {
      targetEndTimeRef.current = shiftRestDeadline(targetEndTimeRef.current, secs, Date.now());
    }
    restTimerStorage.setEndsAt(targetEndTimeRef.current);
    const remaining = remainingRestSeconds(targetEndTimeRef.current, Date.now());
    setTimeLeft(remaining);
    setTotalSeconds(prev => Math.max(prev, remaining));
    setIsRunning(true);
  };

  const togglePause = () => {
    if (isRunning) {
      restTimerStorage.clearEndsAt();
      setIsRunning(false);
    } else {
      targetEndTimeRef.current = Date.now() + timeLeft * 1000;
      restTimerStorage.setEndsAt(targetEndTimeRef.current);
      setIsRunning(true);
    }
  };

  if (compact || forceCompact) {
    return (
      <aside aria-label="Свёрнутый таймер отдыха"
        className={cn('rest-timer-compact', forceCompact && 'rest-timer-minimized-workout')}>
        <button type="button" aria-label="Развернуть таймер отдыха" onClick={() => setCompact(false)} disabled={forceCompact}
          className="rest-timer-value">
          <Timer className="h-5 w-5 shrink-0 text-accent" aria-hidden="true" />
          <span>{isRunning ? 'Отдых' : 'Пауза'}</span>
          <strong className="text-xl tabular-nums">{formattedTime}</strong>
          {!forceCompact && <Maximize2 className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />}
        </button>
        <button type="button" onClick={goToSet} className="btn-secondary min-h-[48px] px-3 text-xs">
          Пропустить отдых
        </button>
        <div className="rest-timer-track" aria-hidden="true">
          <div className="h-full bg-accent" style={{ width: `${Math.max(0, Math.min(100, 100 - progressPercent))}%` }} />
        </div>
      </aside>
    );
  }

  return (
    <div
      ref={containerRef}
      {...dialogProps}
      className="fixed inset-0 z-[60] h-[100dvh] overflow-y-auto bg-forge-base text-forge-text flex flex-col justify-between px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))]"
    >
      <div className="w-full max-w-sm mx-auto flex-1 flex flex-col justify-between py-4 text-center">
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <p id="rest-timer-title" role="status" aria-live="polite" className="forge-eyebrow">
              {isDone ? 'Таймер · готово' : 'Таймер отдыха'}
            </p>
            <button type="button" aria-label="Свернуть таймер отдыха" onClick={() => setCompact(true)}
              className="btn-secondary min-w-[44px] min-h-[44px] flex items-center justify-center">
              <Minimize2 className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          <div className="surface-card border-2 border-[var(--border-strong)] p-4 shadow-[var(--shadow-hard-md)] space-y-4">
            <div className="surface-inset py-5 px-3">
              <p
                className={cn(
                  'font-mono font-black text-[clamp(4.25rem,20vw,6rem)] leading-none tabular-nums',
                  timeLeft <= 5 && !isDone ? 'text-[var(--danger-text)]' : 'text-accent'
                )}
              >
                {formattedTime}
              </p>
            </div>
            <div className="h-3.5 bg-forge-base border border-[var(--border-strong)] p-0.5 rounded-[2px] overflow-hidden">
              <div
                className={cn(
                  'h-full transition-all duration-1000',
                  timeLeft <= 5 && !isDone ? 'bg-[var(--danger-text)]' : 'bg-accent'
                )}
                style={{ width: `${isDone ? 100 : progressPercent}%` }}
              />
            </div>
          </div>

          {nextUp && (
            <div className="surface-panel rail-accent p-3 text-left space-y-0.5">
              <p className="forge-section-label">Следующий подход</p>
              <p className="text-xs text-forge-text font-medium tabular-nums">{nextUp}</p>
            </div>
          )}
        </div>

        <div className="pt-6 space-y-2.5">
          {isDone ? (
            <button
              type="button"
              onClick={goToSet}
              className="w-full min-h-[56px] btn-accent font-bold text-base uppercase tracking-wide flex items-center justify-center"
            >
              К подходу
            </button>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => addTime(-15)}
                  className="flex-1 min-h-[52px] py-2 text-xs font-mono tabular-nums btn-secondary flex items-center justify-center gap-1"
                >
                  <Minus className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" /> 15с
                </button>
                <button
                  type="button"
                  onClick={togglePause}
                  className={cn(
                    'flex-1 min-h-[52px] py-2.5 font-semibold text-sm rounded flex items-center justify-center gap-1.5 border',
                    isRunning
                      ? 'bg-[var(--bg-surface-elevated)] text-[var(--warning-text)] border-[var(--warning-border)]'
                      : 'btn-accent'
                  )}
                >
                  {isRunning ? (
                    <>
                      <Pause className="w-4 h-4 fill-current" strokeWidth={1.75} aria-hidden="true" /> Пауза
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4 fill-current" strokeWidth={1.75} aria-hidden="true" /> Старт
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => addTime(30)}
                  className="flex-1 min-h-[52px] py-2 text-xs font-mono tabular-nums btn-secondary flex items-center justify-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" /> 30с
                </button>
              </div>
              <button
                type="button"
                onClick={goToSet}
                className="w-full min-h-[48px] btn-ghost text-xs uppercase tracking-wider font-bold"
              >
                Пропустить отдых
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
