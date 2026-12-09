import { useState, useEffect, useCallback } from 'react';
import type {
  ActiveExerciseSession,
  ActiveProgram,
  ActiveWorkout,
  AppSettings,
  CompletedWorkout,
  DayType,
  DaysPerWeek,
  GymProfile,
  HeavyLightConfig,
  MobilityCompletionRecord,
  ProgramGoal,
  ReadinessLevel,
  WorkoutSet,
  WorkoutTemplate
} from '../types';
import { prepareExerciseForWorkout, storageService } from '../services/storageService';
import { pluralize } from '../utils/pluralize';
import { evaluateDoubleProgression, hasNewerManualWeight } from '../services/progressionEngine';
import { getCounterweightDeload } from '../utils/deload';
import { getDurationTarget } from '../utils/durationProgression';
import { usesSeparateTemplateWeight } from '../utils/templateWeights';
import { normalizeCoachAdvice } from '../utils/aiCoachAdvice';
import { buildProgramTemplates, getEffectiveProgramCycle } from '../data/programBuilder';
import { createProgressiveWarmupSets, createTrialSet, shouldCreateTrialSet } from '../utils/trialSet';
import { roundWeight } from '../utils/roundWeight';
import { cancelActiveWorkoutSession } from '../utils/activeWorkoutSession';
import { restTimerStorage } from '../utils/restTimerStorage';
import { isValidExerciseSession } from '../utils/sessionValidation';
import {
  applyAiCoachRecommendations,
  buildAiCoachPreview,
  getAiCoachBackups,
  importProgramOnlyJson,
  parseAiCoachInput,
  parseAiCoachPayload,
  popLatestAiCoachBackup,
  saveAiCoachBackup,
  type AiCoachApplyResult,
  type AiCoachPreviewResult
} from '../utils/aiCoachSync';
import {
  applyPermanentSwapToProgram,
  getRecentBreakDays,
  resolveAutoCoachNote
} from '../utils/workoutNotes';
import {
  buildModeExercisePlan,
  isCompoundExercise,
  isModeWeightExempt,
  pickNextDayType,
  roundToExerciseStep
} from '../utils/heavyLight';
import {
  applyCalibrationToTemplates,
  buildCalibrationWorkoutExercises,
  type CalibrationInput
} from '../utils/calibration';

export type AppTab = 'home' | 'history' | 'analytics';

