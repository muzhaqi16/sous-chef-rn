import { act } from '@testing-library/react-native';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import {
  aRecipe,
  aRemovedRecipe,
  aSearchAnswer,
  type SearchResultSeed,
} from '#/test-utils/builders/recipe';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import type { RecipeResult } from '#features/recipes/domain/discovery';
import {
  DEFAULT_FILTERS,
  type RecipeFilters,
} from '#features/recipes/utils/recipeFilterOptions';
import {
  Diet,
  Intolerance,
  RecipeCategory,
  TopLevelErrorCode,
} from '#graphql/generated/schemaTypes';
import { useStore } from '#store';
import { useRecipeSearch, type SearchOutcome } from '../useRecipeSearch';
import { CatalogRecipesByIngredientsDocument } from '../useCatalogDiscovery.generated';
import { SearchRecipesConnectionDocument } from '../useRecipeSearch.generated';

const held = (id: string, name: string): SearchResultSeed => ({
  recipe: { id, name },
});

const hit = (id: string, name: string): SearchResultSeed => ({
  hit: { id, name },
});

const page = aSearchAnswer;

/** Three pages of "stew", the third cut short by the catalog. */
const threePagesCutShort = (after: unknown) => {
  switch (after) {
    case 'cursor-1':
      return page([hit('2', 'Second')], { after: 'cursor-2', more: true });
    case 'cursor-2':
      return page([hit('3', 'Third')], {
        after: 'cursor-3',
        isCatalogAvailable: false,
      });
    case 'cursor-3':
      return page([hit('3', 'Third'), hit('4', 'Fourth')]);
    default:
      return page([held('r-1', 'First')], { after: 'cursor-1', more: true });
  }
};

/** The API, answering a text search with the page for its cursor. */
const network = (pageFor: (after: unknown) => ReturnType<typeof page>) =>
  new EdgeServer().answersFrom(SearchRecipesConnectionDocument, ({ after }) =>
    pageFor(after),
  );

const renderSearch = (
  server: EdgeServer,
  seed: Seed[] = [],
  buildFlags = { ingredientSearchFilters: false },
) =>
  renderHookOnDevice(() => useRecipeSearch(), {
    link: server.link,
    seed,
    buildFlags,
  });

/** What eggs and spinach make, the API answering each request in turn. */
const ingredientNetwork = (
  answer: (variables: Record<string, unknown>) => {
    matches: { recipe: { providerRecipeId: string; name: string } }[];
    isCatalogAvailable: boolean;
  },
) =>
  new EdgeServer().answersFrom(
    CatalogRecipesByIngredientsDocument,
    variables => ({
      catalogRecipesByIngredients: answer(variables),
    }),
  );

/** The time limit a request's filters set, as text. */
const minutesOf = (filters: unknown): string =>
  typeof filters === 'object' &&
  filters !== null &&
  'maxReadyTimeMinutes' in filters
    ? String(filters.maxReadyTimeMinutes)
    : 'any time';

const VEGETARIAN_DINNER_IN_30: RecipeFilters = {
  diet: [Diet.Vegetarian],
  intolerances: [],
  mealType: RecipeCategory.Dinner,
  maxReadyTime: 30,
};

/** The results as their source and id, in the order listed. */
const listed = (results: readonly RecipeResult[]) =>
  results.map(result => {
    switch (result.source) {
      case 'recipe':
        return `recipe ${result.recipe.id}`;
      case 'catalog':
        return `catalog ${result.hit.providerRecipeId}`;
      case 'pantry':
        return `pantry ${result.match.recipe.providerRecipeId}`;
      default:
        return result.source;
    }
  });

type Search = ReturnType<typeof renderSearch>['result'];

async function settled(
  started: () => Promise<SearchOutcome>,
): Promise<SearchOutcome | undefined> {
  let outcome: SearchOutcome | undefined;
  await act(async () => {
    outcome = await started();
  });
  return outcome;
}

