import React, { Suspense, lazy, useMemo, useState } from 'react';
import { Clock, Dumbbell, Play, RefreshCw, AlertTriangle, Target, Sparkles, ChevronRight } from 'lucide-react';
import type {
  ActiveProgram,
  CompletedWorkout,
  DayType,
  DaysPerWeek,
  GymProfile,
  HeavyLightConfig,
  ProgramGoal,
  ReadinessLevel,
  WorkoutTemplate
} from '../types';
import type { AppSettings } from '../types';
import { getLocalStorageUsage, LOCALSTORAGE_BUDGET_BYTES } from '../services/storageService';
import {
  PROGRAM_GOALS,
  estimateWorkoutMinutes,
  getEffectiveProgramCycle,
  pickTodaysTemplate
} from '../data/programBuilder';
import { workoutsThisWeek } from '../utils/streak';
import { analyzeProgramHealth } from '../utils/programAdaptation';
import { normalizeHeavyLightConfig, pickNextDayType } from '../utils/heavyLight';
import { getFrequentSwapSuggestion, getRecentBreakDays } from '../utils/workoutNotes';
import type { AiCoachApplyResult, AiCoachPreviewResult } from '../utils/aiCoachSync';
import { DayTypeBadge, DayTypeSwitcher } from './DayTypeBadge';
import { ProgramSetupFlow } from './ProgramSetupFlow';
import type { CalibrationInput } from '../utils/calibration';
import { cn } from '../utils/cn';

const AiReviewModal = lazy(() =>
  import('./AiReviewModal').then(m => ({ default: m.AiReviewModal }))
);
const ReadinessCheckinModal = lazy(() =>
  import('./ReadinessCheckinModal').then(m => ({ default: m.ReadinessCheckinModal }))
);
const ProgramEditorModal = lazy(() =>
  import('./ProgramEditorModal').then(m => ({ default: m.ProgramEditorModal }))
);
const QuickCalibrationModal = lazy(() =>
  import('./QuickCalibrationModal').then(m => ({ default: m.QuickCalibrationModal }))
);

interface HomeViewProps {
  templates: WorkoutTemplate[];
  history: CompletedWorkout[];
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => void;
  onOpenHeavyLightSettings?: () => void;
  activeProgram: ActiveProgram | null;
  onApplyProgram: (goal: ProgramGoal, days: DaysPerWeek, gym: GymProfile, coreSessions?: 0 | 1 | 2 | 3 | 4, cardioSessions?: number, alternateHeavyLight?: boolean) => void;
  onStartWorkout: (template: WorkoutTemplate, readiness: ReadinessLevel, dayType?: DayType, options?: { applyBreakIntro?: boolean }) => void;
  onSaveProgram: (templates: WorkoutTemplate[], program: ActiveProgram, heavyLightConfig?: HeavyLightConfig, heavyCompoundOnly?: boolean) => void;
  onStartCalibration?: (gymProfile?: GymProfile) => void;
  onApplyQuickCalibration?: (inputs: CalibrationInput[], overwriteExisting?: boolean, dumbbellStepKg?: 1 | 2 | 2.5) => number;
  onSetDeloadOverride?: (action: 'force' | 'skip' | 'auto') => void;
  onPreviewAiCoach?: (rawReplyText: string) => { preview: AiCoachPreviewResult | null; error: string | null };
  onApplyAiCoach?: (rawReplyText: string, selectedIds?: Set<string>) => AiCoachApplyResult | null;
  onUndoAiCoach?: () => { restored: boolean; remainingBackups: number; summaryLabel?: string };
  aiCoachBackupCount?: number;
  onConfirmPermanentSwap?: (fromId: string, toId: string) => void;
  onDismissPermanentSwap?: (fromId: string) => void;
  /** Hide bottom nav while program wizard / start modals are open */
  onSetupVisibilityChange?: (open: boolean) => void;
  hasActiveWorkout?: boolean;
}

