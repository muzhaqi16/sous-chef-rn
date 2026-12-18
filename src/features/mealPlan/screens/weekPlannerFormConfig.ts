import { array, object, string, type ObjectSchema } from 'yup';
import { COOKS_FOR_MAX } from '#domain/servings';
import { lazyMessage } from '#utils/validation/common';
import { number } from '#utils/validation/number';

/** The planner's answers as its form holds them. */
export interface WeekPlannerFormValues {
  nights: string[];
  people: number;
  /** Null for any time. */
  maxMinutes: number | null;
}

export const weekPlannerSchema: ObjectSchema<WeekPlannerFormValues> = object({
  nights: array()
    .of(string().required())
    .required()
    .min(1, lazyMessage('weekPlanner.nightsRequired')),
  people: number().integer().min(1).max(COOKS_FOR_MAX).required(),
  maxMinutes: number().defined().nullable(),
});
