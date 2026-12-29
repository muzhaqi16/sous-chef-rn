import { skipToken, useQuery } from '@apollo/client/react';
import { useTranslation } from '#i18n';
import {
  householdCheckOf,
  toHouseholdAlert,
  type HouseholdAlert,
} from '#domain/dietary';
import { RECIPE_INGREDIENTS_PAGE_SIZE } from '#domain/recipeIngredientsPaging';
import { useRestrictionsInPlay } from '#features/profile/hooks/useRestrictionsInPlay';
import { useHomeMembers } from '#features/home/hooks/useHomeMembers';
import {
  useSelectedHomeId,
  useSelectedPantryId,
  useUser,
  useIsApiUnavailable,
} from '#store/useAppStore';
import { RecipeDietaryAlertsDocument } from './useRecipeDietaryAlerts.generated';

const NO_ALERTS: HouseholdAlert[] = [];

/**
 * The household's alerts on a recipe, per ingredient row. Read through the
 * persisted cache, so a recipe checked before still shows them offline.
 */
export function useRecipeDietaryAlerts(recipeId: string | undefined) {
  const { t } = useTranslation('recipes');
  const homeId = useSelectedHomeId();
  const pantryId = useSelectedPantryId();
  const currentUserId = useUser()?.id;
  const offline = useIsApiUnavailable();
  const restrictionsInPlay = useRestrictionsInPlay(homeId);
  const members = useHomeMembers(homeId);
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
    byIngredient.set(
      node.id,
      node.dietaryAlerts.map(alert =>
        toHouseholdAlert(alert, members, t, currentUserId),
      ),
    );
  }

  const check = householdCheckOf({
    hasHome: !!homeId && !!recipeId,
    answered: !!recipe,
    offline,
    failed: !!error,
    loading,
  });

  return {
    check,
    /** Some ingredient row is flagged. */
    flagged: byIngredient.size > 0,
    /** The recipe breaks a restriction no ingredient row shows. */
    breaksDiet:
      byIngredient.size === 0 && !!recipe?.pantryMatch?.hasDietaryConflict,
    /** Unsure counts as yes: only a known absence of restrictions is no. */
    restrictionsApply: restrictionsInPlay !== false,
    /** One ingredient row's alerts; none for a row nothing flags. */
    alertsFor: (ingredientId: string) =>
      byIngredient.get(ingredientId) ?? NO_ALERTS,
    /** Asks again after a failed check. */
    retry: () => {
      void refetch();
    },
  };
}
