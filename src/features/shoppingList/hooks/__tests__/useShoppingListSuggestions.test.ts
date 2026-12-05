import { act } from '@testing-library/react-native';
import type { MockFor, MockPart } from '#/test-utils/apolloMockProvider';
import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import { drainTimers } from '#/test-utils/drainTimers';
import { useStore } from '#store';
import {
  GetShoppingListSuggestionsDocument,
  type GetShoppingListSuggestionsQuery,
} from '#features/shoppingList/graphql/shoppingList.generated';
import {
  SuggestionSource,
  SuggestionSurface,
} from '#graphql/generated/schemaTypes';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { DISMISSED_SUGGESTION_TABLE } from '#entities/dismissedSuggestion/dismissalRows.generated';
import { heldReplicaWrites } from '#replica/heldReplica';
import { useShoppingListSuggestions } from '../useShoppingListSuggestions';

jest.mock('#utils/imageUtils', () => ({
  resolveImageUrl: jest.fn(() => null),
}));

jest.mock('#components/atoms/CachedImage', () => ({
  preloadImages: jest.fn(),
}));

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({ isOnline: true, apiReachable: true });
});

interface SuggestionInput {
  id: string;
  source: SuggestionSource;
  itemName?: string;
}

type Suggestion = NonNullable<
  GetShoppingListSuggestionsQuery['shoppingList']
>['suggestions']['recentlyDeleted'][number];

function buildSuggestion(input: SuggestionInput): MockPart<Suggestion> {
  return {
    __typename: 'ShoppingListSuggestion',
    id: input.id,
    itemId: `item-${input.id}`,
    name: input.itemName ?? `Item ${input.id}`,
    category: null,
    imageUrl: null,
    defaultUnitId: null,
  };
}

function buildSuggestionsMock(
  listId: string,
  suggestions: SuggestionInput[],
  limit = 20,
): MockFor<typeof GetShoppingListSuggestionsDocument> {
  // Each input names its section; bucket the flat input.
  const bySource = (source: SuggestionSource) =>
    suggestions.filter(s => s.source === source).map(s => buildSuggestion(s));
  return {
    request: {
      query: GetShoppingListSuggestionsDocument,
      variables: { id: listId, limit },
    },
    result: {
      data: {
        shoppingList: {
          __typename: 'ShoppingList',
          id: listId,
          suggestions: {
            __typename: 'ShoppingListSuggestions',
            recentlyDeleted: bySource(SuggestionSource.RecentlyDeleted),
            frequentlyAdded: bySource(SuggestionSource.FrequentlyAdded),
            popular: bySource(SuggestionSource.Popular),
          },
        },
      },
    },
    maxUsageCount: 10,
  };
}

function buildSuggestionsErrorMock(
  listId: string,
  error: Error,
  limit = 20,
): MockFor<typeof GetShoppingListSuggestionsDocument> {
  return {
    request: {
      query: GetShoppingListSuggestionsDocument,
      variables: { id: listId, limit },
    },
    error,
    maxUsageCount: 10,
  };
}

