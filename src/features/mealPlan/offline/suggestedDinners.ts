import type { ApolloClient } from '@apollo/client';
import { useApolloClient } from '@apollo/client/react';
import { RECIPE_INGREDIENTS_PAGE_SIZE } from '#domain/recipeIngredientsPaging';
import type { DislikedFood } from '#entities/dislikedFood/domain/dislikedFood';
import { dislikedFoodsNow } from '#entities/dislikedFood/dislikedFoodData';
import { lastPlannedDaysNow } from '#entities/mealPlan/mealPlanData';
import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';
import { pantryItemsNow } from '#entities/pantryItem/pantryItemData';
import {
  dishLineOf,
  recipesNeverSuggestedNow,
  savedDishesNow,
} from '#entities/recipe/recipeData';
import type { DinnerCandidate } from '#features/mealPlan/domain/dinnerCandidate';
import { worthUsingUp } from '#features/mealPlan/domain/dislikedInDinner';
import { mainKindIdOf } from '#features/mealPlan/domain/mainIngredient';
import { errorService } from '#services/errorService';
import {
  DinnerSuggestionsDocument,
  type DinnerSuggestionsQuery,
} from './dinnerSuggestions.generated';

/** Enough for a week, its swaps and its variety once the saved ones are left out. */
const SUGGESTED_DINNERS = 30;

interface SuggestedAsked {
  /** The person whose saved recipes are left out, read from the device instead. */
  readonly userId: string;
  /** The home whose pantries and members they are suggested for. */
  readonly homeId: string | null;
  readonly today: string;
}

type SuggestedAnswer = DinnerSuggestionsQuery['recipeSuggestions'][number];

/** A suggestion as a dinner to choose from, its stacks read from the pantry's rows. */
function suggestedDinner(
  { recipe, coveragePercent, expiringStacks, dislikedFoods }: SuggestedAnswer,
  {
    stacks,
    disliked,
    lastPlannedOn,
  }: {
    stacks: ReadonlyMap<string, PantryItem>;
    disliked: readonly DislikedFood[];
    lastPlannedOn: string | null;
  },
): DinnerCandidate {
  const needed = dislikedFoods.map(
    ({ item: { id, name, displayNames } }): DislikedFood => ({
      id,
      name,
      displayNames,
    }),
  );
  // The server names none once the person's own stars outweigh them.
  const stars = { personalRating: null, ownReviewRating: null };
  const expiring = worthUsingUp(
    expiringStacks.flatMap(({ id }) => stacks.get(id) ?? []),
    { ...stars, dislikedFoods: needed },
    // Another device's dislike may reach the server before this device.
    [...disliked, ...needed],
  );
  return {
    ...stars,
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
    isSaved: false,
    cookedCount: 0,
    lastCookedOn: null,
    lastPlannedOn,
    expiringItemNames: [...new Set(expiring.map(({ name }) => name))],
    dislikedFoods: needed,
    coverage: coveragePercent / 100,
    mainKindId: mainKindIdOf(
      recipe.ingredientsConnection.edges.map(({ node }) => dishLineOf(node)),
    ),
  };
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
    const stacks = new Map(
      pantryItemsNow(
        data.recipeSuggestions.flatMap(({ expiringStacks }) =>
          expiringStacks.map(stack => stack.id),
        ),
      ).map(stack => [stack.id, stack]),
    );
    const disliked = dislikedFoodsNow();
    return data.recipeSuggestions.flatMap(answer =>
      leftOut.has(answer.recipe.id)
        ? []
        : [
            suggestedDinner(answer, {
              stacks,
              disliked,
              lastPlannedOn: lastPlanned.get(answer.recipe.id) ?? null,
            }),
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
