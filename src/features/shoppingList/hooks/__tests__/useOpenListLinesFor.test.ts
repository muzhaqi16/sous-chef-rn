import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { aListLine, aShoppingList } from '#/test-utils/builders/shoppingList';
import { useOpenListLinesFor } from '../useOpenListLinesFor';

/** Milk and soap to buy, eggs bought, bread bought and stocked, each naming its catalog item. */
const weekly = aShoppingList({
  id: 'list-1',
  name: 'Weekly',
  lines: [
    aListLine({ id: 'line-milk', name: 'Milk', itemId: 'item-milk' }),
    aListLine({
      id: 'line-eggs',
      name: 'Eggs',
      itemId: 'item-eggs',
      bought: true,
    }),
    aListLine({ id: 'line-soap', name: 'Soap', itemId: 'item-soap' }),
    aListLine({
      id: 'line-bread',
      name: 'Bread',
      itemId: 'item-bread',
      bought: true,
      stockedAt: '2026-12-01T10:00:00.000Z',
    }),
  ],
});

describe('useOpenListLinesFor', () => {
  it("reads the list's open lines naming the items, and none bought", () => {
    const { result } = renderHookOnDevice(
      () => useOpenListLinesFor('list-1', ['item-milk', 'item-eggs']),
      { seed: [weekly] },
    );

    expect(result.current.lines.map(({ id }) => id)).toEqual(['line-milk']);
    expect(result.current.state).toBe('ready');
    expect(result.current.incomplete).toBe(false);
  });

  it('reads first the lines bought but not yet stocked, when a purchase settles them', () => {
    const { result } = renderHookOnDevice(
      () =>
        useOpenListLinesFor(
          'list-1',
          ['item-milk', 'item-eggs', 'item-bread'],
          {
            unstocked: true,
          },
        ),
      { seed: [weekly] },
    );

    expect(result.current.lines.map(({ id }) => id)).toEqual([
      'line-eggs',
      'line-milk',
    ]);
  });

  it('is loading until the feed lands the list', () => {
    const { result } = renderHookOnDevice(() =>
      useOpenListLinesFor('list-1', ['item-milk']),
    );

    expect(result.current.state).toBe('loading');
    expect(result.current.lines).toEqual([]);
  });

  it('reads nothing for a receipt naming no items', () => {
    const { result } = renderHookOnDevice(
      () => useOpenListLinesFor('list-1', []),
      { seed: [weekly] },
    );

    expect(result.current.lines).toEqual([]);
    expect(result.current.loading).toBe(false);
  });
});
