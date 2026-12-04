import React from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import type { DayType, HeavyLightConfig, ReadinessLevel, WorkoutTemplate } from '../types';
import { useDialogA11y } from '../hooks/useDialogA11y';
import { normalizeHeavyLightConfig } from '../utils/heavyLight';
import { DayTypeBadge, DayTypeSwitcher } from './DayTypeBadge';

interface ReadinessCheckinModalProps {
  template: WorkoutTemplate | null;
  isOpen: boolean;
  dayType?: DayType;
  onChangeDayType?: (dayType: DayType) => void;
  heavyLightConfig?: HeavyLightConfig;
  onClose: () => void;
  onConfirm: (readiness: ReadinessLevel, dayType?: DayType) => void;
}

const OPTIONS: { level: ReadinessLevel; title: string; hint: string; color: string }[] = [
  { level: 'optimal', title: 'В ресурсе', hint: 'Обычная нагрузка', color: 'bg-accent' },
  { level: 'tired', title: 'Немного устал', hint: 'Снизим требование к усилию', color: 'bg-[var(--warning-text)]' },
  { level: 'sleep_deprived', title: 'Сильно устал', hint: 'Уберём 1 подход и снизим нагрузку', color: 'bg-[var(--danger-text)]' }
];

export const ReadinessCheckinModal: React.FC<ReadinessCheckinModalProps> = ({
  template,
  isOpen,
  dayType,
  onChangeDayType,
  heavyLightConfig,
  onClose,
  onConfirm
}) => {
  const { containerRef, dialogProps } = useDialogA11y({
    isOpen,
    onClose,
    titleId: 'readiness-title'
  });

  if (!isOpen || !template || typeof document === 'undefined') return null;

  const modeConfig = dayType ? normalizeHeavyLightConfig(heavyLightConfig)[dayType] : null;

  return createPortal(
    <div className="fixed inset-0 z-[200] flex items-end sm:items-center justify-center bg-forge-base/90 text-forge-text">
      <div ref={containerRef} {...dialogProps} className="w-full max-w-md rounded bg-[var(--bg-surface)] border-2 border-[var(--border-strong)] shadow-[var(--shadow-hard-md)] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <p className="text-xs text-accent font-semibold tabular-nums">{template.name} · {template.exercises.length} упражнений</p>
              {dayType && <DayTypeBadge dayType={dayType} />}
            </div>
            <h2 id="readiness-title" className="font-display text-3xl font-bold uppercase mt-1">Как самочувствие?</h2>
          </div>
          <button type="button" onClick={onClose} className="w-12 h-12 rounded border border-[var(--border-strong)] flex items-center justify-center bg-[var(--bg-surface-elevated)]" aria-label="Закрыть"><X className="w-5 h-5" strokeWidth={1.75} /></button>
        </div>

        {dayType && onChangeDayType && modeConfig && (
          <div className="mt-3 p-3 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-inset)] space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-forge-text">Тип тренировки</span>
              <span className="font-mono text-muted tabular-nums">
                {modeConfig.minReps}–{modeConfig.maxReps} повт. · {modeConfig.percent1RM}% · {modeConfig.restSeconds} с
              </span>
            </div>
            <DayTypeSwitcher value={dayType} onChange={onChangeDayType} />
            {dayType === 'heavy' && (
              <p className="text-xs text-[var(--warning-text)] leading-snug">
                Если чувствуешь сильную усталость, переключи на «Лёгкую» или выбери «Сильно устал» — уберём 1 подход.
              </p>
            )}
          </div>
        )}

        <p className="text-xs text-muted mt-3 mb-5">Выбор поможет подобрать нагрузку. После касания тренировка начнётся.</p>
        <div className="space-y-2">
          {OPTIONS.map(option => (
            <button key={option.level} type="button" onClick={() => onConfirm(option.level, dayType)} className="w-full min-h-[68px] rounded border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-4 text-left flex items-center gap-3 hover:border-accent">
              <span className={`w-2.5 h-2.5 rounded-[2px] shrink-0 ${option.color}`} />
              <span><span className="block font-bold">{option.title}</span><span className="block text-xs text-muted mt-0.5">{option.hint}</span></span>
            </button>
          ))}
        </div>
      </div>
    </div>,
    document.body
  );
};
