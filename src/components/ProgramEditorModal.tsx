import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowDown, ArrowUp, Check, Plus, Search, Trash2, X } from 'lucide-react';
import type { ActiveProgram, Exercise, GymProfile, HeavyLightConfig, ProgramGoal, WorkoutTemplate } from '../types';
import { EXERCISE_CATALOG, type CatalogExerciseItem } from '../data/exerciseCatalog';
import { applyAccessorySchedule } from '../data/programBuilder';
import { isEquipmentAllowed } from '../utils/equipmentMap';
import { checkMuscleBalance } from '../utils/muscleBalance';
import { cn } from '../utils/cn';
import { useDialogA11y } from '../hooks/useDialogA11y';
import { normalizeHeavyLightConfig } from '../utils/heavyLight';
import { muscleCategoryLabel } from '../utils/uiLabels';
import { HeavyLightConfigEditor } from './DayTypeBadge';
import { ConfirmDialog } from './ConfirmDialog';

interface ProgramEditorModalProps {
  isOpen: boolean;
  templates: WorkoutTemplate[];
  program: ActiveProgram;
  heavyLightConfig?: HeavyLightConfig;
  heavyCompoundOnly?: boolean;
  onClose: () => void;
  onSave: (
    templates: WorkoutTemplate[],
    program: ActiveProgram,
    heavyLightConfig?: HeavyLightConfig,
    heavyCompoundOnly?: boolean
  ) => void;
}

function toExercise(item: CatalogExerciseItem, previous?: Exercise): Exercise {
  if (previous?.id === item.id) return { ...previous };
  return {
    id: item.id,
    name: item.name,
    category: item.category,
    equipment: item.equipment,
    animationType: item.animationType,
    gifUrl: item.gifUrl,
    technique: item.technique,
    alternatives: item.alternatives,
    targetSets: item.defaultSets,
    minReps: item.minReps,
    maxReps: item.maxReps,
    weightStep: item.weightStep,
    currentWeight: item.defaultWeight,
    restSeconds: item.restSeconds,
    trackingMode: item.trackingMode || 'reps',
    defaultDurationSeconds: item.defaultDurationSeconds,
    cardioIntensity: item.cardioIntensity,
    history: []
  };
}

export function hasProgramEditorUnsavedChanges(
  draft: WorkoutTemplate[],
  templates: WorkoutTemplate[],
  programDraft: ActiveProgram,
  program: ActiveProgram,
  configDraft: HeavyLightConfig,
  heavyLightConfig: HeavyLightConfig | undefined,
  heavyCompoundOnlyDraft: boolean,
  heavyCompoundOnly: boolean | undefined
): boolean {
  return (
    JSON.stringify(draft) !== JSON.stringify(templates) ||
    JSON.stringify(programDraft) !== JSON.stringify(program) ||
    JSON.stringify(configDraft) !== JSON.stringify(normalizeHeavyLightConfig(heavyLightConfig)) ||
    heavyCompoundOnlyDraft !== (heavyCompoundOnly ?? true)
  );
}

