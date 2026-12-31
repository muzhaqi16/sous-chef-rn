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

/** A copy of the plan named, on the days right after it. */
export const duplicatePlanDefaults = (
  planName: string,
): DuplicatePlanFormValues => ({
  name: t('labels.copyOfName', { name: planName }),
  startDateOffset: 0,
});

export const duplicatePlanSchema: ObjectSchema<DuplicatePlanFormValues> =
  object({
    name: textUpTo(MAX_PLAN_NAME_LENGTH).required(() =>
      t('mealPlan.nameRequiredMessage'),
    ),
    startDateOffset: number().defined(),
  });
