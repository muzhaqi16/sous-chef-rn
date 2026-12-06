import { act } from '@testing-library/react-native';
import { CombinedGraphQLErrors } from '@apollo/client';
import { makeCache } from '#apollo/cache';
import {
  recordMock,
  renderHookWithApollo,
  type MockDataFor,
  type MockedResponse,
} from '#/test-utils/apolloMockProvider';
import { alertService } from '#services/alertService';
import { useStore } from '#store';
import {
  Diet,
  ExternalSource,
  Intolerance,
  RecipeCategory,
  SyncScopeKind,
  TopLevelErrorCode,
} from '#graphql/generated/schemaTypes';
import { DEFAULT_FILTERS } from '#features/recipes/utils/recipeFilterOptions';
import type { RecipeRow } from '#features/recipes/utils/recipeRows';
import {
  dropReplicaForSeeds,
  holdScopes,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { landRecipes, recipeRow } from '#/test-utils/fixtures/recipeFixtures';
import { useRecipeSearch, type SearchOutcome } from '../useRecipeSearch';
import { SearchRecipesDocument } from '../useRecipeSearch.generated';
import { CatalogRecipesByIngredientsDocument } from '../useCatalogDiscovery.generated';

type Found = NonNullable<
  MockDataFor<typeof SearchRecipesDocument>['searchRecipes']
>;
type FoundEdge = NonNullable<NonNullable<Found['edges']>[number]>;

const held = (id: string, name: string): FoundEdge => ({
  cursor: `c-${id}`,
  node: { __typename: 'Recipe', id, name },
});

const hit = (providerRecipeId: string, name: string): FoundEdge => ({
  cursor: `c-${providerRecipeId}`,
  node: {
    __typename: 'CatalogRecipeHit',
    provider: ExternalSource.Spoonacular,
    providerRecipeId,
    name,
  },
});

const page = (
  edges: FoundEdge[],
  {
    endCursor = null,
    hasNextPage = false,
    catalogAvailable = true,
  }: {
    endCursor?: string | null;
    hasNextPage?: boolean;
    catalogAvailable?: boolean;
  } = {},
): MockDataFor<typeof SearchRecipesDocument> => ({
  searchRecipes: {
    edges,
    pageInfo: { endCursor, hasNextPage },
    catalogAvailable,
  },
});

const renderSearch = (operationMocks: MockedResponse[], cache = makeCache()) =>
  renderHookWithApollo(() => useRecipeSearch(), { operationMocks, cache });

const ingredientPage = (providerRecipeId: string, name: string) => ({
  catalogRecipesByIngredients: {
    matches: [
      {
        usedIngredientCount: 2,
        missedIngredientCount: 1,
        recipe: { providerRecipeId, name },
      },
    ],
    catalogAvailable: true,
  },
});

const refusedCursor = () =>
  new CombinedGraphQLErrors({
    errors: [
      {
        message: 'bad cursor',
        extensions: { code: TopLevelErrorCode.ValidationFailed },
      },
    ],
  });

/** Three pages of "stew", the third cut short by the catalog. */
const threePagesCutShort = (vars: Record<string, unknown>) => {
  switch (vars.after) {
    case 'cursor-1':
      return page([hit('2', 'Second')], {
        endCursor: 'cursor-2',
        hasNextPage: true,
      });
    case 'cursor-2':
      return page([hit('3', 'Third')], {
        endCursor: 'cursor-3',
        catalogAvailable: false,
      });
    case 'cursor-3':
      return page([hit('3', 'Third'), hit('4', 'Fourth')]);
    default:
      return page([held('r-1', 'First')], {
        endCursor: 'cursor-1',
        hasNextPage: true,
      });
  }
};

const ids = (rows: RecipeRow[]) =>
  rows.map(row =>
    row.source === 'catalog' ? row.hit.providerRecipeId : row.source,
  );

const rateLimited = () =>
  new CombinedGraphQLErrors({
    errors: [
      {
        message: 'limited',
        extensions: { code: TopLevelErrorCode.RateLimitExceeded },
      },
    ],
  });

beforeEach(() => {
  useStore.setState({ isOnline: true, apiReachable: true });
});

describe('useRecipeSearch', () => {
  it('lists held recipes and catalog hits in the order the API gives them', async () => {
    const search = recordMock(SearchRecipesDocument, {
      data: page([
        held('r-1', 'Lentil stew'),
        hit('716429', 'Lentil soup'),
        held('r-2', 'Red lentil dal'),
        hit('8001', 'Lentil salad'),
      ]),
    });
    const { result } = renderSearch([search.mock]);

    let outcome: SearchOutcome | undefined;
    await act(async () => {
      outcome = await result.current.search('lentil', DEFAULT_FILTERS);
    });
    expect(outcome).toEqual({ status: 'shown', partial: false });
    expect(search.fired).toEqual([
      { query: 'lentil', filters: {}, first: 25, after: null },
    ]);
    expect(
      result.current.rows.map(row =>
        row.source === 'recipe'
          ? `recipe ${row.recipe.id}`
          : row.source === 'catalog'
          ? `catalog ${row.hit.providerRecipeId}`
          : row.source,
      ),
    ).toEqual(['recipe r-1', 'catalog 716429', 'recipe r-2', 'catalog 8001']);
    expect(result.current.query).toBe('lentil');
    expect(result.current.performed).toBe(true);
    expect(result.current.loading).toBe(false);
    expect(result.current.hasMore).toBe(false);
  });

  it("sends the filters as the API's RecipeFilters", async () => {
    const search = recordMock(SearchRecipesDocument, { data: page([]) });
    const { result } = renderSearch([search.mock]);

    await act(async () => {
      await result.current.search('stew', {
        diet: [Diet.Vegan],
        intolerances: [Intolerance.Peanut],
        mealType: RecipeCategory.Dinner,
        maxReadyTime: 30,
      });
    });

    expect(search.fired[0]?.filters).toEqual({
      diets: [Diet.Vegan],
      intolerances: [Intolerance.Peanut],
      category: RecipeCategory.Dinner,
      maxReadyTime: 30,
    });
  });

  it('appends the next page from the cursor, and stops where the API does', async () => {
    const search = recordMock(SearchRecipesDocument, {
      dataFor: vars =>
        vars.after === 'cursor-1'
          ? page([hit('2', 'Second')])
          : page([held('r-1', 'First')], {
              endCursor: 'cursor-1',
              hasNextPage: true,
            }),
    });
    const { result } = renderSearch([search.mock]);

    await act(async () => {
      await result.current.search('stew', DEFAULT_FILTERS);
    });
    expect(result.current.hasMore).toBe(true);

    await act(async () => {
      await result.current.loadMore();
    });

    expect(search.fired[1]).toEqual({
      query: 'stew',
      filters: {},
      first: 25,
      after: 'cursor-1',
    });
    expect(result.current.rows.map(row => row.source)).toEqual([
      'recipe',
      'catalog',
    ]);
    expect(result.current.hasMore).toBe(false);
    expect(result.current.loadingMore).toBe(false);
  });

  it('lists a hit a later page repeats once', async () => {
    const search = recordMock(SearchRecipesDocument, {
      dataFor: vars =>
        vars.after === 'cursor-1'
          ? page([hit('716429', 'Lentil soup'), hit('8001', 'Lentil salad')])
          : page([held('r-1', 'Lentil stew'), hit('716429', 'Lentil soup')], {
              endCursor: 'cursor-1',
              hasNextPage: true,
            }),
    });
    const { result } = renderSearch([search.mock]);

    await act(async () => {
      await result.current.search('lentil', DEFAULT_FILTERS);
    });
    await act(async () => {
      await result.current.loadMore();
    });

    expect(
      result.current.rows.map(row =>
        row.source === 'catalog' ? row.hit.providerRecipeId : row.source,
      ),
    ).toEqual(['recipe', '716429', '8001']);
  });

  it('says a later page the catalog could not answer is partial', async () => {
    const search = recordMock(SearchRecipesDocument, {
      dataFor: vars =>
        vars.after === 'cursor-1'
          ? page([held('r-2', 'Second')], { catalogAvailable: false })
          : page([held('r-1', 'First')], {
              endCursor: 'cursor-1',
              hasNextPage: true,
            }),
    });
    const { result } = renderSearch([search.mock]);

    await act(async () => {
      await result.current.search('stew', DEFAULT_FILTERS);
    });
    let outcome: SearchOutcome | undefined;
    await act(async () => {
      outcome = await result.current.loadMore();
    });

    expect(outcome).toEqual({ status: 'shown', partial: true });
    expect(result.current.rows).toHaveLength(2);
    expect(result.current.hasMore).toBe(false);
  });

  it('has nothing to say for a later page that belongs to a replaced search', async () => {
    const search = recordMock(SearchRecipesDocument, {
      data: page([held('r-1', 'First')], {
        endCursor: 'cursor-1',
        hasNextPage: true,
      }),
      match: vars => vars.after !== 'cursor-1',
    });
    const later = recordMock(SearchRecipesDocument, {
      data: page([held('r-2', 'Second')], { catalogAvailable: false }),
      match: vars => vars.after === 'cursor-1',
      held: true,
    });
    const { result } = renderSearch([search.mock, later.mock]);

    await act(async () => {
      await result.current.search('stew', DEFAULT_FILTERS);
    });
    let pending: Promise<SearchOutcome> | undefined;
    act(() => {
      pending = result.current.loadMore();
    });
    act(() => {
      result.current.clear();
    });
    let outcome: SearchOutcome | undefined;
    await act(async () => {
      later.release();
      outcome = await pending;
    });

    expect(outcome).toEqual({ status: 'superseded' });
    expect(result.current.rows).toEqual([]);
  });

  it('keeps no search in the cache', async () => {
    const cache = makeCache();
    const search = recordMock(SearchRecipesDocument, {
      data: page([held('r-1', 'Lentil stew')]),
    });
    const byIngredients = recordMock(CatalogRecipesByIngredientsDocument, {
      data: ingredientPage('42', 'Tomato pasta'),
    });
    const { result } = renderSearch([search.mock, byIngredients.mock], cache);

    await act(async () => {
      await result.current.search('stew', DEFAULT_FILTERS);
    });
    await act(async () => {
      await result.current.searchByIngredients(['tomato']);
    });

    expect(result.current.rows).toHaveLength(1);
    expect(Object.keys(cache.extract().ROOT_QUERY ?? {})).not.toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^(searchRecipes|catalogRecipesByIngredients)/),
      ]),
    );
  });

  it('reports a page the catalog could not answer as partial', async () => {
    const search = recordMock(SearchRecipesDocument, {
      data: page([held('r-1', 'Lentil stew')], { catalogAvailable: false }),
    });
    const { result } = renderSearch([search.mock]);

    let outcome: SearchOutcome | undefined;
    await act(async () => {
      outcome = await result.current.search('stew', DEFAULT_FILTERS);
    });

    expect(outcome).toEqual({ status: 'shown', partial: true });
    expect(result.current.rows).toHaveLength(1);
  });

  it('lets a newer search win over one still in flight', async () => {
    const older = recordMock(SearchRecipesDocument, {
      data: page([held('r-old', 'Old')]),
      match: vars => vars.query === 'old',
      held: true,
    });
    const newer = recordMock(SearchRecipesDocument, {
      data: page([held('r-new', 'New')]),
      match: vars => vars.query === 'new',
    });
    const { result } = renderSearch([older.mock, newer.mock]);

    let first: Promise<SearchOutcome> | undefined;
    act(() => {
      first = result.current.search('old', DEFAULT_FILTERS);
    });
    await act(async () => {
      await result.current.search('new', DEFAULT_FILTERS);
    });
    let outcome: SearchOutcome | undefined;
    await act(async () => {
      older.release();
      outcome = await first;
    });

    expect(outcome).toEqual({ status: 'superseded' });
    expect(result.current.query).toBe('new');
    expect(
      result.current.rows.map(row =>
        row.source === 'recipe' ? row.recipe.id : row.source,
      ),
    ).toEqual(['r-new']);
    expect(result.current.loading).toBe(false);
  });

  it('keeps the rows shown when a later search cannot reach the API, and waits', async () => {
    const found = recordMock(SearchRecipesDocument, {
      data: page([held('r-1', 'Tomato soup')]),
      maxUsageCount: 1,
    });
    const failing = recordMock(SearchRecipesDocument, {
      error: new Error('Network request failed'),
    });
    const { result } = renderSearch([found.mock, failing.mock]);
    await act(async () => {
      await result.current.search('soup', DEFAULT_FILTERS);
    });

    useStore.setState({ isOnline: true, apiReachable: false });
    await act(async () => {
      await result.current.search('stew', DEFAULT_FILTERS);
    });

    expect(result.current.rows).toHaveLength(1);
    expect(result.current.hasMore).toBe(false);
    expect(result.current.waitingForApi).toBe(true);
  });

  it('says offline, not failed, when the API cannot be reached', async () => {
    const search = recordMock(SearchRecipesDocument, {
      error: new Error('Network request failed'),
    });
    useStore.setState({ isOnline: true, apiReachable: false });
    const { result } = renderSearch([search.mock]);

    let outcome: SearchOutcome | undefined;
    await act(async () => {
      outcome = await result.current.search('stew', DEFAULT_FILTERS);
    });

    expect(outcome).toEqual({ status: 'failed', failure: 'offline' });
    expect(result.current.rows).toEqual([]);
    expect(result.current.loading).toBe(false);
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  it('tells a rate limit apart from any other failure', async () => {
    const search = recordMock(SearchRecipesDocument, { error: rateLimited() });
    const { result } = renderSearch([search.mock]);

    let outcome: SearchOutcome | undefined;
    await act(async () => {
      outcome = await result.current.search('stew', DEFAULT_FILTERS);
    });

    expect(outcome).toEqual({ status: 'failed', failure: 'rateLimited' });
  });

  it('reports any other failure as failed', async () => {
    const search = recordMock(SearchRecipesDocument, {
      error: new Error('boom'),
    });
    const { result } = renderSearch([search.mock]);

    let outcome: SearchOutcome | undefined;
    await act(async () => {
      outcome = await result.current.search('stew', DEFAULT_FILTERS);
    });

    expect(outcome).toEqual({ status: 'failed', failure: 'failed' });
  });

  it('keeps the rows it shows when a later page fails', async () => {
    const search = recordMock(SearchRecipesDocument, {
      dataFor: () =>
        page([held('r-1', 'First')], {
          endCursor: 'cursor-1',
          hasNextPage: true,
        }),
      match: vars => vars.after !== 'cursor-1',
    });
    const failing = recordMock(SearchRecipesDocument, {
      error: new Error('boom'),
      match: vars => vars.after === 'cursor-1',
    });
    const { result } = renderSearch([search.mock, failing.mock]);

    await act(async () => {
      await result.current.search('stew', DEFAULT_FILTERS);
    });
    await act(async () => {
      await result.current.loadMore();
    });

    expect(failing.fired).toHaveLength(1);
    expect(result.current.rows).toHaveLength(1);
    expect(result.current.loadingMore).toBe(false);
  });

  it('searches by ingredients: one page of what they can make, no filters', async () => {
    const byIngredients = recordMock(CatalogRecipesByIngredientsDocument, {
      data: ingredientPage('42', 'Tomato pasta'),
    });
    const { result } = renderSearch([byIngredients.mock]);
    const names = Array.from({ length: 25 }, (_, i) => `item-${i}`);

    let outcome: SearchOutcome | undefined;
    await act(async () => {
      outcome = await result.current.searchByIngredients(names);
    });

    expect(outcome).toEqual({ status: 'shown', partial: false });
    expect(byIngredients.fired).toEqual([
      { ingredients: names.slice(0, 20).sort(), first: 25 },
    ]);
    const [row] = result.current.rows;
    expect(row?.source === 'pantry' && row.match.usedIngredientCount).toBe(2);
    expect(result.current.query).toBe('');
    expect(result.current.hasMore).toBe(false);
  });

  it('names ingredients the way the API counts them', async () => {
    const byIngredients = recordMock(CatalogRecipesByIngredientsDocument, {
      data: ingredientPage('42', 'Bean chili'),
    });
    const { result } = renderSearch([byIngredients.mock]);

    await act(async () => {
      await result.current.searchByIngredients(['Beans, black', 'Onion']);
    });

    expect(byIngredients.fired).toEqual([
      { ingredients: ['beans', 'black', 'onion'], first: 25 },
    ]);
  });

  it('asks for no more on scroll after a page the catalog cut short', async () => {
    const search = recordMock(SearchRecipesDocument, {
      dataFor: threePagesCutShort,
    });
    const { result } = renderSearch([search.mock]);
    await act(async () => {
      await result.current.search('stew', DEFAULT_FILTERS);
    });
    await act(async () => {
      await result.current.loadMore();
    });
    await act(async () => {
      await result.current.loadMore();
    });
    expect(result.current.hasMore).toBe(false);

    await act(async () => {
      await result.current.loadMore();
    });

    expect(search.fired).toHaveLength(3);
  });

  it('goes on from where the catalog stopped on a pull, keeping the rows shown', async () => {
    const search = recordMock(SearchRecipesDocument, {
      dataFor: threePagesCutShort,
    });
    const { result } = renderSearch([search.mock]);
    await act(async () => {
      await result.current.search('stew', DEFAULT_FILTERS);
    });
    await act(async () => {
      await result.current.loadMore();
    });
    await act(async () => {
      await result.current.loadMore();
    });

    let outcome: SearchOutcome | undefined;
    await act(async () => {
      outcome = await result.current.retry(DEFAULT_FILTERS);
    });

    expect(search.fired[3]).toMatchObject({ query: 'stew', after: 'cursor-3' });
    expect(outcome).toEqual({ status: 'shown', partial: false });
    expect(ids(result.current.rows)).toEqual(['recipe', '2', '3', '4']);
  });

  it('runs the search again from its first page, once, when the API refuses where it stopped', async () => {
    const answers = recordMock(SearchRecipesDocument, {
      dataFor: threePagesCutShort,
      match: vars => vars.after !== 'cursor-3',
    });
    const refused = recordMock(SearchRecipesDocument, {
      error: refusedCursor(),
      match: vars => vars.after === 'cursor-3',
    });
    const { result } = renderSearch([answers.mock, refused.mock]);
    await act(async () => {
      await result.current.search('stew', DEFAULT_FILTERS);
    });
    await act(async () => {
      await result.current.loadMore();
    });
    await act(async () => {
      await result.current.loadMore();
    });

    await act(async () => {
      await result.current.retry(DEFAULT_FILTERS);
    });

    expect(refused.fired).toHaveLength(1);
    expect(answers.fired.map(vars => vars.after)).toEqual([
      null,
      'cursor-1',
      'cursor-2',
      null,
    ]);
    expect(ids(result.current.rows)).toEqual(['recipe']);
  });

  it('runs the last search again on a pull, an ingredient search included', async () => {
    const byIngredients = recordMock(CatalogRecipesByIngredientsDocument, {
      data: ingredientPage('42', 'Tomato pasta'),
    });
    const search = recordMock(SearchRecipesDocument, {
      data: page([held('r-1', 'Lentil stew')]),
    });
    const { result } = renderSearch([byIngredients.mock, search.mock]);

    await act(async () => {
      await result.current.searchByIngredients(['Tomato']);
    });
    await act(async () => {
      await result.current.retry(DEFAULT_FILTERS);
    });
    expect(byIngredients.fired).toEqual([
      { ingredients: ['tomato'], first: 25 },
      { ingredients: ['tomato'], first: 25 },
    ]);

    await act(async () => {
      await result.current.search('lentil', DEFAULT_FILTERS);
    });
    await act(async () => {
      await result.current.retry({ ...DEFAULT_FILTERS, diet: [Diet.Vegan] });
    });
    expect(search.fired[1]).toMatchObject({
      query: 'lentil',
      filters: { diets: [Diet.Vegan] },
    });
  });

  it('drops a search cleared while in flight', async () => {
    const search = recordMock(SearchRecipesDocument, {
      data: page([held('r-1', 'Lentil stew')]),
      held: true,
    });
    const { result } = renderSearch([search.mock]);

    let pending: Promise<SearchOutcome> | undefined;
    act(() => {
      pending = result.current.search('stew', DEFAULT_FILTERS);
    });
    expect(result.current.loading).toBe(true);

    act(() => {
      result.current.clear();
    });
    let outcome: SearchOutcome | undefined;
    await act(async () => {
      search.release();
      outcome = await pending;
    });

    expect(outcome).toEqual({ status: 'superseded' });
    expect(result.current.rows).toEqual([]);
    expect(result.current.performed).toBe(false);
    expect(result.current.loading).toBe(false);
    expect(result.current.query).toBe('');
  });
});

