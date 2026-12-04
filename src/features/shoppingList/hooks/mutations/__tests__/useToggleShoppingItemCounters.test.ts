/**
 * The list's counters around a toggle, as its row holds them: a refused write
 * drops its layer, so the row shows what the server last said.
 */
import { act } from '@testing-library/react-native';
import { makeCache } from '#apollo/cache';
import type { MockFor } from '#/test-utils/apolloMockProvider';
import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import { attachReplicaForSeeds } from '#/test-utils/listRowSeed';
import {
  heldLineIds,
  heldList,
  holdListsInReplica,
  landLines,
  landLists,
  listLine,
  type ShoppingListNode,
} from '#/test-utils/fixtures/shoppingListFixtures';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { heldReplicaWrites } from '#replica/heldReplica';
import { UpdateShoppingListItemDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { useToggleShoppingItem } from '../useToggleShoppingItem';

jest.mock('#services/errorService');

holdListsInReplica();

const TOTAL = 3;

/** The list, its counters saying `completedItems`. */
const list = (completedItems: number): ShoppingListNode => ({
  __typename: 'ShoppingList',
  id: 'list-1',
  version: 1,
  totalItems: TOTAL,
  completedItems,
  remainingItems: TOTAL - completedItems,
  completionRate: (completedItems / TOTAL) * 100,
});

/** A bought line, under a list whose counters say `completedItems`. */
function holding(completedItems: number) {
  const cache = makeCache();
  landLists([list(completedItems)]);
  landLines('list-1', [
    { ...listLine('item-1', 'Milk', { bought: true }), version: 3 },
  ]);
  // The writes show in the rows, as on the device.
  attachReplicaForSeeds(cache);
  return cache;
}

const counts = () => {
  const held = heldList('list-1');
  return (
    held && {
      totalItems: held.totalItems,
      completedItems: held.completedItems,
      remainingItems: held.remainingItems,
      completionRate: held.completionRate,
    }
  );
};

const refusal: MockFor<typeof UpdateShoppingListItemDocument> = {
  request: {
    query: UpdateShoppingListItemDocument,
    variables: () => true,
  },
  result: {
    data: {
      updateShoppingListItem: {
        __typename: 'ValidationError',
        code: ErrorCode.ValidationFailed,
        message: 'refused',
        issues: [],
      },
    },
  },
};

describe('useToggleShoppingItem counters on a refused toggle', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('puts back the exact counters an un-mark could not lower', async () => {
    // `completedItems: 0` beside a bought line: the un-mark clamps at 0, so
    // reverting it with `+1` would leave the header counting a phantom line.
    const cache = holding(0);
    const before = counts();
    const { result } = renderHookWithApollo(
      () => useToggleShoppingItem({ listId: 'list-1' }),
      { cache, operationMocks: [refusal] },
    );

    await act(async () => {
      await result.current.toggleItem('item-1');
    });

    expect(counts()).toEqual(before);
  });

  it('keeps a counter another write moved while the toggle was in flight', async () => {
    const cache = holding(2);
    const { result } = renderHookWithApollo(
      () => useToggleShoppingItem({ listId: 'list-1' }),
      { cache, operationMocks: [refusal] },
    );

    await act(async () => {
      const pending = result.current.toggleItem('item-1');
      // A collaborator's purchase lands between the local write and the refusal.
      heldReplicaWrites()?.applyServer({
        rows: [{ table: 'shopping_list', row: { ...list(3), version: 2 } }],
      });
      await pending;
    });

    // Dropped, the toggle leaves what the server's side wrote.
    expect(counts()?.completedItems).toBe(3);
  });
});

describe('useToggleShoppingItem recording a purchase', () => {
  it('leaves the counters alone on a line already bought', async () => {
    const cache = holding(1);
    const before = counts();
    const { result } = renderHookWithApollo(
      () => useToggleShoppingItem({ listId: 'list-1' }),
      { cache, operationMocks: [] },
    );

    let pending: Promise<boolean> | undefined;
    act(() => {
      pending = result.current.recordPurchase('item-1', {
        purchasedQuantity: 1,
        purchasedPrice: null,
      });
    });

    expect(counts()).toEqual(before);
    expect(heldLineIds('list-1', true)).toEqual(['item-1']);
    await act(async () => {
      await pending;
    });
  });
});
