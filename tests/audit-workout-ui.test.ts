import { isValidElement, type ComponentProps, type ReactElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActiveWorkoutView } from '../src/components/ActiveWorkoutView';
import { ExerciseProgressionModal } from '../src/components/ExerciseProgressionModal';
import { FocusSetOverlay } from '../src/components/FocusSetOverlay';
import { HomeView } from '../src/components/HomeView';
import { ReadinessCheckinModal } from '../src/components/ReadinessCheckinModal';
import { RestTimer } from '../src/components/RestTimer';
import { RpePickerModal } from '../src/components/RpePickerModal';
import { ActiveExerciseCard } from '../src/components/workout/ActiveExerciseCard';
import { EXERCISE_CATALOG } from '../src/data/exerciseCatalog';
import { buildActiveExercises } from '../src/hooks/useWorkoutSession';
import { soundService, wakeLockService } from '../src/services/audioService';
import { storageService } from '../src/services/storageService';
import type { ActiveExerciseSession, ActiveProgram, CompletedWorkout, ExerciseSession, WorkoutTemplate } from '../src/types';

// Exercise the real component handlers without a browser dependency in the unit suite.
type Cleanup = void | (() => void);
interface HookRender {
  slots: unknown[];
  index: number;
  pending: (() => void)[];
}
let hooks: HookRender;

vi.mock('react', async importOriginal => {
  const react = await importOriginal<typeof import('react')>();
  const useState = <T,>(initial: T | (() => T)) => {
    const render = hooks;
    const index = render.index++;
    if (!(index in render.slots)) render.slots[index] = typeof initial === 'function' ? (initial as () => T)() : initial;
    return [render.slots[index], (next: T | ((prev: T) => T)) => {
      render.slots[index] = typeof next === 'function' ? (next as (prev: T) => T)(render.slots[index] as T) : next;
    }];
  };
  const useRef = <T,>(value: T) => {
    const index = hooks.index++;
    return hooks.slots[index] ??= { current: value };
  };
  const useEffect = (effect: () => Cleanup, deps?: readonly unknown[]) => {
    const render = hooks;
    const index = render.index++;
    const previous = render.slots[index] as { deps?: readonly unknown[]; cleanup: Cleanup } | undefined;
    if (deps && previous?.deps?.length === deps.length && deps.every((dep, i) => Object.is(dep, previous.deps![i]))) return;
    render.pending.push(() => {
      previous?.cleanup?.();
      render.slots[index] = { deps, cleanup: effect() };
    });
  };
  const overrides = {
    useState, useRef, useEffect,
    useMemo: <T,>(factory: () => T) => factory(),
    useCallback: <T,>(callback: T) => callback
  };
  return { ...react, ...overrides, default: { ...react, ...overrides } };
});

vi.mock('../src/hooks/useDialogA11y', () => ({
  useDialogA11y: () => ({ containerRef: { current: null }, dialogProps: { role: 'dialog' } })
}));

function mount(render: () => ReactNode | Promise<ReactNode>) {
  const instance: HookRender = { slots: [], index: 0, pending: [] };
  return () => {
    hooks = instance;
    hooks.index = 0;
    const tree = render();
    if (tree instanceof Promise) throw new Error('Expected a synchronous component');
    instance.pending.splice(0).forEach(effect => effect());
    return tree;
  };
}

type Element = ReactElement<Record<string, unknown> & { children?: ReactNode }>;

function* elements(tree: ReactNode): Generator<Element> {
  if (Array.isArray(tree)) {
    for (const child of tree) yield* elements(child);
  } else if (isValidElement<Element['props']>(tree)) {
    yield tree;
    yield* elements(tree.props.children);
  } else if (tree && typeof tree === 'object' && 'containerInfo' in tree && 'children' in tree) {
    yield* elements(tree.children);
  }
}

function getText(tree: ReactNode): string {
  if (Array.isArray(tree)) return tree.map(getText).join('');
  if (isValidElement<Element['props']>(tree)) return getText(tree.props.children);
  return typeof tree === 'string' || typeof tree === 'number' ? String(tree) : '';
}

