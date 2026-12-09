import type { BodyTag, MobilityNeeds } from '../data/mobilityCatalog';
import { EXERCISE_CATALOG } from '../data/exerciseCatalog';
import type { EquipmentType, MobilityEquipmentSettings, MuscleCategory } from '../types';

export const DEFAULT_MOBILITY_EQUIPMENT: MobilityEquipmentSettings = {
  band: false,
  wall: true,
  pullupBar: false,
  machine: false
};

/**
 * Top-to-bottom anatomical order for sorting exercises within a phase.
 */
export const BODY_TAG_ORDER: readonly BodyTag[] = [
  'full-body',
  'neck',
  'shoulders',
  'upper-back',
  'chest',
  'lats',
  'biceps',
  'triceps',
  'forearms',
  'wrists',
  'core',
  'obliques',
  'lower-back',
  'hips',
  'hip-flexors',
  'glutes',
  'quads',
  'hamstrings',
  'adductors',
  'calves',
  'ankles'
];

const CATEGORY_TO_TAGS: Record<MuscleCategory, BodyTag[]> = {
  Chest: ['chest', 'shoulders', 'triceps', 'wrists'],
  Back: ['lats', 'upper-back', 'lower-back', 'shoulders', 'biceps', 'forearms'],
  Legs: ['quads', 'hamstrings', 'glutes', 'hips', 'hip-flexors', 'calves', 'ankles'],
  Shoulders: ['shoulders', 'upper-back', 'neck', 'triceps', 'wrists'],
  Arms: ['biceps', 'triceps', 'forearms', 'wrists', 'shoulders'],
  Core: ['core', 'obliques', 'lower-back', 'hip-flexors'],
  Cardio: ['full-body', 'calves', 'ankles', 'hips', 'quads']
};

const MUSCLE_KEYWORD_RULES: Array<[RegExp, BodyTag[]]> = [
  [/груд/i, ['chest']],
  [/дельт|плеч|ротатор|манжет/i, ['shoulders']],
  [/широчайш/i, ['lats']],
  [/ромбовид|трапец|верх\s*спины|середин[ае]\s*спины|малая\s*круглая|подостн/i, ['upper-back']],
  [/поясниц|разгибател[ия]\s*(?:поясницы|спины|позвоночника)/i, ['lower-back']],
  [/трицепс|тр[её]хглав/i, ['triceps']],
  [/бицепс\s*плеча|двуглавая\s*мышца\s*плеча|брахиалис|плечелучев/i, ['biceps', 'forearms']],
  [/бицепс\s*бедра|задняя\s*поверхность\s*бедра|полусухожильн|полуперепончат/i, ['hamstrings']],
  [/квадрицепс|четыр[её]хглав/i, ['quads']],
  [/ягодич/i, ['glutes', 'hips']],
  [/приводящ/i, ['adductors', 'hips']],
  [/сгибател[ия]\s*бедра/i, ['hip-flexors']],
  [/икронож|икр[ыа]|камбаловид/i, ['calves', 'ankles']],
  [/кос[ыа]е/i, ['obliques']],
  [/прямая\s*мышца\s*живота|мышц[ыа]?\s*кора|поперечная|\bкор\b/i, ['core']],
  [/предплеч|хват/i, ['forearms', 'wrists']],
  [/ше[яй]|шейн/i, ['neck']],
  [/кардио|вс[её]\s*тело/i, ['full-body']]
];

export interface PainAreaRule {
  avoidIds: Set<string>;
  preferIds: Set<string>;
}

