import { boolean, object, string, type ObjectSchema } from 'yup';
import { translateIn } from '#i18n';
import { MAX_COOK_NOTE_LENGTH } from '#features/recipes/domain/recipeLimits';
import { parseFractionalInput } from '#utils/fractionUtils';
import { textUpTo } from '#utils/validation/common';

const t = translateIn('recipes');

export interface MarkCookedFormValues {
  servings: string;
  shouldDeductFromPantry: boolean;
  notes: string;
}

/**
 * Blank cooks the servings planned. Typed text the parser cannot read is
 * refused, never swapped for them: that would deduct for a count nobody entered.
 */
export const servingsRule = (
  refusal: () => string,
  accepts: (servings: number) => boolean,
) =>
  string()
    .defined()
    .test('servings', refusal, value => {
      if (!value.trim()) return true;
      const parsed = parseFractionalInput(value);
      return parsed !== null && accepts(parsed);
    });

// A planned meal's servings are an Int, so a fraction refuses here.
export const plannedMealCookedSchema: ObjectSchema<MarkCookedFormValues> =
  object({
    servings: servingsRule(
      () => t('errors.field.servingsMade'),
      servings => servings > 0 && Number.isInteger(servings),
    ),
    shouldDeductFromPantry: boolean().defined(),
    notes: textUpTo(MAX_COOK_NOTE_LENGTH),
  });

/** The servings to record: what was typed, else the ones planned. */
export const cookedServings = (
  { servings }: MarkCookedFormValues,
  planned: number,
): number => parseFractionalInput(servings) ?? planned;
