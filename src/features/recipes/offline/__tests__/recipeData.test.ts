import { useApolloClient } from '@apollo/client/react';
import { act } from '@testing-library/react-native';
import { makeCache } from '#apollo/cache';
import {
  recordMock,
  renderHookWithApollo,
  seedFragment,
} from '#/test-utils/apolloMockProvider';
import { aRecipe, aRecipeAnswer } from '#/test-utils/builders/recipe';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { screenShows } from '#/test-utils/cacheWaits';
import { operationLog } from '#/test-utils/operationLog';
import { RECIPE_INGREDIENTS_PAGE_SIZE } from '#domain/recipeIngredientsPaging';
import {
  GetRecipeDocument,
  RecipeFiguresDocument,
} from '#features/recipes/graphql/recipe.generated';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { clearPositions, holdPosition } from '#replica/feedPositions';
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

describe('the figures of a recipe the device holds', () => {
  afterEach(() => {
    clearPositions();
  });

  /** The server's figures for the one line, at `amount` euros. */
  const figuresAt = (amount: string) => ({
    recipe: {
      id: 'r1',
      ingredientsConnection: {
        edges: [
          {
            node: {
              id: 'l1',
              estimatedTotal: { amount, currencyCode: 'EUR' },
              convertedQuantity: null,
            },
          },
        ],
        pageInfo: { hasNextPage: false, endCursor: null },
      },
    },
  });

  /** The feed holds the recipe at `cursor`. */
  const pulledTo = (cursor: string) => {
    act(() => {
      holdPosition('r1', {
        kind: SyncScopeKind.Recipe,
        cursor,
        snapshotAt: 0,
        language: 'en',
      });
    });
  };

  it('are read again each time the feed moves the recipe, as a price lands', async () => {
    let price = '2.5';
    const server = new EdgeServer().answersFrom(RecipeFiguresDocument, () =>
      figuresAt(price),
    );
    pulledTo('c1');
    const { result } = renderHookOnDevice(() => useRecipeRead('r1'), {
      seed: [aRecipe({ id: 'r1', lines: [{ id: 'l1', name: 'Leek' }] })],
      link: server.link,
    });
    await server.answered(RecipeFiguresDocument);

    price = '3.25';
    pulledTo('c1');
    pulledTo('c2');
    await server.answered(RecipeFiguresDocument, 2);

    expect(result.current.lines[0]?.estimatedPrice).toMatchObject({
      amount: 3.25,
    });
    expect(server.requestsFor(RecipeFiguresDocument)).toHaveLength(2);
  });
});
