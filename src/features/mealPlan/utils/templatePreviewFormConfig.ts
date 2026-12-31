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

/** A plan from today, for as many as the template serves. */
export const planFromTemplateDefaults = (
  templateServings: number,
): PlanFromTemplateFormValues => ({
  name: '',
  startsOn: new Date(),
  servings: String(templateServings),
});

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
}: PlanFromTemplateFormValues): PlanLaying | null =>
  startsOn && {
    startsOn: toDateKey(startsOn),
    name: name || undefined,
    servings: parseFractionalInput(servings) ?? undefined,
  };

export interface DuplicateTemplateFormValues {
  name: string;
}

export const duplicateTemplateDefaults = (
  templateName: string,
): DuplicateTemplateFormValues => ({
  name: t('labels.copyOfName', { name: templateName }),
});

export const duplicateTemplateSchema: ObjectSchema<DuplicateTemplateFormValues> =
  object({
    name: textUpTo(MAX_PLAN_NAME_LENGTH).required(() =>
      t('mealTemplateBuilder.nameRequiredMessage'),
    ),
  });
