import { act } from '@testing-library/react-native';
import { makeCache } from '#apollo/cache';
import {
  recordMock,
  renderHookWithApollo,
  seedQuery,
  type MockDataFor,
  type MockedResponse,
} from '#/test-utils/apolloMockProvider';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import { useServerRecipeSuggestions } from '../useServerRecipeSuggestions';
import { RecipeSuggestionsDocument } from '../useServerRecipeSuggestions.generated';
import { getI18n } from '#i18n/config';
import { toDisplayItems } from '#features/recipes/screens/recipeDisplayItems';
import type { RecipeRow } from '#features/recipes/utils/recipeRows';
import { useStore } from '#store';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { landPantry } from '#/test-utils/fixtures/pantryFixtures';

jest.mock('#hooks/app/useToday', () => ({
  useToday: () => '2026-10-14',
}));

// The cards as the list shows them, in the copy of en.json.
const shown = (rows: RecipeRow[]) =>
  toDisplayItems(rows, getI18n().t, new Set());

type Suggestion = NonNullable<
  NonNullable<
    MockDataFor<typeof RecipeSuggestionsDocument>['recipeSuggestions']
  >[number]
>;

const stackId = (recipeId: string, index: number) =>
  `stack-${recipeId}-${index}`;

// `expiringStacks` is stated even when empty: left out, the SDL fills entries.
// Each is named by the pantry's row, which the suite holds.
const suggestion = (
  id: string,
  coverage: number,
  expiring: string[] = [],
): Suggestion => {
  if (expiring.length > 0) {
    landPantry({
      id: 'pantry-1',
      items: expiring.map((itemName, index) => ({
        id: stackId(id, index),
        itemName,
      })),
    });
  }
  return {
    coverage,
    expiringStacks: expiring.map((_, index) => ({ id: stackId(id, index) })),
    recipe: { id },
  };
};

const suggestionsMock = (ranked: Suggestion[]) =>
  recordMock(RecipeSuggestionsDocument, {
    data: { recipeSuggestions: ranked },
    maxUsageCount: Number.POSITIVE_INFINITY,
  });

const renderSuggestions = (operationMocks: MockedResponse[], enabled = true) =>
  renderHookWithApollo(() => useServerRecipeSuggestions(enabled), {
    operationMocks,
  });

/** A ranking the server gives for one home only. */
const homeRanking = (
  homeId: string,
  ranked: Suggestion[],
  options: { held?: boolean } = {},
) =>
  recordMock(RecipeSuggestionsDocument, {
    data: { recipeSuggestions: ranked },
    match: vars => vars.homeId === homeId,
    maxUsageCount: Number.POSITIVE_INFINITY,
    ...options,
  });

const ids = (rows: RecipeRow[]) => shown(rows).map(item => item.id);

holdListsInReplica();

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

beforeEach(() => {
  useStore.setState({ selectedHomeId: null });
});