export const HomeView: React.FC<HomeViewProps> = ({
  templates,
  history,
  settings,
  onUpdateSettings,
  onOpenHeavyLightSettings,
  activeProgram,
  onApplyProgram,
  onStartWorkout,
  onSaveProgram,
  onStartCalibration,
  onApplyQuickCalibration,
  onSetDeloadOverride,
  onPreviewAiCoach,
  onApplyAiCoach,
  onUndoAiCoach,
  aiCoachBackupCount = 0,
  onConfirmPermanentSwap,
  onDismissPermanentSwap,
  onSetupVisibilityChange,
  hasActiveWorkout = false
}) => {
  // Only force setup when user taps «Сменить» — otherwise show wizard iff no saved program
  const [forceSetup, setForceSetup] = useState(false);
  const setupOpen = forceSetup || !activeProgram;
  const [checkinTemplate, setCheckinTemplate] = useState<WorkoutTemplate | null>(null);
  const [dismissedAdviceId, setDismissedAdviceId] = useState<string | null>(null);
  const [programEditorOpen, setProgramEditorOpen] = useState(false);
  const [quickCalibrationOpen, setQuickCalibrationOpen] = useState(false);
  const [aiCoachOpen, setAiCoachOpen] = useState(false);
  const [applyBreakIntro, setApplyBreakIntro] = useState(true);
  const [calibrationNotice, setCalibrationNotice] = useState<string | null>(null);
  const [manualDayType, setManualDayType] = useState<DayType | null>(null);
  const overlayOpen = setupOpen || !!checkinTemplate || programEditorOpen || quickCalibrationOpen || aiCoachOpen;

  React.useEffect(() => {
    onSetupVisibilityChange?.(overlayOpen);
  }, [overlayOpen, onSetupVisibilityChange]);

  const nextTemplate = useMemo(
    () => pickTodaysTemplate(templates, activeProgram, history),
    [templates, activeProgram, history]
  );

  const autoDayType = useMemo(
    () => pickNextDayType(activeProgram, history),
    [activeProgram, history]
  );

  const advice = useMemo(
    () => analyzeProgramHealth(activeProgram, history),
    [activeProgram, history]
  );

  const weekCount = useMemo(() => workoutsThisWeek(history), [history]);
  const showBackupReminder = useMemo(() => {
    const storageBytes = typeof localStorage !== 'undefined' ? getLocalStorageUsage(localStorage) : 0;
    return (
      history.length > 0 &&
      ((!settings.lastBackupAt || Date.now() - settings.lastBackupAt > 14 * 86400000) ||
        storageBytes / LOCALSTORAGE_BUDGET_BYTES > 0.7) &&
      (!settings.reminderDismissedAt || Date.now() - settings.reminderDismissedAt > 7 * 86400000)
    );
  }, [history.length, settings.lastBackupAt, settings.reminderDismissedAt]);
  const goalMeta = PROGRAM_GOALS.find(g => g.id === activeProgram?.goal);
  const cycle = activeProgram ? getEffectiveProgramCycle(activeProgram, history) : null;
  const breakDays = useMemo(() => getRecentBreakDays(history), [history]);
  const frequentSwap = useMemo(() => getFrequentSwapSuggestion(activeProgram, templates), [activeProgram, templates]);
  const programHistory = useMemo(() => {
    if (!activeProgram) return [];
    const startedAt = new Date(activeProgram.startedAt).getTime();
    return history
      .filter(h => (activeProgram.templateIds.includes(h.templateId) || h.workoutMode === 'calibration') && (!Number.isFinite(startedAt) || h.endTime >= startedAt))
      .sort((a, b) => b.endTime - a.endTime);
  }, [activeProgram, history]);

  const lastProgramWorkoutId = programHistory[0]?.id;
  React.useEffect(() => {
    setManualDayType(null);
  }, [activeProgram?.alternateHeavyLight, lastProgramWorkoutId]);

  const effectiveDayType: DayType | undefined = activeProgram?.alternateHeavyLight
    ? (manualDayType ?? autoDayType ?? 'heavy')
    : undefined;
  const effectiveModeConfig = effectiveDayType
    ? normalizeHeavyLightConfig(settings.heavyLightConfig)[effectiveDayType]
    : null;

  const beginFlow = (t: WorkoutTemplate) => {
    // Hide nav immediately so the start dialog stays clear of it.
    onSetupVisibilityChange?.(true);
    setCheckinTemplate(t);
  };

  const mins = useMemo(
    () => (nextTemplate ? estimateWorkoutMinutes(nextTemplate, effectiveDayType, settings.heavyLightConfig) : 0),
    [nextTemplate, effectiveDayType, settings.heavyLightConfig]
  );

  if (setupOpen) {
    return (
      <ProgramSetupFlow
        existingTemplates={templates}
        alternateHeavyLight={activeProgram?.alternateHeavyLight ?? settings.alternateHeavyLightDefault}
        onOpenHeavyLightSettings={onOpenHeavyLightSettings}
        onCancel={activeProgram ? () => setForceSetup(false) : undefined}
        onConfirm={(goal, days, gym, coreSessions, cardioSessions, alternateHeavyLight, calibrationChoice) => {
          onApplyProgram(goal, days, gym, coreSessions, cardioSessions, alternateHeavyLight);
          setForceSetup(false);
          if (calibrationChoice === 'quick') {
            setQuickCalibrationOpen(true);
          } else if (calibrationChoice === 'gym') {
            onStartCalibration?.(gym);
          }
        }}
      />
    );
  }

  const showAdvice = advice?.severity === 'warning' && advice.id !== dismissedAdviceId ? advice : null;
  const daysPerWeek = activeProgram?.daysPerWeek || 3;

  return (
    <div
      className="home-view-shell max-w-lg md:max-w-[720px] mx-auto px-5 pt-[max(1.25rem,env(safe-area-inset-top))] text-forge-text animate-home-enter"
      style={{
        paddingBottom: hasActiveWorkout
          ? 'calc(var(--bottom-nav-height, 5rem) + 1.5rem)'
          : 'calc(var(--bottom-nav-height, 5rem) + 6rem)'
      }}
    >
      {showBackupReminder && (
        <div role="status" aria-live="polite" className="mb-3 flex items-center gap-2 rounded border border-[var(--warning-border)] rail-warning bg-[var(--warning-bg)] p-3 text-xs text-[var(--warning-text)]">
          <span className="flex-1">Пора скачать резервную копию тренировок в настройках.</span>
          <button type="button" className="min-h-[44px] min-w-[44px] rounded" aria-label="Скрыть напоминание" onClick={() => onUpdateSettings({ ...settings, reminderDismissedAt: Date.now() })}>×</button>
        </div>
      )}
      {calibrationNotice && (
        <div role="status" aria-live="polite" className="mb-3 flex items-center gap-2 rounded border-2 border-accent bg-[var(--accent-surface)] p-3 text-xs text-accent">
          <span className="flex-1 font-semibold">{calibrationNotice}</span>
          <button type="button" className="min-h-[44px] min-w-[44px] rounded" aria-label="Скрыть уведомление" onClick={() => setCalibrationNotice(null)}>×</button>
        </div>
      )}
      <header className="pt-2 pb-4 space-y-2.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="forge-eyebrow">IronForge · пульт</p>
            <h1 className="font-display text-3xl sm:text-4xl leading-[0.98] font-bold mt-1.5 tracking-tight uppercase">
              {activeProgram?.title || 'Следующая тренировка'}
            </h1>
          </div>
          <div className="shrink-0 surface-inset px-2.5 py-1.5 text-right">
            <p className="forge-section-label">Неделя</p>
            <p className="font-mono text-base font-black text-accent tabular-nums leading-tight">
              {weekCount}/{daysPerWeek}
            </p>
          </div>
        </div>
        <div
          className="flex items-center gap-1"
          role="img"
          aria-label={`Выполнено ${weekCount} из ${daysPerWeek} тренировок на этой неделе`}
        >
          {Array.from({ length: daysPerWeek }).map((_, idx) => (
            <span
              key={idx}
              className={cn(
                'h-1.5 flex-1 rounded-[1px]',
                idx < weekCount ? 'bg-accent' : 'bg-[var(--border-subtle)]'
              )}
            />
          ))}
        </div>
      </header>

      {showAdvice && (
        <div
          className={cn(
            'mb-4 p-4 rounded border',
            showAdvice.severity === 'warning'
              ? 'border-[var(--warning-border)] rail-warning bg-[var(--warning-bg)]'
              : 'border-accent rail-accent bg-[var(--accent-surface)]'
          )}
        >
          <div className="flex gap-2.5 items-start">
            <AlertTriangle strokeWidth={1.75} className={cn('w-4 h-4 mt-0.5 shrink-0', showAdvice.severity === 'warning' ? 'text-[var(--warning-text)]' : 'text-accent')} aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="font-bold text-sm">{showAdvice.title}</p>
              <p className="text-xs text-forge-secondary mt-1 leading-relaxed">{showAdvice.message}</p>
              <div className="flex flex-wrap gap-2 mt-3">
                {showAdvice.suggestedDaysPerWeek && activeProgram && (
                  <button
                    type="button"
                    onClick={() => {
                      onApplyProgram(
                        activeProgram.goal,
                        showAdvice.suggestedDaysPerWeek!,
                        activeProgram.gymProfile || 'full',
                        activeProgram.coreSessionsPerWeek ?? 2,
                        Math.min(activeProgram.cardioSessionsPerWeek ?? 0, showAdvice.suggestedDaysPerWeek!),
                        activeProgram.alternateHeavyLight
                      );
                      setDismissedAdviceId(showAdvice.id);
                    }}
                    className="min-h-[44px] px-3 py-1.5 btn-accent text-xs font-bold"
                  >
                    {showAdvice.actionLabel}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDismissedAdviceId(showAdvice.id)}
                  className="min-h-[44px] px-3 py-1.5 btn-secondary text-xs text-forge-secondary"
                >
                  {showAdvice.suggestedDaysPerWeek ? 'Позже' : showAdvice.actionLabel}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <section className="surface-hero p-4 sm:p-5 mb-5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <p className="forge-section-label text-accent">
            {hasActiveWorkout ? 'Сессия уже запущена' : 'Следующая тренировка'}
          </p>
          {effectiveDayType && <DayTypeBadge dayType={effectiveDayType} />}
        </div>
        <h2 className="font-display text-3xl sm:text-[2.125rem] font-bold mt-1.5 tracking-tight leading-[0.98] uppercase">
          {nextTemplate?.name || 'План пока пуст'}
        </h2>
        <p className="text-sm text-forge-secondary mt-1.5 leading-snug">
          {nextTemplate ? nextTemplate.description : 'Добавьте тренировку в настройках программы.'}
        </p>

        {nextTemplate && (
          <div className="grid grid-cols-3 gap-2 mt-4">
            <div className="surface-inset px-2.5 py-2">
              <p className="forge-section-label flex items-center gap-1">
                <Dumbbell className="w-3 h-3 text-accent shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>Упр.</span>
              </p>
              <p className="font-mono text-lg font-black text-forge-text tabular-nums mt-0.5">
                {nextTemplate.exercises.length}
              </p>
            </div>
            <div className="surface-inset px-2.5 py-2">
              <p className="forge-section-label flex items-center gap-1">
                <Clock className="w-3 h-3 text-accent shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>Время</span>
              </p>
              <p className="font-mono text-lg font-black text-forge-text tabular-nums mt-0.5">
                ~{mins}<span className="text-xs font-normal text-muted ml-0.5">м</span>
              </p>
            </div>
            <div className="surface-inset px-2.5 py-2">
              <p className="forge-section-label">Цикл</p>
              <p className="font-mono text-lg font-black text-forge-text tabular-nums mt-0.5">
                {cycle ? `${cycle.week}/4` : '—'}
              </p>
            </div>
          </div>
        )}

        {effectiveDayType && effectiveModeConfig && (
          <div className="mt-3 space-y-2">
            <DayTypeSwitcher value={effectiveDayType} onChange={setManualDayType} />
            <p className="text-xs text-muted font-mono tabular-nums">
              {effectiveModeConfig.targetSets} подх. · {effectiveModeConfig.minReps}–{effectiveModeConfig.maxReps} повт. · {effectiveModeConfig.percent1RM}% от e1RM · отдых {effectiveModeConfig.restSeconds} с
            </p>
          </div>
        )}

        {nextTemplate && nextTemplate.exercises.length > 0 && (
          <div className="mt-4 surface-inset p-3 space-y-1.5">
            <p className="forge-section-label">Состав сессии</p>
            <ul className="divide-y divide-[var(--border-subtle)] text-xs">
              {nextTemplate.exercises.slice(0, 4).map((ex, idx) => (
                <li key={ex.id} className="py-1.5 flex items-center justify-between gap-2">
                  <span className="text-forge-text font-medium truncate">
                    <span className="font-mono text-muted mr-1.5 tabular-nums">{idx + 1}.</span>
                    {ex.name}
                  </span>
                  <span className="font-mono text-muted shrink-0 tabular-nums">
                    {ex.trackingMode === 'duration'
                      ? `${ex.targetSets}×${Math.round((ex.defaultDurationSeconds || 30) / 60)}м`
                      : ex.currentWeight > 0
                        ? `${ex.currentWeight} кг · ${ex.targetSets}×${ex.minReps}–${ex.maxReps}`
                        : `${ex.targetSets}×${ex.minReps}–${ex.maxReps}`}
                  </span>
                </li>
              ))}
            </ul>
            {nextTemplate.exercises.length > 4 && (
              <p className="text-[11px] font-mono text-muted pt-0.5">
                + ещё {nextTemplate.exercises.length - 4} упр.
              </p>
            )}
          </div>
        )}

        {activeProgram?.coachSummaryNote && (
          <div className="mt-3 p-2.5 surface-inset rail-accent text-xs text-forge-text leading-snug">
            <span className="font-mono font-bold text-accent uppercase tracking-wider mr-1.5">ИИ-тренер:</span>
            <span>{activeProgram.coachSummaryNote}</span>
          </div>
        )}
      </section>

      {breakDays != null && (
        <div className="mb-4 p-3.5 rounded border border-[var(--warning-border)] rail-warning bg-[var(--warning-bg)] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-bold text-[var(--warning-text)]">Перерыв {breakDays} дн. — втяжная неделя</p>
            <p className="text-xs text-forge-secondary mt-0.5 leading-snug">Снизим рабочий вес на ~15% на сегодня для безопасного возврата.</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={applyBreakIntro}
            aria-label="Начать мягко (−15%)"
            onClick={() => setApplyBreakIntro(v => !v)}
            className="min-h-[44px] min-w-[48px] inline-flex items-center justify-center p-0 bg-transparent border-0 shrink-0 cursor-pointer"
          >
            <span className="forge-switch-track" data-checked={applyBreakIntro}>
              <span className="forge-switch-thumb" />
            </span>
          </button>
        </div>
      )}

      {frequentSwap && onConfirmPermanentSwap && (
        <div className="mb-4 p-3.5 surface-card rail-accent space-y-2.5">
          <p className="text-xs font-bold text-forge-text leading-snug">
            Вы меняли «{frequentSwap.fromName}» → «{frequentSwap.toName}» уже {frequentSwap.count} раза подряд. Закрепить замену в плане?
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onConfirmPermanentSwap(frequentSwap.fromId, frequentSwap.toId)}
              className="min-h-[44px] px-3 btn-accent text-xs font-bold"
            >
              Закрепить в программе
            </button>
            <button
              type="button"
              onClick={() => onDismissPermanentSwap?.(frequentSwap.fromId)}
              className="min-h-[44px] px-3 btn-ghost text-xs font-semibold"
            >
              Оставить как было
            </button>
          </div>
        </div>
      )}

      {programHistory[0] && (
        <p className="text-xs text-muted mb-4 flex items-center gap-2 flex-wrap">
          <span>Прошлая: {programHistory[0].templateName} · {new Date(programHistory[0].endTime).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}</span>
          {programHistory[0].dayType && <DayTypeBadge dayType={programHistory[0].dayType} />}
        </p>
      )}

      <details className="group surface-panel px-4 py-1">
        <summary className="min-h-[48px] flex items-center justify-between cursor-pointer font-bold text-sm text-forge-text list-none">
          <span>План, инструменты и журнал</span>
          <span className="font-mono text-xs uppercase tracking-wider text-accent group-open:hidden">Открыть</span>
          <span className="font-mono text-xs uppercase tracking-wider text-muted hidden group-open:inline">Скрыть</span>
        </summary>
        <div className="pt-2 pb-4 space-y-4 border-t border-[var(--border-subtle)]">
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="min-w-0">
              <p className="font-bold text-sm truncate">{activeProgram?.title}</p>
              <p className="text-xs text-muted tabular-nums">{goalMeta?.subtitle} · {activeProgram?.daysPerWeek}× в неделю</p>
            </div>
            <div className="flex gap-2 shrink-0">
              <button type="button" onClick={() => setProgramEditorOpen(true)} className="min-h-[44px] px-3 btn-secondary text-xs">Изменить</button>
              <button type="button" onClick={() => setForceSetup(true)} className="min-h-[44px] px-3 btn-ghost text-xs flex items-center gap-1"><RefreshCw className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" /> Сменить</button>
            </div>
          </div>
          {(onApplyQuickCalibration || onStartCalibration) && (
            <div className="surface-inset p-3.5 space-y-2.5">
              <div className="flex items-center gap-2">
                <Target className="w-4 h-4 text-accent shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <p className="forge-section-label text-forge-text">Калибровка стартовых весов</p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {onApplyQuickCalibration && (
                  <button
                    type="button"
                    onClick={() => setQuickCalibrationOpen(true)}
                    className="min-h-[44px] px-3 btn-secondary text-xs"
                  >
                    Быстрая калибровка
                  </button>
                )}
                {onStartCalibration && (
                  <button
                    type="button"
                    onClick={() => onStartCalibration(activeProgram?.gymProfile || settings.gymProfile)}
                    className="min-h-[44px] px-3 rounded border-2 border-accent bg-[var(--accent-surface)] text-xs font-bold text-accent"
                  >
                    Калибровка в зале
                  </button>
                )}
              </div>
            </div>
          )}
          {cycle && (
            <div className="surface-inset p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="forge-section-label text-forge-text">Месячный цикл · {cycle.week}/4</p>
                <span className="text-xs font-mono text-accent">{cycle.title}</span>
              </div>
              <div className="grid grid-cols-4 gap-1" aria-hidden="true">
                {[1, 2, 3, 4].map(w => (
                  <span
                    key={w}
                    className={cn(
                      'h-1.5 rounded-[1px]',
                      w <= cycle.week
                        ? w === 4
                          ? 'bg-[var(--calibration-border)]'
                          : 'bg-accent'
                        : 'bg-[var(--border-subtle)]'
                    )}
                  />
                ))}
              </div>
              <p className="text-xs text-muted">{cycle.description}</p>
              {onSetDeloadOverride && (
                <div className="flex flex-wrap gap-2">
                  {cycle.phase !== 'deload' && (
                    <button
                      type="button"
                      onClick={() => onSetDeloadOverride('force')}
                      className="min-h-[44px] px-3 btn-secondary text-xs"
                    >
                      Сделать разгрузку сейчас
                    </button>
                  )}
                  {cycle.week === 4 && activeProgram?.deloadOverride !== 'skip' && (
                    <button
                      type="button"
                      onClick={() => onSetDeloadOverride('skip')}
                      className="min-h-[44px] px-3 btn-secondary text-xs"
                    >
                      Пропустить разгрузку
                    </button>
                  )}
                  {activeProgram?.deloadOverride && activeProgram.deloadOverrideBlock === cycle.block && (
                    <button
                      type="button"
                      onClick={() => onSetDeloadOverride('auto')}
                      className="min-h-[44px] px-3 btn-ghost text-xs"
                    >
                      Вернуть по плану
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
          {onApplyAiCoach && (
            <div className="surface-inset p-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-forge-text flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-accent shrink-0" strokeWidth={1.75} aria-hidden="true" /> Ответ ИИ-тренера
                </p>
                <p className="text-xs text-muted">Превью и применение JSON-правок</p>
              </div>
              <button
                type="button"
                onClick={() => setAiCoachOpen(true)}
                className="min-h-[44px] px-3 rounded border border-accent bg-[var(--accent-surface)] text-xs font-bold text-accent shrink-0"
              >
                Вставить JSON
              </button>
            </div>
          )}

          <section className="pt-1">
            <p className="forge-section-label mb-2.5">Когда тренировался</p>
            {programHistory.length === 0 ? (
              <p className="text-xs text-muted border-y border-[var(--border-subtle)] py-3">Пока нет завершённых тренировок этой программы. Начните с первого дня.</p>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
                {programHistory.slice(0, 5).map(workout => (
                  <div key={workout.id} className="flex items-center justify-between gap-3 py-2.5">
                    <span className="font-semibold text-sm min-w-0 truncate flex items-center gap-2">
                      <span className="truncate">{workout.templateName}</span>
                      {workout.workoutMode === 'calibration' && (
                        <span className="text-xs font-bold px-2 py-0.5 rounded-[3px] bg-[var(--calibration-bg)] text-[var(--calibration-text)] border border-[var(--calibration-border)] shrink-0">
                          Калибровка
                        </span>
                      )}
                      {workout.dayType && <DayTypeBadge dayType={workout.dayType} />}
                    </span>
                    <time dateTime={new Date(workout.endTime).toISOString()} className="font-mono text-xs text-muted shrink-0 tabular-nums">
                      {new Date(workout.endTime).toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
                    </time>
                  </div>
                ))}
              </div>
            )}
          </section>

          {activeProgram && (
            <section className="pt-1">
              <p className="forge-section-label mb-2.5">Тренировки плана (нажмите для запуска)</p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {activeProgram.templateIds.map((id, i) => {
                  const t = templates.find(x => x.id === id);
                  if (!t) return null;
                  const isNext = nextTemplate?.id === t.id;
                  const lastDone = programHistory.find(h => h.templateId === t.id);
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => beginFlow(t)}
                      className={cn(
                        'w-full text-left p-3 flex items-center justify-between gap-3 interactive-row rounded border',
                        isNext
                          ? 'bg-[var(--accent-surface)] border-accent rail-accent text-forge-text'
                          : 'surface-inset text-forge-text hover:border-[var(--border-strong)]'
                      )}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-mono text-muted">ДЕНЬ {i + 1}</span>
                          {isNext && <span className="text-[11px] font-mono font-bold uppercase text-accent">Следующая</span>}
                        </div>
                        <p className="font-bold text-sm truncate mt-0.5">{t.name}</p>
                        <p className="text-xs text-muted truncate mt-0.5">{t.description}</p>
                        {lastDone && (
                          <p className="text-xs text-muted mt-1">
                            Прошлая: {new Date(lastDone.endTime).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}
                          </p>
                        )}
                      </div>
                      <ChevronRight className={cn('w-4 h-4 shrink-0', isNext ? 'text-accent' : 'text-muted')} strokeWidth={2} aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </details>

      <Suspense fallback={null}>
        {checkinTemplate && (
          <ReadinessCheckinModal
            template={checkinTemplate}
            isOpen={true}
            dayType={effectiveDayType}
            onChangeDayType={activeProgram?.alternateHeavyLight ? setManualDayType : undefined}
            heavyLightConfig={settings.heavyLightConfig}
            onClose={() => setCheckinTemplate(null)}
            onConfirm={(readiness, chosenDayType) => {
              onStartWorkout(checkinTemplate, readiness, chosenDayType, {
                applyBreakIntro: breakDays != null ? applyBreakIntro : false
              });
              setManualDayType(null);
              setCheckinTemplate(null);
            }}
          />
        )}

        {activeProgram && programEditorOpen && (
          <ProgramEditorModal
            isOpen={true}
            templates={templates}
            program={activeProgram}
            onOpenHeavyLightSettings={onOpenHeavyLightSettings}
            onClose={() => setProgramEditorOpen(false)}
            onSave={(nextTemplates, nextProgram) => {
              onSaveProgram(nextTemplates, nextProgram);
              setProgramEditorOpen(false);
            }}
          />
        )}

        {quickCalibrationOpen && (
          <QuickCalibrationModal
            isOpen={true}
            gymProfile={activeProgram?.gymProfile || settings.gymProfile}
            templates={templates}
            defaultDumbbellStepKg={settings.dumbbellStepKg}
            onClose={() => setQuickCalibrationOpen(false)}
            onApply={(inputs, overwriteExisting, dumbbellStepKg) => {
              const count = onApplyQuickCalibration?.(inputs, overwriteExisting, dumbbellStepKg) ?? 0;
              setCalibrationNotice(
                count > 0
                  ? `Калибровка применена: обновлены веса для ${count} упражнений`
                  : 'Калибровка сохранена (существующая история сохранена)'
              );
            }}
          />
        )}

        {aiCoachOpen && (
          <AiReviewModal
            isOpen={true}
            history={history}
            templates={templates}
            settings={settings}
            initialMode="apply"
            onPreviewAiCoach={onPreviewAiCoach}
            onApplyAiCoach={onApplyAiCoach}
            onUndoAiCoach={onUndoAiCoach}
            aiCoachBackupCount={aiCoachBackupCount}
            onClose={() => setAiCoachOpen(false)}
          />
        )}
      </Suspense>

      {/* Dock: CTA sits in a column above reserved nav height; suppressed while active workout banner occupies bottom bar */}
      {!overlayOpen && !hasActiveWorkout && (
        <div
          className="home-cta-dock fixed inset-x-0 z-[39] px-5 pointer-events-none"
          style={{ bottom: 'calc(var(--bottom-nav-height, 5rem) + 0.5rem)' }}
        >
          <div className="max-w-lg md:max-w-[720px] mx-auto pointer-events-auto">
            <button
              type="button"
              disabled={!nextTemplate}
              onClick={() => nextTemplate && beginFlow(nextTemplate)}
              className="w-full btn-accent py-4 text-base uppercase tracking-wide flex items-center justify-center gap-2 min-h-[56px]"
            >
              <Play className="w-5 h-5 fill-current" strokeWidth={1.75} aria-hidden="true" /> Начать тренировку
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