export function buildActiveExercises(
  template: WorkoutTemplate,
  readiness: ReadinessLevel,
  cyclePhase: 'base' | 'progress' | 'overload' | 'deload',
  dayType?: DayType,
  heavyLightConfig?: HeavyLightConfig | null,
  options: { heavyCompoundOnly?: boolean; barbellWeightKg?: number; breakDays?: number | null; applyBreakIntro?: boolean } = {}
): ActiveExerciseSession[] {
  const breakDays = options.breakDays ?? null;
  const applyBreakIntro = Boolean(options.applyBreakIntro);
  return template.exercises.map((ex, exIndex) => {
    const durationTarget = getDurationTarget(ex, cyclePhase === 'deload');
    const isStrengthReps = ex.trackingMode !== 'duration' && ex.category !== 'Cardio';
    const adjustForIntroBreak = (weight: number) => {
      if (!applyBreakIntro || weight <= 0 || ex.isCounterweight || isModeWeightExempt(ex)) return weight;
      return roundToExerciseStep(weight * 0.85, ex.weightStep, ex.equipment);
    };

    if (dayType) {
      const plan = buildModeExercisePlan(
        ex,
        dayType,
        readiness,
        heavyLightConfig,
        undefined,
        new Date(),
        { heavyCompoundOnly: options.heavyCompoundOnly }
      );
      let targetSets = cyclePhase === 'deload' ? Math.max(1, Math.ceil(plan.targetSets * 0.6)) : plan.targetSets;
      let readinessSleepNote = '';
      if (readiness === 'sleep_deprived' && cyclePhase !== 'deload' && isStrengthReps && targetSets >= 3) {
        targetSets = Math.max(2, targetSets - 1);
        readinessSleepNote = ' Бережный режим (недосып): -1 подход.';
      }
      let baseWeight = plan.targetWeight;
      if (cyclePhase === 'deload') {
        if (ex.isCounterweight) baseWeight = getCounterweightDeload(baseWeight, ex.weightStep);
        else if (!isModeWeightExempt(ex)) baseWeight = roundToExerciseStep(baseWeight * 0.9, ex.weightStep, ex.equipment);
      }
      const nextWeight = adjustForIntroBreak(baseWeight);

      const initialSets: WorkoutSet[] = Array.from({ length: targetSets }).map((_, i) => ({
        id: 's-' + Date.now() + '-' + i,
        setNumber: i + 1,
        weight: nextWeight,
        reps: plan.minReps,
        durationSeconds: durationTarget,
        rpe: undefined,
        completed: false,
        type: 'working' as const
      }));

      const trialExercise = {
        ...ex,
        minReps: plan.minReps,
        targetWeight: nextWeight
      };
      const isHeavyCompound = dayType === 'heavy' && isCompoundExercise(ex);
      const warmups = createProgressiveWarmupSets(
        trialExercise,
        isHeavyCompound,
        `trial-${Date.now()}-${exIndex}`,
        options.barbellWeightKg ?? 20
      );
      if (warmups.length > 0) {
        initialSets.unshift(...warmups);
      }

      return {
        exerciseId: ex.id,
        name: ex.name,
        category: ex.category,
        equipment: ex.equipment,
        animationType: ex.animationType,
        gifUrl: ex.gifUrl,
        technique: ex.technique,
        alternatives: ex.alternatives,
        supersetGroupId: ex.supersetGroupId,
        targetSets,
        minReps: plan.minReps,
        maxReps: plan.maxReps,
        weightStep: ex.weightStep,
        targetWeight: nextWeight,
        restSeconds: plan.restSeconds,
        sets: initialSets,
        recommendation: cyclePhase === 'deload'
          ? {
              ...plan.recommendation,
              decision: 'CONSOLIDATE_WEIGHT',
              nextWeight,
              badgeText: 'Разгрузочная неделя',
              suggestedAction: ex.isCounterweight
                ? `Увеличь помощь до ${nextWeight} кг и оставь запас в подходах.`
                : `Выполни ${targetSets} ${pluralize(targetSets, ['подход', 'подхода', 'подходов'])} примерно с 90% обычного веса. Оставь запас и сосредоточься на восстановлении.`
            }
          : {
              ...plan.recommendation,
              suggestedAction: `${plan.recommendation.suggestedAction}${readinessSleepNote}`
            },
        previousPerformance: plan.previousPerformance,
        historySessions: ex.history.map(h => ({
          date: h.date,
          weight: h.weight,
          totalVolume: h.totalVolume,
          totalDurationSeconds: h.totalDurationSeconds,
          estimated1RM: h.estimated1RM,
          dayType: h.dayType
        })),
        trackingMode: ex.trackingMode || 'reps',
        defaultDurationSeconds: durationTarget ?? ex.defaultDurationSeconds,
        cardioIntensity: ex.cardioIntensity,
        isCounterweight: ex.isCounterweight,
        unilateral: ex.unilateral,
        coachNote: resolveAutoCoachNote(ex, { decision: plan.recommendation.decision, breakDays })
      };
    }

    const nonLightHistory = ex.history.filter(s => s.dayType !== 'light');
    const historyForNormal = nonLightHistory.length > 0 ? nonLightHistory : ex.history;
    const recommendation = ex.trackingMode === 'duration' ? {
      decision: 'FIRST_SESSION' as const,
      nextWeight: 0,
      targetRepRange: 'по времени',
      badgeText: 'Работа по времени',
      badgeColor: 'blue' as const,
      analysis: 'Выберите комфортную длительность и сохраняйте ровную технику.',
      suggestedAction: 'Увеличивайте длительность постепенно, если нагрузка ощущается комфортной.',
      consecutivePlateauCount: 0
    } : evaluateDoubleProgression(
      ex.targetSets,
      ex.minReps,
      ex.maxReps,
      ex.weightStep,
      ex.currentWeight,
      historyForNormal,
      readiness,
      new Date(),
      {
        isCounterweight: ex.isCounterweight,
        manualWeightUpdatedAt: hasNewerManualWeight(ex.manualWeightUpdatedAt, ex.history) ? ex.manualWeightUpdatedAt : undefined
      }
    );

    const validHistory = historyForNormal.filter(session => isValidExerciseSession(session));
    const effectiveHistory = validHistory.length > 0 ? validHistory : historyForNormal;
    const regularHistory = effectiveHistory.filter(session => session.phase !== 'deload' && session.progressionNote !== 'Разгрузочная неделя');
    const lastSession = (regularHistory.length ? regularHistory : effectiveHistory).at(-1);

    let targetSets = cyclePhase === 'deload' ? Math.max(1, Math.ceil(ex.targetSets * 0.6)) : ex.targetSets;
    let sleepDeprivedNote = '';
    if (readiness === 'sleep_deprived' && cyclePhase !== 'deload' && isStrengthReps && targetSets >= 3) {
      targetSets = Math.max(2, targetSets - 1);
      sleepDeprivedNote = ' Бережный режим (недосып): -1 подход.';
    }
    const deloadWeight = ex.isCounterweight
      ? getCounterweightDeload(ex.currentWeight, ex.weightStep)
      : ex.weightStep > 0
      ? Math.max(ex.weightStep, Math.round((ex.currentWeight * 0.9) / ex.weightStep) * ex.weightStep)
      : 0;
    let nextWeight = roundWeight(cyclePhase === 'deload' ? deloadWeight : recommendation.nextWeight);
    if ((ex.equipment === 'cable' || ex.weightStep === 4.5) && nextWeight > 0) {
      nextWeight = Math.max(4.5, Math.round(nextWeight / 4.5) * 4.5);
    }
    nextWeight = adjustForIntroBreak(nextWeight);
    const initialSets: WorkoutSet[] = Array.from({ length: targetSets }).map((_, i) => ({
      id: 's-' + Date.now() + '-' + i,
      setNumber: i + 1,
      weight: nextWeight,
      reps: ex.minReps,
      durationSeconds: durationTarget,
      rpe: undefined,
      completed: false,
      type: 'working' as const
    }));
    if (shouldCreateTrialSet(ex)) {
      initialSets.unshift(createTrialSet({ ...ex, targetWeight: nextWeight }, `trial-${Date.now()}-${exIndex}`));
    }

    return {
      exerciseId: ex.id,
      name: ex.name,
      category: ex.category,
      equipment: ex.equipment,
      animationType: ex.animationType,
      gifUrl: ex.gifUrl,
      technique: ex.technique,
      alternatives: ex.alternatives,
      supersetGroupId: ex.supersetGroupId,
      targetSets,
      minReps: ex.minReps,
      maxReps: ex.maxReps,
      weightStep: ex.weightStep,
      targetWeight: nextWeight,
      restSeconds: ex.restSeconds || 90,
      sets: initialSets,
      recommendation: cyclePhase === 'deload'
        ? {
            ...recommendation,
            decision: 'CONSOLIDATE_WEIGHT',
            nextWeight,
            badgeText: 'Разгрузочная неделя',
            suggestedAction: ex.isCounterweight
              ? `Увеличь помощь до ${nextWeight} кг и оставь запас в подходах.`
              : `Выполни ${targetSets} ${pluralize(targetSets, ['подход', 'подхода', 'подходов'])} примерно с 90% обычного веса. Оставь запас и сосредоточься на восстановлении.`
          }
        : {
            ...recommendation,
            suggestedAction: `${recommendation.suggestedAction}${sleepDeprivedNote}`
          },
      previousPerformance: lastSession
        ? {
            date: lastSession.date,
            weight: lastSession.weight,
            sets: lastSession.sets
          }
        : undefined,
      historySessions: ex.history.map(h => ({
        date: h.date,
        weight: h.weight,
        totalVolume: h.totalVolume,
        totalDurationSeconds: h.totalDurationSeconds,
        estimated1RM: h.estimated1RM,
        dayType: h.dayType
      })),
      trackingMode: ex.trackingMode || 'reps',
      defaultDurationSeconds: durationTarget ?? ex.defaultDurationSeconds,
      cardioIntensity: ex.cardioIntensity,
      isCounterweight: ex.isCounterweight,
      unilateral: ex.unilateral,
      coachNote: resolveAutoCoachNote(ex, { decision: recommendation.decision, breakDays })
    };
  });
}

