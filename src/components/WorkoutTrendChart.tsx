import React, { useMemo } from 'react';
import type { CompletedWorkout } from '../types';

interface WorkoutTrendChartProps {
  history: CompletedWorkout[];
  weeks: 4 | 8 | 12;
}

export const WorkoutTrendChart: React.FC<WorkoutTrendChartProps> = ({ history, weeks }) => {
  const buckets = useMemo(() => {
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    const weekday = (now.getDay() + 6) % 7;
    now.setDate(now.getDate() - weekday - (weeks - 1) * 7);
    const start = now.getTime();
    const values = Array.from({ length: weeks }, (_, index) => ({
      label: `Н${index + 1}`,
      volume: 0,
      workouts: 0,
      cardioMinutes: 0
    }));

    history.forEach(workout => {
      const index = Math.floor((workout.endTime - start) / (7 * 86400000));
      if (index < 0 || index >= weeks) return;
      values[index].volume += workout.totalVolumeKg;
      values[index].workouts += 1;
      values[index].cardioMinutes += (workout.totalCardioSeconds || 0) / 60;
    });
    return values;
  }, [history, weeks]);

  const max = Math.max(1, ...buckets.map(b => b.volume));
  const peakTons = Math.max(0, ...buckets.map(b => b.volume)) / 1000;
  const width = 320;
  const height = 114;
  const gap = 5;
  const barWidth = (width - gap * (weeks + 1)) / weeks;

  return (
    <div className="surface-panel p-4 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-bold text-forge-text">Тренд объёма</p>
          <p className="text-xs text-muted mt-0.5">Тоннаж по неделям · кардио ниже</p>
        </div>
        {peakTons > 0 && (
          <span className="surface-inset px-2 py-1 font-mono text-[11px] font-bold text-accent tabular-nums shrink-0">
            Пик: {peakTons.toFixed(1)} т
          </span>
        )}
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-28" role="img" aria-label={`Тренировочный объём за ${weeks} недель`}>
        <line x1="0" y1="8" x2={width} y2="8" stroke="var(--grid-rule)" strokeDasharray="2 3" />
        <line x1="0" y1="43" x2={width} y2="43" stroke="var(--grid-rule)" strokeDasharray="2 3" />
        {buckets.map((bucket, index) => {
          const x = gap + index * (barWidth + gap);
          const barHeight = bucket.volume ? Math.max(4, (bucket.volume / max) * 70) : 2;
          const y = 78 - barHeight;
          return (
            <g key={index}>
              <rect x={x} y={y} width={barWidth} height={barHeight} rx="2" fill={bucket.volume ? 'var(--accent)' : 'var(--border-subtle)'} />
              <text x={x + barWidth / 2} y="96" fill="var(--text-secondary)" fontFamily="var(--font-sans)" fontSize={weeks > 8 ? '9.5' : '11'} textAnchor="middle">{bucket.label}</text>
              <text x={x + barWidth / 2} y="110" fill="var(--text-muted)" fontFamily="var(--font-sans)" fontSize={weeks > 8 ? '9.5' : '11'} textAnchor="middle">{weeks > 8 ? `${bucket.workouts}` : `${bucket.workouts} тр.`}</text>
            </g>
          );
        })}
        <line x1="0" y1="79" x2={width} y2="79" stroke="var(--border-subtle)" />
      </svg>
      <div className="flex items-center justify-between text-xs border-t border-[var(--border-subtle)] pt-2">
        <span className="text-muted">Кардио за период</span>
        <span className="font-mono font-bold text-forge-text tabular-nums">{Math.round(buckets.reduce((sum, b) => sum + b.cardioMinutes, 0))} мин</span>
      </div>
    </div>
  );
};
