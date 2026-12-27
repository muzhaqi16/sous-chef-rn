import { act, renderHook } from '@testing-library/react-native';
import { landListSeed } from '#/test-utils/scopeRowSeed';
import { seedDevice } from '#/test-utils/builders/seed';
import { aListLine, aShoppingList } from '#/test-utils/builders/shoppingList';
import { heldLinesToBuy, useShoppingLists } from '../shoppingListData';

/** Groceries with oats bought and milk and eggs to buy; Party with crisps. */
const twoLists = () => [
  aShoppingList({
    id: 'list-1',
    name: 'Groceries',
    lines: [
      aListLine({ id: 'line-1', name: 'Oats', bought: true }),
      aListLine({ id: 'line-2', name: 'Milk' }),
      aListLine({ id: 'line-3', name: 'Eggs' }),
    ],
  }),
  aShoppingList({
    id: 'list-2',
    name: 'Party',
    lines: [aListLine({ id: 'line-9', name: 'Crisps' })],
  }),
];

describe('shopping list data', () => {
  it('lists the lists of the ids it holds, in their order', () => {
    seedDevice(...twoLists());
    const { result } = renderHook(() =>
      useShoppingLists(['list-2', 'list-8', 'list-1']),
    );

    expect(result.current.map(({ id, name }) => [id, name])).toEqual([
      ['list-2', 'Party'],
      ['list-1', 'Groceries'],
    ]);
  });

  // A column the row never filled (an update added it before the row was
  // read in full) would show what it does not have.
  it('lists no list, nor line to buy, missing a field it reads', () => {
    seedDevice();
    landListSeed({ __typename: 'ShoppingList', id: 'list-1', name: 'Mine' });
    landListSeed({
      __typename: 'ShoppingList',
      id: 'list-1',
      isPriceTrackingEnabled: null,
    });
    const { result } = renderHook(() => useShoppingLists(['list-1']));

    expect(result.current).toEqual([]);

    act(() => seedDevice(...twoLists()));
    act(() =>
      landListSeed({
        __typename: 'ShoppingListItem',
        id: 'line-2',
        priceEstimate: null,
      }),
    );

    expect(heldLinesToBuy('list-1').map(({ name }) => name)).toEqual(['Eggs']);
  });
});
