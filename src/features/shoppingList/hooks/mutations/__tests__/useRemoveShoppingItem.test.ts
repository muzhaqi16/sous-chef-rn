import { act } from '@testing-library/react-native';
import { makeCache } from '#apollo/cache';
import {
  recordMock,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import {
  heldLine,
  heldList,
  holdListsInReplica,
  landLines,
  landLists,
  listLine,
} from '#/test-utils/fixtures/shoppingListFixtures';
import { attachReplicaForSeeds } from '#/test-utils/listRowSeed';
import { useRemoveShoppingItem } from '../useRemoveShoppingItem';
import { RemoveItemFromShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { alertService } from '#services/alertService';
import { ErrorCode } from '#graphql/generated/schemaTypes';

const removeMock = () =>
  recordMock(RemoveItemFromShoppingListDocument, {
    data: {
      removeItemFromShoppingList: {
        __typename: 'RemoveItemFromShoppingListPayload',
      },
    },
  });

const refusalMock = (member: {
  __typename: 'ForbiddenError' | 'NotFoundError';
  code?: ErrorCode;
}) =>
  recordMock(RemoveItemFromShoppingListDocument, {
    data: { removeItemFromShoppingList: member },
  });
const goneMock = () =>
  refusalMock({ __typename: 'NotFoundError', code: ErrorCode.NotFound });

holdListsInReplica();

beforeEach(() => {
  jest.clearAllMocks();
});

/** `list-1` holding `item-1` to buy, with the counts the feed stated. */
const holdList = (counts: {
  totalItems: number;
  completedItems: number;
  remainingItems: number;
}) => {
  landLists([{ __typename: 'ShoppingList', id: 'list-1', ...counts }]);
  landLines('list-1', [listLine('item-1', 'Milk')]);
};

/** The hook over a client whose writes show in the rows. */
const renderRemove = (mocks: ReturnType<typeof recordMock>[]) => {
  const cache = makeCache();
  attachReplicaForSeeds(cache);
  return renderHookWithApollo(
    () => useRemoveShoppingItem({ listId: 'list-1' }),
    { operationMocks: mocks.map(mock => mock.mock), cache },
  );
};

describe('useRemoveShoppingItem', () => {
  it('returns removeItem function', () => {
    const removed = removeMock();
    const { result } = renderHookWithApollo(
      () => useRemoveShoppingItem({ listId: 'list-1' }),
      { operationMocks: [removed.mock] },
    );

    expect(typeof result.current.removeItem).toBe('function');
  });

  it('does nothing when listId is missing', async () => {
    const removed = removeMock();
    const { result } = renderHookWithApollo(
      () => useRemoveShoppingItem({ listId: null }),
      { operationMocks: [removed.mock] },
    );

    await act(async () => {
      await result.current.removeItem('item-1');
    });

    expect(removed.fired).toHaveLength(0);
  });

  describe('a refusal the server returns as data', () => {
    // errorPolicy 'all' resolves a refusal instead of throwing, so `onError`
    // never sees it: the row was already evicted and would stay gone.
    it('restores the row and says so once', async () => {
      const refused = refusalMock({ __typename: 'ForbiddenError' });
      const { result } = renderHookWithApollo(
        () => useRemoveShoppingItem({ listId: 'list-1' }),
        { operationMocks: [refused.mock] },
      );

      let removed: unknown;
      await act(async () => {
        removed = await result.current.removeItem('item-1');
      });

      expect(removed).toBe(false);
      expect(alertService.alert).toHaveBeenCalledTimes(1);
    });

    it('puts the row and the counters back as they were', async () => {
      holdList({ totalItems: 3, completedItems: 1, remainingItems: 2 });
      const { result } = renderRemove([
        refusalMock({ __typename: 'ForbiddenError' }),
      ]);

      await act(async () => {
        await result.current.removeItem('item-1');
      });

      expect(heldLine('item-1')).not.toBeNull();
      expect(heldList('list-1')).toMatchObject({
        totalItems: 3,
        completedItems: 1,
      });
    });

    it('keeps the removal when the row is already gone', async () => {
      const gone = goneMock();
      const { result } = renderHookWithApollo(
        () => useRemoveShoppingItem({ listId: 'list-1' }),
        { operationMocks: [gone.mock] },
      );

      let removed: unknown;
      await act(async () => {
        removed = await result.current.removeItem('item-1');
      });

      expect(removed).toBe(true);
      expect(alertService.alert).not.toHaveBeenCalled();
    });

    it('reports a removal that lost a race to another as done', async () => {
      // Two removals of one line overlap: the second converges on the first,
      // answering success with no line.
      const converged = recordMock(RemoveItemFromShoppingListDocument, {
        data: {
          removeItemFromShoppingList: {
            __typename: 'RemoveItemFromShoppingListPayload',
            shoppingListItem: null,
          },
        },
      });
      const { result } = renderHookWithApollo(
        () => useRemoveShoppingItem({ listId: 'list-1' }),
        { operationMocks: [converged.mock] },
      );

      let removed: unknown;
      await act(async () => {
        removed = await result.current.removeItem('item-1');
      });

      expect(removed).toBe(true);
      expect(alertService.alert).not.toHaveBeenCalled();
    });

    it('reports a landed removal as done', async () => {
      const landed = removeMock();
      const { result } = renderHookWithApollo(
        () => useRemoveShoppingItem({ listId: 'list-1' }),
        { operationMocks: [landed.mock] },
      );

      let removed: unknown;
      await act(async () => {
        removed = await result.current.removeItem('item-1');
      });

      expect(removed).toBe(true);
      expect(alertService.alert).not.toHaveBeenCalled();
    });
  });

  // The answer states no count, so the list keeps the server's last one until
  // the feed reads the removal that got there first.
  it('keeps the row removed when the server no longer holds it', async () => {
    holdList({ totalItems: 3, completedItems: 1, remainingItems: 2 });
    const { result } = renderRemove([goneMock()]);

    await act(async () => {
      await result.current.removeItem('item-1');
    });

    expect(heldLine('item-1')).toBeNull();
    expect(heldList('list-1')).toMatchObject({
      totalItems: 3,
      completedItems: 1,
    });
  });

  it('keeps the row removed with no alert when the removal is queued', async () => {
    holdList({ totalItems: 3, completedItems: 1, remainingItems: 2 });
    const queued = recordMock(RemoveItemFromShoppingListDocument, {
      data: { removeItemFromShoppingList: null },
    });
    const { result } = renderRemove([queued]);

    let removed: unknown;
    await act(async () => {
      removed = await result.current.removeItem('item-1');
    });

    expect(removed).toBe(true);
    expect(alertService.alert).not.toHaveBeenCalled();
    expect(heldLine('item-1')).toBeNull();
    expect(heldList('list-1')).toMatchObject({
      totalItems: 2,
      remainingItems: 1,
    });
  });
});
