import React, { Suspense, lazy, useCallback, useEffect, useRef } from 'react';
import { HomeView } from './components/HomeView';
import { Navigation } from './components/Navigation';
import { PWAInstallOption, usePWAInstall } from './components/PWAInstallBanner';
import { useWorkoutSession } from './hooks/useWorkoutSession';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { storageService } from './services/storageService';
import { soundService } from './services/audioService';
import {
  extractPainAreas,
  generateMobilityPlan,
  type GeneratedMobilityPlan,
  type MobilityWorkoutExerciseInput
} from './services/mobilityGenerator';
import type { MobilityCompletionRecord, WorkoutTemplate } from './types';

const MobilityPlayerModal = lazy(() =>
  import('./components/MobilityPlayerModal').then(m => ({ default: m.MobilityPlayerModal }))
);

const ActiveWorkoutView = lazy(() =>
  import('./components/ActiveWorkoutView').then(m => ({ default: m.ActiveWorkoutView }))
);

const AnalyticsView = lazy(() =>
  import('./components/AnalyticsView').then(m => ({ default: m.AnalyticsView }))
);
const SettingsModal = lazy(() =>
  import('./components/SettingsModal').then(m => ({ default: m.SettingsModal }))
);
const RestTimer = lazy(() =>
  import('./components/RestTimer').then(m => ({ default: m.RestTimer }))
);
const WorkoutSummaryView = lazy(() =>
  import('./components/WorkoutSummaryView').then(m => ({ default: m.WorkoutSummaryView }))
);

