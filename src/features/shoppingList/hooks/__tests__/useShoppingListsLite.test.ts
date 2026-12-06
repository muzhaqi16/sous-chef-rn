import { act } from '@testing-library/react-native';
import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import {
  holdListsInReplica,
  landLists,
  ownShoppingList,
} from '#/test-utils/fixtures/shoppingListFixtures';
import { useShoppingListsLite } from '../useShoppingListsLite';

holdListsInReplica();

describe('useShoppingListsLite', () => {
  it('lists the lists the device holds', () => {
    landLists([
      ownShoppingList('sl-1', 'Weekly'),
      ownShoppingList('sl-2', 'Party'),
    ]);
    const { result } = renderHookWithApollo(() => useShoppingListsLite(), {
      operationMocks: [],
    });

    expect(result.current.state).toBe('ready');
    expect(result.current.lists.map(list => list.name).sort()).toEqual([
      'Party',
      'Weekly',
    ]);
  });

  it('shows a list the feed lands while it is mounted', () => {
    landLists([ownShoppingList('sl-1', 'Weekly')]);
    const { result } = renderHookWithApollo(() => useShoppingListsLite(), {
      operationMocks: [],
    });

    act(() => {
      landLists([
        ownShoppingList('sl-1', 'Weekly'),
        ownShoppingList('sl-2', 'Party'),
      ]);
    });

    expect(result.current.lists).toHaveLength(2);
  });

  it('calls a read reach with no lists empty', () => {
    landLists([]);
    const { result } = renderHookWithApollo(() => useShoppingListsLite(), {
      operationMocks: [],
    });

    expect(result.current.state).toBe('empty');
  });

  it('is loading, not empty, before the feed has read the lists', () => {
    const { result } = renderHookWithApollo(() => useShoppingListsLite(), {
      operationMocks: [],
    });

    expect(result.current.state).toBe('loading');
  });

  it('returns nothing, and calls it empty, when skipped', () => {
    landLists([ownShoppingList('sl-1', 'Weekly')]);
    const { result } = renderHookWithApollo(
      () => useShoppingListsLite({ skip: true }),
      { operationMocks: [] },
    );

    expect(result.current.lists).toEqual([]);
    expect(result.current.state).toBe('empty');
  });
});