describe('useRecipeSearch over the recipes the device holds', () => {
  beforeEach(() => openReplicaForSeeds());
  afterEach(() => dropReplicaForSeeds());

  it('lists a held recipe as its row, an edit made offline included', async () => {
    landRecipes([recipeRow({ id: 'r-1', name: 'Lentil stew, spicier' })]);
    const search = recordMock(SearchRecipesDocument, {
      data: page([held('r-1', 'Lentil stew'), held('r-2', 'Red lentil dal')]),
    });
    const { result } = renderSearch([search.mock]);

    await act(async () => {
      await result.current.search('lentil', DEFAULT_FILTERS);
    });

    expect(
      result.current.rows.map(row =>
        row.source === 'recipe' ? row.recipe.name : row.source,
      ),
    ).toEqual(['Lentil stew, spicier', 'Red lentil dal']);
  });

  it('lists nowhere a recipe whose delete is waiting to be sent', async () => {
    // Its scope is held and its row gone: the delete is the device's own.
    holdScopes(SyncScopeKind.Recipe, ['r-1']);
    const search = recordMock(SearchRecipesDocument, {
      data: page([held('r-1', 'Lentil stew'), hit('716429', 'Lentil soup')]),
    });
    const { result } = renderSearch([search.mock]);

    await act(async () => {
      await result.current.search('lentil', DEFAULT_FILTERS);
    });

    expect(ids(result.current.rows)).toEqual(['716429']);
  });
});
