import React from 'react';

interface WorkoutProgressRingProps {
  percent: number;
  size?: number;
  stroke?: number;
}

export const WorkoutProgressRing: React.FC<WorkoutProgressRingProps> = ({
  percent,
  size = 40,
  stroke = 3.5
}) => {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (Math.min(100, Math.max(0, percent)) / 100) * circumference;

  return (
    <svg width={size} height={size} className="shrink-0 -rotate-90" aria-hidden>
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth={stroke}
        className="text-[var(--border-strong)]"
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth={stroke}
        strokeLinecap="butt"
        strokeDasharray={circumference}
        strokeDashoffset={offset}
        className="text-accent transition-[stroke-dashoffset] duration-300"
      />
    </svg>
  );
};
