export type MuscleCategory = 'Chest' | 'Back' | 'Legs' | 'Shoulders' | 'Arms' | 'Core' | 'Cardio';

export type EquipmentType = 'barbell' | 'dumbbell' | 'cable' | 'machine' | 'smith' | 'bodyweight' | 'fixed-barbell';

export interface ExerciseTechniqueGuide {
  setup: string;
  execution: string;
  breathing: string;
  mistakes: string[];
  primaryMuscles: string;
}

export type WorkoutSetType = 'warmup' | 'working' | 'failure' | 'dropset';

export type ReadinessLevel = 'optimal' | 'tired' | 'sleep_deprived';

export type DayType = 'heavy' | 'light';

export interface DayModeConfig {
  minReps: number;
  maxReps: number;
  percent1RM: number;
  restSeconds: number;
  targetSets: number;
}

export type HeavyLightConfig = Record<DayType, DayModeConfig>;

export interface WorkoutSet {
  id: string;
  setNumber: number;
  weight: number;
  reps: number;
  durationSeconds?: number;
  distanceMeters?: number;
  rpe?: number;
  completed: boolean;
  isWarmup?: boolean;
  type?: WorkoutSetType;
  manualWeight?: boolean;
  autoAdjusted?: boolean;
}

export interface SetHistoryEntry {
  setNumber: number;
  weight: number;
  reps: number;
  durationSeconds?: number;
  distanceMeters?: number;
  rpe?: number;
  completed?: boolean;
  type?: WorkoutSetType;
  isWarmup?: boolean;
}

export interface ExerciseSession {
  id: string;
  workoutId: string;
  templateId?: string;
  date: string;
  targetSets: number;
  minReps: number;
  maxReps: number;
  weight: number;
  sets: SetHistoryEntry[];
  progressionNote?: string;
  phase?: 'deload';
  dayType?: DayType;
  decision?: ProgressionDecision;
  totalVolume: number;
  totalDurationSeconds?: number;
  targetDurationSeconds?: number;
  estimated1RM: number;
}

export interface Exercise {
  id: string;
  name: string;
  category: MuscleCategory;
  equipment?: EquipmentType;
  animationType?: string;
  gifUrl?: string;
  technique?: ExerciseTechniqueGuide;
  alternatives?: string[];
  weekVariant?: 'A' | 'B' | 'both';
  /** Shared id groups exercises into a superset / circuit */
  supersetGroupId?: string;
  targetSets: number;
  minReps: number;
  maxReps: number;
  weightStep: number;
  currentWeight: number;
  manualWeightUpdatedAt?: number;
  estimated1RM?: number;
  estimated1RMUpdatedAt?: number;
  heavyWeight?: number;
  heavyWeightUpdatedAt?: number;
  lightWeight?: number;
  lightWeightUpdatedAt?: number;
  restSeconds: number;
  notes?: string;
  coachNote?: string;
  isCounterweight?: boolean;
  unilateral?: boolean;
  trackingMode?: 'reps' | 'duration' | 'distance';
  categoryAdjusted?: boolean;
  defaultDurationSeconds?: number;
  cardioIntensity?: 'easy' | 'moderate' | 'intervals';
  history: ExerciseSession[];
}

export interface WorkoutTemplate {
  id: string;
  name: string;
  description: string;
  icon?: string;
  weekVariant?: 'A' | 'B' | 'all';
  /** Optional day-of-week hint: 0=Sun … 6=Sat */
  scheduledDays?: number[];
  exercises: Exercise[];
  archivedExercises?: Exercise[];
}

export interface AiCoachAdvice {
  appliedAt: number;
  programNote: string;
}

export interface BodyWeightEntry {
  date: string;
  kg: number;
}

export type BodyWeightGoal = 'gain' | 'cut' | 'maintain';

export type ProgressionDecision =
  | 'INCREASE_WEIGHT'
  | 'CONSOLIDATE_WEIGHT'
  | 'INCREASE_REPS'
  | 'PLATEAU_WARNING'
  | 'DELOAD_RECOMMENDED'
  | 'FIRST_SESSION';

export interface ProgressionRecommendation {
  decision: ProgressionDecision;
  nextWeight: number;
  targetRepRange: string;
  badgeText: string;
  badgeColor: 'emerald' | 'amber' | 'blue' | 'purple' | 'red';
  analysis: string;
  suggestedAction: string;
  consecutivePlateauCount: number;
}

export interface ActiveExerciseSession {
  exerciseId: string;
  name: string;
  category: MuscleCategory;
  equipment?: EquipmentType;
  animationType?: string;
  gifUrl?: string;
  technique?: ExerciseTechniqueGuide;
  alternatives?: string[];
  supersetGroupId?: string;
  targetSets: number;
  minReps: number;
  maxReps: number;
  weightStep: number;
  targetWeight: number;
  restSeconds: number;
  sets: WorkoutSet[];
  recommendation: ProgressionRecommendation;
  previousPerformance?: {
    date: string;
    weight: number;
    sets: SetHistoryEntry[];
  };
  /** Compact history for in-workout progress chart */
  historySessions?: {
    date: string;
    weight: number;
    totalVolume: number;
    totalDurationSeconds?: number;
    estimated1RM?: number;
    dayType?: DayType;
  }[];
  trackingMode?: 'reps' | 'duration' | 'distance';
  categoryAdjusted?: boolean;
  coachNote?: string;
  isCounterweight?: boolean;
  unilateral?: boolean;
  discomfort?: boolean;
  discomfortNote?: string;
  swappedFromId?: string;
  defaultDurationSeconds?: number;
  cardioIntensity?: 'easy' | 'moderate' | 'intervals';
}

