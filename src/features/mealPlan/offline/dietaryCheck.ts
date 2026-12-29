import type { ApolloClient } from '@apollo/client';
import { useApolloClient } from '@apollo/client/react';
import { RECIPE_INGREDIENTS_PAGE_SIZE } from '#domain/recipeIngredientsPaging';
import type { DietaryVerdict } from '#features/mealPlan/domain/dietaryFit';
import { RecipeDietaryAlertsDocument } from '#features/recipes/hooks/useRecipeDietaryAlerts.generated';
import { errorService } from '#services/errorService';

/** Whose restrictions a recipe is read against, and a pantry of that home. */
interface HouseholdAsked {
  homeId: string;
  pantryId: string | null;
}

async function readVerdict(
  client: ApolloClient,
  recipeId: string,
  { homeId, pantryId }: HouseholdAsked,
): Promise<DietaryVerdict> {
  try {
    const { data, error } = await client.query({
      query: RecipeDietaryAlertsDocument,
      variables: {
        recipeId,
        homeId,
        ...(pantryId && { pantryId, withPantry: true }),
        ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE,
      },
      // The restrictions as they stand now, read once and kept nowhere.
      fetchPolicy: 'no-cache',
    });
    const lines = data?.recipe?.ingredientsConnection.edges ?? [];
    if (
      data?.recipe?.pantryMatch?.hasDietaryConflict ||
      lines.some(({ node }) => node.dietaryAlerts.length > 0)
    ) {
      return 'flagged';
    }
    if (error) throw error;
    return lines.length > 0 ? 'clear' : 'unchecked';
  } catch (error) {
    errorService.reportError(error, { operation: 'Check dinner for diet' });
    return 'unchecked';
  }
}

/** Asks the server what a recipe and its ingredients mean for a home. */
export function useDietaryCheck() {
  const client = useApolloClient();
  return (recipeId: string, asked: HouseholdAsked): Promise<DietaryVerdict> =>
    readVerdict(client, recipeId, asked);
}
