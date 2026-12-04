import React, { useMemo, useState } from 'react';
import { Check, X } from 'lucide-react';
import type { DaysPerWeek, GymProfile, ProgramGoal, WorkoutTemplate } from '../types';
import { PROGRAM_GOALS, buildProgramTemplates } from '../data/programBuilder';
import { GYM_PROFILES } from '../utils/equipmentMap';
import { cn } from '../utils/cn';

export type SetupCalibrationChoice = 'none' | 'quick' | 'gym';

interface ProgramSetupFlowProps {
  existingTemplates: WorkoutTemplate[];
  onCancel?: () => void;
  onConfirm: (
    goal: ProgramGoal,
    days: DaysPerWeek,
    gym: GymProfile,
    coreSessions: 0 | 1 | 2 | 3 | 4,
    cardioSessions: number,
    alternateHeavyLight?: boolean,
    calibrationChoice?: SetupCalibrationChoice
  ) => void;
}

const DAYS: DaysPerWeek[] = [2, 3, 4, 5, 6];

export const ProgramSetupFlow: React.FC<ProgramSetupFlowProps> = ({ existingTemplates, onCancel, onConfirm }) => {
  const [goal, setGoal] = useState<ProgramGoal | null>(null);
  const [days, setDays] = useState<DaysPerWeek>(3);
  const [gym, setGym] = useState<GymProfile>('full');
  const [coreSessions, setCoreSessions] = useState<0 | 1 | 2 | 3 | 4>(2);
  const [cardioSessions, setCardioSessions] = useState(2);
  const [alternateHeavyLight, setAlternateHeavyLight] = useState(false);
  const [calibrationChoice, setCalibrationChoice] = useState<SetupCalibrationChoice>('none');
  const preview = useMemo(() => goal ? buildProgramTemplates(goal, days, existingTemplates, gym, Math.min(coreSessions, days) as 0 | 1 | 2 | 3 | 4, Math.min(cardioSessions, days), alternateHeavyLight) : null,
    [goal, days, existingTemplates, gym, coreSessions, cardioSessions, alternateHeavyLight]);

  const selectGoal = (value: ProgramGoal) => {
    setGoal(value);
    setCardioSessions(value === 'cut' ? Math.min(3, days) : value === 'recomp' ? Math.min(2, days) : 0);
  };

  return (
    <div className="fixed inset-0 z-[60] bg-forge-base text-forge-text flex flex-col">
      <div className="flex-1 overflow-y-auto px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-5">
        <div className="max-w-lg mx-auto">
          <header className="flex items-start justify-between gap-3 mb-5">
            <div>
              <p className="text-xs font-bold text-accent uppercase tracking-[0.2em]">IronForge · программа</p>
              <h1 className="font-display text-4xl font-bold uppercase mt-1 leading-none">Выбери свой план</h1>
              <p className="text-sm text-muted mt-2">Цель и частоту можно изменить позже.</p>
            </div>
            {onCancel && <button type="button" onClick={onCancel} className="w-12 h-12 shrink-0 flex items-center justify-center rounded border border-[var(--border-strong)] bg-[var(--bg-surface)]" aria-label="Закрыть"><X strokeWidth={1.75} /></button>}
          </header>

          <section>
            <h2 className="text-xs font-bold uppercase tracking-wider text-muted mb-2">Цель</h2>
            <div className="grid grid-cols-2 gap-2">
              {PROGRAM_GOALS.map(item => (
                <button key={item.id} type="button" onClick={() => selectGoal(item.id)} aria-pressed={goal === item.id}
                  className={cn('min-h-[82px] rounded border p-3 text-left', goal === item.id ? 'border-2 border-accent bg-[var(--accent-surface)]' : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]')}>
                  <span className="block font-bold text-sm">{item.title}</span>
                  <span className="block text-xs text-muted mt-1">{item.subtitle}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="mt-5">
            <h2 className="text-xs font-bold uppercase tracking-wider text-muted mb-2">Тренировок в неделю</h2>
            <div className="grid grid-cols-5 gap-2">
              {DAYS.map(value => <button key={value} type="button" onClick={() => setDays(value)} aria-pressed={days === value}
                className={cn('min-h-[52px] rounded border font-mono tabular-nums text-lg font-bold', days === value ? 'btn-accent' : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-forge-text')}>{value}</button>)}
            </div>
          </section>

          <details className="mt-5 border-y border-[var(--border-subtle)] py-2 group">
            <summary className="min-h-[48px] flex items-center justify-between cursor-pointer list-none font-semibold text-sm">Оборудование, пресс и кардио <span className="text-muted text-xs group-open:hidden">Настроить</span><span className="text-muted text-xs hidden group-open:inline">Скрыть</span></summary>
            <div className="space-y-5 pb-3">
              <div>
                <p className="text-xs text-muted mb-2">Где тренируешься</p>
                <div className="grid grid-cols-3 gap-2">
                  {GYM_PROFILES.map(item => <button key={item.id} type="button" onClick={() => setGym(item.id)} aria-pressed={gym === item.id}
                    className={cn('min-h-[48px] rounded border px-2 text-xs font-bold', gym === item.id ? 'border-2 border-accent bg-[var(--accent-surface)] text-accent' : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-muted')}>{item.title}</button>)}
                </div>
              </div>
              <div>
                <p className="text-xs text-muted mb-2">Пресс / кор · раз в неделю</p>
                <div className="grid grid-cols-5 gap-2">
                  {([0, 1, 2, 3, 4] as const).map(value => <button key={value} type="button" onClick={() => setCoreSessions(value)} aria-pressed={coreSessions === value}
                    className={cn('min-h-[48px] rounded border font-mono tabular-nums', coreSessions === value ? 'border-2 border-accent bg-[var(--accent-surface)] text-accent font-bold' : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-muted')}>{value}</button>)}
                </div>
              </div>
              <div>
                <p className="text-xs text-muted mb-2">Кардио · раз в неделю</p>
                <div className="grid grid-cols-5 gap-2">
                  {[0, 1, 2, 3, 4].map(value => <button key={value} type="button" onClick={() => setCardioSessions(value)} aria-pressed={cardioSessions === value}
                    className={cn('min-h-[48px] rounded border font-mono tabular-nums', cardioSessions === value ? 'border-2 border-accent bg-[var(--accent-surface)] text-accent font-bold' : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-muted')}>{value}</button>)}
                </div>
              </div>
              <div className="flex items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-forge-text">Чередовать тяжёлые/лёгкие дни</p>
                  <p className="text-xs text-muted">Тяжёлая (3–6 повт.) и лёгкая (10–15 повт.) по очереди</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={alternateHeavyLight}
                  aria-label="Чередовать тяжёлые/лёгкие дни"
                  onClick={() => setAlternateHeavyLight(v => !v)}
                  className="min-h-[44px] min-w-[48px] inline-flex items-center justify-center p-0 bg-transparent border-0 shrink-0 cursor-pointer"
                >
                  <span className={cn('w-12 h-6 rounded-full transition relative block', alternateHeavyLight ? 'bg-accent' : 'bg-[var(--border-strong)]')}>
                    <span
                      className={cn(
                        'w-5 h-5 rounded-full bg-forge-text absolute top-0.5 transition-all block',
                        alternateHeavyLight ? 'right-0.5' : 'left-0.5'
                      )}
                    />
                  </span>
                </button>
              </div>
            </div>
          </details>

          <section className="mt-5">
            <h2 className="text-xs font-bold uppercase tracking-wider text-muted mb-2">Стартовые веса (калибровка)</h2>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'none', title: 'Обычный старт', hint: 'Базовые веса' },
                  { id: 'quick', title: 'Ввести веса', hint: 'За 30 сек' },
                  { id: 'gym', title: 'Тест в зале', hint: '4 упражнения' }
                ] as const
              ).map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setCalibrationChoice(opt.id)}
                  aria-pressed={calibrationChoice === opt.id}
                  className={cn(
                    'min-h-[52px] rounded border p-2.5 text-left transition-colors',
                    calibrationChoice === opt.id
                      ? 'border-2 border-accent bg-[var(--accent-surface)] text-forge-text'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-muted hover:text-forge-text'
                  )}
                >
                  <p className="text-xs font-bold leading-tight">{opt.title}</p>
                  <p className="text-xs text-muted mt-0.5 leading-tight">{opt.hint}</p>
                </button>
              ))}
            </div>
          </section>

          {preview && <div className="mt-5 text-sm">
            <p className="font-bold">{preview.program.title}</p>
            <p className="text-xs text-muted mt-1">Порядок тренировок: {preview.templates.map(t => t.name).join(' → ')}</p>
          </div>}
        </div>
      </div>
      <div className="shrink-0 border-t-2 border-[var(--border-subtle)] bg-forge-base px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <button type="button" disabled={!goal} onClick={() => goal && onConfirm(goal, days, gym, Math.min(coreSessions, days) as 0 | 1 | 2 | 3 | 4, Math.min(cardioSessions, days), alternateHeavyLight, calibrationChoice)}
          className="w-full max-w-lg mx-auto btn-accent min-h-[56px] flex items-center justify-center gap-2 disabled:opacity-35 font-bold uppercase tracking-wide"><Check className="w-5 h-5" strokeWidth={2} /> Выбрать программу</button>
      </div>
    </div>
  );
};
