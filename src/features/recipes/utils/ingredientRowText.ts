import type { IngredientFormState } from '#features/recipes/types';
import type { Translate } from '#i18n/types';
import { formatQuantityDisplay } from '#utils/formatQuantity';

const joined = (parts: readonly string[], separator: string): string =>
  parts.filter(part => part.trim() !== '').join(separator);

/**
 * "2 cups · sifted (optional)": a form ingredient's amount and handling,
 * whichever are stated, and whether it can be left out.
 */
export const rowDetail = (
  { quantity, unitLabel, preparation, isOptional }: IngredientFormState,
  t: Translate<'recipes'>,
): string =>
  joined(
    [
      joined(
        [
          quantity === null
            ? ''
            : formatQuantityDisplay(quantity, { symbol: unitLabel }),
          preparation ?? '',
        ],
        ' · ',
      ),
      isOptional ? t('recipes.optionalSuffix') : '',
    ],
    ' ',
  );
