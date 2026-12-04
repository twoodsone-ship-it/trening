import React, { useState, useMemo } from 'react';
import { X, RefreshCw, Check, Dumbbell, ArrowRight, Search, Plus, AlertCircle, Sparkles, Cog, Link2, Activity, Zap, Star } from 'lucide-react';
import type { Exercise, EquipmentType, MuscleCategory } from '../types/index.ts';
import { EXERCISE_CATALOG, CatalogExerciseItem } from '../data/exerciseCatalog';
import { storageService } from '../services/storageService';
import { useDialogA11y } from '../hooks/useDialogA11y';
import { getDefaultWeightStep } from '../utils/equipmentMap';

interface ExerciseSwapModalProps {
  currentExercise: {
    id: string;
    name: string;
    category: string;
    equipment?: EquipmentType;
    alternatives?: string[];
  };
  isOpen: boolean;
  onClose: () => void;
  onSelectAlternative: (newExercise: CatalogExerciseItem) => void;
}

type TabType = 'recommended' | 'all' | 'Chest' | 'Back' | 'Legs' | 'Shoulders' | 'Arms' | 'Core' | 'Cardio';

const CATALOG_EXERCISES_COUNT = Object.keys(EXERCISE_CATALOG).length;

const CATEGORY_TABS: { id: TabType; label: string }[] = [
  { id: 'recommended', label: 'Аналоги' },
  { id: 'all', label: `Все (${CATALOG_EXERCISES_COUNT})` },
  { id: 'Chest', label: 'Грудь' },
  { id: 'Back', label: 'Спина' },
  { id: 'Legs', label: 'Ноги' },
  { id: 'Shoulders', label: 'Плечи' },
  { id: 'Arms', label: 'Руки' },
  { id: 'Core', label: 'Кор / Пресс' },
  { id: 'Cardio', label: 'Кардио' }
];

const EQUIPMENT_TABS: { id: EquipmentType | 'all'; label: string }[] = [
  { id: 'all', label: 'Все снаряды' },
  { id: 'barbell', label: 'Штанга' },
  { id: 'dumbbell', label: 'Гантели' },
  { id: 'machine', label: 'Тренажер / Хаммер' },
  { id: 'cable', label: 'Блок / Кроссовер' },
  { id: 'bodyweight', label: 'Свой вес' }
];

function EquipmentIcon({ id }: { id: EquipmentType | 'all' }) {
  const props = { className: 'w-3.5 h-3.5 shrink-0', strokeWidth: 1.75 };
  switch (id) {
    case 'barbell':
    case 'dumbbell':
      return <Dumbbell {...props} />;
    case 'machine':
      return <Cog {...props} />;
    case 'cable':
      return <Link2 {...props} />;
    case 'bodyweight':
      return <Activity {...props} />;
    default:
      return <Zap {...props} />;
  }
}

const EQUIPMENT_BADGES: Record<string, { label: string; bg: string; text: string }> = {
  barbell: { label: 'Штанга', bg: 'bg-[var(--bg-surface-elevated)] border border-[var(--border-strong)]', text: 'text-forge-text' },
  dumbbell: { label: 'Гантели', bg: 'bg-[var(--bg-surface-elevated)] border border-[var(--border-strong)]', text: 'text-forge-text' },
  cable: { label: 'Блок / Кроссовер', bg: 'bg-[var(--bg-surface-inset)] border border-[var(--border-subtle)]', text: 'text-[var(--light-text)]' },
  machine: { label: 'Тренажер / Хаммер', bg: 'bg-[var(--bg-surface-inset)] border border-[var(--border-subtle)]', text: 'text-[var(--warning-text)]' },
  smith: { label: 'Смит', bg: 'bg-[var(--bg-surface-inset)] border border-[var(--border-subtle)]', text: 'text-[var(--light-text)]' },
  'fixed-barbell': { label: 'Цельная штанга', bg: 'bg-[var(--bg-surface-inset)] border border-[var(--border-subtle)]', text: 'text-forge-text' },
  bodyweight: { label: 'Свой вес', bg: 'bg-[var(--accent-surface)] border border-accent', text: 'text-accent' }
};