describe('useServerRecipeSuggestions per home', () => {
  it("asks for the selected home's ranking", async () => {
    useStore.setState({ selectedHomeId: 'home-a' });
    const homeA = homeRanking('home-a', [suggestion('r-a', 90)]);
    const { result } = renderSuggestions([homeA.mock]);

    await drainTimers();
    expect(result.current.rows).toHaveLength(1);

    expect(homeA.fired[0]).toEqual({
      first: 20,
      today: '2026-10-14',
      homeId: 'home-a',
      excludeDietaryConflicts: true,
    });
  });

  it('asks for every pantry the user may view when no home is selected', async () => {
    const suggestions = suggestionsMock([suggestion('r-1', 50)]);
    const { result } = renderSuggestions([suggestions.mock]);

    await drainTimers();
    expect(result.current.rows).toHaveLength(1);

    expect(suggestions.fired[0]?.homeId).toBeUndefined();
  });

  it("shows the new home's ranking after a switch, never the old one's meanwhile", async () => {
    useStore.setState({ selectedHomeId: 'home-a' });
    const homeA = homeRanking('home-a', [suggestion('r-a', 90)]);
    const homeB = homeRanking('home-b', [suggestion('r-b', 40)], {
      held: true,
    });
    const { result } = renderSuggestions([homeA.mock, homeB.mock]);
    await drainTimers();
    expect(ids(result.current.rows)).toEqual(['recipe-r-a']);

    act(() => {
      useStore.setState({ selectedHomeId: 'home-b' });
    });

    await drainTimers();
    expect(homeB.fired).toHaveLength(1);
    expect(result.current.rows).toEqual([]);
    expect(result.current.loading).toBe(true);

    act(() => {
      homeB.release();
    });

    await drainTimers();
    expect(ids(result.current.rows)).toEqual(['recipe-r-b']);
  });

  it("shows a home's own cached ranking when switching back offline", async () => {
    useStore.setState({ selectedHomeId: 'home-a' });
    const homeA = recordMock(RecipeSuggestionsDocument, {
      data: { recipeSuggestions: [suggestion('r-a', 90)] },
      match: vars => vars.homeId === 'home-a',
      maxUsageCount: 1,
    });
    const homeAOffline = recordMock(RecipeSuggestionsDocument, {
      error: new Error('network down'),
      match: vars => vars.homeId === 'home-a',
      maxUsageCount: Number.POSITIVE_INFINITY,
    });
    const homeB = homeRanking('home-b', [suggestion('r-b', 40)]);
    const { result } = renderSuggestions([
      homeA.mock,
      homeAOffline.mock,
      homeB.mock,
    ]);
    await drainTimers();
    expect(ids(result.current.rows)).toEqual(['recipe-r-a']);
    act(() => {
      useStore.setState({ selectedHomeId: 'home-b' });
    });
    await drainTimers();
    expect(ids(result.current.rows)).toEqual(['recipe-r-b']);

    act(() => {
      useStore.setState({ selectedHomeId: 'home-a' });
    });

    await drainTimers();
    expect(ids(result.current.rows)).toEqual(['recipe-r-a']);
    expect(result.current.unanswered).toBe(false);
  });

  it("keeps no other home's answer when the new home's ask fails", async () => {
    useStore.setState({ selectedHomeId: 'home-a' });
    const homeA = homeRanking('home-a', [suggestion('r-a', 90)]);
    const refused = recordMock(RecipeSuggestionsDocument, {
      error: new Error('not a member of this home'),
      match: vars => vars.homeId === 'home-gone',
    });
    const { result } = renderSuggestions([homeA.mock, refused.mock]);
    await drainTimers();
    expect(result.current.rows).toHaveLength(1);

    act(() => {
      useStore.setState({ selectedHomeId: 'home-gone' });
    });

    await drainTimers();
    expect(result.current.unanswered).toBe(true);
    expect(result.current.rows).toEqual([]);
  });
});

describe("yesterday's ranking on a new day", () => {
  const cacheHolding = (homeId?: string) => {
    const cache = makeCache();
    seedQuery(cache, {
      query: RecipeSuggestionsDocument,
      variables: {
        first: 20,
        today: '2026-10-13',
        homeId,
        excludeDietaryConflicts: true,
      },
      data: { recipeSuggestions: [suggestion('r-yesterday', 50)] },
    });
    return cache;
  };

  it('shows at once, and one request replaces it', async () => {
    const suggestions = suggestionsMock([suggestion('r-today', 80)]);
    const { result } = renderHookWithApollo(
      () => useServerRecipeSuggestions(true),
      { cache: cacheHolding(), operationMocks: [suggestions.mock] },
    );

    expect(ids(result.current.rows)).toEqual(['recipe-r-yesterday']);

    await drainTimers();

    expect(ids(result.current.rows)).toEqual(['recipe-r-today']);
    expect(suggestions.fired).toEqual([
      { first: 20, today: '2026-10-14', excludeDietaryConflicts: true },
    ]);
  });

  it('stands when the server cannot answer', async () => {
    const failing = recordMock(RecipeSuggestionsDocument, {
      error: new Error('Network request failed'),
    });
    const { result } = renderHookWithApollo(
      () => useServerRecipeSuggestions(true),
      { cache: cacheHolding(), operationMocks: [failing.mock] },
    );

    await drainTimers();

    expect(ids(result.current.rows)).toEqual(['recipe-r-yesterday']);
    expect(result.current.unanswered).toBe(false);
  });

  it("never answers for a home it isn't", async () => {
    useStore.setState({ selectedHomeId: 'home-b' });
    const homeB = homeRanking('home-b', [suggestion('r-b', 40)], {
      held: true,
    });
    const { result } = renderHookWithApollo(
      () => useServerRecipeSuggestions(true),
      { cache: cacheHolding('home-a'), operationMocks: [homeB.mock] },
    );

    expect(result.current.rows).toEqual([]);
  });
});

