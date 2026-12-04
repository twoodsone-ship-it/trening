import React, { useMemo, useState } from 'react';
import type { DayType, ExerciseSession } from '../types';
import { cn } from '../utils/cn';

interface ExerciseHistoryChartProps {
  history: ExerciseSession[];
  weeks?: number;
  trackingMode?: 'reps' | 'duration' | 'distance';
}

type ChartMetric = 'weight' | 'e1rm';
type DayFilter = 'all' | DayType;

/** Compact SVG sparkline of working weight / e1RM over recent sessions */
export const ExerciseHistoryChart: React.FC<ExerciseHistoryChartProps> = ({
  history,
  weeks = 8,
  trackingMode = 'reps'
}) => {
  const [metric, setMetric] = useState<ChartMetric>('weight');
  const [dayFilter, setDayFilter] = useState<DayFilter>('all');

  const hasE1RM = useMemo(
    () => trackingMode !== 'duration' && history.some(h => h.estimated1RM > 0),
    [history, trackingMode]
  );
  const hasDayFilter = useMemo(
    () =>
      trackingMode !== 'duration' &&
      history.some(h => h.dayType === 'heavy') &&
      history.some(h => h.dayType === 'light'),
    [history, trackingMode]
  );

  const effectiveMetric: ChartMetric = hasE1RM ? metric : 'weight';

  const points = useMemo(() => {
    const cutoff = Date.now() - weeks * 7 * 86400000;
    return history
      .filter(h => new Date(h.date).getTime() >= cutoff)
      .filter(h => dayFilter === 'all' || h.dayType === dayFilter)
      .slice(-weeks)
      .map(h => {
        const value =
          trackingMode === 'duration'
            ? h.totalDurationSeconds || 0
            : effectiveMetric === 'e1rm'
              ? h.estimated1RM || h.weight
              : h.weight;
        return {
          value,
          volume: h.totalVolume,
          label: new Date(h.date).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })
        };
      });
  }, [history, weeks, trackingMode, dayFilter, effectiveMetric]);

  const controls = (hasE1RM || hasDayFilter) && (
    <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
      {hasE1RM && (
        <div className="flex items-center gap-1" role="group" aria-label="Метрика графика">
          {(
            [
              { id: 'weight', label: 'Вес' },
              { id: 'e1rm', label: 'e1RM' }
            ] as const
          ).map(item => (
            <button
              key={item.id}
              type="button"
              onClick={() => setMetric(item.id)}
              aria-pressed={effectiveMetric === item.id}
              className={cn(
                'min-h-[44px] px-3 rounded border text-xs font-bold transition-colors',
                effectiveMetric === item.id
                  ? 'border-accent bg-[var(--accent-surface)] text-accent'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface-inset)] text-muted hover:text-forge-text'
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
      {hasDayFilter && (
        <div className="flex items-center gap-1" role="group" aria-label="Фильтр типа дня">
          {(
            [
              { id: 'all', label: 'Все' },
              { id: 'heavy', label: 'Тяжёлые' },
              { id: 'light', label: 'Лёгкие' }
            ] as const
          ).map(item => (
            <button
              key={item.id}
              type="button"
              onClick={() => setDayFilter(item.id)}
              aria-pressed={dayFilter === item.id}
              className={cn(
                'min-h-[44px] px-3 rounded border text-xs font-bold transition-colors',
                dayFilter === item.id
                  ? 'border-accent bg-[var(--accent-surface)] text-accent'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface-inset)] text-muted hover:text-forge-text'
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );

  if (points.length < 2) {
    return (
      <div className="space-y-1.5">
        {controls}
        <p className="text-xs text-muted py-2">Мало данных для графика — нужно ≥2 сессии.</p>
      </div>
    );
  }

  const w = 280;
  const h = 72;
  const pad = 8;
  const maxW = Math.max(...points.map(p => p.value), 1);
  const minW = Math.min(...points.map(p => p.value));
  const span = Math.max(maxW - minW, 1);

  const coords = points.map((p, i) => {
    const x = pad + (i / (points.length - 1)) * (w - pad * 2);
    const y = h - pad - ((p.value - minW) / span) * (h - pad * 2);
    return { x, y, ...p };
  });

  const line = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x},${c.y}`).join(' ');
  const area = `${line} L${coords[coords.length - 1].x},${h - pad} L${coords[0].x},${h - pad} Z`;
  const last = coords[coords.length - 1];
  const first = coords[0];
  const delta = last.value - first.value;
  const valueLabel = (value: number) => trackingMode === 'duration'
    ? `${Math.round(value / 60)} мин`
    : `${value.toFixed(1)} кг`;

  const titleText =
    trackingMode === 'duration'
      ? `Кардио · время · ${weeks} нед.`
      : `${effectiveMetric === 'e1rm' ? 'e1RM' : 'Вес'} · ${weeks} нед.`;

  return (
    <div className="space-y-1.5">
      {controls}
      <div className="flex items-baseline justify-between">
        <p className="text-xs font-bold uppercase tracking-wider text-muted">{titleText}</p>
        <p className={`text-xs font-mono font-bold tabular-nums ${delta >= 0 ? 'text-accent' : 'text-[var(--warning-text)]'}`}>
          {delta >= 0 ? '+' : '−'}{valueLabel(Math.abs(delta))}
        </p>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-20 overflow-visible" role="img" aria-label={effectiveMetric === 'e1rm' ? 'График e1RM' : 'График веса'}>
        <path d={area} fill="rgba(255, 90, 31, 0.14)" />
        <path d={line} fill="none" stroke="#FF5A1F" strokeWidth="2.5" strokeLinecap="square" strokeLinejoin="miter" />
        {coords.map((c, i) => (
          <rect key={i} x={c.x - (i === coords.length - 1 ? 3.5 : 2)} y={c.y - (i === coords.length - 1 ? 3.5 : 2)} width={i === coords.length - 1 ? 7 : 4} height={i === coords.length - 1 ? 7 : 4} fill="#FF5A1F" />
        ))}
      </svg>
      <div className="flex justify-between text-xs text-muted font-mono tabular-nums">
        <span>{first.label}</span>
        <span>{valueLabel(last.value)}{trackingMode === 'duration' ? '' : ` · объём ${last.volume}`}</span>
        <span>{last.label}</span>
      </div>
    </div>
  );
};
