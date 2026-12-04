import React, { useEffect, useState } from 'react';
import { Activity, CheckCircle2, Eye, Gauge, Maximize2, Minimize2, Sparkles } from 'lucide-react';
import { EXERCISE_GIF_MAP } from '../data/exerciseCatalog';
import type { ExerciseTechniqueGuide } from '../types';
import { cn } from '../utils/cn';

interface ExerciseAnimationProps {
  exerciseId?: string;
  animationType: string;
  gifUrl?: string;
  category?: string;
  exerciseName?: string;
  technique?: ExerciseTechniqueGuide;
}

interface FormCue {
  text: string;
  type: 'good' | 'angle' | 'focus';
}

const EXERCISE_CUES: Record<string, { cues: FormCue[]; primary: string; secondary: string; startTip: string; finishTip: string }> = {
  'bench-press': {
    primary: 'Грудные',
    secondary: 'Передняя дельта, трицепс',
    startTip: 'Штанга на линии сосков, лопатки сведены, локти ~75°',
    finishTip: 'Выжмите вверх без отрыва таза, локти не выпрямлять в замок резко',
    cues: [
      { text: 'Локти 70–75° к корпусу', type: 'angle' },
      { text: 'Лопатки прижаты к скамье', type: 'good' },
      { text: 'Опускание на линию сосков', type: 'focus' }
    ]
  },
  squat: {
    primary: 'Квадрицепсы, ягодицы',
    secondary: 'Кор, разгибатели спины',
    startTip: 'Стойка на ширине плеч, носки чуть наружу, гриф на трапециях',
    finishTip: 'Бедро до параллели, колени по носкам, грудь вверх',
    cues: [
      { text: 'Глубина до параллели', type: 'angle' },
      { text: 'Колени сонаправлены с носками', type: 'good' },
      { text: 'Таз назад, спина нейтральна', type: 'focus' }
    ]
  },
  row: {
    primary: 'Толщина спины',
    secondary: 'Бицепс, задняя дельта',
    startTip: 'Наклон 45–60°, руки вытянуты, корпус стабилен',
    finishTip: 'Тяга к животу, лопатки сведены, без рывка',
    cues: [
      { text: 'Тяните к низу живота', type: 'focus' },
      { text: 'Локти вдоль корпуса', type: 'good' },
      { text: 'Без раскачки корпусом', type: 'angle' }
    ]
  },
  'overhead-press': {
    primary: 'Дельты',
    secondary: 'Трицепс, кор',
    startTip: 'Гриф на ключицах, предплечья вертикальны, кор напряжён',
    finishTip: 'Жим над макушкой строго вверх, без прогиба поясницы',
    cues: [
      { text: 'Траектория вертикальная', type: 'angle' },
      { text: 'Ягодицы и пресс сжаты', type: 'good' },
      { text: 'Не отклоняйте голову назад резко', type: 'focus' }
    ]
  },
  'lat-pulldown': {
    primary: 'Широчайшие',
    secondary: 'Бицепс, ромбовидные',
    startTip: 'Хват шире плеч, корпус чуть назад ≤15°',
    finishTip: 'Тяга локтями вниз к рёбрам, лопатки вниз и вместе',
    cues: [
      { text: 'Тяните локтями, не кистями', type: 'focus' },
      { text: 'Отклонение ≤15°', type: 'angle' },
      { text: 'Пиковое сведение лопаток', type: 'good' }
    ]
  },
  'bicep-curl': {
    primary: 'Бицепс',
    secondary: 'Предплечья',
    startTip: 'Локти у корпуса, плечи расслаблены',
    finishTip: 'Подъём без читинга, фиксация вверху 0.5 сек',
    cues: [
      { text: 'Локти неподвижны', type: 'good' },
      { text: 'Без раскачки корпусом', type: 'focus' },
      { text: 'Контроль негатива', type: 'angle' }
    ]
  },
  core: {
    primary: 'Пресс / кор',
    secondary: 'Косые, стабилизаторы',
    startTip: 'Нейтральная поясница, рёбра «вниз»',
    finishTip: 'Сокращение пресса на выдохе без рывка шеей',
    cues: [
      { text: 'Поясница без провисания', type: 'good' },
      { text: 'Скручивание прессом, не шеей', type: 'focus' },
      { text: 'Выдох на сокращении', type: 'angle' }
    ]
  },
  cardio: {
    primary: 'Сердечно-сосудистая система',
    secondary: 'Ноги, кор',
    startTip: 'Лёгкий старт 1–2 мин, ровное дыхание',
    finishTip: 'Держите темп разговора / целевую зону пульса',
    cues: [
      { text: 'Не задерживайте дыхание', type: 'good' },
      { text: 'Мягкая постановка стопы', type: 'focus' },
      { text: 'Плечи расслаблены', type: 'angle' }
    ]
  }
};

