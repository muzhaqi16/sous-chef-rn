import { skipToken, useQuery } from '@apollo/client/react';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { useTranslation } from '#i18n';
import { toHouseholdAlert, type HouseholdAlert } from '#domain/dietary';
import { useHomeMembers } from '#features/home/hooks/useHomeMembers';
import { RECIPE_INGREDIENTS_PAGE_SIZE } from '#domain/recipeIngredientsPaging';
import { formatQuantityWithUnit } from '#utils/formatQuantity';
import {
  useSelectedHomeId,
  useSelectedPantryId,
  useUser,
} from '#store/useAppStore';
import { RecipeSubstitutesDocument } from './useRecipeSubstitutes.generated';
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

const NO_OPTIONS: SubstituteOption[] = [];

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
  const currentUserId = useUser()?.id;
  const members = useHomeMembers(homeId);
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

  // `skipToken` keeps the last answer: the home just left, or rows unflagged.
  const recipe = recipeId && homeId && wanted ? data?.recipe : undefined;
  const byIngredient = new Map<string, SubstituteOption[]>();
  for (const { node } of recipe?.ingredientsConnection.edges ?? []) {
    if (node.substitutes.length === 0) continue;
    byIngredient.set(
      node.id,
      node.substitutes.map(({ substitute, isScaled, parts, alerts }) => {
        const held = parts.filter(part => part.isInPantry).length;
        return {
          id: substitute.id,
          parts: parts.map(part => ({
            key: part.item.id,
            text: t('recipes.substitutes.part', {
              amount: formatQuantityWithUnit(
                part.quantity.value,
                heldEntry(units, part.quantity.unit),
              ),
              name: part.item.name,
            }),
            isInPantry: part.isInPantry,
          })),
          stock: held === parts.length ? 'all' : held > 0 ? 'some' : 'none',
          per: isScaled
            ? null
            : formatQuantityWithUnit(
                substitute.forQuantity.value,
                heldEntry(units, substitute.forQuantity.unit),
              ),
          note: substitute.note,
          alerts: alerts.map(alert =>
            toHouseholdAlert(alert, members, t, currentUserId),
          ),
        };
      }),
    );
  }

  return {
    /** One ingredient's swaps, those the pantry holds first; none when none is known. */
    substitutesFor: (ingredientId: string) =>
      byIngredient.get(ingredientId) ?? NO_OPTIONS,
  };
}
