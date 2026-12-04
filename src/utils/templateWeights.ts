import type { ActiveProgram, AppSettings, Exercise, WorkoutTemplate } from '../types';

export function usesSeparateTemplateWeight(
  settings: Pick<AppSettings, 'separateTemplateWeights'>,
  program: ActiveProgram | null | undefined,
  templates: WorkoutTemplate[],
  templateId: string,
  exercise: Pick<Exercise, 'id' | 'minReps' | 'maxReps'>
): boolean {
  if (!settings.separateTemplateWeights || !program || program.daysPerWeek < 5 || !program.templateIds.includes(templateId)) return false;
  return templates.some(template => template.id !== templateId && program.templateIds.includes(template.id) &&
    template.exercises.some(other => other.id === exercise.id &&
      (other.minReps !== exercise.minReps || other.maxReps !== exercise.maxReps)));
}