export const App: React.FC = () => {
  if (import.meta.env.DEV && typeof window !== 'undefined' && window.location.search.includes('trigger_error=1')) {
    throw new Error('QA trigger error');
  }
  const pwaInstall = usePWAInstall();
  const swIntervalRef = useRef<number | null>(null);
  const { needRefresh: [needRefresh, setNeedRefresh], updateServiceWorker } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      if (swIntervalRef.current !== null) window.clearInterval(swIntervalRef.current);
      swIntervalRef.current = window.setInterval(() => {
        registration.update().catch(() => undefined);
      }, 60 * 60 * 1000);
    }
  });

  useEffect(() => {
    return () => {
      if (swIntervalRef.current !== null) {
        window.clearInterval(swIntervalRef.current);
      }
    };
  }, []);
  const [programSetupOpen, setProgramSetupOpen] = React.useState(false);
  const [showHeavyLightSettings, setShowHeavyLightSettings] = React.useState(false);
  const [restResumeNonce, setRestResumeNonce] = React.useState(0);
  const [mobilitySession, setMobilitySession] = React.useState<{
    plan: GeneratedMobilityPlan;
    target: 'home' | 'active' | 'summary';
    summaryWorkoutId?: string;
  } | null>(null);
  const focusResumeRef = useRef<(() => void) | null>(null);

  const registerFocusResume = useCallback((fn: (() => void) | null) => {
    focusResumeRef.current = fn;
  }, []);

  const {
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
  } = useWorkoutSession();

  const launchMobility = useCallback((
    mode: 'warmup' | 'stretch',
    exercises: MobilityWorkoutExerciseInput[],
    target: 'home' | 'active' | 'summary',
    summaryWorkoutId?: string
  ) => {
    const gym = activeProgram?.gymProfile || settings.gymProfile || 'full';
    const painAreas = extractPainAreas(history, gym, exercises);
    const plan = generateMobilityPlan({
      mode,
      exercises,
      length: settings.mobilityLength ?? 'standard',
      equipment: settings.mobilityEquipment,
      painAreas
    });
    setMobilitySession({ plan, target, summaryWorkoutId });
  }, [activeProgram?.gymProfile, history, settings.gymProfile, settings.mobilityEquipment, settings.mobilityLength]);

  const handleMobilityComplete = useCallback((record: MobilityCompletionRecord) => {
    if (!mobilitySession) return;
    const kind = mobilitySession.plan.mode;
    if (mobilitySession.target === 'active') {
      recordActiveMobility(kind, record);
    } else if (mobilitySession.target === 'summary' && mobilitySession.summaryWorkoutId) {
      recordCompletedMobility(mobilitySession.summaryWorkoutId, kind, record);
    }
  }, [mobilitySession, recordActiveMobility, recordCompletedMobility]);

  const handleStartHomeWarmup = useCallback((template: WorkoutTemplate) => {
    launchMobility('warmup', template.exercises, 'home');
  }, [launchMobility]);

  React.useEffect(() => {
    soundService.setDuckingEnabled(settings.audioDuckingEnabled ?? true);
  }, [settings.audioDuckingEnabled]);

  const handleRestFinished = useCallback(() => {
    setIsRestTimerOpen(false);
    setRestResumeNonce(n => n + 1);
    // Imperative open after timer closes — survives lock-screen thaw
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        focusResumeRef.current?.();
      });
    });
  }, [setIsRestTimerOpen]);

  if (pendingSummary) {
    return (
      <>
        <Suspense fallback={<div className="min-h-screen bg-app-atmosphere" />}>
          <WorkoutSummaryView
            workout={pendingSummary}
            history={history}
            previousVolumeKg={previousVolumeForTemplate(pendingSummary.templateId, pendingSummary.id)}
            onStartStretch={() => launchMobility('stretch', pendingSummary.exercises, 'summary', pendingSummary.id)}
            onDone={dismissSummary}
          />
        </Suspense>
        <Suspense fallback={null}>
          <MobilityPlayerModal
            isOpen={Boolean(mobilitySession)}
            plan={mobilitySession?.plan ?? null}
            autoAdvanceSeconds={settings.mobilityAutoAdvanceSeconds ?? 4}
            soundEnabled={settings.soundEnabled}
            vibrationEnabled={settings.vibrationEnabled}
            voiceEnabled={settings.voiceEnabled}
            audioDuckingEnabled={settings.audioDuckingEnabled ?? true}
            savedToWorkout={mobilitySession?.target !== 'home'}
            onClose={() => setMobilitySession(null)}
            onComplete={handleMobilityComplete}
          />
        </Suspense>
      </>
    );
  }

  return (
    <div className={`ironforge-app min-h-screen min-h-[100dvh] bg-forge-base text-forge-text flex flex-col font-sans selection:bg-accent selection:text-accent-ink${isRestTimerOpen && !isViewActiveWorkout ? ' app-with-minimized-rest' : ''}`}>
      {needRefresh && !activeWorkout && (
        <div className="px-4 pt-3 max-w-lg mx-auto w-full">
          <div className="rounded border-2 border-accent bg-[var(--bg-surface)] p-3 flex items-center justify-between gap-3 text-sm">
            <span>Доступно обновление приложения</span>
            <button type="button" onClick={() => { updateServiceWorker(true).catch(() => undefined); }} className="shrink-0 min-h-[44px] px-3 btn-accent text-xs font-bold">Обновить</button>
            <button type="button" onClick={() => setNeedRefresh(false)} className="min-h-[44px] px-2 text-muted text-xs">Позже</button>
          </div>
        </div>
      )}

      <main className="flex-1">
        {activeWorkout && (
          <>
          {isViewActiveWorkout && finishError && <div role="alert" className="fixed z-[70] inset-x-3 top-3 mx-auto max-w-lg rounded border-2 border-[var(--danger-border)] bg-[var(--danger-bg)] p-4 shadow-[var(--shadow-hard-md)]">
            <button type="button" onClick={dismissFinishError} aria-label="Закрыть ошибку" className="absolute right-2 top-2 min-h-[44px] min-w-[44px] rounded text-xl text-[var(--danger-text)]">×</button>
            <p className="pr-11 text-sm font-semibold text-[var(--danger-text)]">Не удалось сохранить тренировку. Она останется открытой и сохранённой на этом устройстве.</p>
            <button type="button" onClick={() => { const blob = new Blob([storageService.exportBackupJson()], { type: 'application/json' }); const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = `ironforge_backup_${new Date().toISOString().slice(0, 10)}.json`; document.body.appendChild(link); link.click(); document.body.removeChild(link); window.setTimeout(() => URL.revokeObjectURL(url), 1000); }} className="mt-3 min-h-[48px] rounded border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-4 text-sm font-bold text-forge-text">Скачать резервную копию JSON</button>
          </div>}
          <Suspense fallback={<div className="min-h-screen bg-app-atmosphere" />}>
            <ActiveWorkoutView
              isVisible={isViewActiveWorkout}
              onMinimizeWorkout={() => setIsViewActiveWorkout(false)}
              workoutName={activeWorkout.templateName}
              templateId={activeWorkout.templateId}
              readiness={activeWorkout.readiness}
              dayType={activeWorkout.dayType}
              workoutMode={activeWorkout.workoutMode}
              cycleWeek={activeWorkout.cycleWeek}
              cyclePhase={activeWorkout.cyclePhase}
              startTime={activeWorkout.startTime}
              exercises={activeWorkout.exercises}
              settings={settings}
              isRestTimerOpen={isRestTimerOpen}
              restResumeNonce={restResumeNonce}
              onRegisterFocusResume={registerFocusResume}
              onUpdateExercises={updateActiveExercises}
              onFinishWorkout={finishWorkout}
              onCancelWorkout={cancelWorkout}
              onTriggerRestTimer={triggerRestTimer}
              warmup={activeWorkout.warmup}
              stretch={activeWorkout.stretch}
              onStartMobility={mode => launchMobility(mode, activeWorkout.exercises, 'active')}
            />
          </Suspense>
          </>
        )}
        {(!isViewActiveWorkout || !activeWorkout) && (
          <>
            {activeTab === 'home' && (
              <HomeView
                templates={templates}
                history={history}
                settings={settings}
                onUpdateSettings={updateSettings}
                onOpenSettings={() => setIsSettingsOpen(true)}
                onOpenHeavyLightSettings={() => {
                  setShowHeavyLightSettings(true);
                  setIsSettingsOpen(true);
                }}
                activeProgram={activeProgram}
                onApplyProgram={applyProgram}
                onSaveProgram={saveProgramEdits}
                onStartWorkout={startWorkout}
                onStartCalibration={startCalibrationWorkout}
                onApplyQuickCalibration={applyQuickCalibration}
                onSetDeloadOverride={setDeloadOverride}
                onPreviewAiCoach={previewAiCoachText}
                onApplyAiCoach={applyAiCoachText}
                onUndoAiCoach={undoLastAiCoachApply}
                aiCoachBackupCount={aiCoachBackupCount}
                onConfirmPermanentSwap={confirmPermanentSwap}
                onDismissPermanentSwap={dismissPermanentSwap}
                onSetupVisibilityChange={setProgramSetupOpen}
                hasActiveWorkout={!!activeWorkout}
                onStartWarmup={handleStartHomeWarmup}
              />
            )}

            {activeTab !== 'home' && (
              <Suspense fallback={<div className="p-8 text-center text-muted text-sm">Загрузка…</div>}>
                <AnalyticsView
                  key={activeTab}
                  view={activeTab === 'history' ? 'history' : 'progress'}
                  onOpenSettings={() => setIsSettingsOpen(true)}
                  history={history}
                  templates={templates}
                  settings={settings}
                  onUpdateSettings={updateSettings}
                  onDataReload={loadData}
                  onPreviewAiCoach={previewAiCoachText}
                  onApplyAiCoach={applyAiCoachText}
                  onUndoAiCoach={undoLastAiCoachApply}
                  aiCoachBackupCount={aiCoachBackupCount}
                />
              </Suspense>
            )}

            {!programSetupOpen && (
              <Navigation
                activeTab={activeTab}
                onSelectTab={tab => {
                  if (tab !== activeTab) window.scrollTo(0, 0);
                  setActiveTab(tab);
                }}
                hasActiveWorkout={!!activeWorkout}
                onReturnToActiveWorkout={() => setIsViewActiveWorkout(true)}
              />
            )}
          </>
        )}
      </main>

      <Suspense fallback={null}>
        <RestTimer
          initialSeconds={restTimerSeconds}
          isOpen={isRestTimerOpen}
          onClose={() => setIsRestTimerOpen(false)}
          onFinished={handleRestFinished}
          soundEnabled={settings.soundEnabled}
          vibrationEnabled={settings.vibrationEnabled}
          voiceEnabled={settings.voiceEnabled}
          deadline={restTimerDeadline}
          forceCompact={!isViewActiveWorkout}
          nextUp={restTimerNextUp}
        />

        <SettingsModal
          isOpen={isSettingsOpen}
          onClose={() => {
            setIsSettingsOpen(false);
            setShowHeavyLightSettings(false);
          }}
          showHeavyLight={showHeavyLightSettings}
          settings={settings}
          history={history}
          onUpdateSettings={updateSettings}
          onDataReload={loadData}
          onImportProgram={importSharedProgram}
          installOption={<PWAInstallOption {...pwaInstall} />}
        />

        <MobilityPlayerModal
          isOpen={Boolean(mobilitySession)}
          plan={mobilitySession?.plan ?? null}
          autoAdvanceSeconds={settings.mobilityAutoAdvanceSeconds ?? 4}
          soundEnabled={settings.soundEnabled}
          vibrationEnabled={settings.vibrationEnabled}
          voiceEnabled={settings.voiceEnabled}
          audioDuckingEnabled={settings.audioDuckingEnabled ?? true}
          savedToWorkout={mobilitySession?.target !== 'home'}
          onClose={() => setMobilitySession(null)}
          onComplete={handleMobilityComplete}
        />
      </Suspense>
    </div>
  );
};
