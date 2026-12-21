import { useRef } from 'react';
import { useApolloClient } from '@apollo/client/react';
import { useRowFirstRecipes } from '#entities/recipe/heldRecipes';
import { UseRecipeSummaries_RecipeFragmentDoc } from '#entities/recipe/recipeData.generated';
import {
  RECIPE_TABLE,
  type RecipeRow,
} from '#entities/recipe/recipeRows.generated';
import type {
  FoundRecipe,
  FoundResult,
  RecipeResult,
} from '#features/recipes/domain/discovery';
import { CatalogRecipesByIngredientsDocument } from '#features/recipes/hooks/useCatalogDiscovery.generated';
import {
  SearchRecipesConnectionDocument,
  type SearchRecipesConnectionQuery,
} from '#features/recipes/hooks/useRecipeSearch.generated';
import type { RecipeFilters } from '#features/recipes/utils/recipeFilterOptions';
import type { CatalogRecipeFilters } from '#graphql/generated/schemaTypes';
import { heldRow } from '#replica/useRow';
import {
  toCatalogMatch,
  toFoundCatalogRecipe,
  toFoundRecipe,
} from './recipeAnswers';

const SEARCH_PAGE_SIZE = 25;

/** Where a text search goes on from. */
export interface SearchCursor {
  query: string;
  filters: RecipeFilters;
  after: string;
}

export interface SearchPage<TResult extends RecipeResult = RecipeResult> {
  results: TResult[];
  /** Where the next page starts; null when there is none. */
  next: SearchCursor | null;
  /** Where a page the catalog could not finish goes on once it can. */
  resume: SearchCursor | null;
  /** The catalog could not be searched, so only held recipes show. */
  partial: boolean;
}

/** A page, or the error it failed with: a failed search never throws. */
export type FetchedPage<TResult extends RecipeResult = RecipeResult> =
  | { page: SearchPage<TResult> }
  | { error: unknown };

type FoundNode =
  SearchRecipesConnectionQuery['searchRecipesConnection']['edges'][number]['node'];

/** What a meal planned with a picked recipe names it by. */
type PickedCopy = Pick<
  RecipeRow,
  'id' | 'version' | 'name' | 'imageUrl' | 'servings' | 'totalTimeMinutes'
>;

const pickedCopyOf = ({
  id,
  version,
  name,
  imageUrl,
  servings,
  totalTimeMinutes,
}: PickedCopy): PickedCopy => ({
  id,
  version,
  name,
  imageUrl,
  servings,
  totalTimeMinutes,
});

/** The filters as both searches take them: the catalog's names are the text search's. */
const filtersInput = (filters: RecipeFilters): CatalogRecipeFilters => ({
  ...(filters.diet.length > 0 && { diets: filters.diet }),
  ...(filters.intolerances.length > 0 && {
    intolerances: filters.intolerances,
  }),
  ...(filters.mealType && { recipeCategory: filters.mealType }),
  ...(filters.maxReadyTime && { maxReadyTimeMinutes: filters.maxReadyTime }),
});

/** Whether two searches ask the API the same. */
export const sameFilters = (a: RecipeFilters, b: RecipeFilters): boolean =>
  JSON.stringify(filtersInput(a)) === JSON.stringify(filtersInput(b));

type Client = ReturnType<typeof useApolloClient>;

// Outside the hook: the compiler bails on a value block inside a `try`.

/** One page of a text search's answer, or the error it failed with. */
async function askTextPage(
  client: Client,
  query: string,
  filters: RecipeFilters,
  after: string | null,
): Promise<
  | { found: SearchRecipesConnectionQuery['searchRecipesConnection'] }
  | { error: unknown }
> {
  try {
    const result = await client.query({
      query: SearchRecipesConnectionDocument,
      variables: {
        query,
        filters: filtersInput(filters),
        first: SEARCH_PAGE_SIZE,
        after,
      },
      // Nothing reads a search back from the cache, so it is never written.
      fetchPolicy: 'no-cache',
    });
    const found = result.data?.searchRecipesConnection;
    // Never cached, so what comes beside an error is this answer's own, whole
    // but for the field that failed.
    return found ? { found } : { error: result.error };
  } catch (error) {
    return { error };
  }
}