function press(tree: ReactNode, label: string) {
  const button = [...elements(tree)].find(node => node.type === 'button' &&
    (node.props['aria-label'] === label || getText(node.props.children).trim() === label));
  expect(button, label).toBeDefined();
  (button!.props.onClick as () => void)();
}

function component<P>(tree: ReactNode, type: React.FC<P>): P | undefined {
  return [...elements(tree)].find(node => node.type === type)?.props as P | undefined;
}

const noOp = () => {};
const now = Date.parse('2026-11-25T12:00:00Z');
const template: WorkoutTemplate = {
  id: 'template', name: 'Шаблон', description: '',
  exercises: [{
    id: 'bench-press', name: 'Жим', category: 'Chest', equipment: 'barbell',
    targetSets: 3, minReps: 8, maxReps: 12, currentWeight: 60, weightStep: 2.5, restSeconds: 90, history: []
  }]
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  vi.stubGlobal('localStorage', { getItem: () => null });
  vi.stubGlobal('window', Object.assign(new EventTarget(), {
    setTimeout, clearTimeout, setInterval, clearInterval
  }));
  vi.stubGlobal('document', Object.assign(new EventTarget(), {
    body: { nodeType: 1 }, visibilityState: 'visible', hidden: false
  }));
  vi.spyOn(soundService, 'haptic').mockImplementation(noOp);
  vi.spyOn(soundService, 'playCountdownBeep').mockImplementation(noOp);
  vi.spyOn(soundService, 'playRestFinishedChime').mockImplementation(noOp);
  vi.spyOn(wakeLockService, 'requestWakeLock').mockResolvedValue(false);
  vi.spyOn(storageService, 'getTemplates').mockReturnValue([template]);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function activeWorkout(focusModeDefault = false) {
  let exercises = buildActiveExercises(template, 'optimal', 'base');
  let resting = false;
  let resumeFocus: (() => void) | null = null;
  const props: ComponentProps<typeof ActiveWorkoutView> = {
    workoutName: 'Шаблон', templateId: template.id, startTime: now,
    exercises, settings: { ...storageService.getSettings(), focusModeDefault },
    onUpdateExercises: updated => { exercises = updated; },
    onCancelWorkout: noOp, onFinishWorkout: () => true,
    onTriggerRestTimer: () => { resting = true; },
    onRegisterFocusResume: resume => { resumeFocus = resume; }
  };
  const render = mount(() => ActiveWorkoutView({ ...props, exercises, isRestTimerOpen: resting }));
  const rest = mount(() => RestTimer({
    isOpen: true, initialSeconds: 90, soundEnabled: false, vibrationEnabled: false, voiceEnabled: false,
    onFinished: () => resumeFocus?.(), onClose: () => { resting = false; }
  }));
  return {
    render, rest,
    exercises: () => exercises,
    setExercises: (next: ActiveExerciseSession[]) => { exercises = next; }
  };
}

describe('Audit UI regressions', () => {
  it('timestamps a user edit to the current weight', () => {
    const update = vi.fn();
    const render = mount(() => ExerciseProgressionModal({
      exercise: template.exercises[0], isOpen: true, onClose: noOp, onUpdateExercise: update
    }));
    press(render(), 'Параметры');
    const form = render();
    const weight = [...elements(form)].find(node => node.type === 'input' && node.props.value === 60);
    expect(weight).toBeDefined();
    (weight!.props.onChange as (event: unknown) => void)({ target: { value: '65' } });
    const save = [...elements(render())].find(node => node.type === 'button' && getText(node.props.children).includes('Сохранить'));
    expect(save).toBeDefined();
    (save!.props.onClick as () => void)();
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ currentWeight: 65, manualWeightUpdatedAt: now }));
  });

  it('acknowledges missed training without applying or rebuilding the program', () => {
    const program: ActiveProgram = {
      goal: 'strength', title: 'План', daysPerWeek: 2, gymProfile: 'full',
      startedAt: new Date(now - 20 * 86_400_000).toISOString(), templateIds: [template.id]
    };
    const endTime = now - 15 * 86_400_000;
    const history: CompletedWorkout[] = [{
      id: 'workout', templateId: template.id, templateName: template.name,
      startTime: endTime - 300_000, endTime, totalVolumeKg: 50, durationMinutes: 5, totalSets: 1, exercises: []
    }];
    const apply = vi.fn();
    const render = mount(() => HomeView({
      templates: [template], history, settings: storageService.getSettings(), activeProgram: program,
      onApplyProgram: apply, onUpdateSettings: noOp, onStartWorkout: noOp, onSaveProgram: noOp
    }));
    press(render(), 'Понятно');
    expect(apply).not.toHaveBeenCalled();
    expect([...elements(render())].some(node => node.type === 'button' && getText(node.props.children) === 'Понятно')).toBe(false);
  });

  it('removes the last unfinished working set and clears advice after replacing an exercise', () => {
    const workout = activeWorkout();
    const [ex] = workout.exercises();
    const [first, second, third] = ex.sets.filter(set => set.type === 'working');
    workout.setExercises([{ ...ex, sets: [first, second, { ...third, type: 'warmup' }] }]);
    component(workout.render(), ActiveExerciseCard)!.onToggleComplete(0);
    component(workout.render(), RpePickerModal)!.onConfirm(10);
    press(workout.render(), 'Убрать подход (1)');
    expect(workout.exercises()[0].sets.map(s => s.id)).toEqual([first.id, third.id]);

    workout.setExercises([{ ...ex, sets: [first, second, third] }]);
    component(workout.render(), ActiveExerciseCard)!.onToggleComplete(0);
    component(workout.render(), RpePickerModal)!.onConfirm(10);
    component(workout.render(), ActiveExerciseCard)!.onOpenSwap();
    const swap = [...elements(workout.render())].find(node => typeof node.props.onSelectAlternative === 'function');
    (swap!.props.onSelectAlternative as (exercise: typeof EXERCISE_CATALOG[string]) => void)(EXERCISE_CATALOG['cable-glute-kickback']);
    expect(workout.exercises()[0]).toMatchObject({ exerciseId: 'cable-glute-kickback', unilateral: true });
    expect([...elements(workout.render())].some(node => getText(node.props.children).startsWith('Убрать подход ('))).toBe(false);
  });

  it('passes catalog counterweight flags through planning an added exercise', () => {
    const workout = activeWorkout();
    const sets = [1, 2, 3].map(setNumber => ({ setNumber, weight: 30, reps: 12, rpe: 8, completed: true }));
    const last: ExerciseSession = {
      id: 'old', workoutId: 'prior', date: new Date(now - 86_400_000).toISOString(),
      targetSets: 3, minReps: 8, maxReps: 12, weight: 30, sets, totalVolume: 1080, estimated1RM: 42
    };
    vi.spyOn(storageService, 'deriveExerciseHistory').mockReturnValue([last]);
    press(workout.render(), 'Добавить упражнение');
    const add = [...elements(workout.render())].find(node => typeof node.props.onSelectAlternative === 'function');
    (add!.props.onSelectAlternative as (exercise: typeof EXERCISE_CATALOG[string]) => void)(EXERCISE_CATALOG['pull-ups-assisted']);
    expect(workout.exercises()[1]).toMatchObject({ isCounterweight: true, targetWeight: 25 });
  });

  it('describes the sleep-deprived option as a set reduction and lower RPE threshold', () => {
    const render = mount(() => ReadinessCheckinModal({ template, isOpen: true, onClose: noOp, onConfirm: noOp }));
    expect([...elements(render())].some(node => getText(node.props.children) === 'Уберём 1 подход и смягчим порог по RPE')).toBe(true);
  });

  it.each([false, true])('preserves focus mode (%s) when the rest is skipped', (focusMode) => {
    const workout = activeWorkout(focusMode);
    const [ex] = workout.exercises();
    workout.setExercises([{ ...ex, sets: ex.sets.filter(set => set.type === 'working') }]);
    const view = workout.render();
    if (focusMode) {
      component(view, FocusSetOverlay)!.onComplete();
    } else {
      component(view, ActiveExerciseCard)!.onToggleComplete(0);
    }
    expect(component(workout.render(), FocusSetOverlay)).toBeUndefined();
    component(workout.render(), RpePickerModal)!.onSkip();
    expect(component(workout.render(), FocusSetOverlay)).toBeUndefined();
    press(workout.rest(), 'Пропустить отдых');
    expect(Boolean(component(workout.render(), FocusSetOverlay))).toBe(focusMode);
  });

  it('advances to the correct interval time after waking and supports pausing, resuming and resetting', () => {
    const exercise: ActiveExerciseSession = {
      ...buildActiveExercises(template, 'optimal', 'base')[0], trackingMode: 'duration', defaultDurationSeconds: 30
    };
    const render = mount(() => FocusSetOverlay({
      exercise, set: exercise.sets[0], setIndex: 0, exerciseNumber: 1, exerciseCount: 1, barbellWeight: 20,
      showIntroduction: false, onConfirmIntroduction: noOp, onClose: noOp,
      onWeightDelta: noOp, onRepsDelta: noOp, onDurationDelta: noOp, onComplete: noOp
    }));
    const shows = (label: string) => expect([...elements(render())].some(node => getText(node.props.children) === label)).toBe(true);
    press(render(), 'Старт (5с подготовка)');
    shows('00:05');
    vi.setSystemTime(now + 20_000);
    document.dispatchEvent(new Event('visibilitychange'));
    shows('00:15');
    press(render(), 'Пауза');
    vi.setSystemTime(now + 60_000);
    document.dispatchEvent(new Event('visibilitychange'));
    shows('На паузе');
    shows('00:15');
    press(render(), 'Продолжить');
    render();
    vi.setSystemTime(now + 75_000);
    document.dispatchEvent(new Event('visibilitychange'));
    shows('Интервал завершён');
    press(render(), 'Сбросить таймер интервала');
    shows('00:30');
    shows('Обратный отсчёт (5с старт)');
  });

  it('portals auto-adjustment feedback above both the rest timer and focus overlay', () => {
    const workout = activeWorkout();
    const [ex] = workout.exercises();
    workout.setExercises([{ ...ex, sets: ex.sets.filter(set => set.type === 'working') }]);
    component(workout.render(), ActiveExerciseCard)!.onToggleComplete(0);
    component(workout.render(), RpePickerModal)!.onConfirm(6);
    const tree = workout.render() as Element;
    const toast = [...elements(tree)].find(node => node.props.role === 'status' && getText(node.props.children).includes('Следующий:'));
    expect(toast).toBeDefined();
    const portal = (tree.props.children as unknown[]).find(child =>
      child && typeof child === 'object' && 'containerInfo' in child && child.containerInfo === document.body
    ) as { children: Element };
    expect(portal.children).toBe(toast);
    const rest = workout.rest();
    const current = workout.exercises()[0];
    const focus = mount(() => FocusSetOverlay({
      exercise: current, set: current.sets[1], setIndex: 1, exerciseNumber: 1, exerciseCount: 1, barbellWeight: 20,
      showIntroduction: false, onConfirmIntroduction: noOp, onClose: noOp,
      onWeightDelta: noOp, onRepsDelta: noOp, onDurationDelta: noOp, onComplete: noOp
    }))();
    const layer = (node: Element) => Number(String(node.props.className).match(/z-\[(\d+)\]/)?.[1]);
    expect(layer(toast!)).toBeGreaterThan(layer([...elements(rest)][0]));
    expect(layer(toast!)).toBeGreaterThan(layer([...elements(focus)][0]));
  });
});
