import React, { useMemo, useState } from 'react';
import { Clock, Dumbbell, Play, RefreshCw, AlertTriangle, Target, Sparkles } from 'lucide-react';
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
import type { AiCoachApplyResult } from '../utils/aiCoachSync';
import { AiReviewModal } from './AiReviewModal';
import { DayTypeBadge, DayTypeSwitcher } from './DayTypeBadge';
import { ReadinessCheckinModal } from './ReadinessCheckinModal';
import { ProgramSetupFlow } from './ProgramSetupFlow';
import { ProgramEditorModal } from './ProgramEditorModal';
import { QuickCalibrationModal } from './QuickCalibrationModal';
import type { CalibrationInput } from '../utils/calibration';
import { cn } from '../utils/cn';

interface HomeViewProps {
  templates: WorkoutTemplate[];
  history: CompletedWorkout[];
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => void;
  activeProgram: ActiveProgram | null;
  onApplyProgram: (goal: ProgramGoal, days: DaysPerWeek, gym: GymProfile, coreSessions?: 0 | 1 | 2 | 3 | 4, cardioSessions?: number, alternateHeavyLight?: boolean) => void;
  onStartWorkout: (template: WorkoutTemplate, readiness: ReadinessLevel, dayType?: DayType, options?: { applyBreakIntro?: boolean }) => void;
  onSaveProgram: (templates: WorkoutTemplate[], program: ActiveProgram, heavyLightConfig?: HeavyLightConfig, heavyCompoundOnly?: boolean) => void;
  onStartCalibration?: (gymProfile?: GymProfile) => void;
  onApplyQuickCalibration?: (inputs: CalibrationInput[], overwriteExisting?: boolean, dumbbellStepKg?: 1 | 2 | 2.5) => number;
  onSetDeloadOverride?: (action: 'force' | 'skip' | 'auto') => void;
  onApplyAiCoach?: (rawReplyText: string) => AiCoachApplyResult | null;
  onConfirmPermanentSwap?: (fromId: string, toId: string) => void;
  onDismissPermanentSwap?: (fromId: string) => void;
  /** Hide bottom nav while program wizard / start modals are open */
  onSetupVisibilityChange?: (open: boolean) => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  templates,
  history,
  settings,
  onUpdateSettings,
  activeProgram,
  onApplyProgram,
  onStartWorkout,
  onSaveProgram,
  onStartCalibration,
  onApplyQuickCalibration,
  onSetDeloadOverride,
  onApplyAiCoach,
  onConfirmPermanentSwap,
  onDismissPermanentSwap,
  onSetupVisibilityChange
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

  const weekCount = workoutsThisWeek(history);
  const showBackupReminder = history.length > 0 &&
    ((!settings.lastBackupAt || Date.now() - settings.lastBackupAt > 14 * 86400000) ||
      getLocalStorageUsage(localStorage) / LOCALSTORAGE_BUDGET_BYTES > 0.7) &&
    (!settings.reminderDismissedAt || Date.now() - settings.reminderDismissedAt > 7 * 86400000);
  const goalMeta = PROGRAM_GOALS.find(g => g.id === activeProgram?.goal);
  const cycle = activeProgram ? getEffectiveProgramCycle(activeProgram) : null;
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

