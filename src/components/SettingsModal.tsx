import React, { useRef, useState } from 'react';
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
import { AppSettings, CompletedWorkout } from '../types';
import { storageService, getLocalStorageUsage, LOCALSTORAGE_BUDGET_BYTES } from '../services/storageService';
import { downloadCsv, workoutsToCsv } from '../utils/healthExport';
import { cn } from '../utils/cn';
import { useDialogA11y } from '../hooks/useDialogA11y';
import { normalizeHeavyLightConfig } from '../utils/heavyLight';
import { exportProgramOnlyJson } from '../utils/aiCoachSync';
import { HeavyLightConfigEditor } from './DayTypeBadge';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: AppSettings;
  history?: CompletedWorkout[];
  onUpdateSettings: (newSettings: AppSettings) => void;
  onDataReload: () => void;
  onImportProgram?: (jsonText: string) => boolean;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  settings,
  history = [],
  onUpdateSettings,
  onDataReload,
  onImportProgram
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const programFileRef = useRef<HTMLInputElement>(null);
  const [importStatus, setImportStatus] = useState<string | null>(null);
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
    if (!file) return;

    const reader = new FileReader();
    reader.onload = event => {
      const content = event.target?.result as string;
      if (content) {
        const ok = storageService.importBackupJson(content);
        if (ok) {
          setImportStatus('Резервная копия успешно восстановлена!');
          onDataReload();
          setTimeout(() => setImportStatus(null), 3000);
        } else {
          setImportStatus('Ошибка чтения файла. Проверьте формат JSON.');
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
    if (!file || !onImportProgram) return;
    const reader = new FileReader();
    reader.onload = event => {
      const content = event.target?.result as string;
      if (content && onImportProgram(content)) {
        setImportStatus('Программа импортирована (ваша история сохранена)!');
        onDataReload();
        setTimeout(() => setImportStatus(null), 3500);
      } else {
        setImportStatus('Неверный формат файла программы.');
      }
    };
    reader.readAsText(file);
  };

  const handleUndoImport = () => {
    if (storageService.restoreEmergencySnapshot()) {
      setImportStatus('Предыдущее состояние успешно возвращено (Undo)!');
      onDataReload();
      setTimeout(() => setImportStatus(null), 4000);
    }
  };

  const handleReset = () => {
    if (window.confirm('Внимание! Это удалит все сохраненные тренировки и сбросит прогресс к начальным настройкам. Продолжить?')) {
      storageService.resetAllData();
      onDataReload();
      onClose();
    }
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
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-forge-base/90 animate-fade-in text-forge-text">
      <div ref={containerRef} {...dialogProps} className="w-full max-w-md surface-panel p-4 sm:p-6 border-2 border-[var(--border-strong)] shadow-[var(--shadow-hard-md)] max-h-[min(92dvh,calc(100dvh-1.5rem))] overflow-y-auto">

        {/* Header */}
        <div className="flex items-center justify-between pb-3 sm:pb-4 border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-2">
            <Settings className="w-5 h-5 text-accent" strokeWidth={1.75} />
            <h3 id="settings-dialog-title" className="font-display uppercase font-bold text-lg text-forge-text">Настройки IronForge</h3>
          </div>
          <button 
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-muted hover:text-forge-text rounded border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)]"
            aria-label="Закрыть"
          >
            <X className="w-5 h-5" strokeWidth={1.75} />
          </button>
        </div>

        {history.length > 0 && (!settings.lastBackupAt || Date.now() - settings.lastBackupAt > 14 * 86400000) && <p className="mt-3 rounded border border-[var(--warning-border)] bg-[var(--warning-bg)] p-3 text-xs text-[var(--warning-text)]">Пора сохранить резервную копию тренировок в JSON.</p>}
        <div className="mt-3 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-inset)] p-3 text-xs text-muted tabular-nums">Данные приложения: {(storageUsage / 1048576).toFixed(1)} МБ из ~5 МБ{storageUsage / LOCALSTORAGE_BUDGET_BYTES > 0.6 && <p className="mt-1 text-[var(--warning-text)]">Места остаётся мало. Скачайте резервную копию.</p>}</div>

        {/* Settings list */}
        <div className="my-5 space-y-3">
          
          {/* Sound Toggle */}
          <div className="flex items-center justify-between bg-[var(--bg-surface-inset)] p-3.5 rounded border border-[var(--border-subtle)]">
            <div className="flex items-center gap-3">
              {settings.soundEnabled ? (
                <Volume2 className="w-5 h-5 text-accent" strokeWidth={1.75} />
              ) : (
                <VolumeX className="w-5 h-5 text-muted" strokeWidth={1.75} />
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

          {/* Vibration Toggle */}
          <div className="flex items-center justify-between bg-[var(--bg-surface-inset)] p-3.5 rounded border border-[var(--border-subtle)]">
            <div className="flex items-center gap-3">
              <Smartphone className="w-5 h-5 text-accent" strokeWidth={1.75} />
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

          {/* Voice countdown */}
          <div className="flex items-center justify-between bg-[var(--bg-surface-inset)] p-3.5 rounded border border-[var(--border-subtle)]">
            <div className="flex items-center gap-3">
              <Mic className="w-5 h-5 text-accent" strokeWidth={1.75} />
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

          {/* Audio Ducking Toggle */}
          <div className="flex items-center justify-between bg-[var(--bg-surface-inset)] p-3.5 rounded border border-[var(--border-subtle)]">
            <div className="flex items-center gap-3">
              <Volume1 className="w-5 h-5 text-accent" strokeWidth={1.75} />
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

          {/* Focus mode default */}
          <div className="flex items-center justify-between bg-[var(--bg-surface-inset)] p-3.5 rounded border border-[var(--border-subtle)]">
            <div className="flex items-center gap-3">
              <Focus className="w-5 h-5 text-accent" strokeWidth={1.75} />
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

          {/* Heavy/Light Alternation */}
          <div className="bg-[var(--bg-surface-inset)] p-3.5 rounded border border-[var(--border-subtle)] space-y-2">
            {settings.activeProgram && (
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <SlidersHorizontal className="w-5 h-5 text-accent shrink-0" strokeWidth={1.75} />
                  <div className="min-w-0">
                    <span className="font-semibold text-sm text-forge-text block">Чередовать тяжёлые/лёгкие дни</span>
                    <span className="text-xs text-muted block">Авточередование в программе</span>
                  </div>
                </div>
                {renderToggle(
                  Boolean(settings.activeProgram.alternateHeavyLight),
                  () =>
                    onUpdateSettings({
                      ...settings,
                      activeProgram: {
                        ...settings.activeProgram!,
                        alternateHeavyLight: !settings.activeProgram!.alternateHeavyLight
                      }
                    }),
                  'Чередовать тяжёлые/лёгкие дни'
                )}
              </div>
            )}
            <div className={cn('flex items-center justify-between gap-2', settings.activeProgram && 'border-t border-[var(--border-subtle)] pt-2')}>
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
            <details className="border-t border-[var(--border-subtle)] pt-2 group">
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

          {/* Barbell Weight default */}
          <div className="bg-[var(--bg-surface-inset)] p-3.5 rounded border border-[var(--border-subtle)] space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-sm text-forge-text">Вес грифа по умолчанию</span>
              <span className="font-mono text-xs text-accent font-bold tabular-nums">{settings.barbellWeightKg} кг</span>
            </div>
            <div className="flex gap-2">
              {[20, 15, 10].map(w => (
                <button
                  key={w}
                  onClick={() => onUpdateSettings({ ...settings, barbellWeightKg: w })}
                  type="button"
                  className={cn(
                    'flex-1 min-h-[44px] flex items-center justify-center py-1.5 rounded text-xs font-semibold font-mono tabular-nums border',
                    settings.barbellWeightKg === w
                      ? 'btn-accent'
                      : 'bg-[var(--bg-surface)] text-muted border-[var(--border-subtle)]'
                  )}
                >
                  {w} кг
                </button>
              ))}
            </div>
          </div>

          {/* Health CSV + Backup */}
          <div className="bg-[var(--bg-surface-inset)] p-3.5 rounded border border-[var(--border-subtle)] space-y-3">
            <span className="text-xs font-bold uppercase tracking-wider text-muted block">
              Экспорт и резервные копии
            </span>
            <button
              onClick={() => {
                downloadCsv(
                  `ironforge_health_${new Date().toISOString().slice(0, 10)}.csv`,
                  workoutsToCsv(history)
                );
              }}
              type="button" className="w-full min-h-[44px] py-2 px-3 bg-[var(--bg-surface)] text-forge-text text-xs font-semibold rounded flex items-center justify-center gap-1.5 border border-[var(--border-strong)]"
            >
              <HeartPulse className="w-4 h-4 text-accent" strokeWidth={1.75} /> Скачать CSV тренировок
            </button>
            <div className="flex gap-2">
              <button
                onClick={handleExportProgramOnly}
                type="button"
                className="flex-1 min-h-[44px] py-2 px-3 bg-[var(--bg-surface)] text-forge-text text-xs font-semibold rounded flex items-center justify-center gap-1.5 border border-[var(--border-strong)]"
              >
                <Download className="w-4 h-4 text-accent" strokeWidth={1.75} /> План JSON
              </button>
              {onImportProgram && (
                <>
                  <button
                    onClick={() => programFileRef.current?.click()}
                    type="button"
                    className="flex-1 min-h-[44px] py-2 px-3 bg-[var(--bg-surface)] text-forge-text text-xs font-semibold rounded flex items-center justify-center gap-1.5 border border-[var(--border-strong)]"
                  >
                    <Upload className="w-4 h-4 text-accent" strokeWidth={1.75} /> Загрузить план
                  </button>
                  <input
                    ref={programFileRef}
                    type="file"
                    accept=".json"
                    className="hidden"
                    onChange={handleProgramFileChange}
                  />
                </>
              )}
            </div>
            <div className="flex gap-2">
              <button
                onClick={handleExport}
                type="button"
                className="flex-1 min-h-[44px] py-2 px-3 bg-[var(--bg-surface)] text-forge-text text-xs font-semibold rounded flex items-center justify-center gap-1.5 border border-[var(--border-strong)]"
              >
                <Download className="w-4 h-4 text-accent" strokeWidth={1.75} /> JSON
              </button>
              <button
                onClick={() => fileInputRef.current?.click()}
                type="button"
                className="flex-1 min-h-[44px] py-2 px-3 bg-[var(--bg-surface)] text-forge-text text-xs font-semibold rounded flex items-center justify-center gap-1.5 border border-[var(--border-strong)]"
              >
                <Upload className="w-4 h-4 text-accent" strokeWidth={1.75} /> Импорт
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
                type="button" className="w-full min-h-[44px] py-2 px-3 bg-[var(--warning-bg)] text-[var(--warning-text)] border border-[var(--warning-border)] text-xs font-bold rounded flex items-center justify-center gap-1.5"
              >
                <Undo2 className="w-4 h-4" strokeWidth={1.75} /> Откатить последний импорт (Undo)
              </button>
            )}

            {importStatus && (
              <p className="text-xs text-accent text-center font-medium bg-[var(--accent-surface)] p-2 rounded border border-accent">
                {importStatus}
              </p>
            )}
          </div>

          {/* Factory Reset */}
          <button
            onClick={handleReset}
            type="button" className="w-full min-h-[44px] py-2.5 text-xs font-semibold text-[var(--danger-text)] bg-[var(--danger-bg)] border border-[var(--danger-border)] rounded flex items-center justify-center gap-2"
          >
            <RotateCcw className="w-4 h-4" strokeWidth={1.75} /> Сбросить данные к заводским
          </button>

        </div>

      </div>
    </div>
  );
};
