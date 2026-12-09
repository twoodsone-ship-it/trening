import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, ChevronDown, ChevronRight, Clock, Flame, Focus, Link2, Plus, Sparkles, X, Zap } from 'lucide-react';
import confetti from 'canvas-confetti';
import { roundWeight } from '../utils/roundWeight';
import type {
  ActiveExerciseSession,
  AppSettings,
  CompletedWorkout,
  DayType,
  Exercise,
  MobilityCompletionRecord,
  ReadinessLevel,
  WorkoutMode,
  WorkoutSet
} from '../types';
import { soundService, wakeLockService } from '../services/audioService';
import { calculateVolume, evaluateDoubleProgression } from '../services/progressionEngine';
import { getCounterweightDeload } from '../utils/deload';
import { getDurationTarget } from '../utils/durationProgression';
import { usesSeparateTemplateWeight } from '../utils/templateWeights';
import { applyFocusSetEdits, shouldPromptForSetRpe, shouldShowFocusIntroduction, type FocusSetEdits } from '../utils/focusSetInput';
import { storageService } from '../services/storageService';
import type { CatalogExerciseItem } from '../data/exerciseCatalog';
import { buildModeExercisePlan, isCompoundExercise, isModeWeightExempt, roundToExerciseStep } from '../utils/heavyLight';
import { calculateCalibrated1RM } from '../utils/calibration';
import { resolveAutoCoachNote } from '../utils/workoutNotes';
import { DayTypeBadge } from './DayTypeBadge';
import { ConfirmDialog } from './ConfirmDialog';
import { ActiveExerciseCard } from './workout/ActiveExerciseCard';
import { RpePickerModal } from './RpePickerModal';
import { FocusSetOverlay } from './FocusSetOverlay';
import { isWarmupSet, nextSetType, renumberSets, workoutProgress, previousSetFor } from '../utils/workoutHelpers';
import { findFocusTarget, groupBySuperset, newSupersetGroupId } from '../utils/superset';
import { restTimerStorage } from '../utils/restTimerStorage';
import { createProgressiveWarmupSets } from '../utils/trialSet';
import { getNextUpText } from '../utils/timerNextUp';
import { calculateInSessionSetAdjustment, getSetCountRecommendation, adjustSubsequentCategoryExercises, findLastUncompletedWorkingSetIndex } from '../services/inSessionAdjust';
import { cn } from '../utils/cn';
import {
  EmptyWorkoutConfirmModal,
  shouldPromptEmptyWorkoutFinish
} from '../utils/emptyWorkoutDialog';

const PlateCalculatorModal = lazy(() =>
  import('./PlateCalculatorModal').then(m => ({ default: m.PlateCalculatorModal }))
);
const ExerciseTechniqueModal = lazy(() =>
  import('./ExerciseTechniqueModal').then(m => ({ default: m.ExerciseTechniqueModal }))
);
const ExerciseSwapModal = lazy(() =>
  import('./ExerciseSwapModal').then(m => ({ default: m.ExerciseSwapModal }))
);

interface ActiveWorkoutViewProps {
  workoutName: string;
  templateId: string;
  readiness?: ReadinessLevel;
  dayType?: DayType;
  workoutMode?: WorkoutMode;
  cycleWeek?: number;
  cyclePhase?: 'base' | 'progress' | 'overload' | 'deload';
  startTime: number;
  exercises: ActiveExerciseSession[];
  settings: AppSettings;
  onUpdateExercises: (exercises: ActiveExerciseSession[]) => void;
  onFinishWorkout: (completed: CompletedWorkout) => boolean;
  onCancelWorkout: () => void;
  onMinimizeWorkout?: () => void;
  isVisible?: boolean;
  onTriggerRestTimer: (seconds: number, nextUp?: string) => void;
  isRestTimerOpen?: boolean;
  /** Bumps when rest timer hits 0 — reopen focus for next set */
  restResumeNonce?: number;
  /** Register imperative resume so App can open focus after rest (incl. unlock) */
  onRegisterFocusResume?: (resume: (() => void) | null) => void;
  warmup?: MobilityCompletionRecord;
  stretch?: MobilityCompletionRecord;
  onStartMobility?: (mode: 'warmup' | 'stretch') => void;
}

function patchExercise(
  exercises: ActiveExerciseSession[],
  exIdx: number,
  patch: (ex: ActiveExerciseSession) => ActiveExerciseSession
): ActiveExerciseSession[] {
  return exercises.map((ex, i) => (i === exIdx ? patch(ex) : ex));
}

function patchSet(
  exercises: ActiveExerciseSession[],
  exIdx: number,
  setIdx: number,
  patch: (set: WorkoutSet) => WorkoutSet
): ActiveExerciseSession[] {
  return patchExercise(exercises, exIdx, ex => ({
    ...ex,
    sets: renumberSets(ex.sets.map((s, i) => (i === setIdx ? patch(s) : s)))
  }));
}

const WorkoutElapsedBadge: React.FC<{ startTime: number }> = ({ startTime }) => {
  const [elapsedMinutes, setElapsedMinutes] = useState(
    () => Math.max(1, Math.round((Date.now() - startTime) / 60000))
  );

  useEffect(() => {
    setElapsedMinutes(Math.max(1, Math.round((Date.now() - startTime) / 60000)));
    const timer = window.setInterval(() => {
      setElapsedMinutes(Math.max(1, Math.round((Date.now() - startTime) / 60000)));
    }, 30000);
    return () => window.clearInterval(timer);
  }, [startTime]);

  return (
    <span className="inline-flex items-center gap-1">
      <Clock className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" /> {elapsedMinutes} мин
    </span>
  );
};

