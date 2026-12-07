import { renderHook } from '@testing-library/react-native';
import { landListSeed } from '#/test-utils/apolloMockProvider';
import { seedDevice } from '#/test-utils/builders/seed';
import { aListLine, aShoppingList } from '#/test-utils/builders/shoppingList';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import { useShoppingListLines, useShoppingLists } from '../shoppingListData';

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

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('shopping list data', () => {
  it('lists the lists of the ids it holds, in their order', async () => {
    seedDevice(...twoLists());
    const { result } = renderHook(() =>
      useShoppingLists(['list-2', 'list-8', 'list-1']),
    );
    await drainTimers();

    expect(result.current.map(({ id, name }) => [id, name])).toEqual([
      ['list-2', 'Party'],
      ['list-1', 'Groceries'],
    ]);
  });

  it("lists a list's own lines, those to buy first", async () => {
    seedDevice(...twoLists());
    const { result } = renderHook(() => useShoppingListLines('list-1'));
    await drainTimers();

    expect(result.current).toEqual([
      { id: 'line-2', name: 'Milk' },
      { id: 'line-3', name: 'Eggs' },
      { id: 'line-1', name: 'Oats' },
    ]);
  });

  // A column the row never filled (an update added it before the row was
  // read in full) would show what it does not have.
  it('lists no list missing a field it reads', async () => {
    seedDevice();
    landListSeed({ __typename: 'ShoppingList', id: 'list-1', name: 'Mine' });
    landListSeed({
      __typename: 'ShoppingList',
      id: 'list-1',
      priceTracking: null,
    });
    const { result } = renderHook(() => useShoppingLists(['list-1']));
    await drainTimers();

    expect(result.current).toEqual([]);
  });

  it('reads no lines for no list', () => {
    seedDevice(...twoLists());

    expect(renderHook(() => useShoppingListLines(null)).result.current).toEqual(
      [],
    );
  });

  it("keeps a list's lines while another list's line changes", async () => {
    seedDevice(...twoLists());
    const { result, rerender } = renderHook(() =>
      useShoppingListLines('list-1'),
    );
    await drainTimers();
    rerender({});
    const before = result.current;

    await drained(async () => {
      seedDevice(
        aShoppingList({
          id: 'list-2',
          lines: [aListLine({ id: 'line-9', name: 'Pretzels' })],
        }),
      );
      await Promise.resolve();
    });

    expect(result.current).toBe(before);
  });
});
