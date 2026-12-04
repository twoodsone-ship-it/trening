import React, { useState } from 'react';
import { X, Calculator, Check, AlertTriangle } from 'lucide-react';
import { cn } from '../utils/cn';
import { calculatePlates, STANDARD_PLATES, sanitizeNumber } from '../utils/workoutMath';
import { useDialogA11y } from '../hooks/useDialogA11y';

interface PlateCalculatorModalProps {
  initialWeight?: number;
  barWeight?: number;
  isOpen: boolean;
  onClose: () => void;
}

const AVAILABLE_PLATES = STANDARD_PLATES;

/** Raw iron weight plate styles */
const PLATE_COLORS: Record<number, { bg: string; text: string; border: string }> = {
  25: { bg: 'bg-[#2C201C]', text: 'text-[#F2EFE9]', border: 'border-[#FF5A1F]' },
  20: { bg: 'bg-[#24231F]', text: 'text-[#F2EFE9]', border: 'border-[#57544B]' },
  15: { bg: 'bg-[#27231B]', text: 'text-[#E2B878]', border: 'border-[#736243]' },
  10: { bg: 'bg-[#1F1F1C]', text: 'text-[#D6D5D0]', border: 'border-[#48463E]' },
  5: { bg: 'bg-[#302F2A]', text: 'text-[#F2EFE9]', border: 'border-[#636057]' },
  2.5: { bg: 'bg-[#1A1A17]', text: 'text-[#C8C3B8]', border: 'border-[#3A3932]' },
  1.25: { bg: 'bg-[#161613]', text: 'text-[#948F84]', border: 'border-[#2B2A24]' },
  0.5: { bg: 'bg-[#161613]', text: 'text-[#948F84]', border: 'border-[#2B2A24]' }
};

