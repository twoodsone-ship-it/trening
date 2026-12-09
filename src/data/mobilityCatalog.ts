/**
 * Каталог упражнений для разминки и растяжки (IronForge).
 *
 * seconds  — время на ОДНУ сторону, если perSide: true (таймер идёт дважды,
 *            на середине сигнал «Смени сторону»). Иначе время на всё упражнение.
 * targets  — теги мышц и суставов. Если в проекте уже есть свои названия мышечных
 *            групп, сделай маппинг в одном месте, а каталог не переименовывай.
 * needs    — нужный инвентарь. Если его нет у пользователя, генератор такое
 *            упражнение пропускает.
 * phase    — порядок внутри программы:
 *            разминка: general → mobility → activation
 *            растяжка: cooldown → static
 */

export type BodyTag =
  | 'neck' | 'shoulders' | 'chest' | 'upper-back' | 'lats'
  | 'biceps' | 'triceps' | 'forearms' | 'wrists'
  | 'core' | 'obliques' | 'lower-back'
  | 'hips' | 'glutes' | 'quads' | 'hamstrings' | 'adductors' | 'hip-flexors'
  | 'calves' | 'ankles' | 'full-body';

export type MobilityPhase = 'general' | 'mobility' | 'activation' | 'cooldown' | 'static';
export type MobilityNeeds = 'band' | 'wall' | 'pullup-bar' | 'machine';

export interface MobilityExercise {
  id: string;
  name: string;
  kind: 'warmup' | 'stretch';
  phase: MobilityPhase;
  targets: BodyTag[];
  seconds: number;
  perSide?: boolean;
  needs?: MobilityNeeds;
  hint: string;
}

type Draft = Omit<MobilityExercise, 'kind'>;