describe('useShoppingListSuggestions', () => {
  it('is loading before the network resolves', () => {
    const { result } = renderHookWithApollo(
      () => useShoppingListSuggestions({ shoppingListId: 'list-1' }),
      { operationMocks: [buildSuggestionsMock('list-1', [])] },
    );

    expect(result.current.state).toBe('loading');
  });

  it('is empty when the server has no suggestions', async () => {
    const { result } = renderHookWithApollo(
      () => useShoppingListSuggestions({ shoppingListId: 'list-1' }),
      { operationMocks: [buildSuggestionsMock('list-1', [])] },
    );

    await drainTimers();
    expect(result.current.state).toBe('empty');
    expect(result.current.grouped.recentlyDeleted).toEqual([]);
    expect(result.current.grouped.frequentlyAdded).toEqual([]);
    expect(result.current.grouped.popular).toEqual([]);
  });

  it('groups suggestions by source', async () => {
    const { result } = renderHookWithApollo(
      () => useShoppingListSuggestions({ shoppingListId: 'list-1' }),
      {
        operationMocks: [
          buildSuggestionsMock('list-1', [
            {
              id: '1',
              source: SuggestionSource.RecentlyDeleted,
            },
            {
              id: '2',
              source: SuggestionSource.FrequentlyAdded,
            },
            { id: '3', source: SuggestionSource.Popular },
            {
              id: '4',
              source: SuggestionSource.RecentlyDeleted,
            },
          ]),
        ],
      },
    );

    await drainTimers();
    expect(result.current.state).toBe('ready');
    expect(result.current.grouped.recentlyDeleted).toHaveLength(2);
    expect(result.current.grouped.frequentlyAdded).toHaveLength(1);
    expect(result.current.grouped.popular).toHaveLength(1);
  });

  it('is an error, not empty, when the read fails online', async () => {
    const { result } = renderHookWithApollo(
      () => useShoppingListSuggestions({ shoppingListId: 'list-1' }),
      {
        operationMocks: [
          buildSuggestionsErrorMock('list-1', new Error('Network error')),
        ],
      },
    );

    await drainTimers();
    expect(result.current.state).toBe('error');
  });

  it('is offline, not empty, when the server is unreachable and nothing was cached', async () => {
    useStore.setState({ isOnline: false, apiReachable: null });
    const { result } = renderHookWithApollo(
      () => useShoppingListSuggestions({ shoppingListId: 'list-1' }),
      {
        operationMocks: [
          buildSuggestionsErrorMock('list-1', new Error('Network error')),
        ],
      },
    );

    await drainTimers();
    expect(result.current.state).toBe('offline');
  });

  it('retries the read', async () => {
    const { result } = renderHookWithApollo(
      () => useShoppingListSuggestions({ shoppingListId: 'list-1' }),
      {
        operationMocks: [
          {
            ...buildSuggestionsErrorMock('list-1', new Error('Network error')),
            maxUsageCount: 1,
          },
          buildSuggestionsMock('list-1', [
            { id: '1', source: SuggestionSource.Popular },
          ]),
        ],
      },
    );
    await drainTimers();
    expect(result.current.state).toBe('error');

    act(() => {
      result.current.refetch();
    });

    await drainTimers();
    expect(result.current.state).toBe('ready');
  });

  it('does not read without a list id', () => {
    const { result } = renderHookWithApollo(
      () => useShoppingListSuggestions({ shoppingListId: undefined }),
      { operationMocks: [] },
    );

    expect(result.current.state).toBe('empty');
  });
});

describe('useShoppingListSuggestions over held dismissals', () => {
  /** A dismissal the account feed lands, as another device made it. */
  const dismissedElsewhere = (itemId: string, surface: SuggestionSurface) =>
    act(() => {
      heldReplicaWrites()?.applyServer({
        rows: [
          {
            table: DISMISSED_SUGGESTION_TABLE.name,
            row: {
              id: `user:user-1:${itemId}:${surface}`,
              itemId,
              surface,
              createdAt: '2026-12-05T09:00:00Z',
            },
          },
        ],
      });
    });

  const render = async () => {
    const view = renderHookWithApollo(
      () => useShoppingListSuggestions({ shoppingListId: 'list-1' }),
      {
        operationMocks: [
          buildSuggestionsMock('list-1', [
            { id: 'a', source: SuggestionSource.FrequentlyAdded },
            { id: 'b', source: SuggestionSource.Popular },
            { id: 'c', source: SuggestionSource.Popular },
          ]),
        ],
      },
    );
    await drainTimers();
    return view;
  };

  const shown = (view: Awaited<ReturnType<typeof render>>) => {
    const {
      recentlyDeleted = [],
      frequentlyAdded = [],
      popular = [],
    } = view.result.current.grouped;
    return [...recentlyDeleted, ...frequentlyAdded, ...popular].map(
      ({ itemId }) => itemId,
    );
  };

  beforeEach(() => {
    openReplicaForSeeds();
  });

  afterEach(() => {
    dropReplicaForSeeds();
  });

  it('leaves out a dismissal the feed lands, and moves nothing else', async () => {
    const view = await render();
    expect(shown(view)).toEqual(['item-a', 'item-b', 'item-c']);

    dismissedElsewhere('item-b', SuggestionSurface.Shopping);

    expect(shown(view)).toEqual(['item-a', 'item-c']);
  });

  it('keeps a suggestion dismissed only from the pantry', async () => {
    const view = await render();

    dismissedElsewhere('item-b', SuggestionSurface.Pantry);

    expect(shown(view)).toEqual(['item-a', 'item-b', 'item-c']);
  });
});
