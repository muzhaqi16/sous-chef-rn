import {
  recordMock,
  renderHookWithApollo,
  seedCache,
  type MockDataFor,
} from '#/test-utils/apolloMockProvider';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import {
  GetShoppingListItemsFilteredDocument,
  UpdateShoppingListDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import { UseUpdateShoppingList_ListFragmentDoc } from '../useUpdateShoppingList.generated';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { useUpdateShoppingList } from '../useUpdateShoppingList';
import { useShoppingListBudget } from '../useShoppingListBudget';
import { ApolloClient } from '@apollo/client';
import { ListSavingsDocument } from '#features/shoppingList/hooks/useListSavings.generated';
import type { Money } from '#domain/money';
import { money } from '#/test-utils/fixtures/money';

const LIST = {
  __typename: 'ShoppingList',
  id: 'list-1',
  name: 'Groceries',
  isDefault: false,
  status: 'ACTIVE',
  isCompleted: false,
  completedShopDate: null,
  budgetAmount: null,
  currency: 'USD',
  targetStore: null,
  version: 1,
  updatedAt: '2026-01-01T00:00:00Z',
};

const seedList = () => seedCache([LIST]);

const readName = (cache: ReturnType<typeof seedCache>) =>
  cache.readFragment<{ name: string }>({
    id: cache.identify({ __typename: 'ShoppingList', id: 'list-1' }),
    fragment: UseUpdateShoppingList_ListFragmentDoc,
    fragmentName: 'useUpdateShoppingList_list',
    optimistic: true,
  })?.name;

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useUpdateShoppingList', () => {
  it('writes the rename PERMANENTLY before the mutation settles; a queued (null) result keeps it and resolves null', async () => {
    const cache = seedList();
    const { result } = renderHookWithApollo(
      () => useUpdateShoppingList('Failed to save'),
      {
        cache,
        operationMocks: [
          {
            request: {
              query: UpdateShoppingListDocument,
              variables: () => true,
            },
            // Offline-queued signature: top-level field null, no error.
            result: { data: { updateShoppingList: null } },
          },
        ],
      },
    );

    let resolved: unknown = 'unset';
    await drained(async () => {
      const promise = result.current.updateShoppingList('list-1', {
        name: 'Weekly Run',
      });
      // Synchronous permanent write — visible before the mutation settles.
      expect(readName(cache)).toBe('Weekly Run');
      resolved = await promise;
    });

    expect(resolved).toBeNull();
    expect(readName(cache)).toBe('Weekly Run');
  });

  it('restores the snapshot and throws localized copy on a rejection', async () => {
    const cache = seedList();
    const { result } = renderHookWithApollo(
      () => useUpdateShoppingList('Failed to save'),
      {
        cache,
        operationMocks: [
          {
            request: {
              query: UpdateShoppingListDocument,
              variables: () => true,
            },
            result: {
              data: {
                updateShoppingList: {
                  __typename: 'ValidationError',
                  code: ErrorCode.ValidationFailed,
                  message: 'Name too long',
                  issues: [{ path: 'name' }],
                },
              },
            },
          },
        ],
      },
    );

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
    expect(readName(cache)).toBe('Groceries');
  });

  it('returns the server entity on online success', async () => {
    const cache = seedList();
    const { result } = renderHookWithApollo(
      () => useUpdateShoppingList('Failed to save'),
      {
        cache,
        operationMocks: [
          {
            request: {
              query: UpdateShoppingListDocument,
              variables: () => true,
            },
            result: {
              data: {
                updateShoppingList: {
                  __typename: 'UpdateShoppingListPayload',
                  shoppingList: {
                    id: 'list-1',
                    name: 'Weekly Run',
                    isDefault: true,
                    totalItems: 0,
                    completedItems: 0,
                    updatedAt: '2026-01-02T00:00:00Z',
                    ownerships: [],
                  },
                },
              },
            },
          },
        ],
      },
    );

    let updated:
      | Awaited<ReturnType<typeof result.current.updateShoppingList>>
      | undefined;
    updated = await drained(() =>
      result.current.updateShoppingList('list-1', {
        name: 'Weekly Run',
        isDefault: true,
      }),
    );

    expect(updated).toMatchObject({ id: 'list-1', name: 'Weekly Run' });
  });

  it('saves the budget on the same write as the rename, and writes it before the mutation settles', async () => {
    const cache = seedList();
    const update = recordMock(UpdateShoppingListDocument, {
      data: { updateShoppingList: null }, // queued signature
    });
    const { result } = renderHookWithApollo(
      () => useUpdateShoppingList('Failed to save'),
      { cache, operationMocks: [update.mock] },
    );

    await drained(async () => {
      const promise = result.current.updateShoppingList('list-1', {
        name: 'Groceries',
        planning: {
          budgetAmount: { amount: 150, currencyCode: 'USD' },
          currency: 'USD',
        },
      });
      expect(
        cache.readFragment<{ budgetAmount: Money | null }>({
          id: cache.identify({ __typename: 'ShoppingList', id: 'list-1' }),
          fragment: UseUpdateShoppingList_ListFragmentDoc,
          fragmentName: 'useUpdateShoppingList_list',
          optimistic: true,
        })?.budgetAmount,
      ).toEqual(money(150));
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
    const cache = seedList();
    const update = recordMock(UpdateShoppingListDocument, {
      data: { updateShoppingList: null }, // queued signature
    });
    const { result } = renderHookWithApollo(
      () => useUpdateShoppingList('Failed to save'),
      { cache, operationMocks: [update.mock] },
    );
    const readStore = () =>
      cache.readFragment<{ targetStore: { id: string; name: string } | null }>({
        id: cache.identify({ __typename: 'ShoppingList', id: 'list-1' }),
        fragment: UseUpdateShoppingList_ListFragmentDoc,
        fragmentName: 'useUpdateShoppingList_list',
        optimistic: true,
      })?.targetStore;

    await drained(async () => {
      const promise = result.current.updateShoppingList('list-1', {
        name: 'Groceries',
        targetStore: { id: 'store-1', name: 'Costco' },
      });
      expect(readStore()).toMatchObject({ id: 'store-1', name: 'Costco' });
      await promise;
    });
    await drained(() =>
      result.current.updateShoppingList('list-1', {
        name: 'Groceries',
        targetStore: null,
      }),
    );

    expect(readStore()).toBeNull();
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
  // compare against: once the change is applied, both are read again.
  describe('what the store prices', () => {
    const toCostco = { id: 'store-1', name: 'Costco' };
    const saveStore = async (
      result: MockDataFor<typeof UpdateShoppingListDocument>,
    ) => {
      const refetchQueries = jest.spyOn(
        ApolloClient.prototype,
        'refetchQueries',
      );
      const update = recordMock(UpdateShoppingListDocument, { data: result });
      const hook = renderHookWithApollo(
        () => useUpdateShoppingList('Failed to save'),
        { cache: seedList(), operationMocks: [update.mock] },
      );
      await drained(() =>
        hook.result.current.updateShoppingList('list-1', {
          name: 'Groceries',
          targetStore: toCostco,
        }),
      );
      return refetchQueries;
    };

    afterEach(() => jest.restoreAllMocks());

    it('re-reads the lines and the savings once the change is applied', async () => {
      const refetchQueries = await saveStore({
        updateShoppingList: {
          __typename: 'UpdateShoppingListPayload',
          shoppingList: { __typename: 'ShoppingList', id: 'list-1' },
        },
      });

      expect(refetchQueries).toHaveBeenCalledWith({
        include: [GetShoppingListItemsFilteredDocument, ListSavingsDocument],
      });
    });

    it('is not asked while the change waits in the queue', async () => {
      const refetchQueries = await saveStore({ updateShoppingList: null });

      expect(refetchQueries).not.toHaveBeenCalled();
    });
  });

  it("sends the server's bumped version on the next versioned write", async () => {
    const cache = seedCache([{ ...LIST, priceTracking: false }]);
    const update = recordMock(UpdateShoppingListDocument, {
      dataFor: (vars): MockDataFor<typeof UpdateShoppingListDocument> => ({
        updateShoppingList: {
          __typename: 'UpdateShoppingListPayload',
          shoppingList: {
            id: 'list-1',
            version: (vars.input as { version: number }).version + 1,
          },
        },
      }),
    });
    const { result } = renderHookWithApollo(
      () => ({
        ...useUpdateShoppingList('Failed to save'),
        ...useShoppingListBudget(),
      }),
      { cache, operationMocks: [update.mock] },
    );

    await drained(async () => {
      await result.current.updateShoppingList('list-1', { name: 'Weekly Run' });
      await result.current.setPriceTracking('list-1', true);
    });

    expect(
      update.fired.map(vars => (vars.input as { version: number }).version),
    ).toEqual([1, 2]);
  });
});
