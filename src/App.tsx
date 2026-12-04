import React, { Suspense, lazy, useCallback, useRef } from 'react';
import { HomeView } from './components/HomeView';
import { ActiveWorkoutView } from './components/ActiveWorkoutView';
import { Navigation } from './components/Navigation';
import { PWAInstallBanner } from './components/PWAInstallBanner';
import { useWorkoutSession } from './hooks/useWorkoutSession';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { storageService } from './services/storageService';
import { soundService } from './services/audioService';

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
  const { needRefresh: [needRefresh, setNeedRefresh], updateServiceWorker } = useRegisterSW();
  const [programSetupOpen, setProgramSetupOpen] = React.useState(false);
  const [restResumeNonce, setRestResumeNonce] = React.useState(0);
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
    applyAiCoachText,
    importSharedProgram,
    confirmPermanentSwap,
    dismissPermanentSwap,
    finishWorkout,
    finishError,
    dismissFinishError,
    cancelWorkout,
    updateActiveExercises,
    triggerRestTimer,
    updateSettings
  } = useWorkoutSession();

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
      <Suspense fallback={<div className="min-h-screen bg-app-atmosphere" />}>
        <WorkoutSummaryView
          workout={pendingSummary}
          history={history}
          previousVolumeKg={previousVolumeForTemplate(pendingSummary.templateId, pendingSummary.id)}
          onDone={dismissSummary}
        />
      </Suspense>
    );
  }

  return (
    <div className="min-h-screen min-h-[100dvh] bg-forge-base text-forge-text flex flex-col font-sans selection:bg-accent selection:text-accent-ink">
      {needRefresh && !activeWorkout && (
        <div className="px-4 pt-3 max-w-lg mx-auto w-full">
          <div className="rounded border-2 border-accent bg-[var(--bg-surface)] p-3 flex items-center justify-between gap-3 text-sm">
            <span>Доступно обновление приложения</span>
            <button type="button" onClick={() => updateServiceWorker(true)} className="shrink-0 min-h-[44px] px-3 btn-accent text-xs font-bold">Обновить</button>
            <button type="button" onClick={() => setNeedRefresh(false)} className="min-h-[44px] px-2 text-muted text-xs">Позже</button>
          </div>
        </div>
      )}
      <PWAInstallBanner />

      <div className="flex-1">
        {isViewActiveWorkout && activeWorkout ? (
          <>
          {finishError && <div role="alert" className="fixed z-[70] inset-x-3 top-3 mx-auto max-w-lg rounded border-2 border-[var(--danger-border)] bg-[var(--danger-bg)] p-4 shadow-[var(--shadow-hard-md)]">
            <button type="button" onClick={dismissFinishError} aria-label="Закрыть ошибку" className="absolute right-2 top-2 min-h-[44px] min-w-[44px] rounded text-xl text-[var(--danger-text)]">×</button>
            <p className="pr-11 text-sm font-semibold text-[var(--danger-text)]">Не удалось сохранить тренировку. Она останется открытой и сохранённой на этом устройстве.</p>
            <button type="button" onClick={() => { const blob = new Blob([storageService.exportBackupJson()], { type: 'application/json' }); const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = `ironforge_backup_${new Date().toISOString().slice(0, 10)}.json`; link.click(); URL.revokeObjectURL(url); }} className="mt-3 min-h-[48px] rounded border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-4 text-sm font-bold text-forge-text">Скачать резервную копию JSON</button>
          </div>}
          <ActiveWorkoutView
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
            restResumeNonce={restResumeNonce}
            onRegisterFocusResume={registerFocusResume}
            onUpdateExercises={updateActiveExercises}
            onFinishWorkout={finishWorkout}
            onCancelWorkout={cancelWorkout}
            onTriggerRestTimer={triggerRestTimer}
          />
          </>
        ) : (
          <>
            {activeTab === 'home' && (
              <HomeView
                templates={templates}
                history={history}
                settings={settings}
                onUpdateSettings={updateSettings}
                activeProgram={activeProgram}
                onApplyProgram={applyProgram}
                onSaveProgram={saveProgramEdits}
                onStartWorkout={startWorkout}
                onStartCalibration={startCalibrationWorkout}
                onApplyQuickCalibration={applyQuickCalibration}
                onSetDeloadOverride={setDeloadOverride}
                onApplyAiCoach={applyAiCoachText}
                onConfirmPermanentSwap={confirmPermanentSwap}
                onDismissPermanentSwap={dismissPermanentSwap}
                onSetupVisibilityChange={setProgramSetupOpen}
              />
            )}

            {activeTab === 'analytics' && (
              <Suspense fallback={<div className="p-8 text-center text-muted text-sm">Загрузка…</div>}>
                <AnalyticsView history={history} templates={templates} onDataReload={loadData} onApplyAiCoach={applyAiCoachText} />
              </Suspense>
            )}

            {!programSetupOpen && (
              <Navigation
                activeTab={activeTab}
                onSelectTab={setActiveTab}
                onOpenSettings={() => setIsSettingsOpen(true)}
                hasActiveWorkout={!!activeWorkout}
                onReturnToActiveWorkout={() => setIsViewActiveWorkout(true)}
              />
            )}
          </>
        )}
      </div>

      <Suspense fallback={null}>
        <RestTimer
          initialSeconds={restTimerSeconds}
          isOpen={isRestTimerOpen}
          onClose={() => setIsRestTimerOpen(false)}
          onFinished={handleRestFinished}
          soundEnabled={settings.soundEnabled}
          vibrationEnabled={settings.vibrationEnabled}
          voiceEnabled={settings.voiceEnabled}
          clearBottomNav={!isViewActiveWorkout && !programSetupOpen}
          nextUp={restTimerNextUp}
        />

        <SettingsModal
          isOpen={isSettingsOpen}
          onClose={() => setIsSettingsOpen(false)}
          settings={settings}
          history={history}
          onUpdateSettings={updateSettings}
          onDataReload={loadData}
          onImportProgram={importSharedProgram}
        />
      </Suspense>
    </div>
  );
};
