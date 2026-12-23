import { date, object, string, type ObjectSchema } from 'yup';
import { translateIn } from '#i18n';

const t = translateIn('mealPlan');

export interface PlanFromTemplateFormValues {
  /** Blank takes the template's name. */
  name: string;
  startsOn: Date | null;
  servings: string;
}

export const planFromTemplateSchema: ObjectSchema<PlanFromTemplateFormValues> =
  object({
    name: string().trim().defined(),
    startsOn: date()
      .nullable()
      .required(() => t('mealPlan.startDateRequiredMessage')),
    servings: string().defined(),
  });

export interface DuplicateTemplateFormValues {
  name: string;
}

export const duplicateTemplateSchema: ObjectSchema<DuplicateTemplateFormValues> =
  object({
    name: string()
      .trim()
      .required(() => t('mealTemplateBuilder.nameRequiredMessage')),
  });