export const PlateCalculatorModal: React.FC<PlateCalculatorModalProps> = ({
  initialWeight = 80,
  barWeight = 20,
  isOpen,
  onClose
}) => {
  const [targetWeight, setTargetWeight] = useState<number>(initialWeight);
  const [barbellWeight, setBarbellWeight] = useState<number>(barWeight);

  const { containerRef, dialogProps } = useDialogA11y({
    isOpen,
    onClose,
    titleId: 'plate-calc-title'
  });

  if (!isOpen) return null;

  const weightPerSide = Math.max(0, (targetWeight - barbellWeight) / 2);
  const calculation = calculatePlates(targetWeight, barbellWeight, AVAILABLE_PLATES);
  const plateBreakdown = AVAILABLE_PLATES.flatMap(weight => {
    const count = calculation.platesPerSide.filter(plate => plate === weight).length;
    return count ? [{ weight, count }] : [];
  });
  const remainderNotice = calculation.exact ? 0 : targetWeight - calculation.achievableWeight;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-3 bg-forge-base/90 animate-fade-in">
      <div ref={containerRef} {...dialogProps} className="w-full max-w-md surface-panel p-4 sm:p-6 border-2 border-[var(--border-strong)] shadow-[var(--shadow-hard-md)] max-h-[min(92dvh,calc(100dvh-1.5rem))] overflow-y-auto animate-slide-up">
        <div className="flex items-center justify-between pb-3 border-b border-[var(--border-subtle)] gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Calculator className="w-5 h-5 text-accent shrink-0" strokeWidth={1.75} />
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-accent">Инструмент</p>
              <h3 id="plate-calc-title" className="font-display font-extrabold text-lg uppercase text-forge-text leading-tight">Калькулятор блинов</h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-11 h-11 flex items-center justify-center text-muted hover:text-forge-text rounded border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] shrink-0"
            aria-label="Закрыть"
          >
            <X className="w-5 h-5" strokeWidth={1.75} />
          </button>
        </div>

        <div className="my-5 space-y-4">
          <div>
            <label className="block text-xs uppercase tracking-wider text-muted font-semibold mb-1.5">
              Целевой вес штанги (кг)
            </label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                step="0.5"
                min={barbellWeight}
                value={targetWeight}
                onChange={e => setTargetWeight(sanitizeNumber(e.target.value, 1000))}
                className="w-full bg-[var(--bg-surface-inset)] border border-[var(--border-strong)] rounded px-4 py-3 font-mono tabular-nums text-2xl font-bold text-accent focus:outline-none focus:border-accent min-h-[52px]"
              />
              <div className="flex gap-1">
                {[+2.5, +5, +10].map(inc => (
                  <button
                    key={inc}
                    type="button"
                    onClick={() => setTargetWeight(prev => Math.max(barbellWeight, prev + inc))}
                    className="px-2.5 py-3 bg-[var(--bg-surface-elevated)] border border-[var(--border-strong)] rounded text-xs font-mono tabular-nums font-semibold text-forge-text min-h-[52px]"
                  >
                    +{inc}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between text-xs text-muted bg-[var(--bg-surface-inset)] p-3 rounded border border-[var(--border-subtle)] gap-2">
            <span>Вес грифа:</span>
            <div className="flex gap-2">
              {[20, 15, 10].map(w => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setBarbellWeight(w)}
                  className={cn(
                    'px-3 py-2 rounded font-medium font-mono tabular-nums border min-h-[44px]',
                    barbellWeight === w
                      ? 'btn-accent'
                      : 'bg-[var(--bg-surface)] text-muted border-[var(--border-subtle)]'
                  )}
                >
                  {w} кг
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="bg-[var(--bg-surface-inset)] border border-[var(--border-subtle)] rounded p-4 mb-4">
          <div className="flex justify-between items-center mb-3">
            <span className="text-xs uppercase tracking-wider text-muted font-bold">
              Навесить на каждую сторону:
            </span>
            <span className="font-mono text-lg font-bold text-accent tabular-nums">
              {weightPerSide} кг
            </span>
          </div>

          {plateBreakdown.length === 0 ? (
            <p className="text-muted text-sm italic text-center py-2">
              Только пустой гриф ({barbellWeight} кг)
            </p>
          ) : (
            <div className="flex flex-wrap gap-2 justify-center py-2">
              {plateBreakdown.map(p => {
                const color = PLATE_COLORS[p.weight] || { bg: 'bg-[var(--bg-surface-elevated)]', text: 'text-forge-text', border: 'border-[var(--border-strong)]' };
                return (
                  <div
                    key={p.weight}
                    className={cn('flex items-center gap-1.5 px-3 py-1.5 rounded border font-mono tabular-nums font-bold text-sm', color.bg, color.text, color.border)}
                  >
                    <span>{p.weight} кг</span>
                    <span className="text-xs opacity-90">× {p.count}</span>
                  </div>
                );
              })}
            </div>
          )}

          {!calculation.exact && (
            <div className="mt-3 text-xs text-[var(--warning-text)] bg-[var(--warning-bg)] border border-[var(--warning-border)] p-2 rounded text-center flex items-center justify-center gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={1.75} />
              <span>{calculation.error || `Вес недоступен (разница ${remainderNotice.toFixed(2)} кг). Ближайшие варианты: ${calculation.lowerWeight ?? '—'} кг и ${calculation.upperWeight ?? '—'} кг.`}</span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-center gap-1 py-4 px-2 bg-[var(--bg-surface-inset)] rounded border border-[var(--border-subtle)] overflow-x-auto">
          <div className="flex items-center gap-1">
            {plateBreakdown.map(p =>
              Array.from({ length: p.count }).map((_, i) => (
                <div
                  key={`l-${p.weight}-${i}`}
                  style={{ height: `${Math.min(56, 26 + p.weight * 1.2)}px` }}
                  className={cn('w-3 rounded-sm border', PLATE_COLORS[p.weight]?.bg || 'bg-[var(--bg-surface-elevated)]', PLATE_COLORS[p.weight]?.border || 'border-[var(--border-strong)]')}
                  title={`${p.weight} кг`}
                />
              ))
            )}
          </div>

          <div className="w-2.5 h-7 bg-[var(--border-strong)] rounded-sm" />
          <div className="w-24 sm:w-32 h-3 bg-[#3D3B34] rounded-sm flex items-center justify-center text-xs text-forge-text font-mono font-bold select-none tabular-nums">
            {barbellWeight}kg
          </div>
          <div className="w-2.5 h-7 bg-[var(--border-strong)] rounded-sm" />

          <div className="flex items-center gap-1 flex-row-reverse">
            {plateBreakdown.map(p =>
              Array.from({ length: p.count }).map((_, i) => (
                <div
                  key={`r-${p.weight}-${i}`}
                  style={{ height: `${Math.min(56, 26 + p.weight * 1.2)}px` }}
                  className={cn('w-3 rounded-sm border', PLATE_COLORS[p.weight]?.bg || 'bg-[var(--bg-surface-elevated)]', PLATE_COLORS[p.weight]?.border || 'border-[var(--border-strong)]')}
                  title={`${p.weight} кг`}
                />
              ))
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full mt-5 py-3.5 btn-accent font-bold flex items-center justify-center gap-2 min-h-[52px]"
        >
          <Check className="w-5 h-5" strokeWidth={2} /> Готово
        </button>
      </div>
    </div>
  );
};
