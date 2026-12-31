import {
  shownUnitOf,
  type RecipeIngredient,
} from '#entities/recipe/domain/recipe';
import type { IngredientFormState } from '#features/recipes/types';
import type { Translate } from '#i18n/types';
import {
  formatQuantityDisplay,
  formatQuantityForDisplay,
  unitLabel as unitLabelOf,
} from '#utils/formatQuantity';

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

/**
 * "2 cups", in the reader's own system where the server could convert it.
 * Empty for no amount ("salt, to taste"), or a legacy zero standing for none.
 */
const ingredientAmount = (ingredient: RecipeIngredient): string => {
  const value = ingredient.convertedQuantity?.value ?? ingredient.quantity;
  return joined(
    [
      value ? formatQuantityForDisplay(value) : '',
      unitLabelOf(shownUnitOf(ingredient), { quantity: value ?? null }),
    ],
    ' ',
  );
};

/** What a recipe's ingredient shows, and the one line a screen reader says. */
export const ingredientTileText = (
  ingredient: RecipeIngredient,
  {
    price,
    alertSummary,
    isAdded,
    isMissing,
  }: {
    /** Worded; null where no price is shown. */
    price: string | null;
    /** The household's alerts on it in one line; null with none. */
    alertSummary: string | null;
    isAdded: boolean;
    isMissing: boolean;
  },
  t: Translate<'recipes'>,
): { name: string; amount: string; spoken: string } => {
  const name = ingredient.name || t('labels.unknown');
  const amount = ingredientAmount(ingredient);
  return {
    name,
    amount,
    spoken: joined(
      [
        name,
        amount,
        price ?? '',
        alertSummary ?? '',
        isAdded ? t('labels.onYourList') : isMissing ? t('labels.missing') : '',
      ],
      ', ',
    ),
  };
};
