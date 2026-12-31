import { array, object, string, type ObjectSchema } from 'yup';
import { translateIn } from '#i18n';
import { COOKS_FOR_MAX } from '#domain/servings';
import type { PlannerAnswers } from '#features/mealPlan/domain/dinnerWeek';
import { number } from '#utils/validation/number';

const t = translateIn('mealPlan');

/** The planner's answers as its form holds them. */
export interface WeekPlannerFormValues {
  nights: string[];
  people: number;
  /** Null for any time. */
  maxMinutes: number | null;
}

/** The planner's answers as the form starts with them. */
export const weekPlannerValues = ({
  nights,
  ...answers
}: PlannerAnswers): WeekPlannerFormValues => ({
  ...answers,
  nights: [...nights],
});

export const weekPlannerSchema: ObjectSchema<WeekPlannerFormValues> = object({
  nights: array()
    .of(string().required())
    .required()
    .min(1, () => t('weekPlanner.nightsRequired')),
  people: number().integer().min(1).max(COOKS_FOR_MAX).required(),
  maxMinutes: number().defined().nullable(),
});