export const ExerciseSwapModal: React.FC<ExerciseSwapModalProps> = ({
  currentExercise,
  isOpen,
  onClose,
  onSelectAlternative
}) => {
  // Check if current exercise has direct alternatives in catalog
  const catalogEntry = EXERCISE_CATALOG[currentExercise.id];
  const directAltIds = useMemo(() => {
    return new Set(catalogEntry?.alternatives || currentExercise.alternatives || []);
  }, [catalogEntry, currentExercise.alternatives]);

  // Default to 'recommended' if direct alternatives exist, else default to 'all'
  const [activeTab, setActiveTab] = useState<TabType>(directAltIds.size > 0 ? 'recommended' : 'all');
  const [selectedEquipment, setSelectedEquipment] = useState<EquipmentType | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  
  // Custom exercise creation toggle & state
  const [isCreatingCustom, setIsCreatingCustom] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customCategory, setCustomCategory] = useState<MuscleCategory>('Chest');
  const [customEquipment, setCustomEquipment] = useState<EquipmentType>('barbell');
  const [customWeight, setCustomWeight] = useState(40);
  const [customMinReps, setCustomMinReps] = useState(8);
  const [customMaxReps, setCustomMaxReps] = useState(12);

  // Filter exercises
  const { filteredExercises, totalCategoryCount } = useMemo(() => {
    const allCatalogList = Object.values(EXERCISE_CATALOG);

    // 1. Filter by Category / Recommended Tab
    let baseList: CatalogExerciseItem[] = [];

    if (activeTab === 'recommended') {
      baseList = allCatalogList.filter(item => {
        if (item.id === currentExercise.id) return false;
        // Direct match
        if (directAltIds.has(item.id)) return true;
        // Fallback: match category if direct alternatives are empty
        return item.category.toLowerCase() === (currentExercise.category || '').toLowerCase();
      });

      // If still empty, fallback to all catalog
      if (baseList.length === 0) {
        baseList = allCatalogList.filter(item => item.id !== currentExercise.id);
      }
    } else if (activeTab === 'all') {
      baseList = allCatalogList.filter(item => item.id !== currentExercise.id);
    } else {
      // Explicit Muscle Group tab: 'Chest', 'Back', etc.
      baseList = allCatalogList.filter(item => item.category === activeTab && item.id !== currentExercise.id);
    }

    const totalCategoryCount = baseList.length;

    // 2. Filter by Equipment
    let list = baseList;
    if (selectedEquipment !== 'all') {
      list = list.filter(item => {
        if (selectedEquipment === 'machine') {
          return item.equipment === 'machine' || item.equipment === 'smith';
        }
        return item.equipment === selectedEquipment;
      });
    }

    // 3. Filter by Search Query
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(item => {
        const nameMatch = item.name.toLowerCase().includes(q);
        const muscleMatch = item.technique.primaryMuscles.toLowerCase().includes(q);
        const equipMatch = item.equipment.toLowerCase().includes(q) || (EQUIPMENT_BADGES[item.equipment]?.label.toLowerCase().includes(q) ?? false);
        const idMatch = item.id.toLowerCase().includes(q);
        return nameMatch || muscleMatch || equipMatch || idMatch;
      });
    }

    return { filteredExercises: list, totalCategoryCount };
  }, [activeTab, selectedEquipment, searchQuery, currentExercise.id, currentExercise.category, directAltIds]);

  // Handle creating a custom exercise on the fly
  const handleSaveCustomExercise = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customName.trim()) return;

    const newCustomItem: CatalogExerciseItem = {
      id: 'custom-' + Date.now(),
      name: customName.trim(),
      category: customCategory,
      equipment: customEquipment,
      animationType:
        customCategory === 'Chest' ? 'bench-press' :
        customCategory === 'Back' ? 'row' :
        customCategory === 'Legs' ? 'squat' :
        customCategory === 'Shoulders' ? 'overhead-press' :
        customCategory === 'Arms' ? 'bicep-curl' :
        customCategory === 'Cardio' ? 'cardio' :
        customCategory === 'Core' ? 'core' : 'squat',
      defaultSets: 3,
      minReps: customMinReps,
      maxReps: customMaxReps,
      weightStep: getDefaultWeightStep(customEquipment, storageService.getSettings().dumbbellStepKg),
      defaultWeight: customWeight,
      restSeconds: 90,
      alternatives: Object.values(EXERCISE_CATALOG).filter(x => x.category === customCategory).slice(0, 4).map(x => x.id),
      technique: {
        primaryMuscles: `Целевая группа: ${customCategory}`,
        setup: 'Займите исходное положение, сохраняйте естественный прогиб и стабильный корпус.',
        execution: 'Выполняйте движение подконтрольно в полной амплитуде с пиковым сокращением.',
        breathing: 'Вдох в негативной фазе, выдох на усилии.',
        mistakes: ['Чрезмерный вес в ущерб амплитуде', 'Рывки и потеря контроля']
      }
    };

    onSelectAlternative(newCustomItem);
    setIsCreatingCustom(false);
  };

  const { containerRef, dialogProps } = useDialogA11y({
    isOpen,
    onClose,
    titleId: 'exercise-swap-title'
  });

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-forge-base/90 animate-fade-in text-forge-text">
      <div ref={containerRef} {...dialogProps} className="w-full max-w-xl md:max-w-lg surface-panel border-2 border-[var(--border-strong)] rounded shadow-[var(--shadow-hard-md)] overflow-hidden flex flex-col max-h-[min(92dvh,calc(100dvh-1.5rem))]">
        
        {/* Header */}
        <div className="p-3.5 sm:p-4 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-2.5 sm:space-y-3 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded bg-[var(--accent-surface)] border border-accent flex items-center justify-center text-accent shrink-0">
                <RefreshCw className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={1.75} />
              </div>
              <div className="min-w-0 flex-1">
                <h3 id="exercise-swap-title" className="font-display font-bold uppercase text-base sm:text-lg text-forge-text truncate">Замена упражнения</h3>
                <span className="text-xs text-muted block truncate">
                  Тренажер занят или отсутствует? Выберите замену:
                </span>
              </div>
            </div>
            <button 
              onClick={onClose}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center text-muted hover:text-forge-text rounded border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] shrink-0"
              aria-label="Закрыть"
            >
              <X className="w-5 h-5" strokeWidth={1.75} />
            </button>
          </div>

          {/* Current Exercise Banner */}
          <div className="px-3 py-1.5 sm:py-2 bg-[var(--accent-surface)] border border-accent rounded flex items-center justify-between text-xs gap-2">
            <span className="text-accent font-medium shrink-0">Заменяем:</span>
            <span className="font-bold text-forge-text truncate text-right">
              {currentExercise.name}
            </span>
          </div>

          {/* Search bar & Custom Exercise Trigger */}
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 absolute left-3 top-3.5 text-muted" strokeWidth={1.75} aria-hidden="true" />
              <input
                type="text"
                aria-label="Поиск упражнения по названию"
                placeholder="Поиск по названию (жим, тяга, штанга, грудь)..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full min-h-[44px] bg-[var(--bg-surface-inset)] border border-[var(--border-strong)] rounded pl-9 pr-4 py-2 text-base text-forge-text focus:border-accent"
              />
            </div>
            <button
              type="button"
              onClick={() => setIsCreatingCustom(!isCreatingCustom)}
              className={`min-h-[44px] px-3 py-2 rounded text-xs font-bold flex items-center gap-1.5 shrink-0 border ${
                isCreatingCustom
                  ? 'btn-accent'
                  : 'bg-[var(--accent-surface)] text-accent border-accent'
              }`}
            >
              <Plus className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
              <span>{isCreatingCustom ? 'К списку' : '+ Свое'}</span>
            </button>
          </div>

          {/* Muscle Category Tabs */}
          {!isCreatingCustom && (
            <div role="group" aria-label="Фильтр по группе мышц" className="flex items-center gap-1 overflow-x-auto pb-1 scrollbar-none border-t border-[var(--border-subtle)] pt-2">
              {CATEGORY_TABS.map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={activeTab === tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`min-h-[44px] px-3 py-1.5 rounded text-xs font-bold whitespace-nowrap flex items-center gap-1.5 border ${
                    activeTab === tab.id
                      ? 'btn-accent'
                      : 'bg-[var(--bg-surface-inset)] text-muted border-[var(--border-subtle)]'
                  }`}
                >
                  {tab.id === 'recommended' && <Star className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />}
                  <span>{tab.label}</span>
                </button>
              ))}
            </div>
          )}

          {/* Equipment Filter Pills */}
          {!isCreatingCustom && (
            <div role="group" aria-label="Фильтр по оборудованию" className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-none">
              {EQUIPMENT_TABS.map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={selectedEquipment === tab.id}
                  onClick={() => setSelectedEquipment(tab.id)}
                  className={`min-h-[44px] px-2.5 py-1 rounded text-xs font-bold whitespace-nowrap flex items-center gap-1.5 border ${
                    selectedEquipment === tab.id
                      ? 'btn-accent'
                      : 'bg-[var(--bg-surface-inset)] text-muted border-[var(--border-subtle)]'
                  }`}
                >
                  <EquipmentIcon id={tab.id} />
                  <span>{tab.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Modal Body */}
        <div className="p-3 sm:p-4 overflow-y-auto space-y-2.5 flex-1 min-h-[280px]">
          {isCreatingCustom ? (
            /* Custom Exercise Creation Form */
            <form onSubmit={handleSaveCustomExercise} className="bg-[var(--bg-surface-inset)] border border-[var(--border-subtle)] rounded p-4 space-y-3 animate-fade-in text-xs sm:text-sm">
              <div className="flex items-center gap-2 text-accent font-bold border-b border-[var(--border-subtle)] pb-2">
                <Sparkles className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                <span>Добавление собственного упражнения</span>
              </div>

              <div>
                <label htmlFor="swap-custom-name" className="block text-xs font-semibold text-muted mb-1">
                  Название упражнения *
                </label>
                <input
                  id="swap-custom-name"
                  type="text"
                  required
                  placeholder="Например: Жим в тренажере Hammer Strength"
                  value={customName}
                  onChange={e => setCustomName(e.target.value)}
                  className="w-full min-h-[44px] bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded px-3 py-2 text-base text-forge-text focus:border-accent"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="swap-custom-category" className="block text-xs font-semibold text-muted mb-1">
                    Группа мышц
                  </label>
                  <select
                    id="swap-custom-category"
                    value={customCategory}
                    onChange={e => setCustomCategory(e.target.value as MuscleCategory)}
                    className="w-full min-h-[44px] bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded px-3 py-2 text-base text-forge-text focus:border-accent"
                  >
                    <option value="Chest">Грудь (Chest)</option>
                    <option value="Back">Спина (Back)</option>
                    <option value="Legs">Ноги (Legs)</option>
                    <option value="Shoulders">Плечи (Shoulders)</option>
                    <option value="Arms">Руки (Arms)</option>
                    <option value="Core">Кор / Пресс (Core)</option>
                    <option value="Cardio">Кардио (Cardio)</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="swap-custom-equipment" className="block text-xs font-semibold text-muted mb-1">
                    Тип снаряда
                  </label>
                  <select
                    id="swap-custom-equipment"
                    value={customEquipment}
                    onChange={e => setCustomEquipment(e.target.value as EquipmentType)}
                    className="w-full min-h-[44px] bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded px-3 py-2 text-base text-forge-text focus:border-accent"
                  >
                    <option value="barbell">Штанга</option>
                    <option value="dumbbell">Гантели</option>
                    <option value="machine">Тренажер / Хаммер</option>
                    <option value="cable">Блок / Кроссовер</option>
                    <option value="bodyweight">Свой вес</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label htmlFor="swap-custom-weight" className="block text-xs font-semibold text-muted mb-1">
                    Вес (кг)
                  </label>
                  <input
                    id="swap-custom-weight"
                    type="number"
                    step="0.5"
                    value={customWeight}
                    onChange={e => setCustomWeight(parseFloat(e.target.value) || 0)}
                    className="w-full min-h-[44px] bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded px-2 py-1.5 text-base font-mono tabular-nums text-center text-forge-text focus:border-accent"
                  />
                </div>
                <div>
                  <label htmlFor="swap-custom-min-reps" className="block text-xs font-semibold text-muted mb-1">
                    Мин повт.
                  </label>
                  <input
                    id="swap-custom-min-reps"
                    type="number"
                    value={customMinReps}
                    onChange={e => setCustomMinReps(parseInt(e.target.value, 10) || 8)}
                    className="w-full min-h-[44px] bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded px-2 py-1.5 text-base font-mono tabular-nums text-center text-forge-text focus:border-accent"
                  />
                </div>
                <div>
                  <label htmlFor="swap-custom-max-reps" className="block text-xs font-semibold text-muted mb-1">
                    Макс повт.
                  </label>
                  <input
                    id="swap-custom-max-reps"
                    type="number"
                    value={customMaxReps}
                    onChange={e => setCustomMaxReps(parseInt(e.target.value, 10) || 12)}
                    className="w-full min-h-[44px] bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded px-2 py-1.5 text-base font-mono tabular-nums text-center text-forge-text focus:border-accent"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="w-full min-h-[48px] py-2.5 btn-accent font-bold flex items-center justify-center gap-1.5 mt-2"
              >
                <Check className="w-4 h-4" strokeWidth={2} />
                <span>Создать и сразу выбрать это упражнение</span>
              </button>
            </form>
          ) : filteredExercises.length === 0 ? (
            /* Smart Zero-Result Fallback: NEVER a dead end! */
            <div className="text-center py-8 px-4 bg-[var(--bg-surface-inset)] rounded border border-[var(--border-subtle)] space-y-3">
              <div className="w-12 h-12 mx-auto rounded bg-[var(--warning-bg)] border border-[var(--warning-border)] flex items-center justify-center text-[var(--warning-text)]">
                <AlertCircle className="w-6 h-6" strokeWidth={1.75} />
              </div>
              <h4 className="font-bold text-sm text-forge-text">
                {selectedEquipment !== 'all' 
                  ? 'С выбранным снарядом упражнений не найдено'
                  : 'По вашему запросу ничего не найдено'}
              </h4>
              <p className="text-xs text-muted max-w-xs mx-auto">
                {selectedEquipment !== 'all'
                  ? 'Сбросьте фильтр снаряда, чтобы увидеть все доступные варианты в этой категории, либо добавьте своё упражнение.'
                  : 'Попробуйте изменить поисковый запрос или переключить группу мышц.'}
              </p>
              <div className="flex items-center justify-center gap-2 pt-2">
                {selectedEquipment !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setSelectedEquipment('all')}
                    className="min-h-[44px] px-4 py-2 btn-accent font-bold text-xs"
                  >
                    Сбросить фильтр снаряда
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsCreatingCustom(true)}
                  className="min-h-[44px] px-4 py-2 btn-secondary text-xs"
                >
                  + Своё упражнение
                </button>
              </div>
            </div>
          ) : (
            /* Exercise Candidate Cards */
            filteredExercises.map(alt => {
              const badge = EQUIPMENT_BADGES[alt.equipment] || {
                label: alt.equipment,
                bg: 'bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)]',
                text: 'text-muted'
              };

              const isDirectAlt = directAltIds.has(alt.id);

              return (
                <button
                  key={alt.id}
                  type="button"
                  onClick={() => onSelectAlternative(alt)}
                  className={`w-full text-left p-3 sm:p-3.5 surface-inset hover:border-accent rounded cursor-pointer transition-colors flex items-center justify-between gap-3 group ${isDirectAlt ? 'border-l-4 border-l-accent' : ''}`}
                >
                  <span className="space-y-1 min-w-0 flex-1 block">
                    <span className="flex items-center gap-1.5 flex-wrap">
                      <span className={`text-xs font-bold px-2 py-0.5 rounded-[3px] ${badge.bg} ${badge.text}`}>
                        {badge.label}
                      </span>
                      {isDirectAlt && (
                        <span className="text-xs font-bold px-2 py-0.5 rounded-[3px] bg-[var(--accent-surface)] text-accent border border-accent inline-flex items-center gap-1">
                          <Star className="w-3 h-3 shrink-0" strokeWidth={1.75} aria-hidden="true" /> Прямой аналог
                        </span>
                      )}
                      <span className="text-xs text-muted font-mono tabular-nums">
                        {alt.defaultSets}×{alt.minReps}-{alt.maxReps} повт.
                      </span>
                      <span className="text-xs font-mono tabular-nums text-accent font-bold">
                        ~{alt.defaultWeight} кг
                      </span>
                    </span>

                    <span className="block font-bold text-sm text-forge-text group-hover:text-accent transition">
                      {alt.name}
                    </span>

                    <span className="block text-xs text-muted line-clamp-1">
                      {alt.technique.primaryMuscles}
                    </span>
                  </span>

                  <span className="min-h-[44px] px-3 py-1.5 btn-accent font-bold text-xs shrink-0 flex items-center gap-1">
                    <span>Выбрать</span>
                    <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                  </span>
                </button>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] flex justify-between items-center text-xs text-muted shrink-0">
          <span>{filteredExercises.length} доступных вариантов замены</span>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 py-2 btn-secondary text-xs"
          >
            Закрыть
          </button>
        </div>

      </div>
    </div>
  );
};