export type WorkoutMode = 'standard' | 'calibration';

export type MobilityLength = 'short' | 'standard' | 'long';

export interface MobilityEquipmentSettings {
  band: boolean;
  wall: boolean;
  pullupBar: boolean;
  machine: boolean;
}

export interface MobilityCompletionRecord {
  completedAt: number;
  durationSeconds: number;
  exerciseCount: number;
  length: MobilityLength;
}

export interface ActiveWorkout {
  templateId: string;
  templateName: string;
  readiness?: ReadinessLevel;
  dayType?: DayType;
  workoutMode?: WorkoutMode;
  startTime: number;
  cycleWeek?: number;
  cyclePhase?: 'base' | 'progress' | 'overload' | 'deload';
  warmup?: MobilityCompletionRecord;
  stretch?: MobilityCompletionRecord;
  exercises: ActiveExerciseSession[];
}

export interface CompletedWorkout {
  id: string;
  templateId: string;
  templateName: string;
  readiness?: ReadinessLevel;
  dayType?: DayType;
  workoutMode?: WorkoutMode;
  startTime: number;
  endTime: number;
  durationMinutes: number;
  totalVolumeKg: number;
  totalSets: number;
  totalCardioSeconds?: number;
  cycleWeek?: number;
  cyclePhase?: 'base' | 'progress' | 'overload' | 'deload';
  warmup?: MobilityCompletionRecord;
  stretch?: MobilityCompletionRecord;
  exercises: {
    exerciseId: string;
    name: string;
    category: MuscleCategory;
    equipment?: EquipmentType;
    weightStep?: number;
    targetSets: number;
    minReps: number;
    maxReps: number;
    workingWeight: number;
    trackingMode?: 'reps' | 'duration' | 'distance';
    targetDurationSeconds?: number;
    categoryAdjusted?: boolean;
    discomfort?: boolean;
    discomfortNote?: string;
    swappedFromId?: string;
    sets: SetHistoryEntry[];
    progression: ProgressionRecommendation;
  }[];
}

export type ProgramGoal = 'recomp' | 'cut' | 'bulk' | 'strength';

export type DaysPerWeek = 2 | 3 | 4 | 5 | 6;

/** What gear the athlete has available when generating a program */
export type GymProfile = 'full' | 'dumbbells' | 'home';

/** User-selected training program (goal + frequency). Workouts are generated from this. */
export interface ActiveProgram {
  goal: ProgramGoal;
  daysPerWeek: DaysPerWeek;
  gymProfile: GymProfile;
  title: string;
  startedAt: string;
  /** Template ids in weekly order */
  templateIds: string[];
  /** Planned direct core sessions in each weekly split. */
  coreSessionsPerWeek?: 0 | 1 | 2 | 3 | 4;
  /** Planned cardio finishers; zero disables generated cardio. */
  cardioSessionsPerWeek?: number;
  /** Alternate between heavy (strength) and light (volume) training days. */
  alternateHeavyLight?: boolean;
  /** Manual cycle deload control for the active 4-week block */
  deloadOverride?: 'force' | 'skip';
  deloadOverrideBlock?: number;
  /** Tracks repeated consecutive swaps per template exerciseId */
  swapCounts?: Record<string, { targetId: string; count: number }>;
  /** Optional general note applied from AI coach sync */
  coachSummaryNote?: string;
}

export interface ProgramAdaptationAdvice {
  id: string;
  severity: 'info' | 'warning';
  title: string;
  message: string;
  suggestedDaysPerWeek?: DaysPerWeek;
  actionLabel: string;
}

export interface AppSettings {
  soundEnabled: boolean;
  vibrationEnabled: boolean;
  voiceEnabled: boolean;
  audioDuckingEnabled?: boolean;
  focusModeDefault: boolean;
  focusIntroEnabled?: boolean;
  skipRpePrompt?: boolean;
  defaultRestSeconds: number;
  barbellWeightKg: number;
  /** @deprecated The interface currently supports kilograms only. */
  unit: 'kg' | 'lbs';
  lastBackupAt?: number;
  reminderDismissedAt?: number;
  /** @deprecated The interface currently supports the dark theme only. */
  theme: 'light' | 'dark';
  currentWeek: 'A' | 'B';
  activeProgram?: ActiveProgram | null;
  gymProfile?: GymProfile;
  heavyLightConfig?: HeavyLightConfig;
  /** Keep isolation exercises in hypertrophy rep range (8-12) on heavy days */
  heavyCompoundOnly?: boolean;
  separateTemplateWeights?: boolean;
  aiCoachAdvice?: AiCoachAdvice[];
  bodyWeightEntries?: BodyWeightEntry[];
  bodyWeightGoal?: BodyWeightGoal;
  alternateHeavyLightDefault?: boolean;
  /** Preferred gym dumbbell step (1, 2, or 2.5 kg) for calibration */
  dumbbellStepKg?: 1 | 2 | 2.5;
  /** Mobility (warmup/stretch) program length */
  mobilityLength?: MobilityLength;
  /** Auto-advance pause between mobility exercises in seconds (0 = manual) */
  mobilityAutoAdvanceSeconds?: number;
  /** Available mobility equipment flags */
  mobilityEquipment?: MobilityEquipmentSettings;
}

export type HapticEvent =
  | 'setComplete'
  | 'copyPrevious'
  | 'timerTick'
  | 'timerDone'
  | 'pr'
  | 'rpeConfirm'
  | 'button';
