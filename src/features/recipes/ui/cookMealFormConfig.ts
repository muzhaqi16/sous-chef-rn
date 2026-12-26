import { object, string, type ObjectSchema } from 'yup';
import { translateIn } from '#i18n';
import { parseFractionalInput } from '#utils/fractionUtils';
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
  notes: string().defined(),
});

/** The servings the lines are shown for: the planned ones until some are typed. */
export const servingsShown = (typed: string, planned: number): number => {
  const servings = parseFractionalInput(typed);
  return servings !== null && servings > 0 ? servings : planned;
};
