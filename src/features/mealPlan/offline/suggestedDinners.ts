import type { ApolloClient } from '@apollo/client';
import { useApolloClient } from '@apollo/client/react';
import { RECIPE_INGREDIENTS_PAGE_SIZE } from '#domain/recipeIngredientsPaging';
import { lastPlannedDaysNow } from '#entities/mealPlan/mealPlanData';
import { pantryItemNamesNow } from '#entities/pantryItem/pantryItemData';
import {
  dishLineOf,
  recipesNeverSuggestedNow,
  savedDishesNow,
} from '#entities/recipe/recipeData';
import type { DinnerCandidate } from '#features/mealPlan/domain/dinnerCandidate';
import { mainKindIdOf } from '#features/mealPlan/domain/mainIngredient';
import { errorService } from '#services/errorService';
import { DinnerSuggestionsDocument } from './dinnerSuggestions.generated';

/** Enough for a week, its swaps and its variety once the saved ones are left out. */
const SUGGESTED_DINNERS = 30;

interface SuggestedAsked {
  /** The person whose saved recipes are left out, read from the device instead. */
  readonly userId: string;
  /** The home whose pantries and members they are suggested for. */
  readonly homeId: string | null;
  readonly today: string;
}

/** The dinners the server suggests that the person has not saved; null when unread. */
async function readSuggestedDinners(
  client: ApolloClient,
  { userId, homeId, today }: SuggestedAsked,
): Promise<readonly DinnerCandidate[] | null> {
  try {
    const { data, error } = await client.query({
      query: DinnerSuggestionsDocument,
      variables: {
        first: SUGGESTED_DINNERS,
        today,
        homeId,
        ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE,
      },
      // The suggestions as they stand now, read once and kept nowhere.
      fetchPolicy: 'no-cache',
    });
    if (error) throw error;
    if (!data) return null;
    const lastPlanned = lastPlannedDaysNow();
    // The saved ones are read from the device, and the device may know of a
    // dismissal the server has yet to hear of.
    const leftOut = new Set([
      ...savedDishesNow(userId).map(dish => dish.recipe.id),
      ...recipesNeverSuggestedNow(userId),
    ]);
    const stackNames = pantryItemNamesNow(
      data.recipeSuggestions.flatMap(({ expiringStacks }) =>
        expiringStacks.map(stack => stack.id),
      ),
    );
    return data.recipeSuggestions.flatMap(
      ({ recipe, coveragePercent, expiringStacks }): DinnerCandidate[] =>
        leftOut.has(recipe.id)
          ? []
          : [
              {
                recipe: {
                  id: recipe.id,
                  name: recipe.name,
                  imageUrl: recipe.imageUrl,
                  servings: recipe.servings,
                  totalTimeMinutes: recipe.totalTimeMinutes,
                },
                category: recipe.statedCategory,
                catalogScore: recipe.catalogScore,
                likes: recipe.likes,
                averageRating: recipe.averageRating,
                totalReviews: recipe.totalReviews,
                personalRating: null,
                ownReviewRating: null,
                isSaved: false,
                cookedCount: 0,
                lastCookedOn: null,
                lastPlannedOn: lastPlanned.get(recipe.id) ?? null,
                expiringItemNames: [
                  ...new Set(
                    expiringStacks.flatMap(
                      stack => stackNames.get(stack.id) ?? [],
                    ),
                  ),
                ],
                coverage: coveragePercent / 100,
                mainKindId: mainKindIdOf(
                  recipe.ingredientsConnection.edges.map(({ node }) =>
                    dishLineOf(node),
                  ),
                ),
              },
            ],
    );
  } catch (error) {
    errorService.reportError(error, { operation: 'Read suggested dinners' });
    return null;
  }
}

/** Reads the suggested dinners once, for a week about to be chosen. */
export function useSuggestedDinners() {
  const client = useApolloClient();
  return (asked: SuggestedAsked) => readSuggestedDinners(client, asked);
}