const WARMUP_DRAFTS: Draft[] = [
  // ── Общий разогрев (поднять пульс и температуру тела) ──
  { id: 'wu-march', name: 'Ходьба на месте с высокими коленями', phase: 'general', targets: ['full-body', 'hip-flexors'], seconds: 60, hint: 'Колени выше пояса, руки работают как при ходьбе. Темп бодрый, дыхание ровное.' },
  { id: 'wu-jacks', name: 'Прыжки «звёздочка»', phase: 'general', targets: ['full-body', 'shoulders', 'calves'], seconds: 45, hint: 'Приземляйся мягко на носки. Если колени беспокоят, делай приставные шаги с махом рук.' },
  { id: 'wu-jog', name: 'Лёгкий бег на месте', phase: 'general', targets: ['full-body', 'calves'], seconds: 60, hint: 'Лёгкие мягкие шаги, без топота. Можно заменить быстрой ходьбой на месте.' },
  { id: 'wu-rope', name: 'Скакалка (или имитация)', phase: 'general', targets: ['full-body', 'calves', 'forearms'], seconds: 60, hint: 'Низкие прыжки на носках, локти у корпуса, крутят только кисти.' },
  { id: 'wu-sidestep', name: 'Приставные шаги с махом рук', phase: 'general', targets: ['full-body', 'hips', 'shoulders'], seconds: 45, hint: 'Шаг в сторону, руки раскрываются, шаг обратно, руки сводятся. Без прыжков, спокойный ритм.' },
  { id: 'wu-cardio-machine', name: 'Лёгкое кардио на тренажёре', phase: 'general', targets: ['full-body'], seconds: 180, needs: 'machine', hint: 'Дорожка, эллипс или велоэргометр. Темп разговорный: можешь говорить целыми фразами.' },

  // ── Динамическая мобилизация суставов ──
  { id: 'wu-neck', name: 'Мягкие повороты и наклоны головы', phase: 'mobility', targets: ['neck'], seconds: 30, hint: 'Медленно: влево-вправо, затем вниз-вверх. Без рывков и без запрокидывания головы назад.' },
  { id: 'wu-shrug-roll', name: 'Круги плечами', phase: 'mobility', targets: ['shoulders', 'upper-back'], seconds: 30, hint: 'Плечи вверх, назад, вниз. Амплитуда максимальная; на половине времени смени направление.' },
  { id: 'wu-arm-circles', name: 'Большие круги руками', phase: 'mobility', targets: ['shoulders', 'chest'], seconds: 30, hint: 'Начни с малых кругов и постепенно увеличивай. Половину времени вперёд, половину назад.' },
  { id: 'wu-arm-hug', name: 'Взмахи «обними себя»', phase: 'mobility', targets: ['chest', 'upper-back', 'shoulders'], seconds: 30, hint: 'Руки широко в стороны, затем крест-накрест перед грудью. Спина ровная.' },
  { id: 'wu-band-pass', name: 'Проводка резины или палки за спину', phase: 'mobility', targets: ['shoulders', 'chest'], seconds: 30, needs: 'band', hint: 'Широкий хват, прямые руки: над головой и за спину, затем обратно. Тяжело — хват шире.' },
  { id: 'wu-cat-cow', name: 'Кошка-корова', phase: 'mobility', targets: ['upper-back', 'lower-back', 'core'], seconds: 45, hint: 'На четвереньках: вдох — прогиб, выдох — округли спину. Двигается весь позвоночник.' },
  { id: 'wu-thread-needle', name: 'Нить в иголку', phase: 'mobility', targets: ['upper-back', 'shoulders'], seconds: 30, perSide: true, hint: 'На четвереньках проведи руку под корпусом, плечо к полу. Затем раскрой её вверх с поворотом.' },
  { id: 'wu-wrist-circles', name: 'Круги кистями и предплечьями', phase: 'mobility', targets: ['wrists', 'forearms'], seconds: 30, hint: 'Круги кистями в обе стороны, затем сгибание и разгибание. Важно перед жимами и тягами.' },
  { id: 'wu-hip-circles', name: 'Круги тазом', phase: 'mobility', targets: ['hips', 'lower-back'], seconds: 30, hint: 'Ноги на ширине плеч, таз рисует большие круги. Половину времени в каждую сторону.' },
  { id: 'wu-worlds-greatest', name: 'Выпад с поворотом корпуса', phase: 'mobility', targets: ['hips', 'hip-flexors', 'hamstrings', 'upper-back'], seconds: 30, perSide: true, hint: 'Широкий выпад, локоть к стопе, затем рука вверх с поворотом корпуса. Задняя нога прямая.' },
  { id: 'wu-leg-swing-fb', name: 'Махи ногой вперёд-назад', phase: 'mobility', targets: ['hips', 'hamstrings'], seconds: 20, perSide: true, hint: 'Держись за опору. Амплитуда растёт постепенно, корпус стоит ровно, без рывков.' },
  { id: 'wu-leg-swing-side', name: 'Махи ногой в сторону', phase: 'mobility', targets: ['hips', 'adductors', 'glutes'], seconds: 20, perSide: true, hint: 'Держись за опору. Нога качается поперёк корпуса, амплитуда по самочувствию.' },
  { id: 'wu-hydrant', name: 'Круги коленом на четвереньках', phase: 'mobility', targets: ['hips', 'glutes'], seconds: 20, perSide: true, hint: 'Отводи согнутое колено в сторону и вращай бедро. Таз остаётся на месте.' },
  { id: 'wu-deep-squat', name: 'Глубокий присед с раскрытием коленей', phase: 'mobility', targets: ['hips', 'ankles', 'adductors'], seconds: 45, hint: 'В глубоком приседе локтями мягко разводи колени. Пятки на полу, можно держаться за опору.' },
  { id: 'wu-walking-lunge', name: 'Динамические выпады', phase: 'mobility', targets: ['quads', 'glutes', 'hip-flexors'], seconds: 45, hint: 'Шаг вперёд, колено над стопой, корпус прямой. Можно выпады на месте с чередованием ног.' },
  { id: 'wu-inchworm', name: 'Гусеничка', phase: 'mobility', targets: ['hamstrings', 'shoulders', 'core', 'calves'], seconds: 45, hint: 'Из наклона дойди руками до упора лёжа, затем мелкими шагами подтяни ноги к рукам.' },
  { id: 'wu-ankle-circles', name: 'Круги голеностопом', phase: 'mobility', targets: ['ankles'], seconds: 20, perSide: true, hint: 'Стоя на одной ноге у опоры или сидя. Большие круги в обе стороны.' },
  { id: 'wu-knee-to-wall', name: 'Колено к стене', phase: 'mobility', targets: ['ankles', 'calves'], seconds: 30, perSide: true, needs: 'wall', hint: 'Стопа в 10 см от стены, пятка прижата, колено тянется к стене. Мягкие пружинящие движения.' },
  { id: 'wu-trunk-rotation', name: 'Повороты корпуса стоя', phase: 'mobility', targets: ['core', 'obliques', 'upper-back', 'lower-back'], seconds: 30, hint: 'Ноги на ширине плеч, таз неподвижен. Поворачивай грудную клетку, а не поясницу.' },
  { id: 'wu-side-bend', name: 'Боковые наклоны с рукой над головой', phase: 'mobility', targets: ['obliques', 'lats'], seconds: 30, hint: 'Плавно чередуй стороны. Корпус в одной плоскости, без наклона вперёд.' },
  { id: 'wu-calf-raise', name: 'Подъёмы на носки', phase: 'mobility', targets: ['calves', 'ankles'], seconds: 30, hint: 'Медленно вверх, пауза на секунду, вниз. Для голеностопа и икр, особенно перед приседаниями.' },

  // ── Активация (включить мышцы, которые будут работать) ──
  { id: 'wu-glute-bridge', name: 'Ягодичный мостик', phase: 'activation', targets: ['glutes', 'hamstrings', 'core'], seconds: 30, hint: 'Лёжа, пятки близко к тазу. Вверху сожми ягодицы на 1–2 секунды, поясницу не прогибай.' },
  { id: 'wu-bird-dog', name: 'Птица-собака', phase: 'activation', targets: ['core', 'lower-back', 'glutes'], seconds: 40, hint: 'Чередуй противоположные руку и ногу, тяни их в линию со спиной. Таз не вращается.' },
  { id: 'wu-plank', name: 'Планка на локтях', phase: 'activation', targets: ['core', 'shoulders'], seconds: 30, hint: 'Тело в одну линию, пресс и ягодицы напряжены. Не провисай в пояснице.' },
  { id: 'wu-side-plank', name: 'Боковая планка', phase: 'activation', targets: ['obliques', 'glutes', 'shoulders'], seconds: 20, perSide: true, hint: 'Опора на локоть, таз вверх, тело в линию. Облегчение: колени на полу.' },
  { id: 'wu-dead-bug', name: 'Мёртвый жук', phase: 'activation', targets: ['core'], seconds: 40, hint: 'Лёжа, поясница прижата к полу. Опускай противоположные руку и ногу, не отрывая спину.' },
  { id: 'wu-band-walk', name: 'Боковые шаги с мини-резиной', phase: 'activation', targets: ['glutes', 'hips'], seconds: 30, needs: 'band', hint: 'Резина выше колен, полуприсед, шагай в стороны. Колени не заваливай внутрь.' },
  { id: 'wu-band-pull-apart', name: 'Разведение резины перед собой', phase: 'activation', targets: ['upper-back', 'shoulders'], seconds: 30, needs: 'band', hint: 'Прямые руки на уровне груди, разводи резину, сводя лопатки. Контролируй, без рывков.' },
  { id: 'wu-face-pull-band', name: 'Тяга резины к лицу', phase: 'activation', targets: ['shoulders', 'upper-back'], seconds: 30, needs: 'band', hint: 'Резина на уровне лица, тяни к носу, локти высоко и в стороны. Плечи опущены.' },
  { id: 'wu-band-ext-rot', name: 'Внешняя ротация плеча с резиной', phase: 'activation', targets: ['shoulders'], seconds: 20, perSide: true, needs: 'band', hint: 'Локоть прижат к корпусу, предплечье вперёд. Разворачивай кисть наружу, сопротивление лёгкое.' },
  { id: 'wu-scap-pushup', name: 'Лопаточные отжимания', phase: 'activation', targets: ['shoulders', 'chest', 'upper-back'], seconds: 30, hint: 'В упоре на прямых руках опускай и поднимай грудь только за счёт лопаток. Локти не сгибай.' },
  { id: 'wu-scap-pull', name: 'Лопаточные подтягивания', phase: 'activation', targets: ['lats', 'upper-back', 'shoulders'], seconds: 30, needs: 'pullup-bar', hint: 'Вис на прямых руках: опусти и сведи лопатки, руки не сгибай, затем расслабься в вис.' },
  { id: 'wu-pushup-light', name: 'Лёгкие отжимания', phase: 'activation', targets: ['chest', 'triceps', 'shoulders'], seconds: 30, hint: 'Спокойный темп, это разогрев, до усталости не доходи. Тяжело — руки на опору повыше.' },
  { id: 'wu-air-squat', name: 'Приседания без веса', phase: 'activation', targets: ['quads', 'glutes', 'hips'], seconds: 45, hint: 'Вниз медленно на 2–3 секунды, пауза внизу, вверх. Колени по линии носков.' },
  { id: 'wu-hip-hinge', name: 'Наклоны с прямой спиной без веса', phase: 'activation', targets: ['hamstrings', 'glutes', 'lower-back'], seconds: 30, hint: 'Таз уходит назад, колени чуть согнуты, спина прямая. Чувствуй заднюю поверхность бёдер.' },
  { id: 'wu-superman', name: 'Супермен', phase: 'activation', targets: ['lower-back', 'glutes'], seconds: 30, hint: 'Лёжа на животе: подними руки и ноги на 1–2 секунды. Шею не запрокидывай.' },
];

