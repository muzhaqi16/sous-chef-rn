import { ApolloLink } from '@apollo/client';
import { act } from '@testing-library/react-native';
import type { GraphQLFormattedError } from 'graphql';
import { Observable } from 'rxjs';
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
import { DEFAULT_FILTERS } from '#features/recipes/utils/recipeFilterOptions';
import {
  Diet,
  Intolerance,
  RecipeCategory,
  TopLevelErrorCode,
} from '#graphql/generated/schemaTypes';
import { useStore } from '#store';
import { useRecipeSearch, type SearchOutcome } from '../useRecipeSearch';
import { CatalogRecipesByIngredientsDocument } from '../useCatalogDiscovery.generated';
import { SearchRecipesDocument } from '../useRecipeSearch.generated';

type Variables = Record<string, unknown>;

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
        catalogAvailable: false,
      });
    case 'cursor-3':
      return page([hit('3', 'Third'), hit('4', 'Fourth')]);
    default:
      return page([held('r-1', 'First')], { after: 'cursor-1', more: true });
  }
};

/**
 * The API, with the requests a test names held until released, failed as
 * offline does, or refused with an error code. A search's answer is the page
 * for its cursor; `searched` is every search sent, a refused one included.
 */
function network(pageFor: (after: unknown) => ReturnType<typeof page>) {
  const server = new EdgeServer();
  const searched: Variables[] = [];
  const waiting: Array<() => void> = [];
  const plan: {
    holds: (variables: Variables) => boolean;
    fails: (variables: Variables) => Error | GraphQLFormattedError | null;
  } = { holds: () => false, fails: () => null };
  const ahead = new ApolloLink(
    (operation, forward) =>
      new Observable(observer => {
        // A text search names its query; an ingredient search does not.
        const isSearch = typeof operation.variables.query === 'string';
        const send = () => {
          if (isSearch) searched.push(operation.variables);
          const failure = plan.fails(operation.variables);
          if (failure instanceof Error) {
            observer.error(failure);
          } else if (failure) {
            observer.next({ errors: [failure] });
            observer.complete();
          } else {
            if (isSearch) {
              server.answers(
                SearchRecipesDocument,
                pageFor(operation.variables.after),
              );
            }
            forward(operation).subscribe(observer);
          }
        };
        if (plan.holds(operation.variables)) waiting.push(send);
        else send();
      }),
  );
  return {
    server,
    searched,
    plan,
    link: ApolloLink.from([ahead, server.link]),
    release: () => {
      for (const send of waiting.splice(0)) send();
    },
  };
}

const refusal = (code: TopLevelErrorCode): GraphQLFormattedError => ({
  message: 'refused',
  extensions: { code },
});

