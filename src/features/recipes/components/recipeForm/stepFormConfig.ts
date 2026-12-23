import { object, string, type ObjectSchema } from 'yup';
import { translateIn } from '#i18n';

const t = translateIn('recipes');

export interface StepFormValues {
  instruction: string;
}

export const stepSchema: ObjectSchema<StepFormValues> = object({
  instruction: string()
    .trim()
    .required(() => t('recipes.instructionRequired')),
});
