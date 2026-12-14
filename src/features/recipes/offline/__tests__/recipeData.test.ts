import { useApolloClient } from '@apollo/client/react';
import { act } from '@testing-library/react-native';
import { makeCache } from '#apollo/cache';
import {
  recordMock,
  renderHookWithApollo,
  seedFragment,
} from '#/test-utils/apolloMockProvider';
import { aRecipeAnswer } from '#/test-utils/builders/recipe';
import { screenShows } from '#/test-utils/cacheWaits';
import { operationLog } from '#/test-utils/operationLog';
import { RECIPE_INGREDIENTS_PAGE_SIZE } from '#domain/recipeIngredientsPaging';
import { GetRecipeDocument } from '#features/recipes/graphql/recipe.generated';
import { UseRecipeData_HeldRecipeFragmentDoc } from '#features/recipes/hooks/useRecipeData.generated';
import { useRecipeRead } from '../recipeData';

describe('useRecipeRead', () => {
  // All an offline screen has of a recipe it never opened.
  it('names a recipe no held scope reaches by what a list cached of it', () => {
    const cache = makeCache();
    seedFragment(cache, {
      fragment: UseRecipeData_HeldRecipeFragmentDoc,
      fragmentName: 'useRecipeData_heldRecipe',
      data: {
        __typename: 'Recipe',
        id: 'r1',
        name: 'Tomato soup',
        imageUrl: 'https://img/soup.jpg',
      },
    });

    const { result } = renderHookWithApollo(() => useRecipeRead('r1'), {
      cache,
      operationMocks: [],
    });

    expect(result.current.recipe).toBeUndefined();
    expect(result.current.listed).toMatchObject({
      name: 'Tomato soup',
      imageUrl: 'https://img/soup.jpg',
    });
  });

  // A change behind the answer's mask leaves `data.recipe` the same object.
  it('follows a change only behind the answer’s mask: a catalog recipe once fetched', async () => {
    const log = operationLog();
    const get = recordMock(GetRecipeDocument, {
      data: aRecipeAnswer({ id: 'r1', catalog: 'PENDING' }),
    });
    const { result } = renderHookWithApollo(
      () => ({ read: useRecipeRead('r1'), client: useApolloClient() }),
      { operationMocks: [get.mock], links: [log.link] },
    );
    await act(() => log.answered(GetRecipeDocument));
    expect(result.current.read.recipe?.catalogFetch).toBe('PENDING');

    const { client } = result.current;
    const read = {
      query: GetRecipeDocument,
      variables: { id: 'r1', ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE },
    };
    await act(async () => {
      const shown = screenShows(
        client,
        read,
        () => client.cache.readQuery(read)?.recipe?.sourceMapping?.syncStatus,
        status => status === 'SYNCED',
      );
      client.cache.modify({
        id: client.cache.identify({
          __typename: 'RecipeSourceMapping',
          id: 'mapping-r1',
        }),
        fields: { syncStatus: () => 'SYNCED' },
      });
      await shown;
    });

    expect(result.current.read.recipe?.catalogFetch).toBe('SYNCED');
  });
});
