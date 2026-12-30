import { boolean, object, type ObjectSchema } from 'yup';
import { MAX_COOK_NOTE_LENGTH } from '#features/recipes/domain/recipeLimits';
import { parseFractionalInput } from '#utils/fractionUtils';
import { textUpTo, wholeServingsRule } from '#utils/validation/common';

export interface MarkCookedFormValues {
  servings: string;
  shouldDeductFromPantry: boolean;
  notes: string;
}

// Blank cooks the servings planned.
export const plannedMealCookedSchema: ObjectSchema<MarkCookedFormValues> =
  object({
    servings: wholeServingsRule,
    shouldDeductFromPantry: boolean().defined(),
    notes: textUpTo(MAX_COOK_NOTE_LENGTH),
  });

/** The servings to record: what was typed, else the ones planned. */
export const cookedServings = (
  { servings }: MarkCookedFormValues,
  planned: number,
): number => parseFractionalInput(servings) ?? planned;
