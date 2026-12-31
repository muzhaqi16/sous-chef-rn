import { skipToken, useQuery } from '@apollo/client/react';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { useCatalogName } from '#hooks/data/useCatalogName';
import { useTranslation } from '#i18n';
import type { HouseholdAlert } from '#domain/dietary';
import { useHouseholdCheck } from '#features/profile/hooks/useHouseholdCheck';
import { RECIPE_INGREDIENTS_PAGE_SIZE } from '#domain/recipeIngredientsPaging';
import { formatQuantityWithUnit } from '#utils/formatQuantity';
import { useSelectedHomeId, useSelectedPantryId } from '#store/useAppStore';
import { RecipeSubstitutesDocument } from './useRecipeSubstitutes.generated';
import { kitchenAmount } from '#entities/unit/domain/kitchenAmount';
import { useUnitIndex } from '#entities/unit/unitData';
import { heldEntry } from '#utils/heldEntry';

/** One swap for an ingredient, worded for the sheet. */
export interface SubstituteOption {
  id: string;
  /** Each part in the amount the recipe needs, and whether the pantry holds it. */
  parts: { key: string; text: string; isInPantry: boolean }[];
  /** How much of the pantry holds the parts. */
  stock: 'all' | 'some' | 'none';
  /** The amount of the ingredient the parts are for, when not the recipe's. */
  per: string | null;
  /** How the swap changes the dish, as curated. */
  note: string | null;
  /** The household's preference and goal notes the parts raise. */
  alerts: HouseholdAlert[];
}

/**
 * What can stand in for each of a recipe's ingredients, read only when
 * `wanted`: the page offers swaps on the rows the household flags.
 */
export function useRecipeSubstitutes(
  recipeId: string | undefined,
  wanted: boolean,
) {
  const { t } = useTranslation('recipes');
  const homeId = useSelectedHomeId();
  const pantryId = useSelectedPantryId();
  const { wordAlerts } = useHouseholdCheck(homeId);
  const { data, error } = useQuery(
    RecipeSubstitutesDocument,
    recipeId && homeId && wanted
      ? {
          variables: {
            recipeId,
            homeId,
            pantryId,
            ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE,
          },
        }
      : skipToken,
  );
  useApolloErrorLogger(RecipeSubstitutesDocument, error);
  const units = useUnitIndex();
  const nameOf = useCatalogName();

  // `skipToken` keeps the last answer: the home just left, or rows unflagged.
  const recipe = recipeId && homeId && wanted ? data?.recipe : undefined;
  const swapsOf = new Map(
    recipe?.ingredientsConnection.edges.map(({ node }) => [
      node.id,
      node.substitutes,
    ]),
  );

  /**
   * One ingredient's swaps, those the pantry holds first; none when none is
   * known. `shownIn` is the unit the recipe shows its amount in.
   */
  const substitutesFor = (
    ingredientId: string,
    shownIn?: string,
  ): SubstituteOption[] =>
    (swapsOf.get(ingredientId) ?? []).map(
      ({ substitute, isScaled, parts, alerts }) => {
        const held = parts.filter(part => part.isInPantry).length;
        return {
          id: substitute.id,
          parts: parts.map(part => {
            const { quantity, unitId } = kitchenAmount(
              { quantity: part.quantity.value, unitId: part.quantity.unit.id },
              units,
              isScaled ? shownIn : null,
            );
            return {
              key: part.item.id,
              text: t('recipes.substitutes.part', {
                amount: formatQuantityWithUnit(quantity, units.get(unitId)),
                name: nameOf(part.item),
              }),
              isInPantry: part.isInPantry,
            };
          }),
          stock: held === parts.length ? 'all' : held > 0 ? 'some' : 'none',
          per: isScaled
            ? null
            : formatQuantityWithUnit(
                substitute.forQuantity.value,
                heldEntry(units, substitute.forQuantity.unit),
              ),
          note: substitute.note,
          alerts: wordAlerts(alerts),
        };
      },
    );

  return { substitutesFor };
}
