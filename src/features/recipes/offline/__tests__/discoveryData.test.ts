import { act } from '@testing-library/react-native';
import { makeCache } from '#apollo/cache';
import { createHeldFieldLink } from '#apollo/links/heldFieldLink';
import {
  recordMock,
  renderHookWithApollo,
  seedQuery,
  type MockedResponse,
} from '#/test-utils/apolloMockProvider';
import { operationLog } from '#/test-utils/operationLog';
import {
  CatalogRecipesByIngredientsDocument,
  type CatalogRecipesByIngredientsQuery,
} from '#features/recipes/hooks/useCatalogDiscovery.generated';
import { RecipeSuggestionsDocument } from '#features/recipes/hooks/useServerRecipeSuggestions.generated';
import {
  catalogFetchKey,
  recordCatalogFetch,
  useCatalogFetchTimesStore,
} from '#features/recipes/store/catalogFetchTimes';
import { ExternalSource } from '#graphql/generated/schemaTypes';
import { useStore } from '#store';
import { todayKey } from '#utils/dateUtils';
import { addDaysToKey } from '#domain/dateKey';
import { useCatalogIdeas, useSuggestionsRead } from '../discoveryData';

let log = operationLog();

beforeEach(() => {
  log = operationLog();
  useStore.setState({ selectedHomeId: null });
  useCatalogFetchTimesStore.setState({ fetchedAt: {} });
});

const renderRead = <T>(
  hook: () => T,
  operationMocks: MockedResponse[],
  cache = makeCache(),
) =>
  renderHookWithApollo(hook, {
    operationMocks,
    cache,
    links: [log.link, createHeldFieldLink()],
  });

describe("useSuggestionsRead: yesterday's ranking on a new day", () => {
  const today = todayKey();

  const suggestion = (id: string) => ({
    coveragePercent: 50,
    expiringStacks: [],
    usedIngredients: [],
    recipe: { id },
  });

  const ranked = (homeId: string | undefined, id: string) =>
    recordMock(RecipeSuggestionsDocument, {
      data: { recipeSuggestions: [suggestion(id)] },
      match: variables => variables.homeId === homeId,
      maxUsageCount: Number.POSITIVE_INFINITY,
    });

  const failing = () =>
    recordMock(RecipeSuggestionsDocument, {
      error: new Error('Network request failed'),
      maxUsageCount: Number.POSITIVE_INFINITY,
    });

  const holding = (homeId?: string) => {
    const cache = makeCache();
    seedQuery(cache, {
      query: RecipeSuggestionsDocument,
      variables: {
        first: 20,
        today: addDaysToKey(today, -1),
        homeId,
        shouldExcludeDietaryConflicts: true,
      },
      data: { recipeSuggestions: [suggestion('r-yesterday')] },
    });
    return cache;
  };

  const ids = (read: ReturnType<typeof useSuggestionsRead>) =>
    read.suggestions.map(shown => shown.recipe.id);

  it('shows at once, and one request replaces it', async () => {
    const todays = ranked(undefined, 'r-today');
    const { result } = renderRead(
      () => useSuggestionsRead(true),
      [todays.mock],
      holding(),
    );

    expect(ids(result.current)).toEqual(['r-yesterday']);

    await log.landed(RecipeSuggestionsDocument);

    expect(ids(result.current)).toEqual(['r-today']);
    expect(todays.fired).toEqual([
      { first: 20, today, shouldExcludeDietaryConflicts: true },
    ]);
  });

  it('stands when the server cannot answer', async () => {
    const { result } = renderRead(
      () => useSuggestionsRead(true),
      [failing().mock],
      holding(),
    );

    await log.landed(RecipeSuggestionsDocument);

    expect(ids(result.current)).toEqual(['r-yesterday']);
    expect(result.current.unanswered).toBe(false);
  });

  it("never answers for a home it isn't", () => {
    useStore.setState({ selectedHomeId: 'home-b' });
    const homeB = recordMock(RecipeSuggestionsDocument, {
      data: { recipeSuggestions: [suggestion('r-b')] },
      held: true,
    });
    const { result } = renderRead(
      () => useSuggestionsRead(true),
      [homeB.mock],
      holding('home-a'),
    );

    expect(result.current.suggestions).toEqual([]);
  });

  it("shows a home's own cached ranking when switching back offline", async () => {
    useStore.setState({ selectedHomeId: 'home-a' });
    const homeA = recordMock(RecipeSuggestionsDocument, {
      data: { recipeSuggestions: [suggestion('r-a')] },
      match: variables => variables.homeId === 'home-a',
      maxUsageCount: 1,
    });
    const { result } = renderRead(
      () => useSuggestionsRead(true),
      [homeA.mock, ranked('home-b', 'r-b').mock, failing().mock],
    );
    await log.landed(RecipeSuggestionsDocument);
    act(() => {
      useStore.setState({ selectedHomeId: 'home-b' });
    });
    await log.landed(RecipeSuggestionsDocument, 2);
    expect(ids(result.current)).toEqual(['r-b']);

    act(() => {
      useStore.setState({ selectedHomeId: 'home-a' });
    });
    await log.landed(RecipeSuggestionsDocument, 3);

    expect(ids(result.current)).toEqual(['r-a']);
    expect(result.current.unanswered).toBe(false);
  });
});

