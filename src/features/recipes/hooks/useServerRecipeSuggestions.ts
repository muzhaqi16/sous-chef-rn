import { useState } from 'react';
import { skipToken, useQuery } from '@apollo/client/react';
import { executeRefreshWithFinally } from '#utils/finallyHelpers';
import { useToday } from '#hooks/app/useToday';
import { usePreservedQueryData } from '#hooks/apollo/usePreservedQueryData';
import type { StandDownOptions } from '#hooks/apollo/standDownOptions';
import { useDayConfirmedRead } from '#hooks/apollo/useDayConfirmedRead';
import type {
  RecipeRow,
  SuggestedRecipe,
} from '#features/recipes/utils/recipeRows';
import { useRowFirstRecipes } from '#entities/recipe/heldRecipes';
import type { RecipeRow as HeldRecipe } from '#entities/recipe/recipeRows.generated';
import { useSelectedHomeId } from '#store/useAppStore';
import { PANTRY_ITEM_TABLE } from '#entities/pantryItem/pantryRows.generated';
import { useRowFragmentList } from '#replica/useRowFragment';
import {
  RecipeSuggestionsDocument,
  UseServerRecipeSuggestions_PantryItemFragmentDoc,
} from './useServerRecipeSuggestions.generated';

const suggestedRecipeOf = ({
  id,
  name,
  imageUrl,
  servings,
  totalTimeMinutes,
}: HeldRecipe): SuggestedRecipe => ({
  id,
  name,
  imageUrl,
  servings,
  totalTimeMinutes,
});

/** The server ranks one page; there is no later one to ask for. */
const SUGGESTION_COUNT = 20;

/**
 * The server's suggestions from what the selected home holds (every pantry the
 * user may view when none is selected), in its order. Not `enabled`, it asks
 * for nothing. The server screens the user's own restrictions on its own;
 * `excludeDietaryConflicts` adds the ones the home's members share, so every
 * surface asks for it.
 */
export function useServerRecipeSuggestions(
  enabled: boolean,
  { fetchPolicy }: Pick<StandDownOptions, 'fetchPolicy'> = {},
) {
  const today = useToday();
  const homeId = useSelectedHomeId() ?? undefined;
  const dayRead = useDayConfirmedRead(
    enabled ? `${today}:${homeId ?? ''}` : null,
    fetchPolicy,
  );
  const { data, loading, error, refetch, variables } = useQuery(
    RecipeSuggestionsDocument,
    enabled
      ? {
          variables: {
            first: SUGGESTION_COUNT,
            today,
            homeId,
            excludeDietaryConflicts: true,
          },
          ...dayRead.policy,
        }
      : skipToken,
  );
  dayRead.markAnswered(
    data && !loading && !error
      ? `${variables.today}:${variables.homeId ?? ''}`
      : null,
  );
  // A failed ask answers `undefined`: the last answer for this day and home
  // stands until a new one, and never stands in for another home's.
  const suggestions = usePreservedQueryData(
    data?.recipeSuggestions,
    undefined,
    `${today}:${homeId ?? ''}`,
  );
  // Set by `refresh` only: a resync refetches the same page unseen.
  const [refreshing, setRefreshing] = useState(false);
  const stacks = useRowFragmentList(PANTRY_ITEM_TABLE, {
    fragment: UseServerRecipeSuggestions_PantryItemFragmentDoc,
    fragmentName: 'useServerRecipeSuggestions_pantryItem',
    ids: (suggestions ?? []).flatMap(suggestion =>
      suggestion.expiringStacks.map(stack => stack.id),
    ),
  });
  const nameOf = new Map(
    stacks.flatMap(stack => (stack ? [[stack.id, stack.itemName]] : [])),
  );
  // A recipe the device holds shows as its row; one it removed, nowhere.
  const recipes = new Map(
    useRowFirstRecipes<SuggestedRecipe>(
      (suggestions ?? []).map(suggestion => suggestion.recipe),
      suggestedRecipeOf,
    ).map(recipe => [recipe.id, recipe]),
  );

  return {
    rows: (suggestions ?? []).flatMap((suggestion): RecipeRow[] => {
      const recipe = recipes.get(suggestion.recipe.id);
      if (!recipe) return [];
      return [
        {
          source: 'suggestion',
          suggestion: { ...suggestion, recipe },
          expiring: suggestion.expiringStacks.flatMap(
            stack => nameOf.get(stack.id) ?? [],
          ),
        },
      ];
    }),
    loading: enabled && loading && !data,
    /** Some suggestion uses what the pantry holds; else they are only ideas. */
    fromPantry: (suggestions ?? []).some(suggestion => suggestion.coverage > 0),
    refreshing: enabled && refreshing,
    /** It answered with nothing, or could not answer: someone else may fill in. */
    unanswered:
      enabled && (suggestions?.length === 0 || (!!error && !suggestions)),
    refresh: async () => {
      if (!enabled) return;
      await executeRefreshWithFinally(refetch, setRefreshing);
    },
  };
}
