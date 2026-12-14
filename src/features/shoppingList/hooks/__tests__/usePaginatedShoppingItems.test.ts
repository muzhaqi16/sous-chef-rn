import { act } from '@testing-library/react-native';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { aListLine, aShoppingList } from '#/test-utils/builders/shoppingList';
import { useStore } from '#store';
import { usePaginatedShoppingItems } from '../usePaginatedShoppingItems';

afterEach(() => {
  useStore.setState({ isOnline: true, apiReachable: true });
});

/** `list-1` holding a line to buy and a bought one; `list-2` holding one to buy. */
const twoLists = [
  aShoppingList({
    id: 'list-1',
    lines: [
      aListLine({ id: 'u1', name: 'Milk' }),
      aListLine({ id: 'p1', name: 'Bread', bought: true }),
    ],
  }),
  aShoppingList({
    id: 'list-2',
    lines: [aListLine({ id: 'n1', name: 'Eggs' })],
  }),
];

const idsOf = (items: readonly { id: string }[]) => items.map(item => item.id);

describe('usePaginatedShoppingItems', () => {
  it('reads a held list with no lines as empty, not loading', () => {
    const { result } = renderHookOnDevice(
      () => usePaginatedShoppingItems({ listId: 'list-1' }),
      { seed: [aShoppingList({ id: 'list-1' })] },
    );

    expect(result.current.state.loading).toBe(false);
    expect(result.current.state.unpurchased.items).toEqual([]);
    expect(result.current.state.purchased.items).toEqual([]);
  });

  it.each([
    ['no list', null, false],
    ['a skipped read', 'list-1', true],
  ])('reads nothing for %s', (_, listId, skip) => {
    const { result } = renderHookOnDevice(
      () => usePaginatedShoppingItems({ listId, skip }),
      { seed: twoLists },
    );

    expect(result.current.state.unpurchased.items).toEqual([]);
    expect(result.current.state.purchased.items).toEqual([]);
    expect(result.current.state.error).toBeUndefined();
  });

  it('puts each line on its tab, the whole tab counted', () => {
    const { result } = renderHookOnDevice(
      () => usePaginatedShoppingItems({ listId: 'list-1' }),
      { seed: twoLists },
    );

    const { unpurchased, purchased } = result.current.state;
    expect(idsOf(unpurchased.items)).toEqual(['u1']);
    expect(idsOf(purchased.items)).toEqual(['p1']);
    expect(unpurchased.totalCount).toBe(1);
    expect(unpurchased.hasMore).toBe(false);
  });

  describe('switching lists', () => {
    /** Both lists held, `list-1` shown; `show` shows another. */
    const renderSwitch = () => {
      const shown = { listId: 'list-1' };
      const { result, rerender } = renderHookOnDevice(
        () => usePaginatedShoppingItems({ listId: shown.listId }),
        { seed: twoLists },
      );
      return {
        result,
        show: (listId: string) => {
          shown.listId = listId;
          rerender({});
        },
      };
    };

    it("shows the new list's lines at once, none of the old one's", () => {
      const { result, show } = renderSwitch();
      expect(idsOf(result.current.state.purchased.items)).toEqual(['p1']);

      show('list-2');

      expect(idsOf(result.current.state.unpurchased.items)).toEqual(['n1']);
      expect(result.current.state.purchased.items).toEqual([]);
    });

    // A list it does not hold reads as offline, never as an empty list.
    it('offline, serves no old-list line under a list it does not hold', () => {
      const { result, show } = renderSwitch();
      act(() => {
        useStore.setState({ isOnline: false, apiReachable: false });
      });

      show('list-9');

      expect(result.current.state.error).toBeDefined();
      expect(result.current.state.unpurchased.items).toEqual([]);
      expect(result.current.state.purchased.items).toEqual([]);
    });
  });
});
