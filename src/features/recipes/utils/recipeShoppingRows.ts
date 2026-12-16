import { generateEntityId } from '#utils/generateEntityId';
import { firstNonBlank } from '#domain/firstNonBlank';
import { itemIdOf, typedItemRef } from '#utils/refInput';
import type { LineRequest } from '#entities/shoppingList/domain/lineAdd';

/** A recipe ingredient, as the recipe detail caches it. */
export interface RecipeIngredientLine {
  id: string;
  name: string;
  /** Null when the recipe states no amount ("salt, to taste"). */
  quantity: number | null;
  isOptional: boolean;
  unit?: { id: string; symbol?: string | null; name?: string | null } | null;
  item?: { id: string } | null;
}

export interface RecipeShoppingRow {
  /** The batch entry; `input.id` is the row's client-minted id. */
  input: LineRequest & { id: string };
  recipeIngredientId: string;
  /** What the list shows before the server answers. */
  display: {
    itemName: string;
    quantity: number | null;
    unitName: string | null;
    itemId?: string;
  };
}

interface RowOptions {
  /** The name a line takes when the ingredient carries none. */
  unnamed: string;
  /** A single ingredient the user picked is added even when optional. */
  includeOptional?: boolean;
  mintId?: () => string;
}

/**
 * The shopping-list lines a recipe's ingredients become, at the whole recipe's
 * amounts. The API adds what it is sent, so dropping an optional ingredient and
 * naming one with no catalog item are the device's call.
 */
export function recipeShoppingRows(
  recipeId: string,
  ingredients: readonly RecipeIngredientLine[],
  { unnamed, includeOptional = false, mintId = generateEntityId }: RowOptions,
): RecipeShoppingRow[] {
  return ingredients
    .filter(ingredient => includeOptional || !ingredient.isOptional)
    .map((ingredient): RecipeShoppingRow => {
      const id = mintId();
      const itemName = firstNonBlank(ingredient.name) ?? unnamed;
      const item = ingredient.item
        ? { itemId: ingredient.item.id }
        : typedItemRef(itemName, mintId);
      // An amount goes in the ingredient's unit, else none is stated and the
      // list takes the server's default. A legacy zero states nothing either,
      // and the API refuses a quantity that is not above it.
      const { unit } = ingredient;
      const stated = ingredient.quantity;
      const quantity = stated !== null && stated > 0 && unit ? stated : null;
      return {
        recipeIngredientId: ingredient.id,
        display: {
          itemName,
          quantity,
          unitName:
            quantity === null
              ? null
              : firstNonBlank(unit?.symbol, unit?.name) ?? null,
          itemId: itemIdOf(item),
        },
        input: {
          id,
          item,
          ...(quantity !== null && unit && { quantity, unit: { id: unit.id } }),
          recipeContext: {
            recipeId,
            recipeIngredientId: ingredient.id,
            addedContext: 'FROM_RECIPE',
          },
        },
      };
    });
}