const STRETCH_DRAFTS: Draft[] = [
  // ── Заминка: успокоить пульс ──
  { id: 'st-breathing', name: 'Спокойное дыхание лёжа', phase: 'cooldown', targets: ['full-body'], seconds: 60, hint: 'Ляг на спину, вдох носом на 4 счёта, выдох на 6. Дай пульсу спуститься.' },

  // ── Верх тела ──
  { id: 'st-chest-wall', name: 'Грудные у стены', phase: 'static', targets: ['chest', 'shoulders'], seconds: 30, perSide: true, needs: 'wall', hint: 'Рука на стене на уровне плеча, локоть чуть ниже. Корпус медленно разворачивай от стены.' },
  { id: 'st-chest-clasp', name: 'Руки в замок за спиной', phase: 'static', targets: ['chest', 'shoulders'], seconds: 30, hint: 'Выпрями руки, сведи лопатки, грудь вперёд. Поясницу не прогибай.' },
  { id: 'st-cross-body', name: 'Рука поперёк груди', phase: 'static', targets: ['shoulders', 'upper-back'], seconds: 30, perSide: true, hint: 'Тяни прямую руку к другому плечу, помогая второй рукой. Плечо не поднимай.' },
  { id: 'st-triceps-overhead', name: 'Трицепс: локоть за голову', phase: 'static', targets: ['triceps', 'shoulders', 'lats'], seconds: 30, perSide: true, hint: 'Локоть вверх, кисть за голову, второй рукой мягко дави на локоть.' },
  { id: 'st-biceps-wall', name: 'Бицепс: рука на опоре', phase: 'static', targets: ['biceps', 'chest'], seconds: 30, perSide: true, needs: 'wall', hint: 'Ладонь на стене, пальцы назад, рука прямая. Медленно разворачивай корпус от стены, без боли в плече.' },
  { id: 'st-forearm-flexors', name: 'Предплечье: ладонью вверх', phase: 'static', targets: ['forearms', 'wrists'], seconds: 30, perSide: true, hint: 'Рука вперёд, ладонь вверх, второй рукой мягко отводи пальцы вниз. Локоть прямой.' },
  { id: 'st-forearm-extensors', name: 'Предплечье: ладонью вниз', phase: 'static', targets: ['forearms', 'wrists'], seconds: 30, perSide: true, hint: 'Рука вперёд, ладонь вниз, второй рукой мягко сгибай кисть вниз и к себе. Локоть прямой.' },
  { id: 'st-neck-side', name: 'Шея: наклон в сторону', phase: 'static', targets: ['neck', 'upper-back'], seconds: 30, perSide: true, hint: 'Ухо к плечу, плечо расслаблено и опущено. Можно слегка помочь рукой, без усилия.' },
  { id: 'st-neck-forward', name: 'Шея: подбородок к груди', phase: 'static', targets: ['neck', 'upper-back'], seconds: 30, hint: 'Опусти голову вниз, руки в замок на затылке, давит только вес рук. Плечи расслаблены.' },

  // ── Спина ──
  { id: 'st-hang', name: 'Вис на турнике', phase: 'static', targets: ['lats', 'shoulders', 'forearms'], seconds: 30, needs: 'pullup-bar', hint: 'Расслабленный вис, плечи тянутся вверх. Тяжело — оставь ноги на опоре и разгрузи хват.' },
  { id: 'st-child', name: 'Поза ребёнка с вытянутыми руками', phase: 'static', targets: ['lats', 'lower-back', 'shoulders'], seconds: 40, hint: 'Таз к пяткам, руки вытянуты вперёд, лоб на полу. Дыши в спину.' },
  { id: 'st-lat-side', name: 'Широчайшие: боковой наклон', phase: 'static', targets: ['lats', 'obliques'], seconds: 30, perSide: true, hint: 'Рука над головой, наклон в противоположную сторону. Корпус не заваливай вперёд.' },
  { id: 'st-upper-back', name: 'Круглая спина: толкай руки вперёд', phase: 'static', targets: ['upper-back', 'shoulders'], seconds: 30, hint: 'Руки в замок перед собой, толкай вперёд, округли верх спины, голова между рук.' },
  { id: 'st-knees-chest', name: 'Колени к груди лёжа', phase: 'static', targets: ['lower-back', 'glutes'], seconds: 40, hint: 'Обними колени и мягко прижми к груди, поясница расслаблена. Можно чуть покачаться.' },
  { id: 'st-spinal-twist', name: 'Скрутка лёжа', phase: 'static', targets: ['lower-back', 'obliques', 'glutes'], seconds: 30, perSide: true, hint: 'Колени вместе опускаются в сторону, плечи на полу, взгляд в другую сторону. Без боли в пояснице.' },
  { id: 'st-cobra', name: 'Кобра', phase: 'static', targets: ['core', 'hip-flexors'], seconds: 30, hint: 'Лёжа на животе, упор на предплечья или ладони, грудь вверх. Таз на полу, плечи от ушей.' },
  { id: 'st-downdog', name: 'Собака мордой вниз', phase: 'static', targets: ['hamstrings', 'calves', 'lats', 'shoulders'], seconds: 40, hint: 'Таз вверх, спина прямая, пятки тянутся к полу. Колени можно слегка согнуть.' },

  // ── Ноги и таз ──
  { id: 'st-quad-standing', name: 'Квадрицепс стоя', phase: 'static', targets: ['quads', 'hip-flexors'], seconds: 30, perSide: true, hint: 'Пятка к ягодице, колени рядом, таз слегка подкручен вперёд. Держись за опору.' },
  { id: 'st-hip-flexor-lunge', name: 'Сгибатели бедра: выпад с коленом на полу', phase: 'static', targets: ['hip-flexors', 'quads'], seconds: 40, perSide: true, hint: 'Заднее колено на полу, подкрути таз, корпус ровно. Поясницу не прогибай.' },
  { id: 'st-hamstring-seat', name: 'Задняя поверхность бедра сидя', phase: 'static', targets: ['hamstrings', 'calves', 'lower-back'], seconds: 30, perSide: true, hint: 'Нога прямая, наклоняйся вперёд от таза, тянись грудью к ноге. Поясницу не округляй.' },
  { id: 'st-hamstring-lying', name: 'Задняя поверхность бедра лёжа', phase: 'static', targets: ['hamstrings'], seconds: 30, perSide: true, hint: 'Лёжа, прямая нога вверх, тяни за голень, ремень или полотенце. Таз на полу.' },
  { id: 'st-glute-fig4', name: 'Ягодичные: «четвёрка» лёжа', phase: 'static', targets: ['glutes', 'hips'], seconds: 40, perSide: true, hint: 'Лодыжка на колено другой ноги, потяни опорную ногу к груди. Тянется ягодица.' },
  { id: 'st-pigeon', name: 'Поза голубя', phase: 'static', targets: ['glutes', 'hips'], seconds: 40, perSide: true, hint: 'Передняя голень впереди, задняя нога вытянута, корпус вперёд. Колено болит — выбери «четвёрку».' },
  { id: 'st-butterfly', name: 'Бабочка', phase: 'static', targets: ['adductors', 'hips'], seconds: 40, hint: 'Подошвы вместе, колени в стороны, спина прямая. Наклоняйся от таза.' },
  { id: 'st-side-lunge', name: 'Боковой выпад: приводящие', phase: 'static', targets: ['adductors', 'hamstrings'], seconds: 30, perSide: true, hint: 'Широкая стойка, сядь на одну ногу, другая прямая, носок вверх. Пятка опорной ноги на полу.' },
  { id: 'st-calf-wall', name: 'Икры у стены', phase: 'static', targets: ['calves'], seconds: 30, perSide: true, needs: 'wall', hint: 'Руки на стене, одна нога сзади прямая, пятка на полу. Подай таз к стене.' },
  { id: 'st-soleus', name: 'Камбаловидная мышца', phase: 'static', targets: ['calves', 'ankles'], seconds: 30, perSide: true, needs: 'wall', hint: 'Как «Икры у стены», но заднее колено согнуто: коленом вперёд, пятка на полу.' },
  { id: 'st-it-cross', name: 'Боковая поверхность бедра: наклон со скрещенными ногами', phase: 'static', targets: ['hips', 'glutes', 'obliques'], seconds: 30, perSide: true, hint: 'Ноги скрещены, наклоняйся в сторону задней ноги, рука над головой.' },
  { id: 'st-deep-squat-hold', name: 'Глубокий присед: удержание', phase: 'static', targets: ['hips', 'adductors', 'ankles'], seconds: 40, hint: 'Присед на пятках, локти изнутри разводят колени. Если пятки отрываются, держись за опору.' },
];

export const WARMUP_EXERCISES: MobilityExercise[] = WARMUP_DRAFTS.map((e) => ({ ...e, kind: 'warmup' as const }));
export const STRETCH_EXERCISES: MobilityExercise[] = STRETCH_DRAFTS.map((e) => ({ ...e, kind: 'stretch' as const }));
export const MOBILITY_CATALOG: MobilityExercise[] = [...WARMUP_EXERCISES, ...STRETCH_EXERCISES];
