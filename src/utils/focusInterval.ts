const PREPARATION_MS = 5000;

export interface FocusInterval {
  prepEndsAt: number;
  workEndsAt: number;
  pausedAt?: number;
}

export function startFocusInterval(durationSeconds: number, now: number): FocusInterval {
  const prepEndsAt = now + PREPARATION_MS;
  return { prepEndsAt, workEndsAt: prepEndsAt + durationSeconds * 1000 };
}

export function getFocusIntervalProgress(timer: FocusInterval | null, durationSeconds: number, now: number) {
  if (!timer) return { phase: 'idle' as const, remaining: durationSeconds };
  const time = timer.pausedAt ?? now;
  if (time < timer.prepEndsAt) {
    return { phase: 'prep' as const, remaining: Math.ceil((timer.prepEndsAt - time) / 1000) };
  }
  if (time < timer.workEndsAt) {
    return { phase: 'work' as const, remaining: Math.ceil((timer.workEndsAt - time) / 1000) };
  }
  return { phase: 'done' as const, remaining: 0 };
}

export function toggleFocusIntervalPause(timer: FocusInterval, now: number): FocusInterval {
  if (timer.pausedAt === undefined) {
    return now < timer.workEndsAt ? { ...timer, pausedAt: now } : timer;
  }
  const pauseDuration = now - timer.pausedAt;
  return { prepEndsAt: timer.prepEndsAt + pauseDuration, workEndsAt: timer.workEndsAt + pauseDuration };
}
