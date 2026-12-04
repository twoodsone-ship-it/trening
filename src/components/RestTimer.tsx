import React, { useEffect, useRef, useState } from 'react';
import { Play, Pause, Plus, Minus } from 'lucide-react';
import { soundService } from '../services/audioService';
import { restTimerStorage } from '../utils/restTimerStorage';
import { cn } from '../utils/cn';
import { remainingRestSeconds, shiftRestDeadline } from '../utils/workoutMath';

interface RestTimerProps {
  initialSeconds: number;
  isOpen: boolean;
  onClose: () => void;
  /** Fired once when countdown reaches 0 */
  onFinished?: () => void;
  soundEnabled?: boolean;
  vibrationEnabled?: boolean;
  voiceEnabled?: boolean;
  clearBottomNav?: boolean;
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
  nextUp
}) => {
  const [totalSeconds, setTotalSeconds] = useState(initialSeconds);
  const [timeLeft, setTimeLeft] = useState(initialSeconds);
  const [isRunning, setIsRunning] = useState(true);
  const [done, setDone] = useState(false);

  const targetEndTimeRef = useRef<number>(Date.now() + initialSeconds * 1000);
  const lastBeepSecondsRef = useRef<number>(-1);
  const finishedFiredRef = useRef(false);
  const isRunningRef = useRef(isRunning);
  isRunningRef.current = isRunning;
  const onFinishedRef = useRef(onFinished);
  onFinishedRef.current = onFinished;

  const fireFinished = (fromBackground = false) => {
    if (finishedFiredRef.current) return;
    finishedFiredRef.current = true;
    setDone(true);
    setIsRunning(false);
    restTimerStorage.clearEndsAt();
    restTimerStorage.markPendingFocusResume();
    if (fromBackground || document.hidden) notifyRestDone();
    if (soundEnabled) soundService.playRestFinishedChime();
    if (vibrationEnabled) soundService.haptic('timerDone');
    if (voiceEnabled) soundService.speakCountdown(0, true);
    onFinishedRef.current?.();
  };

  // Start / restart when opened
  useEffect(() => {
    if (!isOpen) return;
    const endsAt = Date.now() + initialSeconds * 1000;
    targetEndTimeRef.current = endsAt;
    restTimerStorage.setEndsAt(endsAt);
    setTotalSeconds(initialSeconds);
    setTimeLeft(initialSeconds);
    setIsRunning(true);
    setDone(false);
    lastBeepSecondsRef.current = -1;
    finishedFiredRef.current = false;
  }, [initialSeconds, isOpen]);

  // Absolute-time ticker — works after unlock because deadline is wall-clock
  useEffect(() => {
    if (!isOpen || !isRunning || done) return;

    const tick = () => {
      const remaining = remainingRestSeconds(targetEndTimeRef.current, Date.now());
      setTimeLeft(remaining);

      if (remaining > 0 && remaining <= 3 && remaining !== lastBeepSecondsRef.current) {
        lastBeepSecondsRef.current = remaining;
        if (soundEnabled) soundService.playCountdownBeep();
        if (vibrationEnabled) soundService.haptic('timerTick');
        if (voiceEnabled) soundService.speakCountdown(remaining, true);
      }

      if (remaining <= 0) {
        fireFinished(document.hidden);
      }
    };

    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [isOpen, isRunning, done, soundEnabled, vibrationEnabled, voiceEnabled]);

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

  const goToSet = () => {
    fireFinished(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[60] h-[100dvh] overflow-y-auto bg-forge-base text-forge-text flex items-center justify-center px-5 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] max-[500px]:items-start">
      <div className="w-full max-w-sm text-center">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-muted">{isDone ? 'Отдых завершён' : 'Отдых'}</p>
        <p className={cn('font-mono font-black text-[clamp(4.5rem,20vw,6.5rem)] leading-none tabular-nums mt-5', timeLeft <= 5 && !isDone ? 'text-[var(--danger-text)]' : 'text-accent')}>{formattedTime}</p>
        <div className="h-1.5 bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] rounded-sm overflow-hidden mt-6 mb-8"><div className="h-full bg-accent transition-all duration-1000" style={{ width: `${isDone ? 100 : progressPercent}%` }} /></div>

        {nextUp && (
          <div className="mb-6 px-3.5 py-2.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs text-forge-text font-medium tabular-nums">
            {nextUp}
          </div>
        )}

        {isDone ? (
          <button
            type="button"
            onClick={goToSet}
            className="w-full min-h-[56px] btn-accent font-bold text-base uppercase tracking-wide flex items-center justify-center"
          >
            К подходу
          </button>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => addTime(-15)}
              className="flex-1 min-h-[48px] py-2 text-xs font-semibold font-mono tabular-nums bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded flex items-center justify-center gap-1"
            >
              <Minus className="w-3.5 h-3.5" strokeWidth={1.75} /> 15с
            </button>
            <button
              type="button"
              onClick={togglePause}
              className={cn(
                'flex-1 min-h-[48px] py-2.5 font-semibold text-sm rounded flex items-center justify-center gap-1.5 border',
                isRunning
                  ? 'bg-[var(--bg-surface-elevated)] text-[var(--warning-text)] border-[var(--warning-border)]'
                  : 'btn-accent'
              )}
            >
              {isRunning ? (
                <>
                  <Pause className="w-4 h-4 fill-current" strokeWidth={1.75} /> Пауза
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-current" strokeWidth={1.75} /> Старт
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => addTime(30)}
              className="flex-1 min-h-[48px] py-2 text-xs font-semibold font-mono tabular-nums bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded flex items-center justify-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={1.75} /> 30с
            </button>
          </div>
        )}
        {!isDone && <button type="button" onClick={goToSet} className="mt-5 min-h-[48px] px-4 text-sm text-muted">Пропустить отдых</button>}
      </div>
    </div>
  );
};