  if (setupOpen) {
    return (
      <ProgramSetupFlow
        existingTemplates={templates}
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

  const mins = nextTemplate ? estimateWorkoutMinutes(nextTemplate, effectiveDayType, settings.heavyLightConfig) : 0;
  const showAdvice = advice?.severity === 'warning' && advice.id !== dismissedAdviceId ? advice : null;

  return (
    <div className="max-w-lg md:max-w-[720px] mx-auto px-5 pt-[max(1.25rem,env(safe-area-inset-top))] text-forge-text animate-home-enter" style={{ paddingBottom: 'calc(var(--bottom-nav-height, 5rem) + 6rem)' }}>
      {showBackupReminder && (
        <div role="status" className="mb-3 flex items-center gap-2 rounded border border-[var(--warning-border)] bg-[var(--warning-bg)] p-3 text-xs text-[var(--warning-text)]">
          <span className="flex-1">Пора скачать резервную копию тренировок в настройках.</span>
          <button type="button" className="min-h-[44px] min-w-[44px] rounded" aria-label="Скрыть напоминание" onClick={() => onUpdateSettings({ ...settings, reminderDismissedAt: Date.now() })}>×</button>
        </div>
      )}
      {calibrationNotice && (
        <div role="status" className="mb-3 flex items-center gap-2 rounded border-2 border-accent bg-[var(--accent-surface)] p-3 text-xs text-accent">
          <span className="flex-1 font-semibold">{calibrationNotice}</span>
          <button type="button" className="min-h-[44px] min-w-[44px] rounded" aria-label="Скрыть уведомление" onClick={() => setCalibrationNotice(null)}>×</button>
        </div>
      )}
      <header className="pt-3 pb-4">
        <div>
          <p className="text-accent text-xs font-bold tracking-[0.2em] uppercase flex items-center gap-2">
            <span className="inline-block w-5 h-[3px] bg-accent rounded-sm" /> IronForge · журнал
          </p>
          <h1 className="font-display text-[2.4rem] leading-none font-bold mt-2 tracking-tight uppercase">
            Следующая тренировка
          </h1>
        </div>
      </header>

      {showAdvice && (
        <div
          className={cn(
            'mb-4 p-4 rounded border',
            showAdvice.severity === 'warning'
              ? 'border-[var(--warning-border)] bg-[var(--warning-bg)]'
              : 'border-accent bg-[var(--accent-surface)]'
          )}
        >
          <div className="flex gap-2 items-start">
            <AlertTriangle strokeWidth={1.75} className={cn('w-4 h-4 mt-0.5 shrink-0', showAdvice.severity === 'warning' ? 'text-[var(--warning-text)]' : 'text-accent')} />
            <div className="min-w-0 flex-1">
              <p className="font-bold text-sm">{showAdvice.title}</p>
              <p className="text-xs text-muted mt-1 leading-relaxed">{showAdvice.message}</p>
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
                  className="min-h-[44px] px-3 py-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] text-xs font-semibold text-muted"
                >
                  {showAdvice.suggestedDaysPerWeek ? 'Позже' : showAdvice.actionLabel}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <section className="relative overflow-hidden rounded border-2 border-[var(--border-strong)] bg-[var(--bg-surface)] p-5 pl-5 mb-5 border-l-4 border-l-[var(--accent)]">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold text-muted tabular-nums">{activeProgram?.title} · {weekCount}/{activeProgram?.daysPerWeek} на неделе</p>
          {effectiveDayType && <DayTypeBadge dayType={effectiveDayType} />}
        </div>
        <h2 className="font-display text-3xl font-bold mt-2 tracking-tight leading-none uppercase">
          {nextTemplate?.name || 'План пока пуст'}
        </h2>
        <p className="text-sm text-muted mt-2 leading-snug">
          {nextTemplate ? nextTemplate.description : 'Добавьте тренировку в настройках программы.'}
        </p>
        {effectiveDayType && effectiveModeConfig && (
          <div className="mt-3 space-y-2">
            <DayTypeSwitcher value={effectiveDayType} onChange={setManualDayType} />
            <p className="text-xs text-muted font-mono tabular-nums">
              {effectiveModeConfig.targetSets} подх. · {effectiveModeConfig.minReps}–{effectiveModeConfig.maxReps} повт. · {effectiveModeConfig.percent1RM}% от e1RM · отдых {effectiveModeConfig.restSeconds} с
            </p>
          </div>
        )}
        {nextTemplate && (
          <div className="flex flex-wrap gap-4 mt-4 text-xs text-muted">
            <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
              <Dumbbell className="w-3.5 h-3.5 text-accent" strokeWidth={1.75} /> {nextTemplate.exercises.length} упр.
            </span>
            <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
              <Clock className="w-3.5 h-3.5 text-accent" strokeWidth={1.75} /> ~{mins} мин
            </span>
          </div>
        )}
        {activeProgram?.coachSummaryNote && (
          <div className="mt-3 p-2.5 rounded border border-accent bg-[var(--accent-surface)] text-xs text-forge-text leading-snug">
            <span className="font-bold text-accent uppercase tracking-wider mr-1.5">ИИ-тренер:</span>
            <span>{activeProgram.coachSummaryNote}</span>
          </div>
        )}
      </section>

      {breakDays != null && (
        <div className="mb-4 p-3.5 rounded border border-[var(--warning-border)] bg-[var(--warning-bg)] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-bold text-[var(--warning-text)]">Перерыв {breakDays} дн. — втяжная неделя</p>
            <p className="text-xs text-muted mt-0.5 leading-snug">Снизим рабочий вес на ~15% на сегодня для безопасного возврата.</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={applyBreakIntro}
            aria-label="Начать мягко (−15%)"
            onClick={() => setApplyBreakIntro(v => !v)}
            className="min-h-[44px] min-w-[48px] inline-flex items-center justify-center p-0 bg-transparent border-0 shrink-0 cursor-pointer"
          >
            <span className={cn('w-12 h-6 rounded-full transition relative block', applyBreakIntro ? 'bg-accent' : 'bg-[var(--border-strong)]')}>
              <span className={cn('w-5 h-5 rounded-full bg-forge-text absolute top-0.5 transition-all block', applyBreakIntro ? 'right-0.5' : 'left-0.5')} />
            </span>
          </button>
        </div>
      )}

      {frequentSwap && onConfirmPermanentSwap && (
        <div className="mb-4 p-3.5 rounded border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] space-y-2">
          <p className="text-xs font-bold text-forge-text">
            Вы меняли «{frequentSwap.fromName}» → «{frequentSwap.toName}» уже {frequentSwap.count} раза подряд. Закрепить замену в плане?
          </p>
          <div className="flex gap-2">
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
              className="min-h-[44px] px-3 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-muted font-semibold"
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

      <details className="group border-t border-[var(--border-subtle)] pt-3">
        <summary className="min-h-[48px] flex items-center justify-between cursor-pointer font-semibold text-sm text-forge-text list-none">
          <span>План и журнал</span>
          <span className="text-muted text-xs group-open:hidden">Показать</span>
          <span className="text-muted text-xs hidden group-open:inline">Скрыть</span>
        </summary>
        <div className="pt-3">
          <div className="flex items-center justify-between gap-3 pb-4 border-b border-[var(--border-subtle)]">
            <div className="min-w-0">
              <p className="font-bold truncate">{activeProgram?.title}</p>
              <p className="text-xs text-muted tabular-nums">{goalMeta?.subtitle} · {activeProgram?.daysPerWeek}× в неделю</p>
            </div>
            <div className="flex gap-2 shrink-0">
              <button type="button" onClick={() => setProgramEditorOpen(true)} className="min-h-[44px] px-3 rounded border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] text-xs font-bold">Изменить</button>
              <button type="button" onClick={() => setForceSetup(true)} className="min-h-[44px] px-3 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-muted flex items-center gap-1"><RefreshCw className="w-3.5 h-3.5" strokeWidth={1.75} /> Сменить</button>
            </div>
          </div>
          {(onApplyQuickCalibration || onStartCalibration) && (
            <div className="py-3 border-b border-[var(--border-subtle)] space-y-2">
              <div className="flex items-center gap-2">
                <Target className="w-4 h-4 text-accent shrink-0" strokeWidth={1.75} />
                <p className="text-xs font-bold text-forge-text">Калибровка стартовых весов</p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {onApplyQuickCalibration && (
                  <button
                    type="button"
                    onClick={() => setQuickCalibrationOpen(true)}
                    className="min-h-[44px] px-3 rounded border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] text-xs font-bold text-forge-text hover:border-accent"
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
            <div className="py-3 border-b border-[var(--border-subtle)] space-y-2">
              <p className="text-xs text-muted">Неделя {cycle.week}/4 · {cycle.title}. {cycle.description}</p>
              {onSetDeloadOverride && (
                <div className="flex flex-wrap gap-2">
                  {cycle.phase !== 'deload' && (
                    <button
                      type="button"
                      onClick={() => onSetDeloadOverride('force')}
                      className="min-h-[44px] px-3 rounded border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] text-xs font-semibold text-forge-text hover:border-accent"
                    >
                      Сделать разгрузку сейчас
                    </button>
                  )}
                  {cycle.week === 4 && activeProgram?.deloadOverride !== 'skip' && (
                    <button
                      type="button"
                      onClick={() => onSetDeloadOverride('skip')}
                      className="min-h-[44px] px-3 rounded border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] text-xs font-semibold text-forge-text"
                    >
                      Пропустить разгрузку
                    </button>
                  )}
                  {activeProgram?.deloadOverride && activeProgram.deloadOverrideBlock === cycle.block && (
                    <button
                      type="button"
                      onClick={() => onSetDeloadOverride('auto')}
                      className="min-h-[44px] px-3 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-muted"
                    >
                      Вернуть по плану
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
          {onApplyAiCoach && (
            <div className="py-3 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-forge-text flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-accent shrink-0" strokeWidth={1.75} /> Ответ ИИ-тренера
                </p>
                <p className="text-xs text-muted">Применить комментарии и правки из чата с ИИ</p>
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
      <section className="mb-2 mt-4">
        <p className="text-xs font-bold uppercase tracking-wider text-muted mb-3">Когда тренировался</p>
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
        <section className="mt-6">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-muted mb-2">Тренировки плана</p>
          <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)] md:grid md:grid-cols-2 md:gap-x-5 md:divide-y-0">
          {activeProgram.templateIds.map((id, i) => {
            const t = templates.find(x => x.id === id);
            if (!t) return null;
            return (
              <div
                key={id}
                className={cn(
                  'w-full text-left py-3.5 flex items-center justify-between gap-3 interactive-row',
                  nextTemplate?.id === t.id && 'text-accent'
                )}
              >
                <div className="min-w-0">
                  <p className="text-xs font-mono text-muted">ТРЕНИРОВКА {i + 1}</p>
                  <p className="font-bold truncate mt-0.5">{t.name}</p>
                  <p className="text-xs text-muted truncate mt-0.5">{t.description}</p>
                  {programHistory.find(h => h.templateId === t.id) && (
                    <p className="text-xs text-muted mt-1">Последний раз: {new Date(programHistory.find(h => h.templateId === t.id)!.endTime).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
                  )}
                </div>
                {nextTemplate?.id === t.id && <span className="text-xs font-bold uppercase tracking-wider text-accent shrink-0">Следующая</span>}
              </div>
            );
          })}
          </div>
        </section>
      )}
        </div>
      </details>

      <ReadinessCheckinModal
        template={checkinTemplate}
        isOpen={!!checkinTemplate}
        dayType={effectiveDayType}
        onChangeDayType={activeProgram?.alternateHeavyLight ? setManualDayType : undefined}
        heavyLightConfig={settings.heavyLightConfig}
        onClose={() => setCheckinTemplate(null)}
        onConfirm={(readiness, chosenDayType) => {
          if (checkinTemplate) {
            onStartWorkout(checkinTemplate, readiness, chosenDayType, {
              applyBreakIntro: breakDays != null ? applyBreakIntro : false
            });
            setManualDayType(null);
            setCheckinTemplate(null);
          }
        }}
      />

      {activeProgram && (
        <ProgramEditorModal
          isOpen={programEditorOpen}
          templates={templates}
          program={activeProgram}
          heavyLightConfig={settings.heavyLightConfig}
          heavyCompoundOnly={settings.heavyCompoundOnly}
          onClose={() => setProgramEditorOpen(false)}
          onSave={(nextTemplates, nextProgram, nextHeavyLightConfig, nextHeavyCompoundOnly) => {
            onSaveProgram(nextTemplates, nextProgram, nextHeavyLightConfig, nextHeavyCompoundOnly);
            setProgramEditorOpen(false);
          }}
        />
      )}

      <QuickCalibrationModal
        isOpen={quickCalibrationOpen}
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

      {aiCoachOpen && (
        <AiReviewModal
          isOpen={aiCoachOpen}
          history={history}
          settings={settings}
          initialMode="apply"
          onApplyAiCoach={onApplyAiCoach}
          onClose={() => setAiCoachOpen(false)}
        />
      )}

      {/* Dock: CTA sits in a column above reserved nav height so nothing is clipped */}
      {!overlayOpen && (
        <div
          className="home-cta-dock fixed inset-x-0 z-[39] px-5 pointer-events-none"
          style={{ bottom: 'calc(var(--bottom-nav-height, 5rem) + 0.5rem)' }}
        >
          <div className="max-w-lg mx-auto pointer-events-auto">
            <button
              type="button"
              disabled={!nextTemplate}
              onClick={() => nextTemplate && beginFlow(nextTemplate)}
              className="w-full btn-accent py-4 text-base uppercase tracking-wide flex items-center justify-center gap-2 min-h-[56px] disabled:opacity-40"
            >
              <Play className="w-5 h-5 fill-current" strokeWidth={1.75} /> Начать тренировку
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
