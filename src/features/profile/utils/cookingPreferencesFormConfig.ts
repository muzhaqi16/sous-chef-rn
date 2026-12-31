import { object, type ObjectSchema } from 'yup';
import { translateIn } from '#i18n';
import { DIETARY_LIMITS } from '#domain/dietary';
import { wholeNumberRule } from '#utils/validation/common';

const t = translateIn('profile');

export interface CookingPreferencesFormValues {
  /** Minutes as typed; blank is no limit. */
  cookTime: string;
}

export const cookingPreferencesSchema: ObjectSchema<CookingPreferencesFormValues> =
  object({
    cookTime: wholeNumberRule(
      () => t('cookingPreferences.cookTimeRange', DIETARY_LIMITS.cookTime),
      DIETARY_LIMITS.cookTime,
    ),
  });
