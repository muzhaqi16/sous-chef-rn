import { makeCache } from '#apollo/cache';
import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import {
  heldList,
  holdListsInReplica,
  landLists,
} from '#/test-utils/fixtures/shoppingListFixtures';
import { attachReplicaForSeeds } from '#/test-utils/listRowSeed';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import { MarkShoppingListAsDefaultDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { useSetDefaultShoppingList } from '../useSetDefaultShoppingList';

holdListsInReplica();

const readDefault = () => heldList('list-1')?.isDefault;

/** A client over `list-1`, not the default, whose writes show in the rows. */
const seedList = () => {
  landLists([
    {
      __typename: 'ShoppingList',
      id: 'list-1',
      version: 1,
      isDefault: false,
    },
  ]);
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

describe('useSetDefaultShoppingList', () => {
  it('flips isDefault optimistically before settle; a queued (null) result keeps it and returns true', async () => {
    const cache = seedList();
    const { result } = renderHookWithApollo(() => useSetDefaultShoppingList(), {
      cache,
      operationMocks: [
        {
          request: {
            query: MarkShoppingListAsDefaultDocument,
            variables: () => true,
          },
          result: { data: { markShoppingListAsDefault: null } },
        },
      ],
    });

    let resolved: boolean | undefined;
    await drained(async () => {
      const promise = result.current.setAsDefault('list-1');
      expect(readDefault()).toBe(true);
      resolved = await promise;
    });

    expect(resolved).toBe(true);
    expect(readDefault()).toBe(true);
  });

  it('reverts to the prior flag and returns false on a rejection', async () => {
    const cache = seedList();
    const { result } = renderHookWithApollo(() => useSetDefaultShoppingList(), {
      cache,
      operationMocks: [
        {
          request: {
            query: MarkShoppingListAsDefaultDocument,
            variables: () => true,
          },
          result: {
            data: {
              markShoppingListAsDefault: {
                __typename: 'NotFoundError',
                code: 'NOT_FOUND',
                message: 'gone',
                resource: 'ShoppingList',
                resourceId: 'list-1',
              },
            },
          },
        },
      ],
    });

    let resolved: boolean | undefined;
    resolved = await drained(() => result.current.setAsDefault('list-1'));

    expect(resolved).toBe(false);
    await drainTimers();
    expect(readDefault()).toBe(false);
  });
});
