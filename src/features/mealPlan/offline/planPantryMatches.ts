import type { ApolloClient } from '@apollo/client';
import { useApolloClient } from '@apollo/client/react';
import { RecipeIngredientStockState } from '#graphql/generated/schemaTypes';
import { errorService } from '#services/errorService';
import type { MealToShopFor } from '#features/mealPlan/domain/deriveShoppingListFromMealPlan';
import type { RecipeMatches } from '#features/mealPlan/domain/pantryCover';
import { chunked } from '#utils/chunked';
import {
  PlanPantryMatchesDocument,
  type PlanPantryMatchesQuery,
} from './planPantryMatches.generated';

/** The most recipes the API matches in one read. */
const RECIPES_PER_READ = 100;

interface PantryAsked {
  pantryId: string;
  /** The person's date, which the server judges the stock for. */
  today: string;
}

/** A recipe at the servings a meal cooks it for. */
type RecipeAsked = Pick<RecipeMatches, 'recipeId' | 'servings'>;

type MatchAnswer = NonNullable<
  PlanPantryMatchesQuery['recipePantryMatches'][number]
>;

const linesOf = ({ ingredientMatches }: MatchAnswer): RecipeMatches['lines'] =>
  new Map(
    ingredientMatches.map(({ ingredient, stock }) => [
      ingredient.id,
      {
        isUntrackedBasic:
          stock.state === RecipeIngredientStockState.UntrackedBasic,
        stacks: stock.stacks.map(({ pantryItem, heldQuantity }) => ({
          id: pantryItem.id,
          confidence: pantryItem.stockConfidence,
          held: heldQuantity && {
            quantity: heldQuantity.value,
            unitId: heldQuantity.unitId,
          },
        })),
      },
    ]),
  );

/** The recipes' matches; null when they could not all be read. */
async function readMatches(
  client: ApolloClient,
  { pantryId, today }: PantryAsked,
  recipes: readonly RecipeAsked[],
): Promise<RecipeMatches[] | null> {
  try {
    const { data, error } = await client.query({
      query: PlanPantryMatchesDocument,
      variables: {
        pantryId,
        recipes: recipes.map(({ recipeId, servings }) => ({
          recipeId,
          servingsToCook: servings,
        })),
        today,
      },
      // The stock as it stands now, read once and kept nowhere.
      fetchPolicy: 'no-cache',
    });
    if (error) throw error;
    // Answered in the order asked, with null for a recipe it can't read.
    const read = recipes.flatMap((recipe, at) => {
      const match = data?.recipePantryMatches[at];
      return match ? [{ ...recipe, lines: linesOf(match) }] : [];
    });
    return read.length === recipes.length ? read : null;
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
 * any one can't be read: a list never mixes the server's matches with the
 * device's.
 */
export function usePlanPantryMatches() {
  const client = useApolloClient();
  return async (
    pantry: PantryAsked,
    meals: readonly MealToShopFor[],
  ): Promise<RecipeMatches[] | null> => {
    const read: RecipeMatches[] = [];
    for (const recipes of chunked(recipesAsked(meals), RECIPES_PER_READ)) {
      const matches = await readMatches(client, pantry, recipes);
      if (!matches) return null;
      read.push(...matches);
    }
    return read;
  };
}
