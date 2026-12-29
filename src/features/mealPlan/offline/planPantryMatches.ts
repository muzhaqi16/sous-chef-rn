import type { ApolloClient } from '@apollo/client';
import { useApolloClient } from '@apollo/client/react';
import { RecipeIngredientStockState } from '#graphql/generated/schemaTypes';
import { errorService } from '#services/errorService';
import type { MealToShopFor } from '#features/mealPlan/domain/deriveShoppingListFromMealPlan';
import type { RecipeMatches } from '#features/mealPlan/domain/pantryCover';
import { PlanPantryMatchesDocument } from './planPantryMatches.generated';

interface PantryAsked {
  pantryId: string;
  /** The person's date, which the server judges the stock for. */
  today: string;
}

/** A recipe at the servings a meal cooks it for. */
type RecipeAsked = Pick<RecipeMatches, 'recipeId' | 'servings'>;

/** One recipe's matches; null when they could not all be read. */
async function readMatches(
  client: ApolloClient,
  { pantryId, today }: PantryAsked,
  { recipeId, servings }: RecipeAsked,
): Promise<RecipeMatches | null> {
  try {
    const { data, error } = await client.query({
      query: PlanPantryMatchesDocument,
      variables: {
        pantryId,
        recipeId,
        servingsToCook: servings,
        today,
      },
      // The stock as it stands now, read once and kept nowhere.
      fetchPolicy: 'no-cache',
    });
    if (error) throw error;
    if (!data) return null;
    return {
      recipeId,
      servings,
      lines: new Map(
        data.recipeIngredientMatches.map(match => [
          match.ingredient.id,
          {
            isUntrackedBasic:
              match.stock.state === RecipeIngredientStockState.UntrackedBasic,
            stacks: match.stock.stacks.map(({ pantryItem, heldQuantity }) => ({
              id: pantryItem.id,
              confidence: pantryItem.stockConfidence,
              held: heldQuantity && {
                quantity: heldQuantity.value,
                unitId: heldQuantity.unitId,
              },
            })),
          },
        ]),
      ),
    };
  } catch (error) {
    errorService.reportError(error, { operation: 'Match plan to pantry' });
    return null;
  }
}

/** Each recipe the meals cook, once per number of servings. */
function recipesAsked(meals: readonly MealToShopFor[]): RecipeAsked[] {
  const asked = new Map<string, RecipeAsked>();
  for (const { recipeId, servings } of meals) {
    if (recipeId !== null) {
      asked.set(`${recipeId}:${servings}`, { recipeId, servings });
    }
  }
  return [...asked.values()];
}

/**
 * Asks the server how the pantry serves each recipe the meals cook. Null when
 * any one fails: a list never mixes the server's matches with the device's.
 */
export function usePlanPantryMatches() {
  const client = useApolloClient();
  return async (
    pantry: PantryAsked,
    meals: readonly MealToShopFor[],
  ): Promise<RecipeMatches[] | null> => {
    const answers = await Promise.all(
      recipesAsked(meals).map(recipe => readMatches(client, pantry, recipe)),
    );
    const read = answers.flatMap(answer => answer ?? []);
    return read.length === answers.length ? read : null;
  };
}
