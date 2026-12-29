import { object, type ObjectSchema } from 'yup';
import { translateIn } from '#i18n';
import { MAX_PLAN_NAME_LENGTH } from '#features/mealPlan/domain/planLimits';
import { textUpTo } from '#utils/validation/common';
import { number } from '#utils/validation/number';

const t = translateIn('mealPlan');

export interface DuplicatePlanFormValues {
  name: string;
  /** Days the copy moves on from the day after the plan ends, a week a step. */
  startDateOffset: number;
}

export const duplicatePlanSchema: ObjectSchema<DuplicatePlanFormValues> =
  object({
    name: textUpTo(MAX_PLAN_NAME_LENGTH).required(() =>
      t('mealPlan.nameRequiredMessage'),
    ),
    startDateOffset: number().defined(),
  });
