import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { cleanBadgeText } from '../src/utils/uiLabels';
import { HomeView } from '../src/components/HomeView';
import { AnalyticsView } from '../src/components/AnalyticsView';
import { WorkoutSummaryView } from '../src/components/WorkoutSummaryView';
import { ActiveWorkoutView } from '../src/components/ActiveWorkoutView';
import { QuickCalibrationModal } from '../src/components/QuickCalibrationModal';
import { ProgramSetupFlow } from '../src/components/ProgramSetupFlow';
import { SettingsModal } from '../src/components/SettingsModal';
import { buildProgramTemplates } from '../src/data/programBuilder';
import { buildCalibrationWorkoutExercises } from '../src/utils/calibration';
import type { AppSettings, CompletedWorkout } from '../src/types';

const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u;

describe('Cobalt Light UI compliance', () => {
  it('defines the cobalt light palette, card radii, local fonts, and light-only state', () => {
    const nodeProcess = (globalThis as unknown as {
      process?: { getBuiltinModule?: (id: string) => { readFileSync: (p: string, e: string) => string } };
    }).process;
    const fsMod = nodeProcess?.getBuiltinModule?.('node:fs');
    expect(fsMod).toBeTruthy();

    const css = fsMod!.readFileSync('src/index.css', 'utf8');
    const tw = fsMod!.readFileSync('tailwind.config.js', 'utf8');
    const mainTsx = fsMod!.readFileSync('src/main.tsx', 'utf8');
    const html = fsMod!.readFileSync('index.html', 'utf8');
    const sessionHook = fsMod!.readFileSync('src/hooks/useWorkoutSession.ts', 'utf8');
    const storageTs = fsMod!.readFileSync('src/services/storageService.ts', 'utf8');

    expect(css).toContain('color-scheme: light');
    expect(css).toContain('--bg-base: #F2F5FB');
    expect(css).toContain('--accent: #2454D9');
    expect(css).toContain('--radius-sm: 9px');
    expect(css).toContain('--radius-lg: 17px');
    expect(css).not.toMatch(/\bInter\b/);
    expect(css).not.toContain('system-ui');
    expect(css).not.toContain('#c8f542');

    expect(tw).toContain('var(--font-display)');
    expect(tw).toContain('IBM Plex Sans');
    expect(tw).toContain('JetBrains Mono');
    expect(tw).not.toContain('Manrope');
    expect(tw).not.toContain('system-ui');

    expect(mainTsx).toContain('@fontsource/ibm-plex-sans');
    expect(mainTsx).toContain('@fontsource/jetbrains-mono');
    expect(html).toContain('content="#F2F5FB"');
    expect(sessionHook).not.toContain("classList.add('dark')");
    expect(storageTs).toContain("theme: 'light'");
  });

  it('strips emojis from progression badge and analysis strings via cleanBadgeText', () => {
    expect(cleanBadgeText('🎯 Цель: рабочие сеты')).toBe('Цель: рабочие сеты');
    expect(cleanBadgeText('⚡ +2.5 кг Повышение!')).toBe('+2.5 кг Повышение!');
    expect(cleanBadgeText('🛡️ Авторегуляция (60%)')).toBe('Авторегуляция (60%)');
  });

  it('renders core views and modals without glass blur, gradients, neon colors, large card radii, or emojis', () => {
    const built = buildProgramTemplates('bulk', 3, [], 'full', 1, 0, true);
    const settings: AppSettings = {
      soundEnabled: true,
      vibrationEnabled: true,
      voiceEnabled: false,
      focusModeDefault: true,
      barbellWeightKg: 20,
      defaultRestSeconds: 90,
      unit: 'kg',
      theme: 'light',
      currentWeek: 'A',
      activeProgram: built.program,
      heavyCompoundOnly: true
    };
    const calExercises = buildCalibrationWorkoutExercises('full', built.templates);
    const completed: CompletedWorkout = {
      id: 'w-forge-1',
      templateId: built.templates[0].id,
      templateName: built.templates[0].name,
      dayType: 'heavy',
      startTime: Date.now() - 2400_000,
      endTime: Date.now(),
      durationMinutes: 40,
      totalVolumeKg: 3200,
      totalSets: 4,
      exercises: [
        {
          exerciseId: 'bench-press',
          name: 'Жим штанги лёжа',
          category: 'Chest',
          targetSets: 4,
          minReps: 3,
          maxReps: 6,
          workingWeight: 90,
          sets: [{ setNumber: 1, weight: 90, reps: 5, rpe: 8 }],
          progression: {
            decision: 'INCREASE_WEIGHT',
            nextWeight: 92.5,
            targetRepRange: '3-5',
            badgeText: '⚡ +2.5 кг Повышение!',
            badgeColor: 'emerald',
            analysis: '',
            suggestedAction: 'Добавьте вес',
            consecutivePlateauCount: 0
          }
        }
      ]
    };

    const htmlChunks = [
      renderToString(
        React.createElement(HomeView, {
          templates: built.templates,
          history: [completed],
          settings,
          activeProgram: built.program,
          onUpdateSettings: () => {},
          onApplyProgram: () => {},
          onStartWorkout: () => {},
          onSaveProgram: () => {}
        })
      ),
      renderToString(
        React.createElement(AnalyticsView, {
          history: [completed],
          templates: built.templates
        })
      ),
      renderToString(
        React.createElement(WorkoutSummaryView, {
          workout: completed,
          history: [completed],
          onDone: () => {}
        })
      ),
      renderToString(
        React.createElement(ActiveWorkoutView, {
          workoutName: built.templates[0].name,
          templateId: built.templates[0].id,
          dayType: 'heavy',
          startTime: Date.now(),
          exercises: calExercises,
          settings,
          onUpdateExercises: () => {},
          onFinishWorkout: () => true,
          onCancelWorkout: () => {},
          onTriggerRestTimer: () => {}
        })
      ),
      renderToString(
        React.createElement(QuickCalibrationModal, {
          isOpen: true,
          gymProfile: 'full',
          templates: built.templates,
          onClose: () => {},
          onApply: () => {}
        })
      ),
      renderToString(
        React.createElement(ProgramSetupFlow, {
          existingTemplates: built.templates,
          onConfirm: () => {}
        })
      ),
      renderToString(
        React.createElement(SettingsModal, {
          isOpen: true,
          onClose: () => {},
          settings,
          history: [completed],
          onUpdateSettings: () => {},
          onDataReload: () => {}
        })
      )
    ];

    for (const html of htmlChunks) {
      expect(html).not.toContain('backdrop-blur');
      expect(html).not.toContain('bg-gradient');
      expect(html).not.toContain('purple-');
      expect(html).not.toContain('violet-');
      expect(html).not.toContain('rounded-2xl');
      expect(html).not.toContain('rounded-3xl');
      expect(html).not.toContain('shadow-xl');
      expect(html).not.toContain('shadow-2xl');
      expect(EMOJI_RE.test(html)).toBe(false);
    }
  });
});
