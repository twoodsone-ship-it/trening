import React from 'react';
import { RotateCcw } from 'lucide-react';
import type { DayModeConfig, DayType, HeavyLightConfig } from '../types';
import {
  DAY_TYPE_LABELS,
  DEFAULT_HEAVY_LIGHT_CONFIG,
  HEAVY_LIGHT_BOUNDS,
  normalizeHeavyLightConfig
} from '../utils/heavyLight';
import { cn } from '../utils/cn';

export const DayTypeBadge: React.FC<{
  dayType: DayType;
  className?: string;
}> = ({ dayType, className }) => (
  <span
    className={cn(
      'inline-flex items-center px-2 py-0.5 rounded-[3px] text-xs font-bold uppercase tracking-wider border shrink-0',
      dayType === 'heavy'
        ? 'bg-[var(--heavy-bg)] text-[var(--heavy-text)] border-[var(--heavy-border)]'
        : 'bg-[var(--light-bg)] text-[var(--light-text)] border-[var(--light-border)]',
      className
    )}
  >
    {DAY_TYPE_LABELS[dayType]}
  </span>
);

export const DayTypeSwitcher: React.FC<{
  value: DayType;
  onChange: (next: DayType) => void;
  className?: string;
}> = ({ value, onChange, className }) => (
  <div
    className={cn('grid grid-cols-2 gap-1.5 p-1 rounded-[4px] bg-[var(--bg-surface-inset)] border border-[var(--border-subtle)]', className)}
    role="group"
    aria-label="Тип тренировочного дня"
  >
    {(['heavy', 'light'] as const).map(mode => {
      const active = value === mode;
      return (
        <button
          key={mode}
          type="button"
          aria-pressed={active}
          onClick={() => onChange(mode)}
          className={cn(
            'min-h-[44px] px-3 py-1.5 rounded-[3px] text-xs font-bold uppercase tracking-wider transition-colors border-2',
            active
              ? mode === 'heavy'
                ? 'bg-[var(--heavy-bg)] text-[var(--heavy-text)] border-[var(--heavy-border)]'
                : 'bg-[var(--bg-surface-elevated)] text-[var(--light-text)] border-[var(--light-border)]'
              : 'bg-transparent text-muted border-transparent hover:text-forge-text'
          )}
        >
          {DAY_TYPE_LABELS[mode]}
        </button>
      );
    })}
  </div>
);

type ModeFieldKey = 'minReps' | 'maxReps' | 'percent1RM' | 'restSeconds';
type ModeDraftStrings = Record<DayType, Record<ModeFieldKey, string>>;

function toDraftStrings(config: HeavyLightConfig): ModeDraftStrings {
  return {
    heavy: {
      minReps: String(config.heavy.minReps),
      maxReps: String(config.heavy.maxReps),
      percent1RM: String(config.heavy.percent1RM),
      restSeconds: String(config.heavy.restSeconds)
    },
    light: {
      minReps: String(config.light.minReps),
      maxReps: String(config.light.maxReps),
      percent1RM: String(config.light.percent1RM),
      restSeconds: String(config.light.restSeconds)
    }
  };
}