describe('useServerRecipeSuggestions', () => {
  it("lists the server's suggestions in its order, each opening its recipe", async () => {
    const { result } = renderSuggestions([
      suggestionsMock([suggestion('r-own', 80), suggestion('r-pub', 60)]).mock,
    ]);

    await drainTimers();
    expect(result.current.rows).toHaveLength(2);

    expect(shown(result.current.rows).map(item => item.id)).toEqual([
      'recipe-r-own',
      'recipe-r-pub',
    ]);
    expect(shown(result.current.rows)[0]?.badge?.text).toBe(
      '80% of its ingredients in your pantry',
    );
    expect(result.current.unanswered).toBe(false);
  });

  it("asks for one page, with the device's date", async () => {
    const suggestions = suggestionsMock([suggestion('r-1', 50)]);
    const { result } = renderSuggestions([suggestions.mock]);

    await drainTimers();
    expect(result.current.rows).toHaveLength(1);

    // Every surface asks for screening, so members' shared restrictions count.
    expect(suggestions.fired[0]).toEqual({
      first: 20,
      today: '2026-10-14',
      excludeDietaryConflicts: true,
    });
  });

  it.each([
    {
      name: 'names the stock about to expire that a suggestion uses',
      expiring: ['Spinach'],
      uses: 'Uses Spinach before it expires',
    },
    {
      name: 'names an item once however many of its stacks are expiring',
      expiring: ['milk', 'Milk ', 'eggs'],
      uses: 'Uses milk, eggs before they expire',
    },
  ])('$name', async ({ expiring, uses }) => {
    const { result } = renderSuggestions([
      suggestionsMock([suggestion('r-1', 70, expiring)]).mock,
    ]);

    await drainTimers();
    expect(result.current.rows).toHaveLength(1);

    expect(shown(result.current.rows)[0]?.subtitle).toContain(uses);
  });

  it('asks the server again on refresh', async () => {
    const suggestions = suggestionsMock([suggestion('r-1', 50)]);
    const { result } = renderSuggestions([suggestions.mock]);
    await drainTimers();
    expect(result.current.rows).toHaveLength(1);

    await drained(() => result.current.refresh());

    expect(suggestions.fired).toHaveLength(2);
  });

  it.each([
    {
      name: 'is unanswered when the server suggests nothing',
      answer: () => suggestionsMock([]).mock,
    },
    {
      name: 'is unanswered when the server cannot answer',
      answer: () =>
        recordMock(RecipeSuggestionsDocument, {
          error: new Error('network down'),
        }).mock,
    },
  ])('$name', async ({ answer }) => {
    const { result } = renderSuggestions([answer()]);

    await drainTimers();
    expect(result.current.unanswered).toBe(true);
    expect(result.current.rows).toEqual([]);
  });

  it('keeps its last answer when a later ask fails', async () => {
    const answered = recordMock(RecipeSuggestionsDocument, {
      data: { recipeSuggestions: [suggestion('r-1', 50)] },
      maxUsageCount: 1,
    });
    const failed = recordMock(RecipeSuggestionsDocument, {
      error: new Error('network down'),
    });
    const { result } = renderSuggestions([answered.mock, failed.mock]);
    await drainTimers();
    expect(result.current.rows).toHaveLength(1);

    await drained(() => result.current.refresh());

    expect(failed.fired).toHaveLength(1);
    expect(result.current.rows).toHaveLength(1);
    expect(result.current.unanswered).toBe(false);
  });

  it('asks for nothing when switched off', () => {
    const suggestions = suggestionsMock([suggestion('r-1', 50)]);
    const { result } = renderSuggestions([suggestions.mock], false);

    expect(suggestions.fired).toEqual([]);
    expect(result.current).toMatchObject({
      rows: [],
      loading: false,
      unanswered: false,
    });
  });
});
