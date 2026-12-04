import type { AiCoachAdvice } from '../types';

export function normalizeCoachAdvice(raw: unknown): AiCoachAdvice[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap(entry => {
    if (!entry || !Number.isFinite(entry.appliedAt) || entry.appliedAt <= 0 ||
      typeof entry.programNote !== 'string' || !entry.programNote.trim()) return [];
    return [{ appliedAt: entry.appliedAt, programNote: entry.programNote.trim() }];
  }).sort((a, b) => b.appliedAt - a.appliedAt).slice(0, 3);
}