/** "stew" read to the page the catalog cut short. */
async function stewToItsThirdPage(result: Search) {
  await settled(() => result.current.search('stew', DEFAULT_FILTERS));
  await settled(() => result.current.loadMore());
  await settled(() => result.current.loadMore());
}

beforeEach(() => {
  useStore.setState({ isOnline: true, apiReachable: true });
});

describe('useRecipeSearch', () => {
  it('lists held recipes and catalog hits in the order the API gives them', async () => {
    const server = network(() =>
      page([
        held('r-1', 'Lentil stew'),
        hit('716429', 'Lentil soup'),
        held('r-2', 'Red lentil dal'),
      ]),
    );
    const { result } = renderSearch(server);

    const outcome = await settled(() =>
      result.current.search('lentil', DEFAULT_FILTERS),
    );

    expect(outcome).toEqual({ status: 'shown', partial: false });
    expect(server.requestsFor(SearchRecipesConnectionDocument)).toEqual([
      { query: 'lentil', filters: {}, first: 25, after: null },
    ]);
    expect(listed(result.current.rows)).toEqual([
      'recipe r-1',
      'catalog 716429',
      'recipe r-2',
    ]);
    expect(result.current).toMatchObject({
      query: 'lentil',
      performed: true,
      loading: false,
      hasMore: false,
    });
  });

  it("sends the filters as the API's RecipeFilters", async () => {
    const server = network(() => page([]));
    const { result } = renderSearch(server);

    await settled(() =>
      result.current.search('stew', {
        diet: [Diet.Vegan],
        intolerances: [Intolerance.Peanut],
        mealType: RecipeCategory.Dinner,
        maxReadyTime: 30,
      }),
    );

    expect(
      server.requestsFor(SearchRecipesConnectionDocument)[0]?.filters,
    ).toEqual({
      diets: [Diet.Vegan],
      intolerances: [Intolerance.Peanut],
      recipeCategory: RecipeCategory.Dinner,
      maxReadyTimeMinutes: 30,
    });
  });

  it('appends the next page from its cursor, a hit listed before once, and stops where the API does', async () => {
    const server = network(after =>
      after === 'cursor-1'
        ? page([hit('716429', 'Lentil soup'), hit('8001', 'Lentil salad')])
        : page([held('r-1', 'Lentil stew'), hit('716429', 'Lentil soup')], {
            after: 'cursor-1',
            more: true,
          }),
    );
    const { result } = renderSearch(server);
    await settled(() => result.current.search('lentil', DEFAULT_FILTERS));
    expect(result.current.hasMore).toBe(true);

    await settled(() => result.current.loadMore());

    expect(server.requestsFor(SearchRecipesConnectionDocument)[1]).toEqual({
      query: 'lentil',
      filters: {},
      first: 25,
      after: 'cursor-1',
    });
    expect(listed(result.current.rows)).toEqual([
      'recipe r-1',
      'catalog 716429',
      'catalog 8001',
    ]);
    expect(result.current.hasMore).toBe(false);
    expect(result.current.loadingMore).toBe(false);
  });

  it('says a later page the catalog could not answer is partial', async () => {
    const server = network(after =>
      after === 'cursor-1'
        ? page([held('r-2', 'Second')], { isCatalogAvailable: false })
        : page([held('r-1', 'First')], { after: 'cursor-1', more: true }),
    );
    const { result } = renderSearch(server);
    await settled(() => result.current.search('stew', DEFAULT_FILTERS));

    const outcome = await settled(() => result.current.loadMore());

    expect(outcome).toEqual({ status: 'shown', partial: true });
    expect(result.current.partial).toBe(true);
    expect(listed(result.current.rows)).toEqual(['recipe r-1', 'recipe r-2']);
    expect(result.current.hasMore).toBe(false);
  });

  it.each([
    {
      mode: 'by text',
      document: SearchRecipesConnectionDocument,
      server: () =>
        new EdgeServer()
          .answersFrom(SearchRecipesConnectionDocument, ({ query }) =>
            page([held(`r-${String(query)}`, String(query))]),
          )
          .holds(SearchRecipesConnectionDocument, {
            when: ({ query }) => query === 'old',
          }),
      older: (search: Search) => search.current.search('old', DEFAULT_FILTERS),
      newer: (search: Search) => search.current.search('new', DEFAULT_FILTERS),
      shown: ['recipe r-new'],
    },
    {
      mode: 'by ingredients, under other filters',
      document: CatalogRecipesByIngredientsDocument,
      server: () =>
        ingredientNetwork(({ filters }) => ({
          matches: [
            {
              recipe: {
                providerRecipeId: `in ${minutesOf(filters)}`,
                name: 'Frittata',
              },
            },
          ],
          isCatalogAvailable: true,
        })).holds(CatalogRecipesByIngredientsDocument, {
          when: ({ filters }) => minutesOf(filters) === '30',
        }),
      older: (search: Search) =>
        search.current.searchByIngredients(['Eggs'], VEGETARIAN_DINNER_IN_30),
      newer: (search: Search) =>
        search.current.searchByIngredients(['Eggs'], {
          ...VEGETARIAN_DINNER_IN_30,
          maxReadyTime: 15,
        }),
      shown: ['pantry in 15'],
    },
  ])(
    'lets a newer search win over one still in flight, $mode',
    async ({ document, server: serving, older, newer, shown }) => {
      const server = serving();
      const { result } = renderSearch(server, [], {
        ingredientSearchFilters: true,
      });

      let inFlight: Promise<SearchOutcome> = Promise.resolve({
        status: 'superseded',
      });
      act(() => {
        inFlight = older(result);
      });
      await server.receives(document);
      expect(result.current.loading).toBe(true);
      await settled(() => newer(result));
      await server.release(document);
      const outcome = await settled(() => inFlight);

      expect(outcome).toEqual({ status: 'superseded' });
      expect(listed(result.current.rows)).toEqual(shown);
      expect(result.current.loading).toBe(false);
    },
  );

  it.each([
    {
      name: 'a first page',
      start: async () => undefined,
      pending: (result: Search) =>
        result.current.search('stew', DEFAULT_FILTERS),
      sent: 1,
      busy: (result: Search) => result.current.loading,
    },
    {
      name: 'a later page',
      start: async (result: Search) => {
        await settled(() => result.current.search('stew', DEFAULT_FILTERS));
      },
      pending: (result: Search) => result.current.loadMore(),
      sent: 2,
      busy: (result: Search) => result.current.loadingMore,
    },
  ])('drops $name that answers after a clear', async scenario => {
    const { start, pending, sent, busy } = scenario;
    const server = network(after =>
      after === 'cursor-1'
        ? page([held('r-2', 'Second')])
        : page([held('r-1', 'First')], { after: 'cursor-1', more: true }),
    );
    const { result } = renderSearch(server);
    await start(result);
    server.holds(SearchRecipesConnectionDocument);

    let inFlight: Promise<SearchOutcome> = Promise.resolve({
      status: 'superseded',
    });
    act(() => {
      inFlight = pending(result);
    });
    await server.receives(SearchRecipesConnectionDocument, sent);
    expect(busy(result)).toBe(true);
    act(() => {
      result.current.clear();
    });
    await server.release(SearchRecipesConnectionDocument);
    const outcome = await settled(() => inFlight);

    expect(outcome).toEqual({ status: 'superseded' });
    expect(result.current).toMatchObject({
      rows: [],
      performed: false,
      loading: false,
      query: '',
    });
  });

  it('keeps the rows shown when a later search cannot reach the API, and waits for it', async () => {
    const server = network(() => page([held('r-1', 'Tomato soup')]));
    const { result } = renderSearch(server);
    await settled(() => result.current.search('soup', DEFAULT_FILTERS));

    useStore.setState({ isOnline: true, apiReachable: false });
    server.fails(
      SearchRecipesConnectionDocument,
      new Error('Network request failed'),
    );
    const outcome = await settled(() =>
      result.current.search('stew', DEFAULT_FILTERS),
    );

    expect(outcome).toEqual({ status: 'failed', failure: 'offline' });
    expect(listed(result.current.rows)).toEqual(['recipe r-1']);
    expect(result.current.hasMore).toBe(false);
    expect(result.current.waitingForApi).toBe(true);
  });

  it.each([
    {
      failure: 'rateLimited',
      error: aRefusal(TopLevelErrorCode.RateLimitExceeded),
    },
    { failure: 'failed', error: new Error('boom') },
  ])(
    'says $failure and shows nothing when a search fails so',
    async ({ failure, error }) => {
      const server = network(() => page([held('r-1', 'Tomato soup')]));
      const { result } = renderSearch(server);
      await settled(() => result.current.search('soup', DEFAULT_FILTERS));
      server.fails(SearchRecipesConnectionDocument, error);

      const outcome = await settled(() =>
        result.current.search('stew', DEFAULT_FILTERS),
      );

      expect(outcome).toEqual({ status: 'failed', failure });
      expect(result.current.rows).toEqual([]);
      expect(result.current.failure).toBe(failure);
      expect(result.current.waitingForApi).toBe(false);

      server.recovers(SearchRecipesConnectionDocument);
      await settled(() => result.current.retry(DEFAULT_FILTERS));
      expect(result.current.failure).toBeNull();
    },
  );

  it('keeps the rows it shows when a later page fails', async () => {
    const server = network(() =>
      page([held('r-1', 'First')], { after: 'cursor-1', more: true }),
    ).fails(SearchRecipesConnectionDocument, new Error('boom'), {
      when: ({ after }) => after === 'cursor-1',
    });
    const { result } = renderSearch(server);
    await settled(() => result.current.search('stew', DEFAULT_FILTERS));

    const outcome = await settled(() => result.current.loadMore());

    // No page came: the list stops growing, with nothing to say.
    expect(outcome).toEqual({ status: 'superseded' });
    expect(server.requestsFor(SearchRecipesConnectionDocument)).toHaveLength(2);
    expect(listed(result.current.rows)).toEqual(['recipe r-1']);
    expect(result.current.loadingMore).toBe(false);
  });

  it('searches by ingredients: one page of what they make, named as the API counts them, unfiltered while filters narrow text alone', async () => {
    const server = network(() => page([]));
    server.answers(CatalogRecipesByIngredientsDocument, {
      catalogRecipesByIngredients: {
        matches: [
          {
            usedIngredientCount: 2,
            missedIngredientCount: 1,
            recipe: { providerRecipeId: '42', name: 'Tomato pasta' },
          },
        ],
        isCatalogAvailable: true,
      },
    });
    const { result } = renderSearch(server);
    const names = [
      'Beans, black',
      ...Array.from({ length: 24 }, (_, i) => `item-${i}`),
    ];

    const outcome = await settled(() =>
      result.current.searchByIngredients(names, VEGETARIAN_DINNER_IN_30),
    );

    expect(outcome).toEqual({ status: 'shown', partial: false });
    const [sent] = server.requestsFor(CatalogRecipesByIngredientsDocument);
    expect(sent).toEqual({
      ingredientNames: [
        'beans',
        'black',
        ...Array.from({ length: 18 }, (_, i) => `item-${i}`),
      ].sort(),
      first: 25,
    });
    const [match] = result.current.rows;
    expect(match?.source === 'pantry' && match.match).toMatchObject({
      usedIngredientCount: 2,
      missedIngredientCount: 1,
      recipe: { providerRecipeId: '42', name: 'Tomato pasta' },
    });
    expect(result.current.query).toBe('');
    expect(result.current.filtered).toBe(false);
    expect(result.current.hasMore).toBe(false);
  });

  it('searches by ingredients under the filters, which a change, a pull and a clear send again for the same ingredients', async () => {
    const server = ingredientNetwork(({ filters }) => ({
      matches: [
        {
          recipe: {
            providerRecipeId: JSON.stringify(filters),
            name: 'Spinach frittata',
          },
        },
      ],
      isCatalogAvailable: true,
    }));
    const { result } = renderSearch(server, [], {
      ingredientSearchFilters: true,
    });
    const in15 = { ...VEGETARIAN_DINNER_IN_30, maxReadyTime: 15 };

    await settled(() =>
      result.current.searchByIngredients(
        ['Eggs', 'Spinach'],
        VEGETARIAN_DINNER_IN_30,
      ),
    );
    expect(result.current.filtered).toBe(true);
    await settled(() => result.current.rerun(in15));
    await settled(() => result.current.retry(in15));
    await settled(() => result.current.rerun(DEFAULT_FILTERS));

    const vegetarianDinner = {
      diets: [Diet.Vegetarian],
      recipeCategory: RecipeCategory.Dinner,
    };
    expect(server.requestsFor(CatalogRecipesByIngredientsDocument)).toEqual([
      {
        ingredientNames: ['eggs', 'spinach'],
        first: 25,
        filters: { ...vegetarianDinner, maxReadyTimeMinutes: 30 },
      },
      {
        ingredientNames: ['eggs', 'spinach'],
        first: 25,
        filters: { ...vegetarianDinner, maxReadyTimeMinutes: 15 },
      },
      {
        ingredientNames: ['eggs', 'spinach'],
        first: 25,
        filters: { ...vegetarianDinner, maxReadyTimeMinutes: 15 },
      },
      { ingredientNames: ['eggs', 'spinach'], first: 25, filters: {} },
    ]);
    // One page, read and nothing written: a search changes no stock.
    expect(listed(result.current.rows)).toEqual(['pantry {}']);
    expect(result.current.hasMore).toBe(false);
    expect(new Set(server.received.map(request => request.operation))).toEqual(
      new Set(['CatalogRecipesByIngredients']),
    );
  });

  it('says an ingredient search the catalog could not finish is partial', async () => {
    const server = ingredientNetwork(() => ({
      matches: [],
      isCatalogAvailable: false,
    }));
    const { result } = renderSearch(server, [], {
      ingredientSearchFilters: true,
    });

    const outcome = await settled(() =>
      result.current.searchByIngredients(['Eggs'], VEGETARIAN_DINNER_IN_30),
    );

    expect(outcome).toEqual({ status: 'shown', partial: true });
    expect(result.current.partial).toBe(true);
    expect(result.current.rows).toEqual([]);
  });

  it('shows nothing another ingredient search found when one cannot reach the API, and waits for it', async () => {
    const server = ingredientNetwork(() => ({
      matches: [{ recipe: { providerRecipeId: '42', name: 'Frittata' } }],
      isCatalogAvailable: true,
    }));
    const { result } = renderSearch(server, [], {
      ingredientSearchFilters: true,
    });
    await settled(() =>
      result.current.searchByIngredients(['Eggs'], DEFAULT_FILTERS),
    );

    useStore.setState({ isOnline: true, apiReachable: false });
    server.fails(
      CatalogRecipesByIngredientsDocument,
      new Error('Network request failed'),
    );
    const outcome = await settled(() =>
      result.current.searchByIngredients(['Eggs'], VEGETARIAN_DINNER_IN_30),
    );

    expect(outcome).toEqual({ status: 'failed', failure: 'offline' });
    expect(result.current.rows).toEqual([]);
    expect(result.current.waitingForApi).toBe(true);
  });

  it('asks for no more on scroll after a page the catalog cut short', async () => {
    const server = network(threePagesCutShort);
    const { result } = renderSearch(server);
    await stewToItsThirdPage(result);
    expect(result.current.hasMore).toBe(false);

    await settled(() => result.current.loadMore());

    expect(server.requestsFor(SearchRecipesConnectionDocument)).toHaveLength(3);
  });

  it('goes on from where the catalog stopped on a pull, keeping the rows shown', async () => {
    const server = network(threePagesCutShort);
    const { result } = renderSearch(server);
    await stewToItsThirdPage(result);

    const outcome = await settled(() => result.current.retry(DEFAULT_FILTERS));

    expect(
      server.requestsFor(SearchRecipesConnectionDocument)[3],
    ).toMatchObject({
      query: 'stew',
      after: 'cursor-3',
    });
    expect(outcome).toEqual({ status: 'shown', partial: false });
    expect(listed(result.current.rows)).toEqual([
      'recipe r-1',
      'catalog 2',
      'catalog 3',
      'catalog 4',
    ]);
  });

  it('runs the search again from its first page, once, when the API refuses where it stopped', async () => {
    const server = network(threePagesCutShort);
    const { result } = renderSearch(server);
    await stewToItsThirdPage(result);
    server.fails(
      SearchRecipesConnectionDocument,
      aRefusal(TopLevelErrorCode.ValidationFailed),
      { when: ({ after }) => after === 'cursor-3' },
    );

    await settled(() => result.current.retry(DEFAULT_FILTERS));

    expect(
      server
        .requestsFor(SearchRecipesConnectionDocument)
        .map(sent => sent.after),
    ).toEqual([null, 'cursor-1', 'cursor-2', 'cursor-3', null]);
    expect(listed(result.current.rows)).toEqual(['recipe r-1']);
  });

  it('asks the API again for the last search on a pull, an ingredient search included', async () => {
    const server = network(() => page([held('r-1', 'Lentil stew')]));
    server.answers(CatalogRecipesByIngredientsDocument, {
      catalogRecipesByIngredients: { matches: [], isCatalogAvailable: true },
    });
    const { result } = renderSearch(server);

    await settled(() =>
      result.current.searchByIngredients(['Tomato'], DEFAULT_FILTERS),
    );
    await settled(() => result.current.retry(DEFAULT_FILTERS));
    expect(server.requestsFor(CatalogRecipesByIngredientsDocument)).toEqual([
      { ingredientNames: ['tomato'], first: 25 },
      { ingredientNames: ['tomato'], first: 25 },
    ]);

    await settled(() => result.current.search('lentil', DEFAULT_FILTERS));
    await settled(() =>
      result.current.retry({ ...DEFAULT_FILTERS, diet: [Diet.Vegan] }),
    );
    expect(server.requestsFor(SearchRecipesConnectionDocument)).toEqual([
      { query: 'lentil', filters: {}, first: 25, after: null },
      {
        query: 'lentil',
        filters: { diets: [Diet.Vegan] },
        first: 25,
        after: null,
      },
    ]);
  });
});

describe('useRecipeSearch over the recipes the device holds', () => {
  it('lists a held recipe as its row, an edit made offline included', async () => {
    const server = network(() =>
      page([held('r-1', 'Lentil stew'), held('r-2', 'Red lentil dal')]),
    );
    const { result } = renderSearch(server, [
      aRecipe({ id: 'r-1', name: 'Lentil stew, spicier' }),
    ]);

    await settled(() => result.current.search('lentil', DEFAULT_FILTERS));

    expect(
      result.current.rows.map(row =>
        row.source === 'recipe' ? row.recipe.name : row.source,
      ),
    ).toEqual(['Lentil stew, spicier', 'Red lentil dal']);
  });

  it('lists nowhere a recipe whose delete is waiting to be sent', async () => {
    const server = network(() =>
      page([held('r-1', 'Lentil stew'), hit('716429', 'Lentil soup')]),
    );
    const { result } = renderSearch(server, [aRemovedRecipe('r-1')]);

    await settled(() => result.current.search('lentil', DEFAULT_FILTERS));

    expect(listed(result.current.rows)).toEqual(['catalog 716429']);
  });
});
