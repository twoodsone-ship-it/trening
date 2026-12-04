import { afterEach, describe, expect, it, vi } from 'vitest';
import { storageService } from '../src/services/storageService';
import { applyFocusSetEdits, parseFocusSetInput, shouldPromptForSetRpe, shouldShowFocusIntroduction } from '../src/utils/focusSetInput';

afterEach(() => vi.unstubAllGlobals());

describe('Stage 4 — quick entry and session preferences', () => {
  it('accepts both decimal separators, rounds weights and integers, and preserves zero', () => {
    expect(parseFocusSetInput('62,25', false)).toBe(62.25);
    expect(parseFocusSetInput(' 62.5 ', false)).toBe(62.5);
    expect(parseFocusSetInput('9.9', true)).toBe(10);
    expect(parseFocusSetInput('0', true)).toBe(0);
    for (const invalid of ['', ' ', '-3', 'e2', 'Infinity', '6,']) {
      expect(parseFocusSetInput(invalid, false)).toBeUndefined();
    }
  });

  it('asks for effort only when needed and keeps existing behavior for old settings', () => {
    expect(shouldPromptForSetRpe({}, undefined)).toBe(true);
    expect(shouldPromptForSetRpe({ type: 'warmup' }, undefined)).toBe(false);
    expect(shouldPromptForSetRpe({ isWarmup: true }, false)).toBe(false);
    expect(shouldPromptForSetRpe({ type: 'working' }, true)).toBe(false);
    expect(shouldPromptForSetRpe({ type: 'working' }, false, 8)).toBe(false);
  });

  it('merges direct edits into the recorded set, preserving untouched and legacy fields', () => {
    const old = { id: 'legacy', setNumber: 1, weight: 60, reps: 8, completed: false };
    expect(applyFocusSetEdits(old, {})).toEqual(old);
    expect(applyFocusSetEdits(old, { weight: 0, reps: 9 })).toEqual({
      ...old, weight: 0, reps: 9, manualWeight: true, autoAdjusted: false
    });
    expect(applyFocusSetEdits(old, { durationSeconds: 45 })).toMatchObject({ reps: 0, durationSeconds: 45 });
  });

  it('introduces only new exercises after the first one and honors the opt-out', () => {
    expect(shouldShowFocusIntroduction(undefined, 0, false)).toBe(false);
    expect(shouldShowFocusIntroduction(undefined, 1, false)).toBe(true);
    expect(shouldShowFocusIntroduction(true, 1, true)).toBe(false);
    expect(shouldShowFocusIntroduction(false, 1, false)).toBe(false);
  });

  it('defaults legacy backups and persists explicit choices across export and import', () => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key)
    });
    expect(storageService.importBackupJson(JSON.stringify({ settings: { soundEnabled: false } }))).toBe(true);
    expect(storageService.getSettings()).toMatchObject({ focusIntroEnabled: true, skipRpePrompt: false });
    storageService.saveSettings({ ...storageService.getSettings(), focusIntroEnabled: false, skipRpePrompt: true });
    const backup = storageService.exportBackupJson();
    storageService.resetAllData();
    expect(storageService.importBackupJson(backup)).toBe(true);
    expect(storageService.getSettings()).toMatchObject({ focusIntroEnabled: false, skipRpePrompt: true });
  });
});
