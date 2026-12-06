import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import {
  holdListsInReplica,
  landLines,
  landLists,
  listLine,
  ownShoppingList,
  type ListLine,
} from '#/test-utils/fixtures/shoppingListFixtures';
import { useOpenListLinesFor } from '../useOpenListLinesFor';

const lineFor = (id: string, itemId: string, bought = false): ListLine => ({
  ...listLine(id, itemId, { bought }),
  item: { __typename: 'Item', id: itemId },
});

holdListsInReplica();

describe('useOpenListLinesFor', () => {
  it("reads the list's open lines naming the items, and none bought", () => {
    landLists([ownShoppingList('list-1', 'Weekly')]);
    landLines('list-1', [
      lineFor('line-milk', 'item-milk'),
      lineFor('line-eggs', 'item-eggs', true),
      lineFor('line-soap', 'item-soap'),
    ]);

    const { result } = renderHookWithApollo(
      () => useOpenListLinesFor('list-1', ['item-milk', 'item-eggs']),
      { operationMocks: [] },
    );

    expect(result.current.lines.map(({ id }) => id)).toEqual(['line-milk']);
    expect(result.current.state).toBe('ready');
    expect(result.current.incomplete).toBe(false);
  });

  it('is loading until the feed lands the list', () => {
    const { result } = renderHookWithApollo(
      () => useOpenListLinesFor('list-1', ['item-milk']),
      { operationMocks: [] },
    );

    expect(result.current.state).toBe('loading');
    expect(result.current.lines).toEqual([]);
  });

  it('reads nothing for a receipt naming no items', () => {
    landLists([ownShoppingList('list-1', 'Weekly')]);
    landLines('list-1', [lineFor('line-milk', 'item-milk')]);

    const { result } = renderHookWithApollo(
      () => useOpenListLinesFor('list-1', []),
      { operationMocks: [] },
    );

    expect(result.current.lines).toEqual([]);
    expect(result.current.loading).toBe(false);
  });
});
