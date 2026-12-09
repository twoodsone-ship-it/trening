import React, { useEffect, useRef, useState } from 'react';
import { 
  X, 
  Volume1,
  Volume2, 
  VolumeX, 
  Smartphone, 
  Download, 
  Upload, 
  RotateCcw, 
  Undo2,
  Mic,
  Focus,
  HeartPulse,
  Settings,
  SlidersHorizontal
} from 'lucide-react';
import { AppSettings, CompletedWorkout, MobilityEquipmentSettings, MobilityLength } from '../types';
import { DEFAULT_MOBILITY_EQUIPMENT } from '../utils/mobilityMapping';
import { storageService, getLocalStorageUsage, LOCALSTORAGE_BUDGET_BYTES } from '../services/storageService';
import { downloadCsv, workoutsToCsv } from '../utils/healthExport';
import { cn } from '../utils/cn';
import { useDialogA11y } from '../hooks/useDialogA11y';
import { normalizeHeavyLightConfig } from '../utils/heavyLight';
import { exportProgramOnlyJson } from '../utils/aiCoachSync';
import { HeavyLightConfigEditor } from './DayTypeBadge';
import { ConfirmDialog } from './ConfirmDialog';

const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024;

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: AppSettings;
  showHeavyLight?: boolean;
  history?: CompletedWorkout[];
  onUpdateSettings: (newSettings: AppSettings) => void;
  onDataReload: () => void;
  onImportProgram?: (jsonText: string) => boolean;
  installOption?: React.ReactNode;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  settings,
  showHeavyLight = false,
  history = [],
  onUpdateSettings,
  onDataReload,
  onImportProgram,
  installOption
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const programFileRef = useRef<HTMLInputElement>(null);
  const statusTimerRef = useRef<number | null>(null);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false);
  const heavyLightRef = useRef<HTMLDivElement>(null);
  const alternate = settings.activeProgram?.alternateHeavyLight ?? settings.alternateHeavyLightDefault ?? false;

  useEffect(() => {
    if (!isOpen || !showHeavyLight) return;
    const frame = requestAnimationFrame(() => heavyLightRef.current?.scrollIntoView({ block: 'start' }));
    return () => cancelAnimationFrame(frame);
  }, [isOpen, showHeavyLight]);

  const scheduleClearStatus = (delayMs = 3500) => {
    if (statusTimerRef.current !== null) {
      window.clearTimeout(statusTimerRef.current);
    }
    statusTimerRef.current = window.setTimeout(() => {
      setImportStatus(null);
      statusTimerRef.current = null;
    }, delayMs);
  };

  useEffect(() => {
    return () => {
      if (statusTimerRef.current !== null) {
        window.clearTimeout(statusTimerRef.current);
      }
    };
  }, []);
  const storageUsage = isOpen && typeof localStorage !== 'undefined' ? getLocalStorageUsage(localStorage) : 0;
  const { containerRef, dialogProps } = useDialogA11y({
    isOpen,
    onClose,
    titleId: 'settings-dialog-title'
  });

  if (!isOpen) return null;

  const handleExport = () => {
    const json = storageService.exportBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ironforge_backup_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onUpdateSettings(storageService.getSettings());
    setImportStatus('Резервная копия скачана.');
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      setImportStatus('Файл слишком большой (максимум 10 МБ).');
      scheduleClearStatus(4000);
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => {
      setImportStatus('Не удалось прочитать файл с устройства.');
      scheduleClearStatus(4000);
    };
    reader.onload = event => {
      const content = event.target?.result;
      if (typeof content === 'string' && content) {
        const ok = storageService.importBackupJson(content);
        if (ok) {
          setImportStatus('Резервная копия успешно восстановлена!');
          onDataReload();
          scheduleClearStatus(3000);
        } else {
          setImportStatus('Ошибка чтения файла. Проверьте формат JSON.');
          scheduleClearStatus(4000);
        }
      }
    };
    reader.readAsText(file);
  };

  const handleExportProgramOnly = () => {
    const prog = settings.activeProgram || storageService.getActiveProgram();
    const tpls = storageService.getTemplates();
    if (!prog || !tpls.length) {
      setImportStatus('Сначала выберите программу, чтобы экспортировать шаблон.');
      return;
    }
    const json = exportProgramOnlyJson(tpls, prog);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ironforge_program_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setImportStatus('Шаблон программы экспортирован (без личной истории).');
  };

  const handleProgramFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onImportProgram) return;
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      setImportStatus('Файл программы слишком большой (максимум 10 МБ).');
      scheduleClearStatus(4000);
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => {
      setImportStatus('Не удалось прочитать файл программы.');
      scheduleClearStatus(4000);
    };
    reader.onload = event => {
      const content = event.target?.result;
      if (typeof content === 'string' && content && onImportProgram(content)) {
        setImportStatus('Программа импортирована (ваша история сохранена)!');
        onDataReload();
        scheduleClearStatus(3500);
      } else {
        setImportStatus('Неверный формат файла программы.');
        scheduleClearStatus(4000);
      }
    };
    reader.readAsText(file);
  };

  const handleUndoImport = () => {
    if (storageService.restoreEmergencySnapshot()) {
      setImportStatus('Предыдущее состояние успешно возвращено (Undo)!');
      onDataReload();
      scheduleClearStatus(4000);
    }
  };

  const handleResetConfirm = () => {
    storageService.resetAllData();
    setIsResetConfirmOpen(false);
    onDataReload();
    onClose();
  };

  const renderToggle = (
    checked: boolean,
    onChange: () => void,
    label: string
  ) => (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      className="min-h-[44px] min-w-[48px] inline-flex items-center justify-center p-0 bg-transparent border-0 shrink-0 cursor-pointer"
    >
      <span className={cn('w-12 h-6 rounded-full transition relative block', checked ? 'bg-accent' : 'bg-[var(--border-strong)]')}>
        <span
          className={cn(
            'w-5 h-5 rounded-full bg-forge-text absolute top-0.5 transition-all block',
            checked ? 'right-0.5' : 'left-0.5'
          )}
        />
      </span>
    </button>
  );

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4 bg-forge-base/90 animate-fade-in text-forge-text">
      <div ref={containerRef} {...dialogProps} className="w-full max-w-md surface-panel p-4 sm:p-6 border-2 border-[var(--border-strong)] shadow-[var(--shadow-hard-md)] max-h-[min(92dvh,calc(100dvh-1.5rem))] overflow-y-auto">

        {/* Header */}
        <div className="flex items-center justify-between pb-3 sm:pb-4 border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-2.5">
            <Settings className="w-5 h-5 text-accent" strokeWidth={1.75} aria-hidden="true" />
            <div>
              <p className="forge-eyebrow">Система</p>
              <h3 id="settings-dialog-title" className="font-display uppercase font-bold text-lg text-forge-text leading-tight">Настройки IronForge</h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-muted hover:text-forge-text btn-secondary"
            aria-label="Закрыть"
          >
            <X className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        {history.length > 0 && (!settings.lastBackupAt || Date.now() - settings.lastBackupAt > 14 * 86400000) && (
          <p className="mt-3 rounded border border-[var(--warning-border)] rail-warning bg-[var(--warning-bg)] p-3 text-xs text-[var(--warning-text)]">
            Пора сохранить резервную копию тренировок в JSON.
          </p>
        )}
        <div className="mt-3 surface-inset p-3 text-xs text-muted font-mono tabular-nums">
          Данные приложения: {(storageUsage / 1048576).toFixed(1)} МБ из ~5 МБ
          {storageUsage / LOCALSTORAGE_BUDGET_BYTES > 0.6 && (
            <p className="mt-1 font-sans text-[var(--warning-text)]">Места остаётся мало. Скачайте резервную копию.</p>
          )}
        </div>

        {/* Settings list */}
        <div className="my-5 space-y-4">
          {installOption}
          <div className="space-y-1.5">
            <span className="forge-section-label px-1 block">Звук и обратная связь</span>
            <div className="surface-panel divide-y divide-[var(--border-subtle)]">
              <div className="flex items-center justify-between p-3.5 gap-3">
                <div className="flex items-center gap-3">
                  {settings.soundEnabled ? (
                    <Volume2 className="w-5 h-5 text-accent shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  ) : (
                    <VolumeX className="w-5 h-5 text-muted shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  )}
                  <div>
                    <span className="font-semibold text-sm text-forge-text block">Звуки таймера</span>
                    <span className="text-xs text-muted">Сигнал окончания отдыха</span>
                  </div>
                </div>
                {renderToggle(
                  settings.soundEnabled,
                  () => onUpdateSettings({ ...settings, soundEnabled: !settings.soundEnabled }),
                  'Звуки таймера'
                )}
              </div>

              <div className="flex items-center justify-between p-3.5 gap-3">
                <div className="flex items-center gap-3">
                  <Smartphone className="w-5 h-5 text-accent shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <div>
                    <span className="font-semibold text-sm text-forge-text block">Вибрация (Haptic)</span>
                    <span className="text-xs text-muted">После подхода и отдыха</span>
                  </div>
                </div>
                {renderToggle(
                  settings.vibrationEnabled,
                  () => onUpdateSettings({ ...settings, vibrationEnabled: !settings.vibrationEnabled }),
                  'Вибрация (Haptic)'
                )}
              </div>

              <div className="flex items-center justify-between p-3.5 gap-3">
                <div className="flex items-center gap-3">
                  <Mic className="w-5 h-5 text-accent shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <div>
                    <span className="font-semibold text-sm text-forge-text block">Голосовой отсчёт</span>
                    <span className="text-xs text-muted">Последние секунды отдыха</span>
                  </div>
                </div>
                {renderToggle(
                  settings.voiceEnabled,
                  () => onUpdateSettings({ ...settings, voiceEnabled: !settings.voiceEnabled }),
                  'Голосовой отсчёт'
                )}
              </div>

              <div className="flex items-center justify-between p-3.5 gap-3">
                <div className="flex items-center gap-3">
                  <Volume1 className="w-5 h-5 text-accent shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <div>
                    <span className="font-semibold text-sm text-forge-text block">Приглушать музыку при сигналах</span>
                    <span className="text-xs text-muted">Audio Session API (Safari 16.4+)</span>
                  </div>
                </div>
                {renderToggle(
                  settings.audioDuckingEnabled ?? true,
                  () => onUpdateSettings({ ...settings, audioDuckingEnabled: !(settings.audioDuckingEnabled ?? true) }),
                  'Приглушать музыку при сигналах'
                )}
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="forge-section-label px-1 block">Режим тренировки и железо</span>
            <div className="surface-panel divide-y divide-[var(--border-subtle)]">
              <div className="flex items-center justify-between p-3.5 gap-3">
                <div className="flex items-center gap-3">
                  <Focus className="w-5 h-5 text-accent shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <div>
                    <span className="font-semibold text-sm text-forge-text block">Фокус-режим по умолчанию</span>
                    <span className="text-xs text-muted">Крупный текущий сет на весь экран</span>
                  </div>
                </div>
                {renderToggle(
                  settings.focusModeDefault,
                  () => onUpdateSettings({ ...settings, focusModeDefault: !settings.focusModeDefault }),
                  'Фокус-режим по умолчанию'
                )}
              </div>

              <div className="flex items-center justify-between p-3.5 gap-3">
                <span className="font-semibold text-sm text-forge-text">Вступление в фокус-режиме</span>
                {renderToggle(settings.focusIntroEnabled !== false, () => onUpdateSettings({
                  ...settings, focusIntroEnabled: settings.focusIntroEnabled === false
                }), 'Вступление в фокус-режиме')}
              </div>
              <div className="flex items-center justify-between p-3.5 gap-3">
                <span className="font-semibold text-sm text-forge-text">Не спрашивать RPE</span>
                {renderToggle(settings.skipRpePrompt === true, () => onUpdateSettings({
                  ...settings, skipRpePrompt: !settings.skipRpePrompt
                }), 'Не спрашивать RPE')}
              </div>

              <div className="flex items-center justify-between p-3.5 gap-3">
                <div>
                  <span className="font-semibold text-sm text-forge-text block">Раздельные веса по дням</span>
                  <span className="text-xs text-muted">Для разных диапазонов повторений в сплитах на 5–6 дней</span>
                </div>
                {renderToggle(
                  settings.separateTemplateWeights === true,
                  () => onUpdateSettings({ ...settings, separateTemplateWeights: !settings.separateTemplateWeights }),
                  'Раздельные веса по дням'
                )}
              </div>

              <div ref={heavyLightRef} className="p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <SlidersHorizontal className="w-5 h-5 text-accent shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      <div className="min-w-0">
                        <span className="font-semibold text-sm text-forge-text block">Чередовать тяжёлые/лёгкие дни</span>
                        <span className="text-xs text-muted block">Авточередование в программе</span>
                      </div>
                    </div>
                    {renderToggle(
                      alternate,
                      () =>
                        onUpdateSettings({
                          ...settings,
                          alternateHeavyLightDefault: !alternate,
                          activeProgram: settings.activeProgram ? { ...settings.activeProgram, alternateHeavyLight: !alternate } : settings.activeProgram
                        }),
                      'Чередовать тяжёлые/лёгкие дни'
                    )}
                  </div>
                <div className={cn('flex items-center justify-between gap-2', settings.activeProgram && 'border-t border-[var(--border-subtle)] pt-2.5')}>
                  <div className="min-w-0">
                    <span className="font-semibold text-sm text-forge-text block">Тяжёлая только для базы</span>
                    <span className="text-xs text-muted block">Изоляция 8–12 повт. (~72% e1RM) в тяжёлый день</span>
                  </div>
                  {renderToggle(
                    settings.heavyCompoundOnly ?? true,
                    () =>
                      onUpdateSettings({
                        ...settings,
                        heavyCompoundOnly: !(settings.heavyCompoundOnly ?? true)
                      }),
                    'Тяжёлая только для базы'
                  )}
                </div>
                <details className="border-t border-[var(--border-subtle)] pt-2 group" open={showHeavyLight || undefined}>
                  <summary className="min-h-[44px] flex items-center justify-between cursor-pointer list-none text-xs font-bold text-accent">
                    <span>Параметры тяжёлых и лёгких дней</span>
                    <span className="text-muted group-open:hidden">Настроить</span>
                    <span className="text-muted hidden group-open:inline">Скрыть</span>
                  </summary>
                  <div className="pt-2">
                    <HeavyLightConfigEditor
                      config={normalizeHeavyLightConfig(settings.heavyLightConfig)}
                      onChange={heavyLightConfig => onUpdateSettings({ ...settings, heavyLightConfig })}
                    />
                  </div>
                </details>
              </div>

              <div className="p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm text-forge-text">Вес грифа по умолчанию</span>
                  <span className="font-mono text-xs text-accent font-bold tabular-nums">{settings.barbellWeightKg} кг</span>
                </div>
                <div role="group" aria-label="Вес грифа по умолчанию" className="grid grid-cols-3 gap-2">
                  {[20, 15, 10].map(w => (
                    <button
                      key={w}
                      aria-pressed={settings.barbellWeightKg === w}
                      onClick={() => onUpdateSettings({ ...settings, barbellWeightKg: w })}
                      type="button"
                      className={cn(
                        'min-h-[44px] flex items-center justify-center py-1.5 rounded text-xs font-semibold font-mono tabular-nums border',
                        settings.barbellWeightKg === w
                          ? 'btn-accent'
                          : 'bg-[var(--bg-surface-inset)] text-muted border-[var(--border-subtle)]'
                      )}
                    >
                      {w} кг
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="forge-section-label px-1 block">Разминка и растяжка</span>
            <div className="surface-panel divide-y divide-[var(--border-subtle)]">
              <div className="p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm text-forge-text">Длительность программы</span>
                  <span className="font-mono text-xs text-accent font-bold">
                    {(settings.mobilityLength ?? 'standard') === 'short'
                      ? '3–5 мин'
                      : (settings.mobilityLength ?? 'standard') === 'long'
                        ? '8–10 мин'
                        : '5–8 мин'}
                  </span>
                </div>
                <div role="group" aria-label="Длительность разминки и растяжки" className="grid grid-cols-3 gap-2">
                  {([
                    { id: 'short', label: 'Короткая' },
                    { id: 'standard', label: 'Стандарт' },
                    { id: 'long', label: 'Длинная' }
                  ] as { id: MobilityLength; label: string }[]).map(opt => {
                    const active = (settings.mobilityLength ?? 'standard') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onUpdateSettings({ ...settings, mobilityLength: opt.id })}
                        className={cn(
                          'min-h-[44px] flex items-center justify-center py-1.5 rounded text-xs font-semibold border',
                          active
                            ? 'btn-accent'
                            : 'bg-[var(--bg-surface-inset)] text-muted border-[var(--border-subtle)]'
                        )}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm text-forge-text">Авто-переход (пауза)</span>
                  <span className="font-mono text-xs text-accent font-bold tabular-nums">
                    {(settings.mobilityAutoAdvanceSeconds ?? 4) === 0 ? 'Вручную' : `${settings.mobilityAutoAdvanceSeconds ?? 4} с`}
                  </span>
                </div>
                <div role="group" aria-label="Пауза авто-перехода" className="grid grid-cols-4 gap-2">
                  {[0, 3, 4, 5].map(sec => {
                    const active = (settings.mobilityAutoAdvanceSeconds ?? 4) === sec;
                    return (
                      <button
                        key={sec}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onUpdateSettings({ ...settings, mobilityAutoAdvanceSeconds: sec })}
                        className={cn(
                          'min-h-[44px] flex items-center justify-center py-1.5 rounded text-xs font-semibold font-mono tabular-nums border',
                          active
                            ? 'btn-accent'
                            : 'bg-[var(--bg-surface-inset)] text-muted border-[var(--border-subtle)]'
                        )}
                      >
                        {sec === 0 ? 'Выкл' : `${sec} с`}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="p-3.5 space-y-2.5">
                <span className="font-semibold text-sm text-forge-text block">Инвентарь для разминки и растяжки</span>
                <div className="grid grid-cols-1 gap-2">
                  {([
                    { key: 'band', label: 'Есть резина' },
                    { key: 'pullupBar', label: 'Есть турник' },
                    { key: 'wall', label: 'Есть стена' },
                    { key: 'machine', label: 'Есть кардиотренажёр' }
                  ] as { key: keyof MobilityEquipmentSettings; label: string }[]).map(item => {
                    const eq = { ...DEFAULT_MOBILITY_EQUIPMENT, ...settings.mobilityEquipment };
                    const checked = eq[item.key];
                    return (
                      <label
                        key={item.key}
                        className="min-h-[44px] flex items-center justify-between gap-3 px-3 py-2 rounded bg-[var(--bg-surface-inset)] border border-[var(--border-subtle)] cursor-pointer"
                      >
                        <span className="text-sm text-forge-text">{item.label}</span>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            onUpdateSettings({
                              ...settings,
                              mobilityEquipment: { ...eq, [item.key]: !checked }
                            })
                          }
                          className="h-5 w-5 accent-[var(--accent)] cursor-pointer"
                        />
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="forge-section-label px-1 block">Экспорт и резервные копии</span>
            <div className="surface-panel p-3.5 space-y-2.5">
              <button
                onClick={() => {
                  downloadCsv(
                    `ironforge_health_${new Date().toISOString().slice(0, 10)}.csv`,
                    workoutsToCsv(history)
                  );
                }}
                type="button"
                className="w-full min-h-[44px] py-2 px-3 btn-secondary text-xs flex items-center justify-center gap-1.5"
              >
                <HeartPulse className="w-4 h-4 text-accent" strokeWidth={1.75} aria-hidden="true" /> Скачать CSV тренировок
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={handleExportProgramOnly}
                  type="button"
                  className="min-h-[44px] py-2 px-3 btn-secondary text-xs flex items-center justify-center gap-1.5"
                >
                  <Download className="w-4 h-4 text-accent shrink-0" strokeWidth={1.75} aria-hidden="true" /> План JSON
                </button>
                {onImportProgram ? (
                  <>
                    <button
                      onClick={() => programFileRef.current?.click()}
                      type="button"
                      className="min-h-[44px] py-2 px-3 btn-ghost text-xs flex items-center justify-center gap-1.5"
                    >
                      <Upload className="w-4 h-4 text-accent shrink-0" strokeWidth={1.75} aria-hidden="true" /> Загрузить план
                    </button>
                    <input
                      ref={programFileRef}
                      type="file"
                      accept=".json"
                      className="hidden"
                      onChange={handleProgramFileChange}
                    />
                  </>
                ) : (
                  <div />
                )}
                <button
                  onClick={handleExport}
                  type="button"
                  className="min-h-[44px] py-2 px-3 btn-secondary text-xs flex items-center justify-center gap-1.5"
                >
                  <Download className="w-4 h-4 text-accent shrink-0" strokeWidth={1.75} aria-hidden="true" /> Полный JSON
                </button>
                <button
                  onClick={() => fileInputRef.current?.click()}
                  type="button"
                  className="min-h-[44px] py-2 px-3 btn-ghost text-xs flex items-center justify-center gap-1.5"
                >
                  <Upload className="w-4 h-4 text-accent shrink-0" strokeWidth={1.75} aria-hidden="true" /> Восстановить JSON
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json"
                  className="hidden"
                  onChange={handleFileChange}
                />
              </div>

              {storageService.hasEmergencySnapshot() && (
                <button
                  onClick={handleUndoImport}
                  type="button"
                  className="w-full min-h-[44px] py-2 px-3 bg-[var(--warning-bg)] text-[var(--warning-text)] border border-[var(--warning-border)] text-xs font-bold rounded flex items-center justify-center gap-1.5"
                >
                  <Undo2 className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" /> Откатить последний импорт (Undo)
                </button>
              )}

              {importStatus && (
                <p role="status" aria-live="polite" className="text-xs text-accent text-center font-medium bg-[var(--accent-surface)] p-2 rounded border border-accent">
                  {importStatus}
                </p>
              )}
            </div>
          </div>

          <button
            onClick={() => setIsResetConfirmOpen(true)}
            type="button"
            className="w-full min-h-[44px] py-2.5 text-xs btn-danger flex items-center justify-center gap-2"
          >
            <RotateCcw className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" /> Сбросить данные к заводским
          </button>

        </div>

      </div>

      <ConfirmDialog
        isOpen={isResetConfirmOpen}
        title="Сбросить все данные?"
        message="Это удалит все сохранённые тренировки и сбросит прогресс к начальным настройкам. Продолжить?"
        confirmLabel="Сбросить"
        cancelLabel="Отмена"
        tone="danger"
        onConfirm={handleResetConfirm}
        onCancel={() => setIsResetConfirmOpen(false)}
      />
    </div>
  );
};
