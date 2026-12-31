import { date, object, type ObjectSchema } from 'yup';
import { translateIn } from '#i18n';
import { MAX_PLAN_NAME_LENGTH } from '#features/mealPlan/domain/planLimits';
import { textUpTo, wholeServingsRule } from '#utils/validation/common';

const t = translateIn('mealPlan');

export interface PlanFromTemplateFormValues {
  /** Blank takes the template's name. */
  name: string;
  startsOn: Date | null;
  servings: string;
}

export const planFromTemplateSchema: ObjectSchema<PlanFromTemplateFormValues> =
  object({
    name: textUpTo(MAX_PLAN_NAME_LENGTH),
    startsOn: date()
      .nullable()
      .required(() => t('mealPlan.startDateRequiredMessage')),
    servings: wholeServingsRule,
  });

export interface DuplicateTemplateFormValues {
  name: string;
}

export const duplicateTemplateSchema: ObjectSchema<DuplicateTemplateFormValues> =
  object({
    name: textUpTo(MAX_PLAN_NAME_LENGTH).required(() =>
      t('mealTemplateBuilder.nameRequiredMessage'),
    ),
  });
