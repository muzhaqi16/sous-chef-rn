import { ApolloClient } from '@apollo/client';
import { makeCache } from '#apollo/cache';
import { feedEngine } from '#apollo/feed/feedEngine';
import {
  recordMock,
  renderHookWithApollo,
  type MockDataFor,
} from '#/test-utils/apolloMockProvider';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import {
  heldList,
  holdListsInReplica,
  landLists,
} from '#/test-utils/fixtures/shoppingListFixtures';
import { attachReplicaForSeeds } from '#/test-utils/listRowSeed';
import { UpdateShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { ListSavingsDocument } from '#features/shoppingList/hooks/useListSavings.generated';
import { ErrorCode, SyncScopeKind } from '#graphql/generated/schemaTypes';
import { useUpdateShoppingList } from '../useUpdateShoppingList';
import { useShoppingListBudget } from '../useShoppingListBudget';
import { money } from '#/test-utils/fixtures/money';

holdListsInReplica();

/** `list-1` as the feed landed it. */
const holdList = () =>
  landLists([
    {
      __typename: 'ShoppingList',
      id: 'list-1',
      name: 'Groceries',
      budgetAmount: null,
      targetStore: null,
      priceTracking: false,
      version: 1,
      updatedAt: '2026-01-01T00:00:00Z',
    },
  ]);

/** The hook over a client whose writes show in the rows. */
const renderUpdate = (mocks: ReturnType<typeof recordMock>[]) => {
  const cache = makeCache();
  attachReplicaForSeeds(cache);
  return renderHookWithApollo(
    () => ({
      ...useUpdateShoppingList('Failed to save'),
      ...useShoppingListBudget(),
    }),
    { cache, operationMocks: mocks.map(each => each.mock) },
  );
};

/** Offline-queued signature: top-level field null, no error. */
const queuedUpdate = () =>
  recordMock(UpdateShoppingListDocument, {
    data: { updateShoppingList: null },
  });

beforeEach(() => {
  jest.useFakeTimers();
  holdList();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useUpdateShoppingList', () => {
  it('writes the rename PERMANENTLY before the mutation settles; a queued (null) result keeps it and resolves null', async () => {
    const { result } = renderUpdate([queuedUpdate()]);

    let resolved: unknown = 'unset';
    await drained(async () => {
      const promise = result.current.updateShoppingList('list-1', {
        name: 'Weekly Run',
      });
      // Visible before the mutation settles.
      expect(heldList('list-1')?.name).toBe('Weekly Run');
      resolved = await promise;
    });

    expect(resolved).toBeNull();
    expect(heldList('list-1')?.name).toBe('Weekly Run');
  });

  it('restores the list and throws localized copy on a rejection', async () => {
    const { result } = renderUpdate([
      recordMock(UpdateShoppingListDocument, {
        data: {
          updateShoppingList: {
            __typename: 'ValidationError',
            code: ErrorCode.ValidationFailed,
            message: 'Name too long',
            issues: [{ path: 'name' }],
          },
        },
      }),
    ]);

    let thrown: unknown;
    await drained(() =>
      result.current
        .updateShoppingList('list-1', { name: 'x'.repeat(500) })
        .catch((error: unknown) => {
          thrown = error;
        }),
    );
    // The caller's copy, never the server's English message.
    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toBe('Failed to save');

    await drainTimers();
    expect(heldList('list-1')?.name).toBe('Groceries');
  });

  it('returns the server entity on online success', async () => {
    const { result } = renderUpdate([
      recordMock(UpdateShoppingListDocument, {
        data: {
          updateShoppingList: {
            __typename: 'UpdateShoppingListPayload',
            shoppingList: {
              __typename: 'ShoppingList',
              id: 'list-1',
              name: 'Weekly Run',
              version: 2,
            },
          },
        },
      }),
    ]);

    const updated = await drained(() =>
      result.current.updateShoppingList('list-1', {
        name: 'Weekly Run',
        isDefault: true,
      }),
    );

    expect(updated).toMatchObject({ id: 'list-1', name: 'Weekly Run' });
    expect(heldList('list-1')?.name).toBe('Weekly Run');
  });

  it('saves the budget on the same write as the rename, and writes it before the mutation settles', async () => {
    const update = queuedUpdate();
    const { result } = renderUpdate([update]);

    await drained(async () => {
      const promise = result.current.updateShoppingList('list-1', {
        name: 'Groceries',
        planning: {
          budgetAmount: { amount: 150, currencyCode: 'USD' },
          currency: 'USD',
        },
      });
      expect(heldList('list-1')?.budgetAmount).toEqual(money(150));
      await promise;
    });

    expect(update.fired).toEqual([
      {
        input: {
          id: 'list-1',
          name: 'Groceries',
          planning: {
            budgetAmount: { amount: 150, currencyCode: 'USD' },
            currency: 'USD',
          },
          version: 1,
        },
      },
    ]);
  });

  // The trip's store is where a ticked line's price is recorded.
  it('sends the store as planning.targetStoreId, shows it by name at once, and clears it with null', async () => {
    const update = queuedUpdate();
    const { result } = renderUpdate([update]);

    await drained(async () => {
      const promise = result.current.updateShoppingList('list-1', {
        name: 'Groceries',
        targetStore: { id: 'store-1', name: 'Costco' },
      });
      expect(heldList('list-1')?.targetStore).toMatchObject({
        id: 'store-1',
        name: 'Costco',
      });
      await promise;
    });
    await drained(() =>
      result.current.updateShoppingList('list-1', {
        name: 'Groceries',
        targetStore: null,
      }),
    );

    expect(heldList('list-1')?.targetStore).toBeNull();
    expect(update.fired).toEqual([
      {
        input: {
          id: 'list-1',
          name: 'Groceries',
          planning: { targetStoreId: 'store-1' },
          version: 1,
        },
      },
      {
        input: {
          id: 'list-1',
          name: 'Groceries',
          planning: { targetStoreId: null },
          version: 1,
        },
      },
    ]);
  });

  // The list's store prices every line's suggestion and is what the savings
  // compare against; the feed reports only the list.
  describe('what the store prices', () => {
    const saveStore = async (
      answer: MockDataFor<typeof UpdateShoppingListDocument>,
    ) => {
      const refetchQueries = jest.spyOn(
        ApolloClient.prototype,
        'refetchQueries',
      );
      const refresh = jest.spyOn(feedEngine, 'refresh');
      const { result } = renderUpdate([
        recordMock(UpdateShoppingListDocument, { data: answer }),
      ]);
      await drained(() =>
        result.current.updateShoppingList('list-1', {
          name: 'Groceries',
          targetStore: { id: 'store-1', name: 'Costco' },
        }),
      );
      return { refetchQueries, refresh };
    };

    afterEach(() => jest.restoreAllMocks());

    it('reads the lines in full and the savings again once the change is applied', async () => {
      const { refetchQueries, refresh } = await saveStore({
        updateShoppingList: {
          __typename: 'UpdateShoppingListPayload',
          shoppingList: { __typename: 'ShoppingList', id: 'list-1' },
        },
      });

      expect(refresh).toHaveBeenCalledWith(
        SyncScopeKind.ShoppingList,
        'list-1',
      );
      expect(refetchQueries).toHaveBeenCalledWith({
        include: [ListSavingsDocument],
      });
    });

    it('is not asked while the change waits in the queue', async () => {
      const { refetchQueries, refresh } = await saveStore({
        updateShoppingList: null,
      });

      expect(refresh).not.toHaveBeenCalled();
      expect(refetchQueries).not.toHaveBeenCalled();
    });
  });

  it("sends the server's bumped version on the next versioned write", async () => {
    const update = recordMock(UpdateShoppingListDocument, {
      dataFor: (vars): MockDataFor<typeof UpdateShoppingListDocument> => ({
        updateShoppingList: {
          __typename: 'UpdateShoppingListPayload',
          shoppingList: {
            __typename: 'ShoppingList',
            id: 'list-1',
            version: (vars.input as { version: number }).version + 1,
          },
        },
      }),
    });
    const { result } = renderUpdate([update]);

    await drained(async () => {
      await result.current.updateShoppingList('list-1', { name: 'Weekly Run' });
      await result.current.setPriceTracking('list-1', true);
    });

    expect(
      update.fired.map(vars => (vars.input as { version: number }).version),
    ).toEqual([1, 2]);
  });
});