export const HeavyLightConfigEditor: React.FC<{
  config: HeavyLightConfig;
  onChange: (next: HeavyLightConfig) => void;
}> = ({ config, onChange }) => {
  const safeConfig = normalizeHeavyLightConfig(config);
  const [drafts, setDrafts] = React.useState<ModeDraftStrings>(() => toDraftStrings(safeConfig));

  React.useEffect(() => {
    setDrafts(prev => {
      const next: ModeDraftStrings = { ...prev };
      let changed = false;
      for (const mode of ['heavy', 'light'] as const) {
        for (const field of ['minReps', 'maxReps', 'percent1RM', 'restSeconds'] as const) {
          const parsed = Number.parseInt(prev[mode][field], 10);
          if (parsed !== safeConfig[mode][field] && String(safeConfig[mode][field]) !== prev[mode][field]) {
            next[mode] = { ...next[mode], [field]: String(safeConfig[mode][field]) };
            changed = true;
          }
        }
      }
      return changed ? next : prev;
    });
  }, [
    safeConfig.heavy.minReps,
    safeConfig.heavy.maxReps,
    safeConfig.heavy.percent1RM,
    safeConfig.heavy.restSeconds,
    safeConfig.light.minReps,
    safeConfig.light.maxReps,
    safeConfig.light.percent1RM,
    safeConfig.light.restSeconds
  ]);

  const updateMode = (mode: DayType, patch: Partial<DayModeConfig>) => {
    onChange(
      normalizeHeavyLightConfig({
        ...safeConfig,
        [mode]: {
          ...safeConfig[mode],
          ...patch
        }
      })
    );
  };

  const handleFieldChange = (mode: DayType, field: ModeFieldKey, raw: string, min: number, max: number) => {
    setDrafts(prev => ({
      ...prev,
      [mode]: {
        ...prev[mode],
        [field]: raw
      }
    }));

    if (!/^\d+$/.test(raw)) return;
    const parsed = Number.parseInt(raw, 10);
    if (parsed >= min && parsed <= max) {
      updateMode(mode, { [field]: parsed });
    }
  };

  const handleFieldBlur = (mode: DayType, field: ModeFieldKey, fallback: number) => {
    const raw = drafts[mode][field].trim();
    const parsed = Number.parseInt(raw, 10);
    const nextConfig = normalizeHeavyLightConfig({
      ...safeConfig,
      [mode]: {
        ...safeConfig[mode],
        [field]: Number.isFinite(parsed) ? parsed : fallback
      }
    });
    onChange(nextConfig);
    setDrafts(toDraftStrings(nextConfig));
  };

  return (
    <div className="space-y-3">
      {(['heavy', 'light'] as const).map(mode => {
        const cfg = safeConfig[mode];
        const bounds = HEAVY_LIGHT_BOUNDS[mode];
        const isHeavy = mode === 'heavy';

        return (
          <div
            key={mode}
            className={cn(
              'surface-inset p-3 space-y-2.5 border-l-4',
              isHeavy ? 'border-l-[var(--heavy-border)]' : 'border-l-[var(--light-border)]'
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <DayTypeBadge dayType={mode} />
              <span className="text-xs text-muted font-mono tabular-nums">
                норма: {bounds.minReps}–{bounds.maxReps} повт. · {bounds.minPercent1RM}–{bounds.maxPercent1RM}%
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <label className="space-y-1">
                <span className="text-muted block">Мин. повторений</span>
                <input
                  type="number"
                  min={1}
                  max={40}
                  value={drafts[mode].minReps}
                  onChange={e => handleFieldChange(mode, 'minReps', e.target.value, 1, 40)}
                  onBlur={() => handleFieldBlur(mode, 'minReps', bounds.minReps)}
                  className="w-full min-h-[44px] rounded bg-[var(--bg-surface)] border border-[var(--border-strong)] px-3 font-mono tabular-nums text-forge-text"
                />
              </label>
              <label className="space-y-1">
                <span className="text-muted block">Макс. повторений</span>
                <input
                  type="number"
                  min={cfg.minReps}
                  max={60}
                  value={drafts[mode].maxReps}
                  onChange={e => handleFieldChange(mode, 'maxReps', e.target.value, cfg.minReps, 60)}
                  onBlur={() => handleFieldBlur(mode, 'maxReps', bounds.maxReps)}
                  className="w-full min-h-[44px] rounded bg-[var(--bg-surface)] border border-[var(--border-strong)] px-3 font-mono tabular-nums text-forge-text"
                />
              </label>
              <label className="space-y-1">
                <span className="text-muted block">% от e1RM ({bounds.minPercent1RM}–{bounds.maxPercent1RM}%)</span>
                <input
                  type="number"
                  min={30}
                  max={100}
                  value={drafts[mode].percent1RM}
                  onChange={e => handleFieldChange(mode, 'percent1RM', e.target.value, 30, 100)}
                  onBlur={() => handleFieldBlur(mode, 'percent1RM', isHeavy ? 85 : 65)}
                  className="w-full min-h-[44px] rounded bg-[var(--bg-surface)] border border-[var(--border-strong)] px-3 font-mono tabular-nums text-forge-text"
                />
              </label>
              <label className="space-y-1">
                <span className="text-muted block">Отдых, с ({bounds.minRestSeconds}–{bounds.maxRestSeconds})</span>
                <input
                  type="number"
                  min={15}
                  max={600}
                  step={5}
                  value={drafts[mode].restSeconds}
                  onChange={e => handleFieldChange(mode, 'restSeconds', e.target.value, 15, 600)}
                  onBlur={() => handleFieldBlur(mode, 'restSeconds', isHeavy ? 165 : 75)}
                  className="w-full min-h-[44px] rounded bg-[var(--bg-surface)] border border-[var(--border-strong)] px-3 font-mono tabular-nums text-forge-text"
                />
              </label>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="text-xs text-muted">Подходов ({bounds.minSets}–{bounds.maxSets})</span>
              <div className="flex gap-1">
                {[bounds.minSets, bounds.minSets + 1, bounds.maxSets].map(count => (
                  <button
                    key={count}
                    type="button"
                    onClick={() => updateMode(mode, { targetSets: count })}
                    className={cn(
                      'min-w-[44px] min-h-[44px] rounded border font-mono tabular-nums text-xs font-bold',
                      cfg.targetSets === count
                        ? 'btn-accent'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-muted'
                    )}
                  >
                    {count}
                  </button>
                ))}
              </div>
            </div>
          </div>
        );
      })}

      <button
        type="button"
        onClick={() => {
          const resetConfig = normalizeHeavyLightConfig(DEFAULT_HEAVY_LIGHT_CONFIG);
          onChange(resetConfig);
          setDrafts(toDraftStrings(resetConfig));
        }}
        className="w-full min-h-[44px] rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-xs font-semibold text-muted hover:text-forge-text flex items-center justify-center gap-1.5"
      >
        <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} /> Сбросить к стандартным диапазонам
      </button>
    </div>
  );
};
