import { beforeEach, describe, expect, it } from 'vitest';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { storageService } from '../src/services/storageService';
import { buildAiCoachPreview, parseAiCoachInput } from '../src/utils/aiCoachSync';
import { ConfirmDialog, ConfirmDialogContent } from '../src/components/ConfirmDialog';
import type { WorkoutTemplate } from '../src/types';

function makeLocalStorageMock() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    get length() {
      return store.size;
    }
  };
}

describe('Release Hardening', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: makeLocalStorageMock(),
      configurable: true,
      writable: true
    });
  });

  it('strips prototype pollution keys and unknown settings during backup import', () => {
    const maliciousJson = `{
      "__proto__": { "polluted": true },
      "settings": {
        "__proto__": { "polluted": true },
        "defaultRestSeconds": 120,
        "unknownDangerousKey": "evil"
      },
      "templates": [
        {
          "id": "tpl-1",
          "name": "Тест",
          "exercises": [],
          "__proto__": { "polluted": true }
        }
      ],
      "history": []
    }`;

    const ok = storageService.importBackupJson(maliciousJson);
    expect(ok).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();

    const settings = storageService.getSettings() as unknown as Record<string, unknown>;
    expect(settings.defaultRestSeconds).toBe(120);
    expect(settings.unknownDangerousKey).toBeUndefined();
    expect(settings.polluted).toBeUndefined();
  });

  it('protects catalog lookups from Object.prototype keys like toString and constructor', () => {
    const templates: WorkoutTemplate[] = [
      {
        id: 'tpl-1',
        name: 'A',
        description: '',
        exercises: [
          {
            id: 'bench-press',
            name: 'Жим лёжа',
            category: 'Chest',
            equipment: 'barbell',
            currentWeight: 60,
            weightStep: 2.5,
            minReps: 6,
            maxReps: 10,
            targetSets: 3,
            restSeconds: 120,
            alternatives: [],
            history: []
          }
        ]
      }
    ];

    const parsed = parseAiCoachInput(
      JSON.stringify({
        exercises: [
          { exerciseId: 'toString', suggestedWeightKg: 50 },
          { exerciseId: 'constructor', replaceWithExerciseId: 'valueOf' }
        ]
      })
    );

    expect(parsed.error).toBeNull();
    expect(parsed.payload).not.toBeNull();

    const preview = buildAiCoachPreview(templates, null, parsed.payload!);
    expect(preview.applicableCount).toBe(0);
    expect(preview.skippedCount).toBe(2);
  });

  it('handles QuotaExceededError gracefully on saveActiveWorkout and saveTemplates', () => {
    const quotaStorage = {
      ...makeLocalStorageMock(),
      setItem: () => {
        const err = new Error('QuotaExceededError');
        err.name = 'QuotaExceededError';
        throw err;
      }
    };
    Object.defineProperty(globalThis, 'localStorage', {
      value: quotaStorage,
      configurable: true,
      writable: true
    });

    const workout: Parameters<typeof storageService.saveActiveWorkout>[0] = {
      templateId: 'tpl-1',
      templateName: 'Тест',
      startTime: Date.now(),
      exercises: []
    };

    expect(storageService.saveActiveWorkout(workout)).toBe(false);
    expect(storageService.saveTemplates([])).toBe(false);
  });

  it('renders ConfirmDialog with accessible dialog attributes and 48px action buttons', () => {
    const closedHtml = renderToString(
      React.createElement(ConfirmDialog, {
        isOpen: false,
        title: 'Сброс',
        message: 'Точно?',
        onConfirm: () => {},
        onCancel: () => {}
      })
    );
    expect(closedHtml).toBe('');

    const openHtml = renderToString(
      React.createElement(ConfirmDialogContent, {
        isOpen: true,
        title: 'Отменить тренировку?',
        message: 'Прогресс будет потерян.',
        confirmLabel: 'Отменить',
        cancelLabel: 'Назад',
        tone: 'danger',
        onConfirm: () => {},
        onCancel: () => {}
      })
    );
    expect(openHtml).toContain('role="dialog"');
    expect(openHtml).toContain('aria-modal="true"');
    expect(openHtml).toContain('Отменить тренировку?');
    expect(openHtml).toContain('Прогресс будет потерян.');
    expect(openHtml).toContain('min-h-[48px]');
  });
});