export const PAIN_AREA_RULES: Record<string, PainAreaRule> = {
  'Плечо': {
    avoidIds: new Set([
      'wu-band-pass',
      'wu-plank',
      'wu-side-plank',
      'wu-pushup-light',
      'wu-inchworm',
      'st-hang',
      'st-biceps-wall',
      'st-chest-wall',
      'st-downdog'
    ]),
    preferIds: new Set([
      'wu-shrug-roll',
      'wu-arm-hug',
      'wu-scap-pushup',
      'st-chest-clasp',
      'st-cross-body',
      'st-upper-back'
    ])
  },
  'Поясница': {
    avoidIds: new Set([
      'wu-superman',
      'wu-inchworm',
      'wu-hip-hinge',
      'st-cobra',
      'st-spinal-twist',
      'st-hamstring-seat'
    ]),
    preferIds: new Set([
      'wu-cat-cow',
      'wu-dead-bug',
      'wu-bird-dog',
      'wu-glute-bridge',
      'st-knees-chest',
      'st-child',
      'st-hamstring-lying'
    ])
  },
  'Колено': {
    avoidIds: new Set([
      'wu-jacks',
      'wu-rope',
      'wu-jog',
      'wu-walking-lunge',
      'wu-air-squat',
      'wu-deep-squat',
      'st-pigeon',
      'st-deep-squat-hold',
      'st-quad-standing',
      'st-hip-flexor-lunge',
      'st-side-lunge'
    ]),
    preferIds: new Set([
      'wu-sidestep',
      'wu-march',
      'wu-glute-bridge',
      'wu-leg-swing-fb',
      'wu-leg-swing-side',
      'st-glute-fig4',
      'st-hamstring-lying',
      'st-butterfly'
    ])
  },
  'Локоть': {
    avoidIds: new Set([
      'wu-pushup-light',
      'wu-plank',
      'wu-side-plank',
      'wu-inchworm',
      'st-triceps-overhead',
      'st-biceps-wall',
      'st-hang',
      'st-downdog'
    ]),
    preferIds: new Set([
      'wu-wrist-circles',
      'wu-shrug-roll',
      'st-cross-body',
      'st-upper-back'
    ])
  },
  'Кисть': {
    avoidIds: new Set([
      'wu-plank',
      'wu-pushup-light',
      'wu-scap-pushup',
      'wu-inchworm',
      'wu-cat-cow',
      'wu-thread-needle',
      'wu-bird-dog',
      'wu-hydrant',
      'st-cobra',
      'st-downdog',
      'st-hang'
    ]),
    preferIds: new Set([
      'wu-wrist-circles',
      'wu-dead-bug',
      'wu-glute-bridge',
      'st-forearm-flexors',
      'st-forearm-extensors',
      'st-child'
    ])
  }
};

export function toAllowedMobilityNeeds(equipment?: Partial<MobilityEquipmentSettings>): Set<MobilityNeeds> {
  const merged: MobilityEquipmentSettings = {
    ...DEFAULT_MOBILITY_EQUIPMENT,
    ...equipment
  };
  const allowed = new Set<MobilityNeeds>();
  if (merged.band) allowed.add('band');
  if (merged.wall) allowed.add('wall');
  if (merged.pullupBar) allowed.add('pullup-bar');
  if (merged.machine) allowed.add('machine');
  return allowed;
}

export function mapStrengthExerciseToBodyTags(input: {
  exerciseId?: string;
  id?: string;
  name?: string;
  category: MuscleCategory;
  equipment?: EquipmentType;
}): BodyTag[] {
  const catalogId = input.exerciseId || input.id;
  const catalogItem = catalogId ? EXERCISE_CATALOG[catalogId] : undefined;
  const primaryText = catalogItem?.technique?.primaryMuscles || '';
  const nameText = catalogItem?.name || input.name || '';
  const equipment = catalogItem?.equipment || input.equipment;

  const tags = new Set<BodyTag>();

  for (const [pattern, matchedTags] of MUSCLE_KEYWORD_RULES) {
    if (pattern.test(primaryText) || pattern.test(nameText)) {
      matchedTags.forEach(tag => tags.add(tag));
    }
  }

  // Fallback to category mapping if keyword matching yielded nothing
  if (tags.size === 0) {
    for (const tag of CATEGORY_TO_TAGS[input.category] ?? ['full-body']) {
      tags.add(tag);
    }
  }

  // Add key joint tags based on movement & equipment
  if (
    (equipment === 'barbell' || equipment === 'dumbbell' || equipment === 'smith' || equipment === 'fixed-barbell') &&
    (input.category === 'Chest' || input.category === 'Shoulders' || input.category === 'Arms')
  ) {
    tags.add('wrists');
  }

  if (input.category === 'Chest' || input.category === 'Shoulders') {
    tags.add('shoulders');
    tags.add('upper-back');
  }

  if (input.category === 'Back') {
    tags.add('shoulders');
    tags.add('upper-back');
    if (/тяга|гиперэкстенз/i.test(nameText)) {
      tags.add('hips');
      tags.add('lower-back');
    }
  }

  if (input.category === 'Legs' && /присед|выпад|жим\s*ногами|хакк|сплит/i.test(nameText)) {
    tags.add('hips');
    tags.add('hip-flexors');
    tags.add('ankles');
  }

  return Array.from(tags);
}

export function getBodyTagRank(tags: BodyTag[]): number {
  const specific = tags.filter(t => t !== 'full-body');
  const pool = specific.length > 0 ? specific : tags;
  let best = BODY_TAG_ORDER.length;
  for (const tag of pool) {
    const idx = BODY_TAG_ORDER.indexOf(tag);
    if (idx !== -1 && idx < best) best = idx;
  }
  return best;
}

export function normalizePainAreaName(raw: string): string | undefined {
  const trimmed = raw.trim().toLocaleLowerCase('ru');
  if (!trimmed) return undefined;
  return Object.keys(PAIN_AREA_RULES).find(area => area.toLocaleLowerCase('ru') === trimmed);
}