/**
 * What `ingredients` make: one page, ranked by how many they use, of the
 * recipes `filters` let through; null sends none.
 */
async function fetchIngredientPage(
  client: Client,
  ingredients: string[],
  filters: CatalogRecipeFilters | null,
): Promise<FetchedPage> {
  try {
    const result = await client.query({
      query: CatalogRecipesByIngredientsDocument,
      variables: {
        ingredientNames: ingredients,
        first: SEARCH_PAGE_SIZE,
        ...(filters && { filters }),
      },
      fetchPolicy: 'no-cache',
    });
    const found = result.data?.catalogRecipesByIngredients;
    // Discovery caches this document: beside an error it may be a kept answer.
    if (!found || result.error) return { error: result.error };
    return {
      page: {
        results: found.matches.map(
          (match): RecipeResult => ({
            source: 'pantry',
            match: toCatalogMatch(match),
          }),
        ),
        next: null,
        resume: null,
        partial: !found.isCatalogAvailable,
      },
    };
  } catch (error) {
    return { error };
  }
}

/**
 * Recipe search through the API, one page at a time, never kept in the cache.
 * The recipes a page lists are kept by id while mounted, so a pick can write
 * the one picked.
 */
export function useRecipeSearchPages() {
  const client = useApolloClient();
  const listed = useRef(new Map<string, PickedCopy>());

  const foundResultOf = (node: FoundNode): FoundResult => {
    if (node.__typename === 'CatalogRecipeHit') {
      return { source: 'catalog', hit: toFoundCatalogRecipe(node) };
    }
    listed.current.set(node.id, pickedCopyOf(node));
    return { source: 'recipe', recipe: toFoundRecipe(node) };
  };

  /** One page of a text search, from its first when `after` is null. */
  const textPage = async (
    query: string,
    filters: RecipeFilters,
    after: string | null,
  ): Promise<FetchedPage<FoundResult>> => {
    const asked = await askTextPage(client, query, filters, after);
    if ('error' in asked) return asked;
    const { found } = asked;
    const { hasNextPage, endCursor } = found.pageInfo;
    const from = endCursor ? { query, filters, after: endCursor } : null;
    return {
      page: {
        results: found.edges.map(edge => foundResultOf(edge.node)),
        next: hasNextPage ? from : null,
        // `hasNextPage` is false while the catalog is out; its cursor resumes it.
        resume: found.isCatalogAvailable ? null : from,
        partial: !found.isCatalogAvailable,
      },
    };
  };

  const ingredientPage = (
    ingredients: string[],
    filters: RecipeFilters | null,
  ) =>
    fetchIngredientPage(client, ingredients, filters && filtersInput(filters));

  /**
   * Writes a picked recipe, the held row first, so the meal or template
   * planning it names it before the server answers; none other is kept.
   */
  const notePicked = (recipeId: string): void => {
    const held = heldRow(RECIPE_TABLE, recipeId);
    const copy = held ? pickedCopyOf(held) : listed.current.get(recipeId);
    if (!copy) return;
    client.cache.writeFragment({
      fragment: UseRecipeSummaries_RecipeFragmentDoc,
      fragmentName: 'useRecipeSummaries_recipe',
      data: { __typename: 'Recipe', ...copy },
    });
  };

  return { textPage, ingredientPage, notePicked };
}

type FoundRecipeResult = Extract<RecipeResult, { source: 'recipe' }>;

/**
 * Search's results with each recipe the device holds as its row: an edit made
 * offline shows, and a recipe it removed shows nowhere.
 */
export function useRowFirstFound<TResult extends RecipeResult>(
  results: readonly TResult[],
): (TResult | FoundRecipeResult)[] {
  const held = new Map(
    useRowFirstRecipes<FoundRecipe>(
      results.flatMap(result =>
        result.source === 'recipe' ? [result.recipe] : [],
      ),
      toFoundRecipe,
    ).map(recipe => [recipe.id, recipe]),
  );
  return results.flatMap((result): (TResult | FoundRecipeResult)[] => {
    if (result.source !== 'recipe') return [result];
    const recipe = held.get(result.recipe.id);
    return recipe ? [{ source: 'recipe', recipe }] : [];
  });
}
