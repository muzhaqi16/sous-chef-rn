import { act } from '@testing-library/react-native';
import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import {
  holdListsInReplica,
  landLines,
  landLists,
  listLine,
} from '#/test-utils/fixtures/shoppingListFixtures';
import { useStore } from '#store';
import { usePaginatedShoppingItems } from '../usePaginatedShoppingItems';

holdListsInReplica();

afterEach(() => {
  useStore.setState({ isOnline: true, apiReachable: true });
});

/** `list-1` holding a line to buy and a bought one; `list-2` holding one to buy. */
function holdTwoLists() {
  landLists([
    { __typename: 'ShoppingList', id: 'list-1' },
    { __typename: 'ShoppingList', id: 'list-2' },
  ]);
  landLines('list-1', [
    listLine('u1', 'Milk'),
    listLine('p1', 'Bread', { bought: true }),
  ]);
  landLines('list-2', [listLine('n1', 'Eggs')]);
}

const idsOf = (items: readonly { id: string }[]) => items.map(item => item.id);

describe('usePaginatedShoppingItems', () => {
  it('reads a held list with no lines as empty, not loading', () => {
    landLists([{ __typename: 'ShoppingList', id: 'list-1' }]);

    const { result } = renderHookWithApollo(
      () => usePaginatedShoppingItems({ listId: 'list-1' }),
      { operationMocks: [] },
    );

    expect(result.current.state.loading).toBe(false);
    expect(result.current.state.unpurchased.items).toEqual([]);
    expect(result.current.state.purchased.items).toEqual([]);
  });

  it.each([
    ['no list', null, false],
    ['a skipped read', 'list-1', true],
  ])('reads nothing for %s', (_, listId, skip) => {
    holdTwoLists();

    const { result } = renderHookWithApollo(
      () => usePaginatedShoppingItems({ listId, skip }),
      { operationMocks: [] },
    );

    expect(result.current.state.unpurchased.items).toEqual([]);
    expect(result.current.state.purchased.items).toEqual([]);
    expect(result.current.state.error).toBeUndefined();
  });

  it('puts each line on its tab, the whole tab counted', () => {
    holdTwoLists();

    const { result } = renderHookWithApollo(
      () => usePaginatedShoppingItems({ listId: 'list-1' }),
      { operationMocks: [] },
    );

    const { unpurchased, purchased } = result.current.state;
    expect(idsOf(unpurchased.items)).toEqual(['u1']);
    expect(idsOf(purchased.items)).toEqual(['p1']);
    expect(unpurchased.totalCount).toBe(1);
    expect(unpurchased.hasMore).toBe(false);
  });

  describe('switching lists', () => {
    const renderSwitch = () =>
      renderHookWithApollo(
        ({ listId }: { listId: string }) =>
          usePaginatedShoppingItems({ listId }),
        { operationMocks: [], initialProps: { listId: 'list-1' } },
      );

    it("shows the new list's lines at once, none of the old one's", () => {
      holdTwoLists();
      const { result, rerender } = renderSwitch();
      expect(idsOf(result.current.state.purchased.items)).toEqual(['p1']);

      rerender({ listId: 'list-2' });

      expect(idsOf(result.current.state.unpurchased.items)).toEqual(['n1']);
      expect(result.current.state.purchased.items).toEqual([]);
    });

    // A list it does not hold reads as offline, never as an empty list.
    it('offline, serves no old-list line under a list it does not hold', () => {
      holdTwoLists();
      const { result, rerender } = renderSwitch();
      act(() => {
        useStore.setState({ isOnline: false, apiReachable: false });
      });

      rerender({ listId: 'list-9' });

      expect(result.current.state.error).toBeDefined();
      expect(result.current.state.unpurchased.items).toEqual([]);
      expect(result.current.state.purchased.items).toEqual([]);
    });
  });
});