const GENERIC_CUES = {
  primary: 'По карточке упражнения',
  secondary: 'Стабилизаторы',
  startTip: 'Прими устойчивое положение и настрой оборудование под себя.',
  finishTip: 'Выполняй движение плавно и контролируй возвращение в исходное положение.',
  cues: [
    { text: 'Сохраняй контролируемый темп', type: 'focus' as const },
    { text: 'Не задерживай дыхание', type: 'good' as const },
    { text: 'Остановись при боли или потере техники', type: 'angle' as const }
  ]
};

/**
 * GIF-first technique viewer. Phase/slider modes use clean cue panels
 * instead of broken anatomy SVG.
 */
export const ExerciseAnimation: React.FC<ExerciseAnimationProps> = ({
  exerciseId,
  animationType,
  gifUrl,
  category = 'Chest',
  exerciseName = '',
  technique
}) => {
  const reducedMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const resolvedGifUrl = reducedMotion ? undefined : gifUrl || (exerciseId && EXERCISE_GIF_MAP[exerciseId]) || undefined;
  const [viewMode, setViewMode] = useState<'gif' | 'compare' | 'scrub'>('gif');
  const [phase, setPhase] = useState<'start' | 'finish'>('start');
  const [scrub, setScrub] = useState(40);
  const [gifLoaded, setGifLoaded] = useState(false);
  const [gifError, setGifError] = useState(false);
  const [zoomed, setZoomed] = useState(false);

  const mappedCues = EXERCISE_CUES[animationType];
  const cues = technique ? {
    primary: technique.primaryMuscles,
    secondary: 'Сопутствующие мышцы работают как стабилизаторы',
    startTip: technique.setup,
    finishTip: technique.execution,
    cues: [
      { text: technique.breathing, type: 'good' as const },
      ...technique.mistakes.slice(0, 2).map((text: string) => ({ text: `Избегай: ${text}`, type: 'angle' as const }))
    ]
  } : mappedCues || GENERIC_CUES;

  useEffect(() => {
    if (viewMode !== 'gif' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const id = setInterval(() => setPhase(p => (p === 'start' ? 'finish' : 'start')), 1800);
    return () => clearInterval(id);
  }, [viewMode]);

  useEffect(() => {
    setPhase(scrub > 50 ? 'finish' : 'start');
  }, [scrub]);

  return (
    <div className="w-full rounded bg-[var(--bg-surface-inset)] border border-[var(--border-subtle)] p-3.5 space-y-4 text-forge-text">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div role="group" aria-label="Режим просмотра техники" className="flex bg-[var(--bg-surface)] p-1 rounded border border-[var(--border-subtle)] overflow-x-auto">
          {(
            [
              { id: 'gif' as const, label: 'GIF', icon: Activity },
              { id: 'compare' as const, label: '2 фазы', icon: Eye },
              { id: 'scrub' as const, label: 'Слайдер', icon: Gauge }
            ]
          ).map(m => (
            <button
              key={m.id}
              type="button"
              aria-pressed={viewMode === m.id}
              onClick={() => setViewMode(m.id)}
              className={cn(
                'min-h-[44px] px-3 py-1.5 rounded-[3px] text-xs font-bold flex items-center gap-1.5 whitespace-nowrap',
                viewMode === m.id ? 'btn-accent' : 'text-muted'
              )}
            >
              <m.icon className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" /> {m.label}
            </button>
          ))}
        </div>
        {viewMode === 'gif' && resolvedGifUrl && !gifError && (
          <button
            type="button"
            aria-label={zoomed ? 'Уменьшить анимацию' : 'Увеличить анимацию'}
            aria-pressed={zoomed}
            onClick={() => setZoomed(z => !z)}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center p-2 btn-secondary text-muted"
          >
            {zoomed ? <Minimize2 className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" /> : <Maximize2 className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />}
          </button>
        )}
      </div>

      {viewMode === 'gif' && (
        <div className="relative rounded border border-[var(--border-subtle)] bg-forge-base p-3 min-h-[240px] flex flex-col items-center">
          <div className="w-full flex justify-between mb-2">
            <span className={cn('text-xs font-bold px-2.5 py-1 rounded-[3px] border', phase === 'finish' ? 'text-accent border-accent bg-[var(--accent-surface)]' : 'text-[var(--light-text)] border-[var(--light-border)] bg-[var(--light-bg)]')}>
              {phase === 'finish' ? 'Выдох · пик' : 'Вдох · растяжение'}
            </span>
            <span className="text-xs font-bold px-2.5 py-1 rounded-[3px] bg-[var(--accent-surface)] text-accent border border-accent flex items-center gap-1">
              <Sparkles className="w-3 h-3" strokeWidth={1.75} /> Техника
            </span>
          </div>

          {resolvedGifUrl && !gifError ? (
            <img
              src={resolvedGifUrl}
              alt={exerciseName}
              onLoad={() => setGifLoaded(true)}
              onError={() => setGifError(true)}
              className={cn(
                'max-h-64 w-auto object-contain rounded transition',
                zoomed && 'scale-110',
                gifLoaded ? 'opacity-100' : 'opacity-0'
              )}
            />
          ) : (
            <PhaseCard
              title={phase === 'start' ? 'Старт' : 'Пик'}
              tip={phase === 'start' ? cues.startTip : cues.finishTip}
              accent={phase === 'start' ? 'steel' : 'forge'}
            />
          )}
        </div>
      )}

      {viewMode === 'compare' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <PhaseCard title="1. Исходное" tip={cues.startTip} accent="steel" />
          <PhaseCard title="2. Пик" tip={cues.finishTip} accent="forge" />
        </div>
      )}

      {viewMode === 'scrub' && (
        <div className="rounded border border-[var(--border-subtle)] bg-forge-base p-4 space-y-4">
          <PhaseCard
            title={scrub > 50 ? 'Ближе к пику' : 'Ближе к старту'}
            tip={scrub > 50 ? cues.finishTip : cues.startTip}
            accent={scrub > 50 ? 'forge' : 'steel'}
          />
          <input
            type="range"
            min={0}
            max={100}
            value={scrub}
            onChange={e => setScrub(Number(e.target.value))}
            className="w-full py-3 accent-[#FF5A1F]"
            aria-label="Амплитуда движения в процентах"
          />
          <div className="flex justify-between text-xs font-mono text-muted tabular-nums">
            <span>0% старт</span>
            <span className="text-accent font-bold">{scrub}%</span>
            <span>100% пик</span>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
        <div className="surface-panel p-3">
          <p className="text-xs uppercase tracking-wider text-muted font-bold">Основная мышца</p>
          <p className="font-bold text-accent mt-1">{technique?.primaryMuscles || cues.primary || category}</p>
        </div>
        <div className="surface-panel p-3">
          <p className="text-xs uppercase tracking-wider text-muted font-bold">Синергисты</p>
          <p className="font-semibold text-[var(--light-text)] mt-1">{cues.secondary}</p>
        </div>
      </div>

      <div className="space-y-2">
        {cues.cues.map((cue, i) => (
          <div key={i} className="flex items-start gap-2 p-3 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <CheckCircle2 className="w-4 h-4 text-accent shrink-0 mt-0.5" strokeWidth={1.75} />
            <span className="text-sm text-forge-text">{cue.text}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

function PhaseCard({
  title,
  tip,
  accent
}: {
  title: string;
  tip: string;
  accent: 'steel' | 'forge';
}) {
  return (
    <div
      className={cn(
        'rounded border p-4 min-h-[140px] flex flex-col justify-center',
        accent === 'forge'
          ? 'border-accent bg-[var(--accent-surface)]'
          : 'border-[var(--light-border)] bg-[var(--light-bg)]'
      )}
    >
      <p className={cn('text-xs font-bold uppercase tracking-wider mb-2', accent === 'forge' ? 'text-accent' : 'text-[var(--light-text)]')}>
        {title}
      </p>
      <p className="text-sm leading-relaxed text-forge-text">{tip}</p>
    </div>
  );
}