describe('useCatalogIdeas: the page the cache holds', () => {
  const VARIABLES = { ingredientNames: ['tomato'], first: 25 };

  type Match =
    CatalogRecipesByIngredientsQuery['catalogRecipesByIngredients']['matches'][number];

  const match = (id: number): Match => ({
    __typename: 'CatalogRecipeMatch',
    usedIngredientCount: 1,
    missedIngredientCount: 0,
    recipe: {
      __typename: 'CatalogRecipeHit',
      provider: ExternalSource.Spoonacular,
      providerRecipeId: String(id),
      name: `Recipe ${id}`,
      imageUrl: null,
      servings: 4,
      totalTimeMinutes: null,
      likes: null,
    },
  });

  const page = (
    count: number,
    isCatalogAvailable = true,
  ): CatalogRecipesByIngredientsQuery => ({
    __typename: 'Query',
    catalogRecipesByIngredients: {
      __typename: 'CatalogRecipeMatches',
      isCatalogAvailable,
      matches: Array.from({ length: count }, (_, index) => match(index + 1)),
    },
  });

  const holding = (count: number, isCatalogAvailable = true) => {
    const cache = makeCache();
    seedQuery(cache, {
      query: CatalogRecipesByIngredientsDocument,
      variables: VARIABLES,
      data: page(count, isCatalogAvailable),
    });
    return cache;
  };

  const answering = (
    count: number,
    { isCatalogAvailable = true, held = false, maxUsageCount = 1 } = {},
  ) =>
    recordMock(CatalogRecipesByIngredientsDocument, {
      data: page(count, isCatalogAvailable),
      held,
      maxUsageCount,
    });

  const fetchedAgo = (ms: number) => {
    recordCatalogFetch(
      catalogFetchKey('catalogRecipesByIngredients', VARIABLES),
      Date.now() - ms,
    );
  };

  const useTomatoIdeas = () => useCatalogIdeas('pantry', ['tomato'], null);

  it('answers from a whole page fetched today, the same page on every render', () => {
    fetchedAgo(0);
    const api = answering(1);
    const { result, rerender } = renderRead(
      useTomatoIdeas,
      [api.mock],
      holding(3),
    );

    const { page: first } = result.current;
    rerender({});

    expect(first?.results).toHaveLength(3);
    expect(result.current.page).toBe(first);
    expect(api.fired).toEqual([]);
  });

  it('asks again, unseen, for a page held from when the catalog was down', async () => {
    const api = answering(2);
    const { result } = renderRead(
      useTomatoIdeas,
      [api.mock],
      holding(0, false),
    );

    await log.landed(CatalogRecipesByIngredientsDocument);

    expect(api.fired).toHaveLength(1);
    expect(result.current.page?.results).toHaveLength(2);
    expect(result.current.failed).toBe(false);
  });

  it('shows a page fetched over a day ago while it asks for a fresh one', async () => {
    fetchedAgo(25 * 60 * 60 * 1000);
    const api = answering(2, { held: true });
    const { result } = renderRead(useTomatoIdeas, [api.mock], holding(3));

    expect(result.current.page?.results).toHaveLength(3);
    expect(result.current.waiting).toBe(false);

    api.release();
    await log.landed(CatalogRecipesByIngredientsDocument);
    expect(result.current.page?.results).toHaveLength(2);
  });

  it('keeps its page, on screen and in the cache, when a refresh comes back without the catalog', async () => {
    const cache = makeCache();
    const { result } = renderRead(
      useTomatoIdeas,
      [
        answering(3).mock,
        answering(0, { isCatalogAvailable: false, maxUsageCount: 1 }).mock,
      ],
      cache,
    );
    await log.landed(CatalogRecipesByIngredientsDocument);

    await act(() => result.current.refetch());

    expect(result.current.page?.results).toHaveLength(3);
    // What the next launch restores.
    expect(
      cache.readQuery({
        query: CatalogRecipesByIngredientsDocument,
        variables: VARIABLES,
      })?.catalogRecipesByIngredients.matches,
    ).toHaveLength(3);
  });
});
