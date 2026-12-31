import { object, type ObjectSchema } from 'yup';
import {
  MAX_STEP_LENGTH,
  MAX_STEP_SECTION_LENGTH,
} from '#features/recipes/domain/recipeLimits';
import { translateIn } from '#i18n';
import { textUpTo } from '#utils/validation/common';

const t = translateIn('recipes');

export interface StepFormValues {
  instruction: string;
  section: string;
}

export const stepSchema: ObjectSchema<StepFormValues> = object({
  instruction: textUpTo(MAX_STEP_LENGTH).required(() =>
    t('recipes.instructionRequired'),
  ),
  section: textUpTo(MAX_STEP_SECTION_LENGTH),
});
