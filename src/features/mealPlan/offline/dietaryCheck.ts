import type { ApolloClient } from '@apollo/client';
import { useApolloClient } from '@apollo/client/react';
import { RECIPE_INGREDIENTS_PAGE_SIZE } from '#domain/recipeIngredientsPaging';
import type {
  DietaryVerdict,
  DietaryVerdicts,
} from '#features/mealPlan/domain/dietaryFit';
import { RecipeDietaryAlertsDocument } from '#features/recipes/hooks/useRecipeDietaryAlerts.generated';
import { errorService } from '#services/errorService';
import { DinnersDietaryCheckDocument } from './dietaryCheck.generated';

/** Whose restrictions recipes are read against, and a pantry of that home. */
interface HouseholdAsked {
  homeId: string;
  pantryId: string | null;
}

interface RecipeRead {
  /** The recipe breaks a restriction as a whole. */
  readonly isConflict: boolean;
  readonly lines: ReadonlyArray<{ readonly dietaryAlerts: readonly unknown[] }>;
}

/**
 * What was found counts beside a failure too; finding nothing counts only when
 * the recipe was read whole.
 */
function verdictOf(
  read: RecipeRead | null,
  hasFailed: boolean,
): DietaryVerdict {
  if (!read) return 'unchecked';
  const { isConflict, lines } = read;
  if (isConflict || lines.some(line => line.dietaryAlerts.length > 0)) {
    return 'flagged';
  }
  return hasFailed || lines.length === 0 ? 'unchecked' : 'clear';
}

const reportFailure = (error: unknown) =>
  errorService.reportError(error, { operation: 'Check dinner for diet' });

/** The recipes read in one request, against a pantry of the home. */
async function readTogether(
  client: ApolloClient,
  recipeIds: readonly string[],
  household: { homeId: string; pantryId: string },
): Promise<DietaryVerdicts> {
  const { data, error } = await client.query({
    query: DinnersDietaryCheckDocument,
    variables: {
      ...household,
      recipes: recipeIds.map(recipeId => ({ recipeId })),
    },
    // The restrictions as they stand now, read once and kept nowhere.
    fetchPolicy: 'no-cache',
  });
  if (error) reportFailure(error);
  // Answered in the order asked, with null for a recipe it can't read.
  return new Map(
    recipeIds.map((id, at) => {
      const match = data?.recipePantryMatches[at];
      const read = match && {
        isConflict: match.hasDietaryConflict,
        lines: match.ingredientMatches.map(({ ingredient }) => ingredient),
      };
      return [id, verdictOf(read ?? null, !!error)];
    }),
  );
}

/** One recipe by itself, which is how a home with no pantry is read for. */
async function readAlone(
  client: ApolloClient,
  recipeId: string,
  homeId: string,
): Promise<DietaryVerdict> {
  const { data, error } = await client.query({
    query: RecipeDietaryAlertsDocument,
    variables: {
      recipeId,
      homeId,
      ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE,
    },
    fetchPolicy: 'no-cache',
  });
  if (error) reportFailure(error);
  const lines = data?.recipe?.ingredientsConnection.edges.map(
    ({ node }) => node,
  );
  return verdictOf(lines ? { isConflict: false, lines } : null, !!error);
}

async function readVerdicts(
  client: ApolloClient,
  recipeIds: readonly string[],
  { homeId, pantryId }: HouseholdAsked,
): Promise<DietaryVerdicts> {
  try {
    if (pantryId) {
      return await readTogether(client, recipeIds, { homeId, pantryId });
    }
    return new Map(
      await Promise.all(
        recipeIds.map(
          async (id): Promise<[string, DietaryVerdict]> => [
            id,
            await readAlone(client, id, homeId),
          ],
        ),
      ),
    );
  } catch (error) {
    reportFailure(error);
    return new Map(recipeIds.map(id => [id, 'unchecked']));
  }
}

/** Asks the server what recipes and their ingredients mean for a home. */
export function useDietaryCheck() {
  const client = useApolloClient();
  return (
    recipeIds: readonly string[],
    asked: HouseholdAsked,
  ): Promise<DietaryVerdicts> => readVerdicts(client, recipeIds, asked);
}