export const ProgramEditorModal: React.FC<ProgramEditorModalProps> = ({
  isOpen,
  templates,
  program,
  heavyLightConfig,
  heavyCompoundOnly = true,
  onClose,
  onSave
}) => {
  const [draft, setDraft] = useState(templates);
  const [programDraft, setProgramDraft] = useState(program);
  const [configDraft, setConfigDraft] = useState<HeavyLightConfig>(() => normalizeHeavyLightConfig(heavyLightConfig));
  const [heavyCompoundOnlyDraft, setHeavyCompoundOnlyDraft] = useState<boolean>(heavyCompoundOnly);
  const [selectedTemplateId, setSelectedTemplateId] = useState(templates[0]?.id || '');
  const [picker, setPicker] = useState<{ kind: 'add' } | { kind: 'replace'; index: number } | null>(null);
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setDraft(templates.map(t => ({ ...t, exercises: t.exercises.map(ex => ({ ...ex, history: [...ex.history] })) })));
    setProgramDraft({ ...program });
    setConfigDraft(normalizeHeavyLightConfig(heavyLightConfig));
    setHeavyCompoundOnlyDraft(heavyCompoundOnly ?? true);
    setSelectedTemplateId(templates[0]?.id || '');
    setPicker(null);
    setSearch('');
  }, [isOpen, templates, program, heavyLightConfig, heavyCompoundOnly]);

  const selected = draft.find(t => t.id === selectedTemplateId) || draft[0];
  const selectedWarnings = useMemo(() => selected ? checkMuscleBalance(selected.exercises) : [], [selected]);
  const catalogItems = useMemo(() => Object.values(EXERCISE_CATALOG)
    .filter(item => isEquipmentAllowed(item.equipment, programDraft.gymProfile || 'full'))
    .filter(item => item.name.toLowerCase().includes(search.toLowerCase()))
    .slice(0, 45), [programDraft.gymProfile, search]);

  const isDirty = useMemo(
    () =>
      hasProgramEditorUnsavedChanges(
        draft,
        templates,
        programDraft,
        program,
        configDraft,
        heavyLightConfig,
        heavyCompoundOnlyDraft,
        heavyCompoundOnly
      ),
    [draft, programDraft, configDraft, heavyCompoundOnlyDraft, templates, program, heavyLightConfig, heavyCompoundOnly]
  );

  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);

  const handleRequestClose = () => {
    if (isDirty) {
      setConfirmDiscardOpen(true);
      return;
    }
    onClose();
  };

  const { containerRef, dialogProps } = useDialogA11y({
    isOpen,
    onClose: handleRequestClose,
    titleId: 'program-editor-title'
  });

  if (!isOpen || !selected) return null;

  const updateSelected = (transform: (template: WorkoutTemplate) => WorkoutTemplate) => {
    setDraft(current => current.map(t => t.id === selected.id ? transform(t) : t));
  };

  const updateExercise = (index: number, transform: (exercise: Exercise) => Exercise) => {
    updateSelected(t => ({ ...t, exercises: t.exercises.map((ex, i) => i === index ? transform(ex) : ex) }));
  };

  const pickExercise = (item: CatalogExerciseItem) => {
    if (!picker) return;
    const existingAcrossProgram = draft.flatMap(t => t.exercises).find(ex => ex.id === item.id);
    const exercise = toExercise(item, existingAcrossProgram);
    updateSelected(t => ({
      ...t,
      exercises: picker.kind === 'add'
        ? [...t.exercises, exercise]
        : t.exercises.map((ex, i) => i === picker.index ? { ...exercise, supersetGroupId: ex.supersetGroupId } : ex)
    }));
    setPicker(null);
    setSearch('');
  };

  const commit = () => {
    const accessoryChanged =
      (programDraft.coreSessionsPerWeek ?? 2) !== (program.coreSessionsPerWeek ?? 2) ||
      (programDraft.cardioSessionsPerWeek ?? 0) !== (program.cardioSessionsPerWeek ?? 0);
    const finalTemplates = accessoryChanged
      ? applyAccessorySchedule(
          draft,
          programDraft.goal as ProgramGoal,
          programDraft.gymProfile || 'full' as GymProfile,
          programDraft.coreSessionsPerWeek ?? 2,
          programDraft.cardioSessionsPerWeek ?? 0
        )
      : draft;
    onSave(finalTemplates, { ...programDraft, templateIds: finalTemplates.map(t => t.id) }, configDraft, heavyCompoundOnlyDraft);
  };

  return (
    <div className="fixed inset-0 z-[80] bg-forge-base/90 flex items-end sm:items-center justify-center p-0 sm:p-4 text-forge-text">
      <div ref={containerRef} {...dialogProps} className="w-full max-w-xl md:max-w-lg h-[100dvh] sm:h-[min(92dvh,850px)] bg-forge-base border-2 border-[var(--border-strong)] rounded flex flex-col overflow-hidden shadow-[var(--shadow-hard-md)]">
        <header className="shrink-0 p-4 pt-[max(0.75rem,env(safe-area-inset-top))] border-b border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="forge-eyebrow">Редактор программы</p>
            <h2 id="program-editor-title" className="font-display font-bold uppercase text-lg mt-0.5 truncate">{program.title}</h2>
          </div>
          <button type="button" onClick={handleRequestClose} className="w-11 h-11 btn-secondary flex items-center justify-center shrink-0" aria-label="Закрыть"><X strokeWidth={1.75} aria-hidden="true" /></button>
        </header>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
          <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Дни программы">
            {draft.map((t, i) => (
              <button
                key={t.id}
                type="button"
                aria-pressed={t.id === selected.id}
                onClick={() => setSelectedTemplateId(t.id)}
                className={cn(
                  'shrink-0 min-h-[44px] px-3 py-2 rounded border text-xs font-bold',
                  t.id === selected.id ? 'btn-accent' : 'surface-inset text-muted hover:text-forge-text'
                )}
              >
                День {i + 1} · {t.name}
              </button>
            ))}
          </div>

          <p className="text-xs text-muted">Тренировки запускаются по очереди. Следующий день откроется после завершения текущего, независимо от дня недели.</p>

          <section className="surface-panel p-3.5 space-y-3.5">
            <div className="space-y-2">
              <div className="flex items-baseline justify-between gap-2">
                <p className="font-bold text-sm">Пресс / кор</p>
                <p className="text-xs text-muted">Сессий в неделю</p>
              </div>
              <div className="grid grid-cols-5 gap-1.5" role="group" aria-label="Сессий на пресс">
                {[0, 1, 2, 3, 4].map(n => (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={(programDraft.coreSessionsPerWeek ?? 2) === n}
                    onClick={() => setProgramDraft(p => ({ ...p, coreSessionsPerWeek: n as 0 | 1 | 2 | 3 | 4 }))}
                    className={cn(
                      'min-h-[44px] flex items-center justify-center rounded text-xs font-bold font-mono tabular-nums border',
                      (programDraft.coreSessionsPerWeek ?? 2) === n ? 'btn-accent' : 'border-[var(--border-subtle)] bg-[var(--bg-surface-inset)] text-muted'
                    )}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
              <div className="flex items-baseline justify-between gap-2">
                <p className="font-bold text-sm">Кардио</p>
                <p className="text-xs text-muted">Сессий в неделю</p>
              </div>
              <div className="grid grid-cols-6 gap-1.5" role="group" aria-label="Сессий кардио">
                {Array.from({ length: Math.min(5, programDraft.daysPerWeek) + 1 }, (_, n) => n).map(n => (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={(programDraft.cardioSessionsPerWeek || 0) === n}
                    onClick={() => setProgramDraft(p => ({ ...p, cardioSessionsPerWeek: n }))}
                    className={cn(
                      'min-h-[44px] flex items-center justify-center rounded text-xs font-bold font-mono tabular-nums border',
                      (programDraft.cardioSessionsPerWeek || 0) === n ? 'btn-accent' : 'border-[var(--border-subtle)] bg-[var(--bg-surface-inset)] text-muted'
                    )}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-3">
              <div className="min-w-0">
                <p className="font-bold text-sm">Чередовать тяжёлые/лёгкие дни</p>
                <p className="text-xs text-muted tabular-nums">
                  Тяжёлая ({configDraft.heavy.minReps}–{configDraft.heavy.maxReps} повт., {configDraft.heavy.percent1RM}%) и лёгкая ({configDraft.light.minReps}–{configDraft.light.maxReps} повт., {configDraft.light.percent1RM}%)
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(programDraft.alternateHeavyLight)}
                aria-label="Чередовать тяжёлые/лёгкие дни"
                onClick={() => setProgramDraft(p => ({ ...p, alternateHeavyLight: !p.alternateHeavyLight }))}
                className="min-h-[44px] min-w-[48px] inline-flex items-center justify-center p-0 bg-transparent border-0 shrink-0 cursor-pointer"
              >
                <span className="forge-switch-track" data-checked={Boolean(programDraft.alternateHeavyLight)}>
                  <span className="forge-switch-thumb" />
                </span>
              </button>
            </div>
            {programDraft.alternateHeavyLight && (
              <>
                <div className="flex items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-3">
                  <div className="min-w-0">
                    <p className="font-bold text-sm">Тяжёлая только для базы</p>
                    <p className="text-xs text-muted">Изоляция остаётся 8–12 повт. (~72% e1RM)</p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={heavyCompoundOnlyDraft}
                    aria-label="Тяжёлая только для базы"
                    onClick={() => setHeavyCompoundOnlyDraft(v => !v)}
                    className="min-h-[44px] min-w-[48px] inline-flex items-center justify-center p-0 bg-transparent border-0 shrink-0 cursor-pointer"
                  >
                    <span className="forge-switch-track" data-checked={heavyCompoundOnlyDraft}>
                      <span className="forge-switch-thumb" />
                    </span>
                  </button>
                </div>
                <details className="border-t border-[var(--border-subtle)] pt-2 group">
                  <summary className="min-h-[44px] flex items-center justify-between cursor-pointer list-none text-xs font-bold text-accent">
                    <span>Параметры тяжёлых и лёгких дней</span>
                    <span className="text-muted group-open:hidden">Настроить</span>
                    <span className="text-muted hidden group-open:inline">Скрыть</span>
                  </summary>
                  <div className="pt-2">
                    <HeavyLightConfigEditor config={configDraft} onChange={setConfigDraft} />
                  </div>
                </details>
              </>
            )}
            <p className="text-xs text-muted">Если изменить частоту, выбранные аксессуары будут равномерно переставлены по неделе.</p>
          </section>

          <section className="space-y-2">
            {selectedWarnings.length > 0 && (
              <div className="p-3 rounded bg-[var(--warning-bg)] border border-[var(--warning-border)] rail-warning text-xs text-[var(--warning-text)] space-y-1">
                <p className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>Баланс нагрузки:</span>
                </p>
                {selectedWarnings.map((w, idx) => (
                  <p key={idx} className="text-[var(--warning-text)]">{w.message}</p>
                ))}
              </div>
            )}
            {selected.exercises.map((ex, index) => (
              <div key={`${ex.id}-${index}`} className="surface-card p-3 flex items-center gap-2">
                <div className="flex flex-col">
                  <button type="button" onClick={() => index > 0 && updateSelected(t => { const a = [...t.exercises]; [a[index - 1], a[index]] = [a[index], a[index - 1]]; return { ...t, exercises: a }; })} className="min-h-[44px] min-w-[44px] flex items-center justify-center p-1 text-muted hover:text-forge-text" aria-label="Переместить выше"><ArrowUp className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" /></button>
                  <button type="button" onClick={() => index < selected.exercises.length - 1 && updateSelected(t => { const a = [...t.exercises]; [a[index + 1], a[index]] = [a[index], a[index + 1]]; return { ...t, exercises: a }; })} className="min-h-[44px] min-w-[44px] flex items-center justify-center p-1 text-muted hover:text-forge-text" aria-label="Переместить ниже"><ArrowDown className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" /></button>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="forge-section-label">{muscleCategoryLabel(ex.category)}</p>
                  <p className="font-semibold text-sm leading-snug mt-0.5">{ex.name}</p>
                </div>
                <button type="button" onClick={() => { setPicker({ kind: 'replace', index }); setSearch(''); }} className="px-2.5 py-2 min-h-[44px] flex items-center justify-center btn-secondary text-xs shrink-0">Заменить</button>
                <button type="button" onClick={() => updateSelected(t => ({ ...t, exercises: t.exercises.filter((_, i) => i !== index) }))} className="min-h-[44px] min-w-[44px] flex items-center justify-center p-2 rounded text-[var(--danger-text)] hover:bg-[var(--danger-bg)] shrink-0" aria-label={`Убрать ${ex.name}`}><Trash2 className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" /></button>
              </div>
            ))}
          </section>

          {picker ? (
            <section className="surface-panel p-3 space-y-2">
              <div className="flex items-center justify-between"><p className="font-bold text-sm">Выбери упражнение</p><button type="button" onClick={() => setPicker(null)} className="min-h-[44px] min-w-[44px] flex items-center justify-center p-2 text-muted" aria-label="Закрыть каталог"><X className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" /></button></div>
              <div className="relative"><Search className="absolute left-3 top-3.5 w-4 h-4 text-muted" strokeWidth={1.75} aria-hidden="true" /><input aria-label="Поиск упражнения в каталоге" value={search} onChange={e => setSearch(e.target.value)} placeholder="Поиск" className="w-full min-h-[44px] bg-[var(--bg-surface-inset)] border border-[var(--border-strong)] rounded pl-9 pr-3 text-base" /></div>
              <div className="max-h-56 overflow-y-auto space-y-1">
                {catalogItems.map(item => <button key={item.id} type="button" onClick={() => pickExercise(item)} className="w-full min-h-[44px] text-left px-3 py-2 rounded hover:bg-[var(--accent-surface)] flex items-center justify-between gap-2"><span className="text-sm truncate">{item.name}</span><Plus className="w-4 h-4 text-accent shrink-0" strokeWidth={1.75} aria-hidden="true" /></button>)}
              </div>
            </section>
          ) : (
            <button type="button" onClick={() => setPicker({ kind: 'add' })} className="w-full min-h-[48px] border border-dashed border-[var(--border-strong)] hover:border-accent rounded text-sm font-semibold text-accent flex items-center justify-center gap-2"><Plus className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />Добавить упражнение</button>
          )}
        </div>

        <footer className="shrink-0 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] border-t-2 border-[var(--border-strong)] bg-[var(--bg-surface-elevated)]">
          <button type="button" onClick={commit} className="w-full btn-accent min-h-[54px] font-bold uppercase tracking-wide flex items-center justify-center gap-2"><Check className="w-5 h-5" strokeWidth={2} aria-hidden="true" />Сохранить программу</button>
        </footer>
      </div>
      <ConfirmDialog
        isOpen={confirmDiscardOpen}
        title="Выйти без сохранения?"
        message="Несохранённые изменения программы будут потеряны."
        confirmLabel="Выйти"
        cancelLabel="Вернуться"
        tone="warning"
        onConfirm={() => {
          setConfirmDiscardOpen(false);
          onClose();
        }}
        onCancel={() => setConfirmDiscardOpen(false)}
      />
    </div>
  );
};