export const ActiveWorkoutView: React.FC<ActiveWorkoutViewProps> = ({
  workoutName,
  templateId,
  readiness = 'optimal',
  dayType,
  workoutMode = 'standard',
  cycleWeek,
  cyclePhase,
  startTime,
  exercises,
  settings,
  onUpdateExercises,
  onFinishWorkout,
  onCancelWorkout,
  onMinimizeWorkout,
  isVisible = true,
  onTriggerRestTimer,
  isRestTimerOpen = false,
  restResumeNonce = 0,
  onRegisterFocusResume,
  warmup,
  stretch,
  onStartMobility
}) => {
  const [selectedPlateCalcWeight, setSelectedPlateCalcWeight] = useState<number | null>(null);
  const [viewingTechniqueEx, setViewingTechniqueEx] = useState<ActiveExerciseSession | null>(null);
  const [swappingExIndex, setSwappingExIndex] = useState<number | null>(null);
  const [isAddingExercise, setIsAddingExercise] = useState(false);
  const [focusMode, setFocusMode] = useState(Boolean(settings.focusModeDefault));
  const [forcedFocus, setForcedFocus] = useState<{ exIdx: number; setIdx: number } | null>(null);
  const [expandedExIdx, setExpandedExIdx] = useState(-1);
  const [introducedExercises, setIntroducedExercises] = useState<Set<string>>(() => new Set());
  const [rpeTarget, setRpeTarget] = useState<{ exIdx: number; setIdx: number } | null>(null);
  const [showEmptyConfirm, setShowEmptyConfirm] = useState(false);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);

  useEffect(() => {
    if (!isVisible) return;
    wakeLockService.requestWakeLock();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') wakeLockService.requestWakeLock();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      wakeLockService.releaseWakeLock();
    };
  }, [isVisible]);

  const [autoToast, setAutoToast] = useState<string | null>(null);
  const autoToastTimerRef = useRef<number | null>(null);
  const showAutoToast = (msg: string) => {
    if (autoToastTimerRef.current !== null) window.clearTimeout(autoToastTimerRef.current);
    setAutoToast(msg);
    autoToastTimerRef.current = window.setTimeout(() => {
      setAutoToast(null);
      autoToastTimerRef.current = null;
    }, 4000);
  };

  useEffect(() => {
    return () => {
      if (autoToastTimerRef.current !== null) {
        window.clearTimeout(autoToastTimerRef.current);
      }
    };
  }, []);

  const [setCountAdvice, setSetCountAdvice] = useState<{
    exIdx: number;
    type: 'remove' | 'add';
    message: string;
    buttonLabel: string;
  } | null>(null);

  const completeSetWithRpe = (exIdx: number, setIdx: number, rpe?: number, source = exercises) => {
    const targetSet = source[exIdx].sets[setIdx];
    const warmup = isWarmupSet(targetSet);
    let next = patchSet(source, exIdx, setIdx, s => ({
      ...s,
      completed: true,
      rpe: warmup ? undefined : rpe ?? s.rpe
    }));

    let restTime = warmup ? 30 : source[exIdx].restSeconds || settings.defaultRestSeconds || 90;

    if (!warmup && rpe !== undefined) {
      if (workoutMode === 'calibration') {
        const calEx = next[exIdx];
        const est = calculateCalibrated1RM(targetSet.weight, targetSet.reps, rpe);
        if (rpe <= 6) {
          const step = Math.max(calEx.weightStep || 2.5, 0.5);
          const nextW = roundToExerciseStep(targetSet.weight + step * 2, step, calEx.equipment);
          const nextUncompletedIdx = calEx.sets.findIndex(
            (s, i) => i > setIdx && !s.completed && !isWarmupSet(s)
          );
          const workingCount = calEx.sets.filter(s => !isWarmupSet(s)).length;
          if (nextUncompletedIdx !== -1) {
            next = patchSet(next, exIdx, nextUncompletedIdx, s => ({
              ...s,
              weight: nextW,
              autoAdjusted: true
            }));
          } else if (workingCount < 5) {
            next = patchExercise(next, exIdx, ex => ({
              ...ex,
              sets: renumberSets([
                ...ex.sets,
                {
                  id: `cal-extra-${Date.now()}-${ex.sets.length + 1}`,
                  setNumber: ex.sets.length + 1,
                  weight: nextW,
                  reps: 6,
                  completed: false,
                  type: 'working',
                  autoAdjusted: true
                }
              ])
            }));
          }
          showAutoToast(`Легко (RPE ${rpe}) — шаг вверх до ${nextW} кг`);
        } else if (rpe <= 8) {
          showAutoToast(`Рабочий вес найден (~${est} кг e1RM) — можно переходить дальше`);
        } else {
          showAutoToast(`Уровень зафиксирован (~${est} кг e1RM) — переходи к следующему`);
        }
      } else {
        const adjustResult = calculateInSessionSetAdjustment(
          next[exIdx],
          setIdx,
          rpe,
          targetSet.reps
        );
        if (adjustResult.deltaWeight !== 0) {
          next = patchExercise(next, exIdx, ex => ({
            ...ex,
            sets: adjustResult.updatedSets
          }));
          if (adjustResult.toastMessage) {
            showAutoToast(adjustResult.toastMessage);
          }
        }
        if (adjustResult.restDeltaSeconds > 0) {
          restTime += adjustResult.restDeltaSeconds;
        }

        const rec = getSetCountRecommendation(next[exIdx], setIdx, rpe, targetSet.reps);
        if (rec) {
          setSetCountAdvice({ exIdx, ...rec });
        }

        const categoryResult = adjustSubsequentCategoryExercises(next, exIdx);
        if (categoryResult.adjustedCount > 0) {
          next = categoryResult.updatedExercises;
        }
      }
    }

    onUpdateExercises(next);
    soundService.haptic('setComplete', settings.vibrationEnabled);
    soundService.playCountdownBeep();
    const nextUp = getNextUpText(next, exIdx, setIdx);
    onTriggerRestTimer(restTime, nextUp);
  };

  const toggleSetComplete = (exIdx: number, setIdx: number, rpe?: number, edits?: FocusSetEdits, fromList = false) => {
    const source = edits && Object.keys(edits).length ? patchSet(exercises, exIdx, setIdx, set => applyFocusSetEdits(set, edits)) : exercises;
    const targetSet = source[exIdx].sets[setIdx];
    if (targetSet.completed) {
      onUpdateExercises(patchSet(exercises, exIdx, setIdx, s => ({ ...s, completed: false })));
      return;
    }
    if ((fromList && workoutMode !== 'calibration') || !shouldPromptForSetRpe(targetSet, settings.skipRpePrompt, rpe)) {
      completeSetWithRpe(exIdx, setIdx, rpe, source);
      return;
    }
    if (source !== exercises) onUpdateExercises(source);
    setRpeTarget({ exIdx, setIdx });
  };

  const updateSetWeight = (exIdx: number, setIdx: number, delta: number) => {
    onUpdateExercises(
      patchSet(exercises, exIdx, setIdx, s => ({
        ...s,
        weight: Math.max(0, roundWeight(s.weight + delta)),
        manualWeight: true,
        autoAdjusted: false
      }))
    );
  };

  const updateSetReps = (exIdx: number, setIdx: number, delta: number) => {
    onUpdateExercises(
      patchSet(exercises, exIdx, setIdx, s => ({
        ...s,
        reps: Math.max(0, s.reps + delta)
      }))
    );
  };

  const updateSetDuration = (exIdx: number, setIdx: number, deltaSeconds: number) => {
    onUpdateExercises(
      patchSet(exercises, exIdx, setIdx, s => ({
        ...s,
        durationSeconds: Math.max(0, (s.durationSeconds ?? exercises[exIdx].defaultDurationSeconds ?? 60) + deltaSeconds),
        reps: 0
      }))
    );
  };

  const copyPreviousSet = (exIdx: number, setIdx: number, includeEffort = true) => {
    const prev = previousSetFor(exercises[exIdx].sets[setIdx], exercises[exIdx].previousPerformance?.sets);
    if (!prev) return;
    onUpdateExercises(
      patchSet(exercises, exIdx, setIdx, s => ({
        ...s,
        weight: prev.weight,
        reps: prev.reps,
        durationSeconds: prev.durationSeconds,
        rpe: includeEffort ? prev.rpe ?? s.rpe : s.rpe
      }))
    );
    soundService.haptic('copyPrevious', settings.vibrationEnabled);
  };

  const cycleSetType = (exIdx: number, setIdx: number) => {
    onUpdateExercises(
      patchSet(exercises, exIdx, setIdx, s => {
        const nextType = nextSetType(s.type, s.isWarmup);
        return { ...s, type: nextType, isWarmup: nextType === 'warmup' };
      })
    );
  };

  const addWarmupSet = (exIdx: number) => {
    onUpdateExercises(
      patchExercise(exercises, exIdx, ex => {
        const warmupWeight = Math.max(0, Math.round((ex.targetWeight * 0.5) / 2.5) * 2.5);
        const warmupSet: WorkoutSet = {
          id: 'warmup-' + Date.now() + '-' + Math.random().toString(36).substring(2, 5),
          setNumber: 0,
          weight: warmupWeight,
          reps: Math.min(ex.maxReps, 12),
          rpe: 6,
          completed: false,
          type: 'warmup',
          isWarmup: true
        };
        const firstWorkingIdx = ex.sets.findIndex(s => !isWarmupSet(s));
        const sets = [...ex.sets];
        if (firstWorkingIdx !== -1) sets.splice(firstWorkingIdx, 0, warmupSet);
        else sets.unshift(warmupSet);
        return { ...ex, sets: renumberSets(sets) };
      })
    );
  };

  const addSet = (exIdx: number) => {
    onUpdateExercises(
      patchExercise(exercises, exIdx, ex => {
        const workingSets = ex.sets.filter(s => !isWarmupSet(s));
        const lastWorking = workingSets[workingSets.length - 1] || ex.sets[ex.sets.length - 1];
        const newSet: WorkoutSet = {
          id: 'set-' + Date.now() + '-' + Math.random().toString(36).substring(2, 5),
          setNumber: workingSets.length + 1,
          weight: lastWorking ? lastWorking.weight : ex.targetWeight,
          reps: lastWorking ? lastWorking.reps : ex.minReps,
          rpe: undefined,
          completed: false,
          type: 'working',
          isWarmup: false
        };
        return { ...ex, sets: renumberSets([...ex.sets, newSet]) };
      })
    );
  };

  const removeSet = (exIdx: number, setIdx: number) => {
    if (exercises[exIdx].sets.length <= 1) return;
    onUpdateExercises(
      patchExercise(exercises, exIdx, ex => ({
        ...ex,
        sets: renumberSets(ex.sets.filter((_, i) => i !== setIdx))
      }))
    );
  };

  const toggleSupersetPair = (exIdx: number) => {
    if (exIdx >= exercises.length - 1) return;
    const a = exercises[exIdx];
    const b = exercises[exIdx + 1];
    if (a.supersetGroupId && a.supersetGroupId === b.supersetGroupId) {
      onUpdateExercises(
        exercises.map((ex, i) =>
          i === exIdx || i === exIdx + 1 ? { ...ex, supersetGroupId: undefined } : ex
        )
      );
      return;
    }
    const gid = newSupersetGroupId();
    onUpdateExercises(
      exercises.map((ex, i) =>
        i === exIdx || i === exIdx + 1 ? { ...ex, supersetGroupId: gid } : ex
      )
    );
  };

  const resolveCatalogExercisePlan = (newCatalogEx: CatalogExerciseItem) => {
    const templates = storageService.getTemplates();
    const localExercise = templates.find(template => template.id === templateId)?.exercises.find(ex => ex.id === newCatalogEx.id);
    const scope = localExercise && usesSeparateTemplateWeight(settings, settings.activeProgram, templates, templateId, localExercise)
      ? templateId : undefined;
    const existingTemplateEx = localExercise ?? templates.flatMap(t => t.exercises).find(ex => ex.id === newCatalogEx.id);
    const derivedHistory = storageService.deriveExerciseHistory(newCatalogEx.id, existingTemplateEx?.history, scope);
    const templateEx: Exercise = existingTemplateEx
      ? { ...existingTemplateEx, history: scope || derivedHistory.length ? derivedHistory : existingTemplateEx.history }
      : {
          id: newCatalogEx.id,
          name: newCatalogEx.name,
          category: newCatalogEx.category,
          equipment: newCatalogEx.equipment,
          animationType: newCatalogEx.animationType,
          gifUrl: newCatalogEx.gifUrl,
          technique: newCatalogEx.technique,
          alternatives: newCatalogEx.alternatives,
          targetSets: newCatalogEx.defaultSets,
          minReps: newCatalogEx.minReps,
          maxReps: newCatalogEx.maxReps,
          weightStep: newCatalogEx.weightStep,
          currentWeight: newCatalogEx.defaultWeight,
          restSeconds: newCatalogEx.restSeconds,
          trackingMode: newCatalogEx.trackingMode || 'reps',
          defaultDurationSeconds: newCatalogEx.defaultDurationSeconds,
          cardioIntensity: newCatalogEx.cardioIntensity,
          history: derivedHistory
        };
    const baseEx: Exercise = {
      ...templateEx,
      isCounterweight: newCatalogEx.isCounterweight ?? templateEx.isCounterweight,
      unilateral: newCatalogEx.unilateral ?? templateEx.unilateral
    };

    const isStrengthReps = (baseEx.trackingMode || 'reps') === 'reps' && baseEx.category !== 'Cardio';
    const durationTarget = getDurationTarget(baseEx, cyclePhase === 'deload');
    const applySleepReduction = (sets: number) =>
      readiness === 'sleep_deprived' && cyclePhase !== 'deload' && isStrengthReps && sets >= 3
        ? Math.max(2, sets - 1)
        : sets;
    const applyDeload = (weight: number) => {
      if (cyclePhase !== 'deload') return weight;
      if (baseEx.isCounterweight) return getCounterweightDeload(weight, baseEx.weightStep);
      return isModeWeightExempt(baseEx) ? weight : roundToExerciseStep(weight * 0.9, baseEx.weightStep, baseEx.equipment);
    };

    if (dayType) {
      const plan = buildModeExercisePlan(
        baseEx,
        dayType,
        readiness,
        settings.heavyLightConfig,
        derivedHistory,
        new Date(),
        { heavyCompoundOnly: settings.heavyCompoundOnly }
      );
      const deloadAdjustedSets = cyclePhase === 'deload' ? Math.max(1, Math.ceil(plan.targetSets * 0.6)) : plan.targetSets;
      const targetSets = applySleepReduction(deloadAdjustedSets);
      const targetWeight = applyDeload(plan.targetWeight);
      return {
        targetSets,
        minReps: plan.minReps,
        maxReps: plan.maxReps,
        targetWeight,
        restSeconds: plan.restSeconds,
        isHeavyCompound: dayType === 'heavy' && isCompoundExercise(baseEx),
        recommendation: { ...plan.recommendation, nextWeight: targetWeight },
        previousPerformance: plan.previousPerformance,
        isCounterweight: baseEx.isCounterweight,
        unilateral: baseEx.unilateral,
        durationTarget
      };
    }

    const recommendation = evaluateDoubleProgression(
      baseEx.targetSets,
      baseEx.minReps,
      baseEx.maxReps,
      baseEx.weightStep,
      baseEx.currentWeight,
      baseEx.history,
      readiness,
      undefined,
      { isCounterweight: baseEx.isCounterweight, manualWeightUpdatedAt: baseEx.manualWeightUpdatedAt }
    );
    const deloadAdjustedSets = cyclePhase === 'deload' ? Math.max(1, Math.ceil(baseEx.targetSets * 0.6)) : baseEx.targetSets;
    const targetSets = applySleepReduction(deloadAdjustedSets);
    const targetWeight = applyDeload(recommendation.nextWeight);
    return {
      targetSets,
      minReps: baseEx.minReps,
      maxReps: baseEx.maxReps,
      targetWeight,
      restSeconds: baseEx.restSeconds,
      isHeavyCompound: false,
      recommendation: { ...recommendation, nextWeight: targetWeight },
      previousPerformance: undefined,
      isCounterweight: baseEx.isCounterweight,
      unilateral: baseEx.unilateral,
      durationTarget
    };
  };

  const handleSwapExercise = (newCatalogEx: CatalogExerciseItem) => {
    if (swappingExIndex === null) return;
    const oldEx = exercises[swappingExIndex];
    const resolved = resolveCatalogExercisePlan(newCatalogEx);

    const oldWorkingSets = oldEx.sets.filter(set => !isWarmupSet(set));
    const targetSetCount = Math.max(resolved.targetSets, oldWorkingSets.length);
    const newSets: WorkoutSet[] = Array.from({ length: targetSetCount }).map((_, i) => {
      const existing = oldWorkingSets[i];
      if (existing) {
        return {
          id: existing.id || ('swap-' + Date.now() + '-' + i),
          setNumber: i + 1,
          weight: existing.completed ? existing.weight : resolved.targetWeight,
          reps: existing.completed ? existing.reps : resolved.minReps,
          durationSeconds: existing.completed ? existing.durationSeconds : resolved.durationTarget,
          rpe: existing.rpe,
          completed: existing.completed,
          type: existing.type || 'working',
          isWarmup: existing.isWarmup
        };
      }
      return {
        id: 'swap-' + Date.now() + '-' + i,
        setNumber: i + 1,
        weight: resolved.targetWeight,
        reps: resolved.minReps,
        durationSeconds: resolved.durationTarget,
        rpe: undefined,
        completed: false,
        type: 'working' as const
      };
    });
    const completedWarmups = oldEx.sets.filter(s => isWarmupSet(s) && s.completed);
    const trialConfig = {
      ...newCatalogEx,
      minReps: resolved.minReps,
      targetWeight: resolved.targetWeight
    };
    if (completedWarmups.length > 0) {
      newSets.unshift(...completedWarmups);
    } else {
      const warmups = createProgressiveWarmupSets(
        trialConfig,
        resolved.isHeavyCompound,
        `trial-${Date.now()}-${swappingExIndex}`,
        settings.barbellWeightKg ?? 20
      );
      if (warmups.length > 0) {
        newSets.unshift(...warmups);
      }
    }

    onUpdateExercises(
      patchExercise(exercises, swappingExIndex, () => ({
        exerciseId: newCatalogEx.id,
        name: newCatalogEx.name,
        category: newCatalogEx.category,
        equipment: newCatalogEx.equipment,
        animationType: newCatalogEx.animationType,
        gifUrl: newCatalogEx.gifUrl,
        technique: newCatalogEx.technique,
        alternatives: newCatalogEx.alternatives,
        supersetGroupId: oldEx.supersetGroupId,
        targetSets: resolved.targetSets,
        minReps: resolved.minReps,
        maxReps: resolved.maxReps,
        weightStep: newCatalogEx.weightStep,
        targetWeight: resolved.targetWeight,
        restSeconds: resolved.restSeconds,
        trackingMode: newCatalogEx.trackingMode || 'reps',
        defaultDurationSeconds: resolved.durationTarget,
        cardioIntensity: newCatalogEx.cardioIntensity,
        isCounterweight: resolved.isCounterweight,
        unilateral: resolved.unilateral,
        coachNote: resolveAutoCoachNote(newCatalogEx, { decision: resolved.recommendation.decision }),
        swappedFromId: oldEx.swappedFromId || oldEx.exerciseId,
        previousPerformance: resolved.previousPerformance,
        sets: renumberSets(newSets),
        recommendation: resolved.recommendation
      }))
    );
    setSetCountAdvice(advice => advice?.exIdx === swappingExIndex ? null : advice);
    setSwappingExIndex(null);
  };

  const handleAddNewExercise = (newCatalogEx: CatalogExerciseItem) => {
    const resolved = resolveCatalogExercisePlan(newCatalogEx);
    const trialConfig = { ...newCatalogEx, minReps: resolved.minReps, targetWeight: resolved.targetWeight };

    const newSessionEx: ActiveExerciseSession = {
      exerciseId: newCatalogEx.id,
      name: newCatalogEx.name,
      category: newCatalogEx.category,
      equipment: newCatalogEx.equipment,
      animationType: newCatalogEx.animationType,
      gifUrl: newCatalogEx.gifUrl,
      technique: newCatalogEx.technique,
      alternatives: newCatalogEx.alternatives,
      targetSets: resolved.targetSets,
      minReps: resolved.minReps,
      maxReps: resolved.maxReps,
      weightStep: newCatalogEx.weightStep,
      targetWeight: resolved.targetWeight,
      restSeconds: resolved.restSeconds,
      trackingMode: newCatalogEx.trackingMode || 'reps',
      defaultDurationSeconds: resolved.durationTarget,
      cardioIntensity: newCatalogEx.cardioIntensity,
      isCounterweight: resolved.isCounterweight,
      unilateral: resolved.unilateral,
      coachNote: resolveAutoCoachNote(newCatalogEx, { decision: resolved.recommendation.decision }),
      previousPerformance: resolved.previousPerformance,
      sets: [
        ...createProgressiveWarmupSets(
          trialConfig,
          resolved.isHeavyCompound,
          `trial-${Date.now()}-${exercises.length}`,
          settings.barbellWeightKg ?? 20
        ),
        ...Array.from({ length: resolved.targetSets }).map((_, i) => ({
          id: 's-' + Date.now() + '-' + i,
          setNumber: i + 1,
          weight: resolved.targetWeight,
          reps: resolved.minReps,
          durationSeconds: resolved.durationTarget,
          rpe: undefined,
          completed: false,
          type: 'working' as const
        }))
      ],
      recommendation: resolved.recommendation
    };

    onUpdateExercises([...exercises, newSessionEx]);
    setIsAddingExercise(false);
  };

  const doFinish = () => {
    const endTime = Date.now();
    const duration = Math.max(1, Math.round((endTime - startTime) / 60000));
    let totalVolume = 0;
    let totalSetsCount = 0;
    let totalCardioSeconds = 0;

    const completedExercises = exercises.map(ex => {
      const completedSets = ex.sets.filter(s => s.completed);
      const workingSets = completedSets.filter(s => !isWarmupSet(s));
      const actualWorkingSets = workingSets.filter(s => s.reps > 0 && s.type !== 'dropset');
      const topWorkingWeight = actualWorkingSets.reduce((top, set) => Math.max(top, set.weight), 0);
      const workingWeight = actualWorkingSets.filter(s => s.weight >= topWorkingWeight - 0.01).at(-1)?.weight ?? ex.targetWeight;
      totalVolume += calculateVolume(workingSets);
      totalSetsCount += workingSets.length;
      if (ex.category === 'Cardio' && ex.trackingMode === 'duration') {
        totalCardioSeconds += workingSets.reduce((sum, s) => sum + (s.durationSeconds || 0), 0);
      }
      return {
        exerciseId: ex.exerciseId,
        name: ex.name,
        category: ex.category,
        equipment: ex.equipment,
        weightStep: ex.weightStep,
        targetSets: ex.targetSets,
        minReps: ex.minReps,
        maxReps: ex.maxReps,
        workingWeight,
        trackingMode: ex.trackingMode || 'reps',
        targetDurationSeconds: ex.trackingMode === 'duration' ? ex.defaultDurationSeconds : undefined,
        discomfort: ex.discomfort,
        discomfortNote: ex.discomfortNote,
        swappedFromId: ex.swappedFromId,
        sets: completedSets.map(s => ({
          setNumber: s.setNumber,
          weight: s.weight,
          reps: s.reps,
          durationSeconds: s.durationSeconds,
          distanceMeters: s.distanceMeters,
          rpe: s.rpe,
          type: s.type || (s.isWarmup ? 'warmup' as const : 'working' as const),
          isWarmup: isWarmupSet(s)
        })),
        progression: ex.recommendation
      };
    });

    const saved = onFinishWorkout({
      id: 'w-' + Date.now(),
      templateId,
      templateName: workoutName,
      readiness,
      dayType,
      workoutMode,
      cycleWeek,
      cyclePhase,
      startTime,
      endTime,
      durationMinutes: duration,
      totalVolumeKg: Math.round(totalVolume),
      totalSets: totalSetsCount,
      totalCardioSeconds,
      exercises: completedExercises
    });
    if (saved) {
      try {
        if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) confetti({ particleCount: 120, spread: 80, origin: { y: 0.6 } });
        soundService.playPrFanfare();
        soundService.haptic('pr', settings.vibrationEnabled);
      } catch {
        //
      }
    }
  };

  const handleFinish = () => {
    if (shouldPromptEmptyWorkoutFinish(exercises)) {
      setShowEmptyConfirm(true);
      return;
    }
    doFinish();
  };

  const progress = useMemo(() => workoutProgress(exercises), [exercises]);
  const focusTarget = useMemo(() => {
    const autoFocus = findFocusTarget(exercises);
    return forcedFocus &&
      exercises[forcedFocus.exIdx]?.sets[forcedFocus.setIdx] &&
      !exercises[forcedFocus.exIdx].sets[forcedFocus.setIdx].completed
      ? forcedFocus
      : autoFocus;
  }, [exercises, forcedFocus]);
  const currentExIdx = focusTarget?.exIdx ?? expandedExIdx;

  useEffect(() => {
    if (forcedFocus) {
      const set = exercises[forcedFocus.exIdx]?.sets[forcedFocus.setIdx];
      if (!set || set.completed) setForcedFocus(null);
    }
  }, [exercises, forcedFocus]);

  useEffect(() => {
    if (focusTarget) setExpandedExIdx(focusTarget.exIdx);
  }, [focusTarget?.exIdx]);

  const exercisesRef = React.useRef(exercises);
  exercisesRef.current = exercises;
  const focusModeRef = useRef(focusMode);
  focusModeRef.current = focusMode;

  const selectFocusSet = React.useCallback((exIdx: number, setIdx: number) => {
    setRpeTarget(null);
    setForcedFocus({ exIdx, setIdx });
    setExpandedExIdx(exIdx);
  }, []);

  const openFocusForSet = (exIdx: number, setIdx: number) => {
    selectFocusSet(exIdx, setIdx);
    setFocusMode(true);
  };

  const resumeFocusAfterRest = React.useCallback(() => {
    restTimerStorage.consumePendingFocusResume();
    if (!focusModeRef.current) return false;
    const next = findFocusTarget(exercisesRef.current);
    if (!next) return false;
    selectFocusSet(next.exIdx, next.setIdx);
    return true;
  }, [selectFocusSet]);

  useEffect(() => {
    onRegisterFocusResume?.(() => {
      resumeFocusAfterRest();
    });
    return () => onRegisterFocusResume?.(null);
  }, [onRegisterFocusResume, resumeFocusAfterRest]);

  useEffect(() => {
    if (!restResumeNonce) return;
    // Double rAF: wait until RestTimer unmount paints, then open focus above everything
    const id = requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        resumeFocusAfterRest();
      });
    });
    return () => cancelAnimationFrame(id);
  }, [restResumeNonce, resumeFocusAfterRest]);

  // After unlock / return to app with pending rest-done flag
  useEffect(() => {
    const tryPending = () => {
      if (document.visibilityState !== 'visible') return;
      if (!restTimerStorage.hasPendingFocusResume()) return;
      resumeFocusAfterRest();
    };
    tryPending();
    document.addEventListener('visibilitychange', tryPending);
    window.addEventListener('pageshow', tryPending);
    window.addEventListener('focus', tryPending);
    return () => {
      document.removeEventListener('visibilitychange', tryPending);
      window.removeEventListener('pageshow', tryPending);
      window.removeEventListener('focus', tryPending);
    };
  }, [resumeFocusAfterRest]);

  useEffect(() => {
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => undefined);
    }
  }, []);

  const indexedBlocks = useMemo(() => {
    const blocks = groupBySuperset(
      exercises.map((ex) => ({ ...ex, id: ex.exerciseId }))
    );

    let cursor = 0;
    return blocks.map(block => {
      if (block.kind === 'single') {
        const exIdx = cursor;
        cursor += 1;
        return { kind: 'single' as const, exIdx, item: exercises[exIdx] };
      }
      const start = cursor;
      const indices = block.items.map((_, i) => start + i);
      cursor += block.items.length;
      return {
        kind: 'superset' as const,
        groupId: block.groupId,
        indices,
        items: indices.map(i => exercises[i])
      };
    });
  }, [exercises]);

  const renderCard = (ex: ActiveExerciseSession, exIdx: number) => (
    <ActiveExerciseCard
      dayType={dayType}
      deload={cyclePhase === 'deload'}
      exercise={ex}
      expanded={expandedExIdx === exIdx}
      onToggleExpand={() => setExpandedExIdx(prev => (prev === exIdx ? -1 : exIdx))}
      historySessions={ex.historySessions}
      onOpenTechnique={() => setViewingTechniqueEx(ex)}
      onOpenSwap={() => setSwappingExIndex(exIdx)}
      onOpenPlateCalc={() => setSelectedPlateCalcWeight(ex.targetWeight)}
      onCycleSetType={(setIdx) => cycleSetType(exIdx, setIdx)}
      onCopyPrevious={(setIdx) => copyPreviousSet(exIdx, setIdx)}
      onWeightDelta={(setIdx, delta) => updateSetWeight(exIdx, setIdx, delta)}
      onRepsDelta={(setIdx, delta) => updateSetReps(exIdx, setIdx, delta)}
      onDurationDelta={(setIdx, delta) => updateSetDuration(exIdx, setIdx, delta)}
      onToggleComplete={(setIdx) => toggleSetComplete(exIdx, setIdx, undefined, undefined, true)}
      focusSetIdx={focusTarget?.exIdx === exIdx ? focusTarget.setIdx : null}
      onAddSet={() => addSet(exIdx)}
      onAddWarmup={() => addWarmupSet(exIdx)}
      onRemoveLastSet={() => removeSet(exIdx, ex.sets.length - 1)}
      onReportDiscomfort={(area) => {
        onUpdateExercises(
          patchExercise(exercises, exIdx, curr => ({
            ...curr,
            discomfort: Boolean(area),
            discomfortNote: area
          }))
        );
        if (area) setSwappingExIndex(exIdx);
      }}
    />
  );

  return (
    <div hidden={!isVisible} className={cn('active-workout-shell min-h-[100dvh] bg-forge-base text-forge-text', isRestTimerOpen && 'active-workout-with-rest')}>
      <header className="session-header">
        <div className="session-header-inner">
          {onMinimizeWorkout && (
            <button type="button" onClick={onMinimizeWorkout} aria-label="Свернуть тренировку" className="session-icon btn-ghost">
              <ChevronDown className="h-5 w-5" aria-hidden="true" />
            </button>
          )}
          <div className="session-heading">
            <h1>{workoutName}</h1>
            <div className="session-meta">
              <WorkoutElapsedBadge startTime={startTime} />
              <span>{progress.completed}/{progress.total} подходов</span>
              {workoutMode === 'calibration' && <span className="text-[var(--calibration-text)]">Калибровка</span>}
              {dayType && <DayTypeBadge dayType={dayType} />}
            </div>
          </div>
          <button type="button" onClick={handleFinish} className="session-finish btn-accent">
            Завершить
          </button>
        </div>
        <div className="session-progress" role="progressbar" aria-label="Подходы выполнены" aria-valuenow={progress.percent}>
          <div
            className="h-full bg-accent transition-[width] duration-300"
            style={{ width: `${Math.min(100, Math.max(0, progress.percent))}%` }}
          />
        </div>
      </header>

      {onStartMobility && progress.completed === 0 && (
        <div className="max-w-2xl mx-auto px-3 sm:px-4 pt-3">
          <button
            type="button"
            onClick={() => onStartMobility('warmup')}
            className="w-full min-h-[52px] px-4 py-3 rounded surface-panel border-2 border-[var(--border-strong)] hover:border-accent flex items-center justify-between gap-3 text-left transition-colors"
          >
            <span className="flex items-center gap-3 min-w-0">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded bg-[var(--accent-surface)] text-accent shrink-0">
                {warmup ? <CheckCircle2 className="h-5 w-5" aria-hidden="true" /> : <Flame className="h-5 w-5" aria-hidden="true" />}
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-bold text-forge-text">
                  {warmup ? 'Разминка выполнена' : 'Разминка перед тренировкой'}
                </span>
                <span className="block text-xs text-muted">
                  {warmup ? `${Math.max(1, Math.round(warmup.durationSeconds / 60))} мин · нажми, чтобы повторить` : 'Разогрев, мобилизация суставов и активация'}
                </span>
              </span>
            </span>
            <ChevronRight className="h-5 w-5 text-accent shrink-0" aria-hidden="true" />
          </button>
        </div>
      )}

      {workoutMode === 'calibration' && (
        <div className="max-w-2xl mx-auto px-3 sm:px-4 pt-3">
          <div className="p-3 rounded bg-[var(--calibration-bg)] border border-[var(--calibration-border)] rail-calibration text-xs text-[var(--calibration-text)] leading-snug">
            <span className="font-bold text-forge-text">Калибровка весов:</span> выполняй 6–8 повторений с шагом веса до ощущения RPE 7–8 (2–3 в запасе). Как только найдешь рабочий вес, переходи к следующему упражнению.
          </div>
        </div>
      )}

      {isVisible && autoToast && createPortal(
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed top-20 inset-x-3 mx-auto w-fit max-w-md z-[240] px-4 py-2 rounded bg-[var(--bg-surface-elevated)] border-2 border-accent text-accent text-xs font-mono tabular-nums font-bold shadow-[var(--shadow-hard-md)] flex items-center gap-2"
        >
          <Zap className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
          <span>{autoToast}</span>
        </div>,
        document.body
      )}

      {setCountAdvice && (
        <div role="status" aria-live="polite" className="max-w-2xl mx-auto px-3 sm:px-4 pt-3">
          <div className="flex items-center justify-between gap-3 p-3 rounded bg-[var(--warning-bg)] border border-[var(--warning-border)] text-xs">
            <span className="font-semibold text-[var(--warning-text)]">{setCountAdvice.message}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (setCountAdvice.type === 'remove') {
                    const ex = exercises[setCountAdvice.exIdx];
                    const lastWorking = ex ? findLastUncompletedWorkingSetIndex(ex.sets) : -1;
                    if (lastWorking !== -1) {
                      removeSet(setCountAdvice.exIdx, lastWorking);
                    }
                  } else {
                    addSet(setCountAdvice.exIdx);
                  }
                  setSetCountAdvice(null);
                }}
                className="min-h-[44px] px-3 py-2 rounded bg-[var(--bg-surface)] border border-[var(--warning-border)] text-[var(--warning-text)] font-bold flex items-center"
              >
                {setCountAdvice.buttonLabel}
              </button>
              <button
                type="button"
                onClick={() => setSetCountAdvice(null)}
                className="min-h-[44px] min-w-[44px] p-2 text-muted hover:text-forge-text flex items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                aria-label="Закрыть подсказку"
              >
                <X className="w-4 h-4" strokeWidth={1.75} />
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="session-exercises">
        {indexedBlocks.map((block, blockIdx) => {
          if (block.kind === 'single') {
            const exIdx = block.exIdx;
            return (
              <div key={block.item.exerciseId + '-' + exIdx} className="space-y-2">
                {renderCard(block.item, exIdx)}
                {expandedExIdx === exIdx && exIdx < exercises.length - 1 && (
                  <button
                    type="button"
                    onClick={() => toggleSupersetPair(exIdx)}
                    className="session-superset btn-ghost"
                  >
                    <Link2 className="w-3.5 h-3.5" strokeWidth={1.75} /> Суперсет со следующим
                  </button>
                )}
              </div>
            );
          }

          return (
            <div key={block.groupId + '-' + blockIdx} className="rounded border-2 border-accent border-l-4 bg-[var(--bg-surface-inset)] p-2.5 space-y-2 shadow-[var(--shadow-hard-sm)]">
              <div className="px-1.5 pt-0.5 flex items-center justify-between">
                <span className="font-mono text-xs font-bold uppercase tracking-wider text-accent flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" /> Суперсет · {block.indices.length} упр.
                </span>
                <button type="button" onClick={() => toggleSupersetPair(block.indices[0])} className="min-h-[44px] px-2.5 btn-ghost text-xs">
                  Развязать
                </button>
              </div>
              {block.indices.map(exIdx => renderCard(exercises[exIdx], exIdx))}
            </div>
          );
        })}

        {onStartMobility && progress.completed > 0 && (
          <button
            type="button"
            onClick={() => onStartMobility('stretch')}
            className="w-full py-3.5 px-4 min-h-[52px] rounded surface-panel border-2 border-[var(--border-strong)] hover:border-accent flex items-center justify-between gap-3 text-left transition-colors"
          >
            <span className="flex items-center gap-3 min-w-0">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded bg-[var(--accent-surface)] text-accent shrink-0">
                {stretch ? <CheckCircle2 className="h-5 w-5" aria-hidden="true" /> : <Sparkles className="h-5 w-5" aria-hidden="true" />}
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-bold text-forge-text">
                  {stretch ? 'Растяжка выполнена' : 'Растяжка после тренировки'}
                </span>
                <span className="block text-xs text-muted">
                  {stretch ? `${Math.max(1, Math.round(stretch.durationSeconds / 60))} мин · нажми, чтобы повторить` : 'Статическая растяжка по работавшим мышцам'}
                </span>
              </span>
            </span>
            <ChevronRight className="h-5 w-5 text-accent shrink-0" aria-hidden="true" />
          </button>
        )}

        <button
          type="button"
          onClick={() => setIsAddingExercise(true)}
          className="w-full py-4 min-h-[52px] border border-dashed border-[var(--border-strong)] hover:border-accent rounded bg-[var(--bg-surface)] text-xs font-bold uppercase tracking-wider text-forge-secondary hover:text-accent transition-colors flex items-center justify-center gap-2"
        >
          <Plus className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" /> Добавить упражнение
        </button>
        <button type="button" onClick={() => setShowCancelConfirm(true)}
          className="w-full min-h-[44px] mt-3 btn-ghost text-xs text-[var(--danger-text)]">
          Отменить тренировку
        </button>
      </div>

      <footer className="active-workout-dock">
        {focusTarget ? (
          <button
            type="button"
            onClick={() => focusMode ? setFocusMode(false) : openFocusForSet(focusTarget.exIdx, focusTarget.setIdx)}
            aria-label={focusMode ? 'Выключить фокус-режим' : 'Включить фокус-режим'}
            aria-pressed={focusMode}
            className="session-focus"
          >
            <span className="session-focus-icon"><Focus className="h-5 w-5" aria-hidden="true" /></span>
            <span className="session-focus-label">
              <strong>Фокус-режим</strong>
              <span>{exercises[focusTarget.exIdx].name}</span>
            </span>
            <ChevronRight className="h-5 w-5 text-muted" aria-hidden="true" />
          </button>
        ) : (
          <p className="session-dock-note">{progress.total ? 'Все подходы отмечены' : 'Добавьте упражнение, чтобы начать'}</p>
        )}
      </footer>

      {focusMode && focusTarget && !isRestTimerOpen && !rpeTarget && (
        <FocusSetOverlay
          isVisible={isVisible}
          key={`${focusTarget.exIdx}:${exercises[focusTarget.exIdx].sets[focusTarget.setIdx].id}`}
          exerciseNumber={focusTarget.exIdx + 1}
          exerciseCount={exercises.length}
          dayType={dayType}
          barbellWeight={settings.barbellWeightKg || 20}
          showIntroduction={shouldShowFocusIntroduction(settings.focusIntroEnabled, focusTarget.exIdx, introducedExercises.has(`${focusTarget.exIdx}:${exercises[focusTarget.exIdx].exerciseId}`))}
          onConfirmIntroduction={() => setIntroducedExercises(previous => new Set(previous).add(`${focusTarget.exIdx}:${exercises[focusTarget.exIdx].exerciseId}`))}
          exercise={exercises[focusTarget.exIdx]}
          set={exercises[focusTarget.exIdx].sets[focusTarget.setIdx]}
          setIndex={focusTarget.setIdx}
          onClose={() => setFocusMode(false)}
          onMinimize={onMinimizeWorkout}
          onCopyPrevious={() => copyPreviousSet(focusTarget.exIdx, focusTarget.setIdx, false)}
          skipRpePrompt={settings.skipRpePrompt}
          onWeightDelta={(delta) => updateSetWeight(focusTarget.exIdx, focusTarget.setIdx, delta)}
          onRepsDelta={(delta) => updateSetReps(focusTarget.exIdx, focusTarget.setIdx, delta)}
          onDurationDelta={(delta) => updateSetDuration(focusTarget.exIdx, focusTarget.setIdx, delta)}
          onReportDiscomfort={(area) => {
            onUpdateExercises(
              patchExercise(exercises, focusTarget.exIdx, curr => ({
                ...curr,
                discomfort: Boolean(area),
                discomfortNote: area
              }))
            );
            setFocusMode(false);
            if (area) setSwappingExIndex(focusTarget.exIdx);
          }}
          onComplete={(rpe, edits) => {
            toggleSetComplete(focusTarget.exIdx, focusTarget.setIdx, rpe, edits);
            setForcedFocus(null);
          }}
        />
      )}

      {rpeTarget && (
        <RpePickerModal
          isOpen={true}
          initialRpe={exercises[rpeTarget.exIdx].sets[rpeTarget.setIdx].rpe || 8}
          exerciseName={exercises[rpeTarget.exIdx].name}
          setLabel={`Сет ${exercises[rpeTarget.exIdx].sets[rpeTarget.setIdx].setNumber || rpeTarget.setIdx + 1}`}
          vibrationEnabled={settings.vibrationEnabled}
          onConfirm={(rpe) => {
            completeSetWithRpe(rpeTarget.exIdx, rpeTarget.setIdx, rpe);
            setRpeTarget(null);
          }}
          onSkip={() => {
            completeSetWithRpe(rpeTarget.exIdx, rpeTarget.setIdx);
            setRpeTarget(null);
          }}
        />
      )}

      <Suspense fallback={null}>
        {viewingTechniqueEx && (
          <ExerciseTechniqueModal
            exerciseId={viewingTechniqueEx.exerciseId}
            exerciseName={viewingTechniqueEx.name}
            category={viewingTechniqueEx.category}
            equipment={viewingTechniqueEx.equipment}
            animationType={viewingTechniqueEx.animationType || 'bench-press'}
            gifUrl={viewingTechniqueEx.gifUrl}
            technique={viewingTechniqueEx.technique}
            isOpen={true}
            onClose={() => setViewingTechniqueEx(null)}
            onOpenSwapModal={() => {
              const idx = exercises.findIndex(e => e.exerciseId === viewingTechniqueEx.exerciseId);
              if (idx !== -1) setSwappingExIndex(idx);
            }}
          />
        )}

        {swappingExIndex !== null && exercises[swappingExIndex] && (
          <ExerciseSwapModal
            currentExercise={{
              id: exercises[swappingExIndex].exerciseId,
              name: exercises[swappingExIndex].name,
              category: exercises[swappingExIndex].category,
              equipment: exercises[swappingExIndex].equipment,
              alternatives: exercises[swappingExIndex].alternatives
            }}
            isOpen={true}
            onClose={() => setSwappingExIndex(null)}
            onSelectAlternative={handleSwapExercise}
          />
        )}

        {isAddingExercise && (
          <ExerciseSwapModal
            currentExercise={{
              id: '',
              name: 'Новое упражнение',
              category: 'Chest',
              alternatives: []
            }}
            isOpen={true}
            onClose={() => setIsAddingExercise(false)}
            onSelectAlternative={handleAddNewExercise}
          />
        )}

        {selectedPlateCalcWeight !== null && (
          <PlateCalculatorModal
            initialWeight={selectedPlateCalcWeight}
            isOpen={true}
            onClose={() => setSelectedPlateCalcWeight(null)}
          />
        )}
      </Suspense>

      <EmptyWorkoutConfirmModal
        isOpen={showEmptyConfirm}
        onDiscard={() => {
          setShowEmptyConfirm(false);
          onCancelWorkout();
        }}
        onSaveEmpty={() => {
          setShowEmptyConfirm(false);
          doFinish();
        }}
        onBack={() => setShowEmptyConfirm(false)}
      />

      <ConfirmDialog
        isOpen={showCancelConfirm}
        title="Отменить тренировку?"
        message="Несохранённый прогресс текущей сессии будет потерян."
        confirmLabel="Отменить тренировку"
        cancelLabel="Продолжить"
        tone="danger"
        onConfirm={() => {
          setShowCancelConfirm(false);
          onCancelWorkout();
        }}
        onCancel={() => setShowCancelConfirm(false)}
      />
    </div>
  );
};
