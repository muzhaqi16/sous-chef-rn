import { date, object, type ObjectSchema } from 'yup';
import { toDateKey } from '#domain/dateKey';
import { translateIn } from '#i18n';
import { MAX_PLAN_NAME_LENGTH } from '#features/mealPlan/domain/planLimits';
import type { PlanLaying } from '#features/mealPlan/utils/planFromTemplate';
import { parseFractionalInput } from '#utils/fractionUtils';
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

/** The plan the form lays from its template; null before a start day is picked. */
export const layingOf = ({
  name,
  startsOn,
  servings,
}: PlanFromTemplateFormValues): Pick<
  PlanLaying,
  'startsOn' | 'name' | 'servings'
> | null =>
  startsOn && {
    startsOn: toDateKey(startsOn),
    name: name || undefined,
    servings: parseFractionalInput(servings) ?? undefined,
  };

export interface DuplicateTemplateFormValues {
  name: string;
}

export const duplicateTemplateSchema: ObjectSchema<DuplicateTemplateFormValues> =
  object({
    name: textUpTo(MAX_PLAN_NAME_LENGTH).required(() =>
      t('mealTemplateBuilder.nameRequiredMessage'),
    ),
  });
