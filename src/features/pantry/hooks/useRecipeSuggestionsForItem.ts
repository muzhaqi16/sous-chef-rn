import { skipToken, useQuery } from '@apollo/client/react';
import { catalogIngredientNames } from '#domain/catalogRecipes';
import { useCatalogReadOptions } from '#features/recipes/hooks/useCatalogReadOptions';
import { usePreservedQueryData } from '#hooks/apollo/usePreservedQueryData';
import { useDataState, type DataState } from '#hooks/app/useDataState';
import type { CatalogRecipe } from '#features/recipes/domain/discovery';
import { CatalogRecipesForItemDocument } from './useRecipeSuggestionsForItem.generated';

const SUGGESTION_COUNT = 5;
const SUGGESTIONS_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** A catalog recipe that uses the item; how many liked it is not asked. */
export type ItemRecipeSuggestion = Omit<CatalogRecipe, 'likes'>;

export interface UseRecipeSuggestionsForItemResult {
  suggestedRecipes: readonly ItemRecipeSuggestion[];
  loadingRecipes: boolean;
  recipesState: DataState;
  retryRecipes: () => void;
}

/**
 * Catalog recipes that use a pantry item, by its name. Item names repeat
 * across households, so the API's cache answers most of these.
 */
export function useRecipeSuggestionsForItem(
  itemName: string | undefined,
): UseRecipeSuggestionsForItemResult {
  // Empty for a name the API would refuse, which leaves nothing to ask about.
  const ingredients = catalogIngredientNames(itemName ? [itemName] : []);
  const asked = ingredients.length > 0;
  const variables = asked
    ? { ingredientNames: ingredients, first: SUGGESTION_COUNT }
    : null;
  const readOptions = useCatalogReadOptions(
    CatalogRecipesForItemDocument,
    variables,
    {
      field: 'catalogRecipesByIngredients',
      maxAgeMs: SUGGESTIONS_MAX_AGE_MS,
      pageOf: data => data.catalogRecipesByIngredients,
    },
  );
  const { data, loading, error, refetch } = useQuery(
    CatalogRecipesForItemDocument,
    variables ? { variables, ...readOptions } : skipToken,
  );
  // A skipped query keeps the last item's suggestions; with nothing asked, none.
  const held = usePreservedQueryData(
    asked ? data : undefined,
    undefined,
    ingredients.join('\n'),
  );
  const suggestedRecipes: readonly ItemRecipeSuggestion[] = (
    held?.catalogRecipesByIngredients.matches ?? []
  ).map(match => match.recipe);
  const recipesState = useDataState({
    loading,
    error,
    hasResult: held !== undefined,
    isEmpty: suggestedRecipes.length === 0,
    skipped: !asked,
  });

  return {
    suggestedRecipes,
    loadingRecipes: asked && loading && !held,
    recipesState,
    retryRecipes: () => {
      void refetch();
    },
  };
}
