import { makeCache } from '#apollo/cache';
import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import {
  heldList,
  holdListsInReplica,
  landLists,
  type ShoppingListNode,
} from '#/test-utils/fixtures/shoppingListFixtures';
import { attachReplicaForSeeds } from '#/test-utils/listRowSeed';
import { ListStatus } from '#graphql/generated/schemaTypes';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import {
  CompleteShoppingListDocument,
  MarkShoppingListAsActiveDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import { useCompleteShoppingList } from '../useCompleteShoppingList';

holdListsInReplica();

const LIST: ShoppingListNode = {
  __typename: 'ShoppingList',
  id: 'list-1',
  status: ListStatus.Active,
  completedShopDate: null,
  version: 1,
  updatedAt: '2026-01-01T00:00:00Z',
};

const readState = () => heldList('list-1');

/** A client over `list` as the feed landed it, whose writes show in the rows. */
const seedList = (list: ShoppingListNode = LIST) => {
  landLists([list]);
  const cache = makeCache();
  attachReplicaForSeeds(cache);
  return cache;
};

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useCompleteShoppingList', () => {
  it('writes COMPLETED optimistically before settle; a queued (null) result keeps it and returns true', async () => {
    const cache = seedList();
    const { result } = renderHookWithApollo(() => useCompleteShoppingList(), {
      cache,
      operationMocks: [
        {
          request: {
            query: CompleteShoppingListDocument,
            variables: () => true,
          },
          // Offline-queued signature: top-level field null, no error.
          result: { data: { completeShoppingList: null } },
        },
      ],
    });

    let resolved: boolean | undefined;
    await drained(async () => {
      const promise = result.current.completeList('list-1');
      // Synchronous permanent write — visible before the mutation settles.
      expect(readState()?.status).toBe('COMPLETED');
      resolved = await promise;
    });

    expect(resolved).toBe(true);
    expect(readState()?.status).toBe('COMPLETED');
  });

  it('reverts to ACTIVE and returns false on a rejected (union-error) result', async () => {
    const cache = seedList();
    const { result } = renderHookWithApollo(() => useCompleteShoppingList(), {
      cache,
      operationMocks: [
        {
          request: {
            query: CompleteShoppingListDocument,
            variables: () => true,
          },
          result: {
            data: {
              completeShoppingList: {
                __typename: 'ValidationError',
                code: 'VALIDATION_FAILED',
                message: 'nope',
                issues: [{ path: 'id' }],
              },
            },
          },
        },
      ],
    });

    let resolved: boolean | undefined;
    resolved = await drained(() => result.current.completeList('list-1'));

    expect(resolved).toBe(false);
    await drainTimers();
    expect(readState()?.status).toBe('ACTIVE');
  });

  it('reactivate writes ACTIVE optimistically and returns true on success', async () => {
    const cache = seedList({
      ...LIST,
      status: ListStatus.Completed,
      completedShopDate: '2026-01-05T00:00:00Z',
    });
    const { result } = renderHookWithApollo(() => useCompleteShoppingList(), {
      cache,
      operationMocks: [
        {
          request: {
            query: MarkShoppingListAsActiveDocument,
            variables: () => true,
          },
          result: {
            data: {
              markShoppingListAsActive: {
                __typename: 'MarkShoppingListAsActivePayload',
                shoppingList: {
                  id: 'list-1',
                  status: 'ACTIVE',
                  completedShopDate: null,
                  updatedAt: '2026-01-06T00:00:00Z',
                  version: 2,
                },
              },
            },
          },
        },
      ],
    });

    let resolved: boolean | undefined;
    await drained(async () => {
      const promise = result.current.reactivateList('list-1');
      expect(readState()?.status).toBe('ACTIVE');
      resolved = await promise;
    });

    expect(resolved).toBe(true);
    expect(readState()?.completedShopDate).toBeNull();
  });
});