const renderSearch = (link: ApolloLink, seed: Seed[] = []) =>
  renderHookOnDevice(() => useRecipeSearch(), { link, seed });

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
    const { searched, link } = network(() =>
      page([
        held('r-1', 'Lentil stew'),
        hit('716429', 'Lentil soup'),
        held('r-2', 'Red lentil dal'),
      ]),
    );
    const { result } = renderSearch(link);

    const outcome = await settled(() =>
      result.current.search('lentil', DEFAULT_FILTERS),
    );

    expect(outcome).toEqual({ status: 'shown', partial: false });
    expect(searched).toEqual([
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
    const { searched, link } = network(() => page([]));
    const { result } = renderSearch(link);

    await settled(() =>
      result.current.search('stew', {
        diet: [Diet.Vegan],
        intolerances: [Intolerance.Peanut],
        mealType: RecipeCategory.Dinner,
        maxReadyTime: 30,
      }),
    );

    expect(searched[0]?.filters).toEqual({
      diets: [Diet.Vegan],
      intolerances: [Intolerance.Peanut],
      category: RecipeCategory.Dinner,
      maxReadyTime: 30,
    });
  });

  it('appends the next page from its cursor, a hit listed before once, and stops where the API does', async () => {
    const { searched, link } = network(after =>
      after === 'cursor-1'
        ? page([hit('716429', 'Lentil soup'), hit('8001', 'Lentil salad')])
        : page([held('r-1', 'Lentil stew'), hit('716429', 'Lentil soup')], {
            after: 'cursor-1',
            more: true,
          }),
    );
    const { result } = renderSearch(link);
    await settled(() => result.current.search('lentil', DEFAULT_FILTERS));
    expect(result.current.hasMore).toBe(true);

    await settled(() => result.current.loadMore());

    expect(searched[1]).toEqual({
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
    const { link } = network(after =>
      after === 'cursor-1'
        ? page([held('r-2', 'Second')], { catalogAvailable: false })
        : page([held('r-1', 'First')], { after: 'cursor-1', more: true }),
    );
    const { result } = renderSearch(link);
    await settled(() => result.current.search('stew', DEFAULT_FILTERS));

    const outcome = await settled(() => result.current.loadMore());

    expect(outcome).toEqual({ status: 'shown', partial: true });
    expect(listed(result.current.rows)).toEqual(['recipe r-1', 'recipe r-2']);
    expect(result.current.hasMore).toBe(false);
  });

  it('lets a newer search win over one still in flight', async () => {
    const { link, plan, release } = network(() => page([held('r-new', 'New')]));
    plan.holds = variables => variables.query === 'old';
    const { result } = renderSearch(link);

    let older: Promise<SearchOutcome> = Promise.resolve({
      status: 'superseded',
    });
    act(() => {
      older = result.current.search('old', DEFAULT_FILTERS);
    });
    await settled(() => result.current.search('new', DEFAULT_FILTERS));
    const outcome = await settled(() => {
      release();
      return older;
    });

    expect(outcome).toEqual({ status: 'superseded' });
    expect(result.current.query).toBe('new');
    expect(listed(result.current.rows)).toEqual(['recipe r-new']);
    expect(result.current.loading).toBe(false);
  });

  it.each([
    {
      name: 'a first page',
      start: async () => undefined,
      pending: (result: Search) =>
        result.current.search('stew', DEFAULT_FILTERS),
    },
    {
      name: 'a later page',
      start: async (result: Search) => {
        await settled(() => result.current.search('stew', DEFAULT_FILTERS));
      },
      pending: (result: Search) => result.current.loadMore(),
    },
  ])('drops $name that answers after a clear', async ({ start, pending }) => {
    const { link, plan, release } = network(after =>
      after === 'cursor-1'
        ? page([held('r-2', 'Second')])
        : page([held('r-1', 'First')], { after: 'cursor-1', more: true }),
    );
    const { result } = renderSearch(link);
    await start(result);
    plan.holds = () => true;

    let inFlight: Promise<SearchOutcome> = Promise.resolve({
      status: 'superseded',
    });
    act(() => {
      inFlight = pending(result);
    });
    act(() => {
      result.current.clear();
    });
    const outcome = await settled(() => {
      release();
      return inFlight;
    });

    expect(outcome).toEqual({ status: 'superseded' });
    expect(result.current).toMatchObject({
      rows: [],
      performed: false,
      loading: false,
      query: '',
    });
  });

  it('keeps the rows shown when a later search cannot reach the API, and waits for it', async () => {
    const { link, plan } = network(() => page([held('r-1', 'Tomato soup')]));
    const { result } = renderSearch(link);
    await settled(() => result.current.search('soup', DEFAULT_FILTERS));

    useStore.setState({ isOnline: true, apiReachable: false });
    plan.fails = () => new Error('Network request failed');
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
      error: refusal(TopLevelErrorCode.RateLimitExceeded),
    },
    { failure: 'failed', error: new Error('boom') },
  ])(
    'says $failure and shows nothing when a search fails so',
    async ({ failure, error }) => {
      const { link, plan } = network(() => page([held('r-1', 'Tomato soup')]));
      const { result } = renderSearch(link);
      await settled(() => result.current.search('soup', DEFAULT_FILTERS));
      plan.fails = () => error;

      const outcome = await settled(() =>
        result.current.search('stew', DEFAULT_FILTERS),
      );

      expect(outcome).toEqual({ status: 'failed', failure });
      expect(result.current.rows).toEqual([]);
      expect(result.current.waitingForApi).toBe(false);
    },
  );

  it('keeps the rows it shows when a later page fails', async () => {
    const { searched, link, plan } = network(() =>
      page([held('r-1', 'First')], { after: 'cursor-1', more: true }),
    );
    plan.fails = variables =>
      variables.after === 'cursor-1' ? new Error('boom') : null;
    const { result } = renderSearch(link);
    await settled(() => result.current.search('stew', DEFAULT_FILTERS));

    await settled(() => result.current.loadMore());

    expect(searched).toHaveLength(2);
    expect(listed(result.current.rows)).toEqual(['recipe r-1']);
    expect(result.current.loadingMore).toBe(false);
  });

  it('searches by ingredients: one page of what they make, named as the API counts them', async () => {
    const { server, link } = network(() => page([]));
    server.answers(CatalogRecipesByIngredientsDocument, {
      catalogRecipesByIngredients: {
        matches: [
          {
            usedIngredientCount: 2,
            missedIngredientCount: 1,
            recipe: { providerRecipeId: '42', name: 'Tomato pasta' },
          },
        ],
        catalogAvailable: true,
      },
    });
    const { result } = renderSearch(link);
    const names = [
      'Beans, black',
      ...Array.from({ length: 24 }, (_, i) => `item-${i}`),
    ];

    const outcome = await settled(() =>
      result.current.searchByIngredients(names),
    );

    expect(outcome).toEqual({ status: 'shown', partial: false });
    const [sent] = server.requestsFor(CatalogRecipesByIngredientsDocument);
    expect(sent).toEqual({
      ingredients: [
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
    expect(result.current.hasMore).toBe(false);
  });

  it('asks for no more on scroll after a page the catalog cut short', async () => {
    const { searched, link } = network(threePagesCutShort);
    const { result } = renderSearch(link);
    await stewToItsThirdPage(result);
    expect(result.current.hasMore).toBe(false);

    await settled(() => result.current.loadMore());

    expect(searched).toHaveLength(3);
  });

  it('goes on from where the catalog stopped on a pull, keeping the rows shown', async () => {
    const { searched, link } = network(threePagesCutShort);
    const { result } = renderSearch(link);
    await stewToItsThirdPage(result);

    const outcome = await settled(() => result.current.retry(DEFAULT_FILTERS));

    expect(searched[3]).toMatchObject({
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
    const { searched, link, plan } = network(threePagesCutShort);
    const { result } = renderSearch(link);
    await stewToItsThirdPage(result);
    plan.fails = variables =>
      variables.after === 'cursor-3'
        ? refusal(TopLevelErrorCode.ValidationFailed)
        : null;

    await settled(() => result.current.retry(DEFAULT_FILTERS));

    expect(searched.map(sent => sent.after)).toEqual([
      null,
      'cursor-1',
      'cursor-2',
      'cursor-3',
      null,
    ]);
    expect(listed(result.current.rows)).toEqual(['recipe r-1']);
  });

  it('asks the API again for the last search on a pull, an ingredient search included', async () => {
    const { server, searched, link } = network(() =>
      page([held('r-1', 'Lentil stew')]),
    );
    server.answers(CatalogRecipesByIngredientsDocument, {
      catalogRecipesByIngredients: { matches: [], catalogAvailable: true },
    });
    const { result } = renderSearch(link);

    await settled(() => result.current.searchByIngredients(['Tomato']));
    await settled(() => result.current.retry(DEFAULT_FILTERS));
    expect(server.requestsFor(CatalogRecipesByIngredientsDocument)).toEqual([
      { ingredients: ['tomato'], first: 25 },
      { ingredients: ['tomato'], first: 25 },
    ]);

    await settled(() => result.current.search('lentil', DEFAULT_FILTERS));
    await settled(() =>
      result.current.retry({ ...DEFAULT_FILTERS, diet: [Diet.Vegan] }),
    );
    expect(searched).toEqual([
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
    const { link } = network(() =>
      page([held('r-1', 'Lentil stew'), held('r-2', 'Red lentil dal')]),
    );
    const { result } = renderSearch(link, [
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
    const { link } = network(() =>
      page([held('r-1', 'Lentil stew'), hit('716429', 'Lentil soup')]),
    );
    const { result } = renderSearch(link, [aRemovedRecipe('r-1')]);

    await settled(() => result.current.search('lentil', DEFAULT_FILTERS));

    expect(listed(result.current.rows)).toEqual(['catalog 716429']);
  });
});
