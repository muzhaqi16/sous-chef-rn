import { skipToken, useQuery } from '@apollo/client/react';
import type { HouseholdAlert } from '#domain/dietary';
import { RECIPE_INGREDIENTS_PAGE_SIZE } from '#domain/recipeIngredientsPaging';
import { useHouseholdCheck } from '#features/profile/hooks/useHouseholdCheck';
import { useSelectedHomeId, useSelectedPantryId } from '#store/useAppStore';
import { RecipeDietaryAlertsDocument } from './useRecipeDietaryAlerts.generated';

const NO_ALERTS: HouseholdAlert[] = [];

/**
 * The household's alerts on a recipe, per ingredient row. Read through the
 * persisted cache, so a recipe checked before still shows them offline.
 */
export function useRecipeDietaryAlerts(recipeId: string | undefined) {
  const homeId = useSelectedHomeId();
  const pantryId = useSelectedPantryId();
  const { checkOf, wordAlerts, restrictionsApply } = useHouseholdCheck(homeId);
  const { data, loading, error, refetch } = useQuery(
    RecipeDietaryAlertsDocument,
    recipeId && homeId
      ? {
          variables: {
            recipeId,
            homeId,
            ...(pantryId && { pantryId, withPantry: true }),
            ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE,
          },
        }
      : skipToken,
  );

  // `skipToken` keeps the last run's answer: with no home it is another's.
  const recipe = recipeId && homeId ? data?.recipe : undefined;
  const byIngredient = new Map<string, HouseholdAlert[]>();
  for (const { node } of recipe?.ingredientsConnection.edges ?? []) {
    if (node.dietaryAlerts.length === 0) continue;
    byIngredient.set(node.id, wordAlerts(node.dietaryAlerts));
  }

  return {
    // No recipe named yet: nothing is asked, so nothing is owed.
    check: recipeId
      ? checkOf({ answered: !!recipe, failed: !!error, loading })
      : 'none',
    /** Some ingredient row is flagged. */
    flagged: byIngredient.size > 0,
    /** The recipe breaks a restriction no ingredient row shows. */
    breaksDiet:
      byIngredient.size === 0 && !!recipe?.pantryMatch?.hasDietaryConflict,
    /** Unsure counts as yes: only a known absence of restrictions is no. */
    restrictionsApply,
    /** One ingredient row's alerts; none for a row nothing flags. */
    alertsFor: (ingredientId: string) =>
      byIngredient.get(ingredientId) ?? NO_ALERTS,
    /** Asks again after a failed check. */
    retry: () => {
      void refetch();
    },
  };
}
