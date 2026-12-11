import { act } from '@testing-library/react-native';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { aListLine, aShoppingList } from '#/test-utils/builders/shoppingList';
import { useShoppingListManagement } from '../useShoppingListManagement';

/** Milk and bread to buy, eggs bought. */
const groceries = aShoppingList({
  id: 'list-1',
  lines: [
    aListLine({ id: 'item-1', name: 'Milk' }),
    aListLine({ id: 'item-2', name: 'Bread' }),
    aListLine({ id: 'item-3', name: 'Eggs', bought: true }),
  ],
});

const onGroceries = () =>
  renderHookOnDevice(() => useShoppingListManagement('list-1'), {
    seed: [groceries],
  }).result;

const idsOf = (items: readonly { id: string }[]) =>
  items.map(item => item.id).sort();

describe('useShoppingListManagement', () => {
  it('puts each line on its tab, and counts each tab', () => {
    const list = onGroceries();

    expect(idsOf(list.current.unpurchasedItems)).toEqual(['item-1', 'item-2']);
    expect(idsOf(list.current.purchasedItems)).toEqual(['item-3']);
    expect(list.current.totalCountUnpurchased).toBe(2);
    expect(list.current.totalCountPurchased).toBe(1);
  });

  it('narrows each tab to a search, its whole lines still at hand', () => {
    const list = onGroceries();

    act(() => {
      list.current.setSearchQuery('mil');
    });

    expect(idsOf(list.current.unpurchasedItems)).toEqual(['item-1']);
    expect(list.current.purchasedItems).toEqual([]);
    expect(idsOf(list.current.rawUnpurchasedItems)).toEqual([
      'item-1',
      'item-2',
    ]);
    expect(idsOf(list.current.rawPurchasedItems)).toEqual(['item-3']);
  });
});