export function useWorkoutSession() {
  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [templates, setTemplates] = useState<WorkoutTemplate[]>([]);
  const [history, setHistory] = useState<CompletedWorkout[]>([]);
  const [settings, setSettings] = useState<AppSettings>(() => storageService.getSettings());
  const [activeProgram, setActiveProgram] = useState<ActiveProgram | null>(null);
  const [activeWorkout, setActiveWorkout] = useState<ActiveWorkout | null>(() => storageService.getActiveWorkout());
  const [isViewActiveWorkout, setIsViewActiveWorkout] = useState(() => storageService.getActiveWorkout() !== null);
  const [pendingSummary, setPendingSummary] = useState<CompletedWorkout | null>(null);
  const [restTimerSeconds, setRestTimerSeconds] = useState(() => restTimerStorage.remainingSeconds() || 90);
  const [restTimerDeadline, setRestTimerDeadline] = useState(() => restTimerStorage.getEndsAt() ?? undefined);
  const [restTimerNextUp, setRestTimerNextUp] = useState<string | undefined>(undefined);
  const [isRestTimerOpen, setIsRestTimerOpen] = useState(() => Boolean(activeWorkout && (restTimerStorage.remainingSeconds() ?? 0) > 0));
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [finishError, setFinishError] = useState(false);
  const [aiCoachBackupCount, setAiCoachBackupCount] = useState(() => getAiCoachBackups().length);

  const loadData = useCallback(() => {
    setTemplates(storageService.getTemplates());
    setHistory(storageService.getHistory());
    setSettings(storageService.getSettings());
    setActiveProgram(storageService.getActiveProgram());
    setAiCoachBackupCount(getAiCoachBackups().length);

    const savedActive = storageService.getActiveWorkout();
    setActiveWorkout(savedActive);
    if (!savedActive) setIsViewActiveWorkout(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    document.documentElement.classList.remove('dark');
  }, []);

  useEffect(() => {
    if (activeWorkout) storageService.saveActiveWorkout(activeWorkout);
  }, [activeWorkout]);

  const applyProgram = useCallback((
    goal: ProgramGoal,
    days: DaysPerWeek,
    gym: GymProfile = 'full',
    coreSessions: 0 | 1 | 2 | 3 | 4 = 2,
    cardioSessions = goal === 'cut' ? Math.min(3, days) : goal === 'recomp' ? Math.min(2, days) : 0,
    alternateHeavyLight = false
  ) => {
    const previous = storageService.getTemplates();
    const { program, templates: generated } = buildProgramTemplates(goal, days, previous, gym, coreSessions, cardioSessions, alternateHeavyLight);
    storageService.applyGeneratedProgram(program, generated);
    const nextSettings = {
      ...storageService.getSettings(),
      gymProfile: gym,
      activeProgram: program
    };
    storageService.saveSettings(nextSettings);
    storageService.saveActiveProgram(program);
    setActiveProgram(program);
    setTemplates(generated);
    setSettings(nextSettings);
  }, []);

  const saveProgramEdits = useCallback((
    nextTemplates: WorkoutTemplate[],
    nextProgram: ActiveProgram,
    nextHeavyLightConfig?: HeavyLightConfig,
    nextHeavyCompoundOnly?: boolean
  ) => {
    storageService.saveTemplates(nextTemplates);
    storageService.saveActiveProgram(nextProgram);
    if (nextHeavyLightConfig || nextHeavyCompoundOnly !== undefined) {
      const currentSettings = storageService.getSettings();
      storageService.saveSettings({
        ...currentSettings,
        activeProgram: nextProgram,
        heavyLightConfig: nextHeavyLightConfig ?? currentSettings.heavyLightConfig,
        heavyCompoundOnly: nextHeavyCompoundOnly ?? currentSettings.heavyCompoundOnly
      });
    }
    setTemplates(nextTemplates);
    setActiveProgram(nextProgram);
    setSettings(storageService.getSettings());
  }, []);

  const startWorkout = useCallback((
    template: WorkoutTemplate,
    readiness: ReadinessLevel = 'optimal',
    dayType?: DayType,
    workoutOptions: { applyBreakIntro?: boolean } = {}
  ) => {
    if (activeWorkout) return;
    setPendingSummary(null);
    const cycle = activeProgram ? getEffectiveProgramCycle(activeProgram, history) : null;
    const resolvedDayType = dayType ?? pickNextDayType(activeProgram, history);
    const breakDays = getRecentBreakDays(history);
    const enrichedTemplate: WorkoutTemplate = {
      ...template,
      exercises: template.exercises.map(exercise => {
        const scope = usesSeparateTemplateWeight(settings, activeProgram, templates, template.id, exercise) ? template.id : undefined;
        return prepareExerciseForWorkout(exercise, history, scope);
      })
    };

    setActiveWorkout({
      templateId: template.id,
      templateName: template.name,
      readiness,
      dayType: resolvedDayType,
      workoutMode: 'standard',
      startTime: Date.now(),
      cycleWeek: cycle?.week,
      cyclePhase: cycle?.phase,
      exercises: buildActiveExercises(
        enrichedTemplate,
        readiness,
        cycle?.phase || 'base',
        resolvedDayType,
        settings.heavyLightConfig,
        {
          heavyCompoundOnly: settings.heavyCompoundOnly,
          barbellWeightKg: settings.barbellWeightKg,
          breakDays,
          applyBreakIntro: workoutOptions.applyBreakIntro
        }
      )
    });
    setIsViewActiveWorkout(true);
  }, [activeWorkout, activeProgram, history, templates, settings.heavyLightConfig, settings.heavyCompoundOnly, settings.barbellWeightKg, settings.separateTemplateWeights]);

  const startCalibrationWorkout = useCallback((gymOverride?: GymProfile) => {
    if (activeWorkout) return;
    setPendingSummary(null);
    const gym = gymOverride || activeProgram?.gymProfile || settings.gymProfile || 'full';
    const currentTemplates = storageService.getTemplates();
    setActiveWorkout({
      templateId: 'calibration',
      templateName: 'Калибровка весов',
      readiness: 'optimal',
      workoutMode: 'calibration',
      startTime: Date.now(),
      exercises: buildCalibrationWorkoutExercises(gym, currentTemplates)
    });
    setIsViewActiveWorkout(true);
  }, [activeWorkout, activeProgram?.gymProfile, settings.gymProfile]);

  const applyQuickCalibration = useCallback((
    inputs: CalibrationInput[],
    overwriteExisting = false,
    dumbbellStepKg?: 1 | 2 | 2.5
  ): number => {
    const currentTemplates = storageService.getTemplates();
    const res = applyCalibrationToTemplates(currentTemplates, inputs, { overwriteExisting, dumbbellStepKg });
    storageService.saveTemplates(res.templates);
    setTemplates(res.templates);
    if (dumbbellStepKg) {
      const currentSettings = storageService.getSettings();
      const nextSettings = { ...currentSettings, dumbbellStepKg };
      storageService.saveSettings(nextSettings);
      setSettings(nextSettings);
    }
    return res.calibratedExercisesCount;
  }, []);

  const setDeloadOverride = useCallback((action: 'force' | 'skip' | 'auto') => {
    if (!activeProgram) return;
    const block = getEffectiveProgramCycle(activeProgram, history).block;
    const nextProgram: ActiveProgram = action === 'auto'
      ? { ...activeProgram, deloadOverride: undefined, deloadOverrideBlock: undefined }
      : { ...activeProgram, deloadOverride: action, deloadOverrideBlock: block };
    storageService.saveActiveProgram(nextProgram);
    setActiveProgram(nextProgram);
    const currentSettings = storageService.getSettings();
    const nextSettings = { ...currentSettings, activeProgram: nextProgram };
    storageService.saveSettings(nextSettings);
    setSettings(nextSettings);
  }, [activeProgram, history]);

  const previewAiCoachText = useCallback(
    (rawReplyText: string): { preview: AiCoachPreviewResult | null; error: string | null } => {
      const parsed = parseAiCoachInput(rawReplyText);
      if (!parsed.payload) {
        return { preview: null, error: parsed.error || 'Не найден JSON-блок от ИИ.' };
      }
      const currentTemplates = storageService.getTemplates();
      const currentProgram = storageService.getActiveProgram();
      const currentSettings = storageService.getSettings();
      const block = currentProgram ? getEffectiveProgramCycle(currentProgram, storageService.getHistory()).block : 1;
      const preview = buildAiCoachPreview(currentTemplates, currentProgram, parsed.payload, {
        gymProfile: currentProgram?.gymProfile || currentSettings.gymProfile || 'full',
        currentCycleBlock: block
      });
      return { preview, error: null };
    },
    []
  );

  const applyAiCoachText = useCallback((rawReplyText: string, selectedIds?: Set<string>): AiCoachApplyResult | null => {
    if (!selectedIds?.size) return null;
    const parsed = parseAiCoachPayload(rawReplyText);
    if (!parsed) return null;
    const currentTemplates = storageService.getTemplates();
    const currentProgram = storageService.getActiveProgram();
    const currentSettings = storageService.getSettings();
    const block = currentProgram ? getEffectiveProgramCycle(currentProgram, storageService.getHistory()).block : 1;
    const gymProfile = currentProgram?.gymProfile || currentSettings.gymProfile || 'full';
    const res = applyAiCoachRecommendations(currentTemplates, currentProgram, parsed, {
      currentCycleBlock: block,
      gymProfile,
      selectedIds
    });

    if (!res.appliedCount) return res;
    const previousBackup = getAiCoachBackups()[0]?.id;
    const backups = saveAiCoachBackup({
      summaryLabel: res.summaryLines.slice(0, 2).join('; ') || `Правки ИИ (${res.appliedCount})`,
      templates: currentTemplates,
      program: currentProgram,
      settings: currentSettings
    });
    if (!backups.length || backups[0].id === previousBackup) return null;
    const nextSettings = {
      ...currentSettings,
      activeProgram: res.program,
      aiCoachAdvice: res.programNoteApplied
        ? normalizeCoachAdvice([{ appliedAt: Date.now(), programNote: res.programNoteApplied }, ...(currentSettings.aiCoachAdvice ?? [])])
        : currentSettings.aiCoachAdvice
    };
    if (!storageService.saveAiCoachState(res.templates, res.program, nextSettings)) {
      popLatestAiCoachBackup();
      return null;
    }
    setAiCoachBackupCount(backups.length);
    setTemplates(res.templates);
    setActiveProgram(res.program);
    setSettings(nextSettings);
    return res;
  }, []);

  const undoLastAiCoachApply = useCallback((): { restored: boolean; remainingBackups: number; summaryLabel?: string } => {
    const backups = getAiCoachBackups();
    const restored = backups[0];
    if (!restored) return { restored: false, remainingBackups: 0 };
    const restoredSettings = {
      ...storageService.getSettings(),
      aiCoachAdvice: normalizeCoachAdvice(restored.settings?.aiCoachAdvice)
    };
    if (!storageService.saveAiCoachState(restored.templates, restored.program ?? null, restoredSettings)) {
      return { restored: false, remainingBackups: backups.length };
    }
    const { remaining } = popLatestAiCoachBackup();
    setAiCoachBackupCount(remaining.length);
    setTemplates(restored.templates);
    setActiveProgram(restored.program ?? null);
    setSettings(storageService.getSettings());
    return {
      restored: true,
      remainingBackups: remaining.length,
      summaryLabel: restored.summaryLabel
    };
  }, []);

  const importSharedProgram = useCallback((jsonText: string): boolean => {
    const existing = storageService.getTemplates();
    const imported = importProgramOnlyJson(jsonText, existing);
    if (!imported) return false;
    storageService.applyGeneratedProgram(imported.program, imported.templates);
    const nextSettings = {
      ...storageService.getSettings(),
      gymProfile: imported.program.gymProfile,
      activeProgram: imported.program
    };
    storageService.saveSettings(nextSettings);
    setTemplates(imported.templates);
    setActiveProgram(imported.program);
    setSettings(nextSettings);
    return true;
  }, []);

  const confirmPermanentSwap = useCallback((fromId: string, toId: string) => {
    if (!activeProgram) return;
    const res = applyPermanentSwapToProgram(storageService.getTemplates(), activeProgram, fromId, toId);
    saveProgramEdits(res.templates, res.program);
  }, [activeProgram, saveProgramEdits]);

  const dismissPermanentSwap = useCallback((fromId: string) => {
    if (!activeProgram?.swapCounts?.[fromId]) return;
    const nextCounts = { ...activeProgram.swapCounts };
    delete nextCounts[fromId];
    const nextProg = { ...activeProgram, swapCounts: nextCounts };
    storageService.saveActiveProgram(nextProg);
    setActiveProgram(nextProg);
  }, [activeProgram]);

  const finishWorkout = useCallback((completed: CompletedWorkout) => {
    const completedWithMobility: CompletedWorkout = {
      ...completed,
      warmup: completed.warmup ?? activeWorkout?.warmup,
      stretch: completed.stretch ?? activeWorkout?.stretch
    };
    try {
      storageService.saveCompletedWorkout(completedWithMobility);
    } catch {
      setFinishError(true);
      return false;
    }
    setFinishError(false);
    cancelActiveWorkoutSession();
    setActiveWorkout(null);
    setIsViewActiveWorkout(false);
    setIsRestTimerOpen(false);
    setPendingSummary(completedWithMobility);
    loadData();
    return true;
  }, [activeWorkout?.stretch, activeWorkout?.warmup, loadData]);

  const dismissFinishError = useCallback(() => setFinishError(false), []);

  const dismissSummary = useCallback(() => {
    setPendingSummary(null);
    setActiveTab('home');
  }, []);

  const cancelWorkout = useCallback(() => {
    cancelActiveWorkoutSession();
    setActiveWorkout(null);
    setIsViewActiveWorkout(false);
    setIsRestTimerOpen(false);
  }, []);

  const updateActiveExercises = useCallback((exercises: ActiveExerciseSession[]) => {
    setActiveWorkout(prev => (prev ? { ...prev, exercises } : null));
  }, []);

  const recordActiveMobility = useCallback((kind: 'warmup' | 'stretch', record: MobilityCompletionRecord) => {
    setActiveWorkout(prev => {
      if (!prev) return null;
      const next: ActiveWorkout = { ...prev, [kind]: record };
      storageService.saveActiveWorkout(next);
      return next;
    });
  }, []);

  const recordCompletedMobility = useCallback((workoutId: string, kind: 'warmup' | 'stretch', record: MobilityCompletionRecord) => {
    const updated = storageService.updateCompletedWorkoutMobility(workoutId, kind, record);
    if (updated) {
      setPendingSummary(prev => (prev?.id === workoutId ? updated : prev));
      loadData();
    }
  }, [loadData]);

  const triggerRestTimer = useCallback((seconds: number, nextUp?: string) => {
    const deadline = Date.now() + seconds * 1000;
    restTimerStorage.setEndsAt(deadline);
    setRestTimerDeadline(deadline);
    setRestTimerSeconds(seconds);
    setRestTimerNextUp(nextUp);
    setIsRestTimerOpen(true);
  }, []);

  const updateSettings = useCallback((newSettings: AppSettings) => {
    if (!storageService.saveSettings(newSettings)) return false;
    const nextProgram = newSettings.activeProgram ?? null;
    if (nextProgram !== activeProgram) {
      storageService.saveActiveProgram(nextProgram);
      setActiveProgram(nextProgram);
    }
    setSettings(newSettings);
    return true;
  }, [activeProgram]);

  const previousVolumeForTemplate = useCallback((templateId: string, excludeWorkoutId?: string) => {
    const match = history.find(h => h.templateId === templateId && h.id !== excludeWorkoutId);
    return match?.totalVolumeKg;
  }, [history]);

  return {
    activeTab,
    setActiveTab,
    templates,
    history,
    settings,
    activeProgram,
    activeWorkout,
    isViewActiveWorkout,
    setIsViewActiveWorkout,
    pendingSummary,
    dismissSummary,
    previousVolumeForTemplate,
    restTimerSeconds,
    restTimerDeadline,
    restTimerNextUp,
    isRestTimerOpen,
    setIsRestTimerOpen,
    isSettingsOpen,
    setIsSettingsOpen,
    loadData,
    applyProgram,
    saveProgramEdits,
    startWorkout,
    startCalibrationWorkout,
    applyQuickCalibration,
    setDeloadOverride,
    previewAiCoachText,
    applyAiCoachText,
    undoLastAiCoachApply,
    aiCoachBackupCount,
    importSharedProgram,
    confirmPermanentSwap,
    dismissPermanentSwap,
    finishWorkout,
    finishError,
    dismissFinishError,
    cancelWorkout,
    updateActiveExercises,
    recordActiveMobility,
    recordCompletedMobility,
    triggerRestTimer,
    updateSettings
  };
}
