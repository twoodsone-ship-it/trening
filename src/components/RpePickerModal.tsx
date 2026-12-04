import React, { useState } from 'react';
import { Check } from 'lucide-react';
import { cn } from '../utils/cn';
import { soundService } from '../services/audioService';
import { useDialogA11y } from '../hooks/useDialogA11y';

interface RpePickerModalProps {
  isOpen: boolean;
  initialRpe?: number;
  exerciseName: string;
  setLabel: string;
  vibrationEnabled?: boolean;
  onConfirm: (rpe: number) => void;
  onSkip: () => void;
}

const RPE_HINTS: Record<number, string> = {
  6: 'Лёгко · 4+ повт. в запасе (RIR 4+)',
  6.5: 'Легко · 3–4 повт. в запасе',
  7: 'Уверенно · 3 повт. в запасе (RIR 3)',
  7.5: 'Рабоче · 2–3 повт. в запасе',
  8: 'Тяжело · 2 повт. в запасе (RIR 2)',
  8.5: 'Плотно · 1–2 повт. в запасе',
  9: 'Почти отказ · 1 повт. в запасе (RIR 1)',
  9.5: 'Предел · 0–1 повт. в запасе',
  10: 'Отказ · 0 повт. в запасе (RIR 0)'
};

const RPE_SHORT_RIR: Record<number, string> = {
  6: '4+ в зап.',
  7: '3 в зап.',
  8: '2 в зап.',
  9: '1 в зап.',
  10: 'Отказ'
};

export const RpePickerModal: React.FC<RpePickerModalProps> = ({
  isOpen,
  initialRpe = 8,
  exerciseName,
  setLabel,
  vibrationEnabled = true,
  onConfirm,
  onSkip
}) => {
  const [rpe, setRpe] = useState(initialRpe);

  const { containerRef, dialogProps } = useDialogA11y({
    isOpen,
    onClose: onSkip,
    titleId: 'rpe-picker-title'
  });

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-3 bg-forge-base/90 animate-fade-in">
      <div ref={containerRef} {...dialogProps} className="w-full max-w-md surface-panel border-2 border-[var(--border-strong)] p-5 animate-slide-up text-forge-text shadow-[var(--shadow-hard-md)] pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <p className="forge-section-label">{setLabel}</p>
        <h3 id="rpe-picker-title" className="font-display font-bold text-xl uppercase text-forge-text mt-1">{exerciseName}</h3>
        <p className="text-xs text-forge-secondary mt-1">Оцените усилие (RPE) — влияет на Smart Progression</p>

        <div className="mt-4 surface-inset py-3 px-4 text-center">
          <div className="font-mono text-5xl font-black text-accent tabular-nums leading-none">{rpe}</div>
          <p className="text-xs text-forge-secondary mt-1.5 min-h-[1.25rem]">{RPE_HINTS[rpe]}</p>
        </div>

        <input
          type="range"
          min={6}
          max={10}
          step={0.5}
          value={rpe}
          onChange={e => setRpe(Number(e.target.value))}
          className="w-full mt-3 py-3 accent-[#FF5A1F]"
          aria-label="Шкала усилия RPE от 6 до 10"
        />

        <div className="flex justify-between text-xs font-mono text-muted px-0.5 tabular-nums">
          <span>6</span><span>7</span><span>8</span><span>9</span><span>10</span>
        </div>

        <div role="group" aria-label="Быстрый выбор RPE" className="grid grid-cols-5 gap-1.5 mt-3">
          {[6, 7, 8, 9, 10].map(v => {
            const active = Math.round(rpe) === v;
            const barColor = v === 10 ? 'border-b-[var(--danger-border)]' : v === 9 ? 'border-b-[var(--warning-border)]' : v === 8 ? 'border-b-accent' : 'border-b-[var(--light-border)]';
            return (
              <button
                key={v}
                type="button"
                aria-pressed={active}
                onClick={() => setRpe(v)}
                className={cn(
                  'py-2 px-1 text-sm font-bold font-mono tabular-nums min-h-[54px] rounded border flex flex-col items-center justify-center leading-tight',
                  active
                    ? 'btn-accent'
                    : cn('bg-[var(--bg-surface-elevated)] text-forge-secondary border-[var(--border-subtle)] border-b-2', barColor)
                )}
              >
                <span>{v}</span>
                <span className="text-[11px] font-sans font-semibold mt-0.5">{RPE_SHORT_RIR[v]}</span>
              </button>
            );
          })}
        </div>

        <div className="flex gap-2 mt-5">
          <button
            type="button"
            onClick={onSkip}
            className="flex-1 py-3 btn-ghost text-sm min-h-[52px]"
          >
            Пропустить
          </button>
          <button
            type="button"
            onClick={() => {
              soundService.haptic('rpeConfirm', vibrationEnabled);
              onConfirm(rpe);
            }}
            className="flex-[1.4] py-3 text-sm font-bold btn-accent flex items-center justify-center gap-2 min-h-[52px]"
          >
            <Check className="w-4 h-4" strokeWidth={2} aria-hidden="true" /> Сохранить RPE
          </button>
        </div>
      </div>
    </div>
  );
};
