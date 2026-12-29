import { object, type ObjectSchema } from 'yup';
import { translateIn } from '#i18n';
import { MAX_COOK_NOTE_LENGTH } from '#features/recipes/domain/recipeLimits';
import { parseFractionalInput } from '#utils/fractionUtils';
import { textUpTo } from '#utils/validation/common';
import { servingsRule } from './markCookedFormConfig';

const t = translateIn('recipes');

export interface CookMealFormValues {
  servings: string;
  notes: string;
}

export const cookMealSchema: ObjectSchema<CookMealFormValues> = object({
  servings: servingsRule(
    () => t('errors.field.servings'),
    servings => servings > 0,
  ),
  notes: textUpTo(MAX_COOK_NOTE_LENGTH),
});

/** The servings the lines are shown for: the planned ones until some are typed. */
export const servingsShown = (typed: string, planned: number): number => {
  const servings = parseFractionalInput(typed);
  return servings !== null && servings > 0 ? servings : planned;
};
