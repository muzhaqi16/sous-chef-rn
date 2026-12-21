import { useApolloClient } from '@apollo/client/react';
import { act } from '@testing-library/react-native';
import type { MockDataFor } from '#/test-utils/apolloMockProvider';
import { aRecipe } from '#/test-utils/builders/recipe';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { UseRecipeSummaries_RecipeFragmentDoc } from '#entities/recipe/recipeData.generated';
import { CatalogRecipesByIngredientsDocument } from '#features/recipes/hooks/useCatalogDiscovery.generated';
import { SearchRecipesConnectionDocument } from '#features/recipes/hooks/useRecipeSearch.generated';
import { DEFAULT_FILTERS } from '#features/recipes/utils/recipeFilterOptions';
import {
  ExternalSource,
  TopLevelErrorCode,
} from '#graphql/generated/schemaTypes';
import { type FetchedPage, useRecipeSearchPages } from '../recipeSearchData';

const recipe = (n: number) => ({
  id: `recipe-${n}`,
  version: 3,
  name: `Curry ${n}`,
  imageUrl: `https://cdn.example.com/curry-${n}.jpg`,
  servings: 4,
  totalTimeMinutes: 30,
});

/** Three recipes the API holds and a catalog hit, in that order of rank. */
const curry: MockDataFor<typeof SearchRecipesConnectionDocument> = {
  searchRecipesConnection: {
    edges: [
      { node: { __typename: 'Recipe', ...recipe(1) } },
      { node: { __typename: 'Recipe', ...recipe(2) } },
      {
        node: {
          __typename: 'CatalogRecipeHit',
          provider: ExternalSource.Spoonacular,
          providerRecipeId: '716429',
          name: 'Green curry',
        },
      },
      { node: { __typename: 'Recipe', ...recipe(3) } },
    ],
    isCatalogAvailable: true,
  },
};

/** "curry" answered with three recipes and a catalog hit, read a page. */
async function searchedCurry(seed: Seed[] = []) {
  const server = new EdgeServer().answers(
    SearchRecipesConnectionDocument,
    curry,
  );
  const { result } = renderHookOnDevice(
    () => ({ pages: useRecipeSearchPages(), cache: useApolloClient().cache }),
    { link: server.link, seed },
  );
  await act(async () => {
    await result.current.pages.textPage('curry', DEFAULT_FILTERS, null);
  });
  return result;
}

type Searched = Awaited<ReturnType<typeof searchedCurry>>;

/** The entities the cache holds, past its root and bookkeeping. */
const kept = (result: Searched) =>
  Object.keys(result.current.cache.extract()).filter(
    key => key !== 'ROOT_QUERY' && key !== '__META',
  );

const pickedCopy = (result: Searched, id: string) =>
  result.current.cache.readFragment({
    id: `Recipe:${id}`,
    fragment: UseRecipeSummaries_RecipeFragmentDoc,
    fragmentName: 'useRecipeSummaries_recipe',
  });

describe('useRecipeSearchPages', () => {
  // Only the ingredient search shares its document with a cached read, whose
  // kept answer is no answer to this search.
  it.each<
    [
      string,
      string,
      (pages: Searched['current']['pages']) => Promise<FetchedPage>,
      unknown,
    ]
  >([
    [
      'text',
      'lists',
      pages => pages.textPage('curry', DEFAULT_FILTERS, null),
      {
        page: expect.objectContaining({
          results: Array.from({ length: 4 }, () => expect.anything()),
        }),
      },
    ],
    [
      'ingredient',
      'drops',
      pages => pages.ingredientPage(['Eggs'], DEFAULT_FILTERS),
      { error: expect.any(Error) },
    ],
  ])(
    'a %s search %s what came beside a failed field',
    async (_, __, search, expected) => {
      const beside = {
        errors: [aRefusal(TopLevelErrorCode.InternalServerError)],
      };
      const server = new EdgeServer()
        .answers(SearchRecipesConnectionDocument, curry, beside)
        .answers(
          CatalogRecipesByIngredientsDocument,
          { catalogRecipesByIngredients: { isCatalogAvailable: true } },
          beside,
        );
      const { result } = renderHookOnDevice(() => useRecipeSearchPages(), {
        link: server.link,
      });

      const fetched = await act(() => search(result.current));

      expect(fetched).toEqual(expected);
    },
  );

  it('keeps nothing a search lists, and nothing for an id it did not list', async () => {
    const result = await searchedCurry();

    act(() => result.current.pages.notePicked('recipe-9'));

    expect(kept(result)).toEqual([]);
  });

  // A meal or template meal names its recipe from this copy until the feed
  // reads the recipe's row.
  it('writes the recipe picked, whole, and none of the others', async () => {
    const result = await searchedCurry();

    act(() => result.current.pages.notePicked('recipe-2'));

    expect(kept(result)).toEqual(['Recipe:recipe-2']);
    expect(pickedCopy(result, 'recipe-2')).toEqual({
      __typename: 'Recipe',
      id: 'recipe-2',
      version: 3,
      name: 'Curry 2',
      imageUrl: 'https://cdn.example.com/curry-2.jpg',
      servings: 4,
      totalTimeMinutes: 30,
    });
  });

  it('writes a recipe the device holds as its row', async () => {
    const result = await searchedCurry([
      aRecipe({ id: 'recipe-2', name: 'Curry 2, milder', servings: 2 }),
    ]);

    act(() => result.current.pages.notePicked('recipe-2'));

    expect(pickedCopy(result, 'recipe-2')).toMatchObject({
      name: 'Curry 2, milder',
      servings: 2,
    });
  });
});
