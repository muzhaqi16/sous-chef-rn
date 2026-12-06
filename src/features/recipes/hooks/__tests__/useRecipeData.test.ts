import type { InMemoryCache } from '@apollo/client';
import { makeCache } from '#apollo/cache';
import {
  Diet,
  ExternalSource,
  ExternalSyncStatus,
  Intolerance,
  RecipeRevisionStatus,
  SyncScopeKind,
} from '#graphql/generated/schemaTypes';
import {
  landRecipes,
  landSaves,
  recipeLineRow,
  recipeRow,
  savedRow,
} from '#/test-utils/fixtures/recipeFixtures';
import {
  dropReplicaForSeeds,
  holdScopes,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import {
  recordMock,
  renderHookWithApollo,
  seedFragment,
  statesFutureSchemaValues,
  type MockDataFor,
  type MockedResponse,
  type MockFor,
} from '#/test-utils/apolloMockProvider';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import {
  GetRecipeDocument,
  RecipeFiguresDocument,
} from '#features/recipes/graphql/recipe.generated';
import { RECIPE_INGREDIENTS_PAGE_SIZE } from '#domain/recipeIngredientsPaging';
import { UseRecipeData_HeldRecipeFragmentDoc } from '../useRecipeData.generated';
import { useStore } from '#store';
import { useRecipeData, type UseRecipeDataParams } from '../useRecipeData';
import type { CatalogRecipeHint } from '../useOpenCatalogRecipe';

type RecipeFixture = NonNullable<
  MockDataFor<typeof GetRecipeDocument>['recipe']
>;

const HINT: CatalogRecipeHint = {
  provider: ExternalSource.Spoonacular,
  externalId: '716429',
  name: 'Pasta with Garlic',
  imageUrl: 'https://img.spoonacular.com/recipes/716429-556x370.jpg',
};

type IngredientsFixture = NonNullable<RecipeFixture['ingredientsConnection']>;
type PageInfoFixture = NonNullable<IngredientsFixture['pageInfo']>;

/** A recipe's one page of ingredients; the whole list unless stated. */
const ingredientsPage = (
  ids: string[],
  pageInfo: PageInfoFixture = { hasNextPage: false, endCursor: null },
  totalCount: number = ids.length,
): IngredientsFixture => ({
  edges: ids.map((id, sortOrder) => ({ node: { id, sortOrder } })),
  pageInfo,
  totalCount,
});

/** A recipe the user wrote: no provider behind it. */
const authoredRecipe = (overrides: RecipeFixture = {}): RecipeFixture => ({
  id: 'r1',
  isExternal: false,
  sourceMapping: null,
  ingredientsConnection: ingredientsPage([]),
  ...overrides,
});

/** A catalog recipe the API holds, in the given sync state. */
const catalogRecipe = (
  syncStatus: ExternalSyncStatus,
  overrides: RecipeFixture = {},
): RecipeFixture => ({
  id: 'r1',
  isExternal: true,
  sourceMapping: { id: 'sm-1', syncStatus },
  ingredientsConnection: ingredientsPage([]),
  ...overrides,
});

const recipeMock = (recipe: RecipeFixture) =>
  recordMock(GetRecipeDocument, { data: { recipe } }).mock;

function renderData(
  params: Partial<UseRecipeDataParams>,
  operationMocks: MockedResponse[] = [],
  cache: InMemoryCache = makeCache(),
) {
  return renderHookWithApollo(
    () =>
      useRecipeData({
        recipeId: undefined,
        hint: undefined,
        openFailure: null,
        ...params,
      }),
    { operationMocks, cache },
  );
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useRecipeData', () => {
  describe('a recipe opened by id', () => {
    it('shows the API recipe', async () => {
      const { result } = renderData({ recipeId: 'r1' }, [
        recipeMock(
          authoredRecipe({
            name: 'Pasta Carbonara',
            servings: 2,
            totalTimeMinutes: 30,
            description: 'Classic Italian',
            imageUrl: 'https://example.com/pasta.jpg',
          }),
        ),
      ]);

      await drainTimers();
      expect(result.current.displayData).not.toBeNull();

      expect(result.current.displayData).toEqual(
        expect.objectContaining({
          title: 'Pasta Carbonara',
          servings: 2,
          readyInMinutes: 30,
          summary: 'Classic Italian',
          image: 'https://example.com/pasta.jpg',
          details: 'complete',
        }),
      );
      expect(result.current.backendRecipe?.id).toBe('r1');
      expect(result.current.error).toBeNull();
    });

    // Both are null for anyone but the author, whose edit to a published
    // recipe waits for review while the recipe stays live.
    it("reads the author's pending edit and a rejected edit's note", async () => {
      const { result } = renderData({ recipeId: 'r1' }, [
        recipeMock(
          authoredRecipe({
            pendingRevision: { id: 'rev-2' },
            latestRevision: {
              id: 'rev-2',
              status: RecipeRevisionStatus.Pending,
              reviewNote: null,
            },
          }),
        ),
      ]);
      await drainTimers();
      expect(result.current.displayData).not.toBeNull();
      expect(result.current.displayData).toEqual(
        expect.objectContaining({
          hasPendingRevision: true,
          revisionRejectionNote: undefined,
        }),
      );
    });

    it('carries the note of a rejected edit once nothing is pending', async () => {
      const { result } = renderData({ recipeId: 'r1' }, [
        recipeMock(
          authoredRecipe({
            pendingRevision: null,
            latestRevision: {
              id: 'rev-1',
              status: RecipeRevisionStatus.Rejected,
              reviewNote: 'Keep the original photo.',
            },
          }),
        ),
      ]);
      await drainTimers();
      expect(result.current.displayData).not.toBeNull();
      expect(result.current.displayData).toEqual(
        expect.objectContaining({
          hasPendingRevision: false,
          revisionRejectionNote: 'Keep the original photo.',
        }),
      );
    });

    it('carries no diet chips for a recipe with none recorded', async () => {
      const { result } = renderData({ recipeId: 'r1' }, [
        recipeMock(
          authoredRecipe({ healthScore: null, diets: [], freeOf: [] }),
        ),
      ]);

      await drainTimers();
      expect(result.current.displayData).not.toBeNull();

      expect(result.current.displayData).toEqual(
        expect.objectContaining({
          healthScore: undefined,
          vegetarian: false,
          vegan: false,
          glutenFree: false,
          dairyFree: false,
        }),
      );
    });

    it('reads the health score and diet chips from the recipe', async () => {
      const { result } = renderData({ recipeId: 'r1' }, [
        recipeMock(
          catalogRecipe(ExternalSyncStatus.Synced, {
            healthScore: 75,
            diets: [Diet.Vegetarian, Diet.GlutenFree],
            freeOf: [Intolerance.Dairy],
          }),
        ),
      ]);

      await drainTimers();
      expect(result.current.displayData).not.toBeNull();

      expect(result.current.displayData).toEqual(
        expect.objectContaining({
          healthScore: 75,
          vegetarian: true,
          vegan: false,
          glutenFree: true,
          dairyFree: true,
        }),
      );
    });

    it('waits on the recipe itself once its id is known', () => {
      const { result } = renderData({ recipeId: 'r1', hint: HINT }, [
        recipeMock(authoredRecipe()),
      ]);

      expect(result.current.displayData).toBeNull();
      expect(result.current.loading).toBe(true);
    });

    it('prefers the API recipe over the row it was opened from', async () => {
      const { result } = renderData({ recipeId: 'r1', hint: HINT }, [
        recipeMock(catalogRecipe(ExternalSyncStatus.Synced, { name: 'API' })),
      ]);

      await drainTimers();
      expect(result.current.displayData?.title).toBe('API');
      expect(result.current.loading).toBe(false);
    });
  });

  describe('a recipe never opened on this device', () => {
    const cacheHoldingRow = () => {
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
      return cache;
    };
    const unreadable = () =>
      recordMock(GetRecipeDocument, {
        error: new Error('Network request failed'),
      }).mock;

    afterEach(() => {
      useStore.setState({ isOnline: true, apiReachable: null });
    });

    it('shows the name and image its row holds, offline', async () => {
      useStore.setState({ isOnline: false, apiReachable: null });
      const { result } = renderData(
        { recipeId: 'r1' },
        [unreadable()],
        cacheHoldingRow(),
      );
      await drainTimers();

      expect(result.current.displayData).toMatchObject({
        title: 'Tomato soup',
        image: 'https://img/soup.jpg',
        details: 'held',
      });
      expect(result.current.error).toBeNull();
    });

    it('shows what a catalog row named, offline', async () => {
      useStore.setState({ isOnline: false, apiReachable: null });
      const { result } = renderData({
        hint: { name: 'Lentil dal', imageUrl: 'https://img/dal.jpg' },
        openFailure: 'Not available offline',
      });
      await drainTimers();

      expect(result.current.displayData).toMatchObject({
        title: 'Lentil dal',
        details: 'held',
      });
    });

    it('reports a failed read online, whatever the row holds', async () => {
      const { result } = renderData(
        { recipeId: 'r1' },
        [unreadable()],
        cacheHoldingRow(),
      );
      await drainTimers();

      expect(result.current.displayData).toBeNull();
      expect(result.current.error).not.toBeNull();
    });
  });

  describe('a recipe and its ingredients', () => {
    const shownIds = (result: { current: ReturnType<typeof useRecipeData> }) =>
      result.current.displayData?.ingredients.map(row => row.id);

    it('reads a recipe with one request, at the largest page', async () => {
      const get = recordMock(GetRecipeDocument, {
        data: {
          recipe: authoredRecipe({
            ingredientsConnection: ingredientsPage(['i1', 'i2']),
          }),
        },
      });
      const { result } = renderData({ recipeId: 'r1' }, [get.mock]);

      await drainTimers();
      expect(shownIds(result)).toEqual(['i1', 'i2']);
      expect(get.fired).toEqual([
        { id: 'r1', ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE },
      ]);
    });

    // "Add all", a copy and an edit all derive from this list, and refuse a
    // recipe marked this way.
    it('reads one page of a recipe over the ingredient limit and leaves it marked', async () => {
      const get = recordMock(GetRecipeDocument, {
        data: {
          recipe: authoredRecipe({
            ingredientsConnection: ingredientsPage(
              ['i1', 'i2'],
              { hasNextPage: true, endCursor: 'cursor-2' },
              3,
            ),
          }),
        },
      });
      const { result } = renderData({ recipeId: 'r1' }, [get.mock]);

      await drainTimers();
      expect(shownIds(result)).toEqual(['i1', 'i2']);
      expect(result.current.linesUnread).toBe(true);

      // A pull reads the same one page again: nothing follows the cursor.
      await drained(() => result.current.refetch());

      const onePage = {
        id: 'r1',
        ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE,
      };
      expect(get.fired).toEqual([onePage, onePage]);
      expect(shownIds(result)).toEqual(['i1', 'i2']);
      expect(result.current.linesUnread).toBe(true);
    });
  });

  describe('a recipe the device holds', () => {
    beforeEach(() => {
      openReplicaForSeeds();
    });

    afterEach(() => {
      useStore.setState({ isOnline: true, apiReachable: null });
      dropReplicaForSeeds();
    });

    const shownIds = (result: { current: ReturnType<typeof useRecipeData> }) =>
      result.current.displayData?.ingredients.map(row => row.id);

    it('opens offline from its row and lines', async () => {
      useStore.setState({ isOnline: false, apiReachable: null });
      landRecipes(
        [recipeRow({ id: 'r1', name: 'Leek soup', servings: 2 })],
        [
          recipeLineRow({
            id: 'l2',
            name: 'Stock',
            recipeId: 'r1',
            sortOrder: 1,
          }),
          recipeLineRow({
            id: 'l1',
            name: 'Leek',
            recipeId: 'r1',
            sortOrder: 0,
          }),
        ],
      );
      const { result } = renderData({ recipeId: 'r1' }, [
        recordMock(GetRecipeDocument, {
          error: new Error('Network request failed'),
        }).mock,
      ]);
      await drainTimers();

      expect(result.current.displayData).toMatchObject({
        title: 'Leek soup',
        servings: 2,
        details: 'complete',
      });
      expect(shownIds(result)).toEqual(['l1', 'l2']);
      expect(result.current.error).toBeNull();
      expect(result.current.loading).toBe(false);
    });

    it("wins over the online answer, which brings only the server's figures", async () => {
      landRecipes(
        [recipeRow({ id: 'r1', name: 'Held name' })],
        [recipeLineRow({ id: 'l1', name: 'Leek', recipeId: 'r1' })],
      );
      const { result } = renderData({ recipeId: 'r1' }, [
        recordMock(RecipeFiguresDocument, {
          data: {
            recipe: {
              id: 'r1',
              ingredientsConnection: {
                edges: [
                  {
                    node: {
                      id: 'l1',
                      estimatedPrice: { amount: 2.5, currencyCode: 'EUR' },
                    },
                  },
                ],
                pageInfo: { hasNextPage: false, endCursor: null },
                totalCount: 1,
              },
            },
          },
        }).mock,
      ]);
      await drainTimers();

      expect(result.current.displayData?.title).toBe('Held name');
      expect(result.current.lines).toEqual([
        expect.objectContaining({
          id: 'l1',
          name: 'Leek',
          estimatedPrice: expect.objectContaining({ amount: 2.5 }),
        }),
      ]);
    });

    it('one removed from a held scope is not found, whatever the server answered', async () => {
      holdScopes(SyncScopeKind.Recipe, ['r1']);
      const { result } = renderData({ recipeId: 'r1' }, [
        recipeMock(authoredRecipe({ name: 'Answered name' })),
      ]);
      await drainTimers();

      expect(result.current.displayData).toBeNull();
      expect(result.current.backendRecipe).toBeUndefined();
      expect(result.current.error).toBe('Recipe not found');
    });

    it("shows the person's save as it lands, and then its notes and rating", async () => {
      landRecipes([recipeRow({ id: 'r1' })]);
      landSaves([]);
      const { result } = renderData({ recipeId: 'r1' }, [
        recipeMock(authoredRecipe()),
      ]);
      await drainTimers();
      expect(result.current.savedDetails).toBeNull();

      const save = savedRow({ id: 'saved-1', recipeId: 'r1' });
      await drained(async () => {
        landSaves([{ ...save, notes: 'Less salt' }]);
        await Promise.resolve();
      });
      expect(result.current.savedDetails?.notes).toBe('Less salt');

      await drained(async () => {
        landSaves([{ ...save, notes: 'Less salt', personalRating: 4 }]);
        await Promise.resolve();
      });
      expect(result.current.savedDetails?.personalRating).toBe(4);
    });
  });

  describe('what a catalog recipe has to show', () => {
    it.each([
      [ExternalSyncStatus.Synced, 'complete'],
      [ExternalSyncStatus.ClientSupplied, 'complete'],
      [ExternalSyncStatus.Pending, 'pending'],
      [ExternalSyncStatus.NotFound, 'unavailable'],
    ])('%s reads as %s', async (syncStatus, details) => {
      const { result } = renderData({ recipeId: 'r1' }, [
        recipeMock(catalogRecipe(syncStatus)),
      ]);

      await drainTimers();
      expect(result.current.displayData).not.toBeNull();

      expect(result.current.displayData?.details).toBe(details);
    });

    it('shows what it carries for a sync state newer than this build', async () => {
      // A member newer than this build's enum; the cast is the point.
      const newerStatus: string = 'REFETCHING';
      const future: MockFor<typeof GetRecipeDocument> =
        statesFutureSchemaValues({
          request: { query: GetRecipeDocument, variables: () => true },
          result: {
            data: {
              recipe: {
                id: 'r1',
                isExternal: true,
                sourceMapping: {
                  id: 'sm-1',
                  syncStatus: newerStatus as ExternalSyncStatus,
                },
                ingredientsConnection: ingredientsPage([]),
              },
            },
          },
        });

      const { result } = renderData({ recipeId: 'r1' }, [future]);

      await drainTimers();
      expect(result.current.displayData).not.toBeNull();

      expect(result.current.displayData?.details).toBe('complete');
    });
  });

  describe('the author beside the source line', () => {
    const openedWith = async (
      originalAuthor: string,
      source: string | null,
    ) => {
      const { result } = renderData({ recipeId: 'r1' }, [
        recipeMock(
          catalogRecipe(ExternalSyncStatus.Synced, { originalAuthor, source }),
        ),
      ]);
      await drainTimers();
      expect(result.current.displayData).not.toBeNull();
      return result.current.displayData;
    };

    it.each([
      ['Foodista.com – The Cooking Encyclopedia Everyone Can Edit', 'Foodista'],
      ['Saveur', 'Saveur'],
      ['foodista', 'Foodista.com'],
      ['foodnetwork.com', 'Food Network'],
    ])(
      'leaves out "%s", which "%s" already credits',
      async (author, source) => {
        const displayData = await openedWith(author, source);

        expect(displayData?.originalAuthor).toBeUndefined();
        expect(displayData?.sourceName).toBe(source);
      },
    );

    it.each([
      ['Jen West', 'Pink When'],
      ['Nonna', null],
      ['Nonna', '—'],
    ])('keeps "%s" beside a source of %s', async (author, source) => {
      expect((await openedWith(author, source))?.originalAuthor).toBe(author);
    });
  });

  describe('a catalog recipe still being opened', () => {
    it('shows the row’s name and image while its id is on the way', () => {
      const { result } = renderData({ hint: HINT });

      expect(result.current.displayData).toEqual({
        title: 'Pasta with Garlic',
        image: HINT.imageUrl,
        ingredients: [],
        dataAttributions: [],
        hasPendingRevision: false,
        details: 'opening',
      });
      expect(result.current.loading).toBe(true);
      expect(result.current.error).toBeNull();
    });

    it('waits without a title when the row gave none', () => {
      const { result } = renderData({
        hint: {},
      });

      expect(result.current.displayData).toBeNull();
      expect(result.current.loading).toBe(true);
    });

    it('says why the recipe could not be opened', () => {
      const { result } = renderData({
        hint: HINT,
        openFailure: 'Recipe not found',
      });

      expect(result.current.error).toBe('Recipe not found');
      expect(result.current.displayData).toBeNull();
      expect(result.current.loading).toBe(false);
    });
  });

  // `skipToken` keeps serving the last run's data, error and variables.
  describe('an id cleared while its request is suspended', () => {
    const ROW: CatalogRecipeHint = {
      provider: ExternalSource.Spoonacular,
      externalId: 'x',
      name: 'Row',
    };

    const openThenClear = async (mock: MockedResponse) => {
      const initialProps: UseRecipeDataParams = {
        recipeId: 'r1',
        hint: undefined,
        openFailure: null,
      };
      const rendered = renderHookWithApollo(
        (params: UseRecipeDataParams) => useRecipeData(params),
        { operationMocks: [mock], cache: makeCache(), initialProps },
      );
      await drainTimers();
      expect(rendered.result.current.loading).toBe(false);
      return rendered;
    };

    it('shows none of the previous recipe', async () => {
      const { result, rerender } = await openThenClear(
        recipeMock(authoredRecipe()),
      );
      expect(result.current.backendRecipe?.id).toBe('r1');

      rerender({ recipeId: undefined, hint: ROW, openFailure: null });

      expect(result.current.backendRecipe).toBeUndefined();
      expect(result.current.displayData).toEqual({
        title: 'Row',
        image: undefined,
        ingredients: [],
        dataAttributions: [],
        hasPendingRevision: false,
        details: 'opening',
      });
      expect(result.current.error).toBeNull();
    });

    it('surfaces none of the previous recipe’s error', async () => {
      const { result, rerender } = await openThenClear(
        recordMock(GetRecipeDocument, { error: new Error('offline') }).mock,
      );
      expect(result.current.error).not.toBeNull();

      rerender({ recipeId: undefined, hint: ROW, openFailure: null });

      expect(result.current.error).toBeNull();
      expect(result.current.displayData?.details).toBe('opening');
    });
  });

  it('reports "Recipe not found" with neither an id nor a hint', () => {
    const { result } = renderData({});

    expect(result.current.error).toBe('Recipe not found');
    expect(result.current.displayData).toBeNull();
    expect(result.current.loading).toBe(false);
  });
  // Each of these edits only fields behind the query's mask, so `GetRecipe`'s
  // result stays the same object while the screen stays open.
  describe('an edit to the open recipe', () => {
    const openRecipe = async (recipe: RecipeFixture) => {
      const cache = makeCache();
      const rendered = renderData(
        { recipeId: 'r1' },
        [recipeMock(recipe)],
        cache,
      );
      await drainTimers();
      expect(rendered.result.current.backendRecipe).toBeDefined();
      return { cache, ...rendered };
    };

    it('drops the pending notice once the recipe is fetched', async () => {
      const { cache, result } = await openRecipe(
        catalogRecipe(ExternalSyncStatus.Pending),
      );
      expect(result.current.displayData?.details).toBe('pending');

      await drained(async () => {
        cache.modify({
          id: cache.identify({ __typename: 'RecipeSourceMapping', id: 'sm-1' }),
          fields: { syncStatus: () => ExternalSyncStatus.Synced },
        });
        await Promise.resolve();
      });
      expect(result.current.displayData?.details).toBe('complete');
    });
  });
});
