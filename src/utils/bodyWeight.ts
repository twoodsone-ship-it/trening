import type { BodyWeightEntry, BodyWeightGoal } from '../types';

const DAY_MS = 86400000;
export const BODY_WEIGHT_GOALS: Record<BodyWeightGoal, string> = {
  gain: 'Набор', cut: 'Сушка', maintain: 'Поддержание'
};

export function parseBodyWeight(date: unknown, value: unknown): BodyWeightEntry | null {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const timestamp = Date.parse(date);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== date) return null;
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+(?:[.,]\d+)?$/.test(value.trim()))) return null;
  const kg = typeof value === 'number' ? value : Number(value.trim().replace(',', '.'));
  if (!Number.isFinite(kg) || kg < 20 || kg > 400) return null;
  return { date, kg: Math.round(kg * 100) / 100 };
}

export function normalizeBodyWeights(value: unknown): BodyWeightEntry[] {
  if (!Array.isArray(value)) return [];
  const days = new Map<string, BodyWeightEntry>();
  for (const raw of value) {
    const entry = parseBodyWeight(raw?.date, raw?.kg);
    if (entry) days.set(entry.date, entry);
  }
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function normalizeBodyWeightGoal(value: unknown): BodyWeightGoal | undefined {
  return typeof value === 'string' && Object.hasOwn(BODY_WEIGHT_GOALS, value) ? value as BodyWeightGoal : undefined;
}

export function bodyWeightTrend(entries: BodyWeightEntry[]): Array<BodyWeightEntry & { averageKg: number }> {
  const sorted = normalizeBodyWeights(entries);
  let first = 0;
  let sum = 0;
  return sorted.map((entry, index) => {
    sum += entry.kg;
    const cutoff = Date.parse(entry.date) - 6 * DAY_MS;
    while (Date.parse(sorted[first].date) < cutoff) {
      sum -= sorted[first++].kg;
    }
    return { ...entry, averageKg: Math.round(sum / (index - first + 1) * 100) / 100 };
  });
}
