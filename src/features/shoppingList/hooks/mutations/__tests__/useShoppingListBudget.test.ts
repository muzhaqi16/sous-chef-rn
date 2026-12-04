import {
  renderHookWithApollo,
  seedCache,
} from '#/test-utils/apolloMockProvider';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import { UpdateShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { attachReplicaForSeeds } from '#/test-utils/listRowSeed';
import {
  heldList,
  holdListsInReplica,
  landLists,
} from '#/test-utils/fixtures/shoppingListFixtures';
import { useShoppingListBudget } from '../useShoppingListBudget';

holdListsInReplica();

/** The list the device holds, its writes shown in its row. */
function holdingList() {
  const cache = seedCache([]);
  landLists([
    {
      __typename: 'ShoppingList',
      id: 'list-1',
      budgetAmount: null,
      currency: 'USD',
      priceTracking: false,
      version: 1,
    },
  ]);
  attachReplicaForSeeds(cache);
  return cache;
}

const okMock = () => ({
  request: { query: UpdateShoppingListDocument, variables: () => true },
  result: { data: { updateShoppingList: null } }, // queued signature
});

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useShoppingListBudget', () => {
  it('setPriceTracking flips the flag optimistically and returns true', async () => {
    const cache = holdingList();
    const { result } = renderHookWithApollo(() => useShoppingListBudget(), {
      cache,
      operationMocks: [okMock()],
    });

    let resolved: boolean | undefined;
    await drained(async () => {
      const promise = result.current.setPriceTracking('list-1', true);
      expect(heldList('list-1')?.priceTracking).toBe(true);
      resolved = await promise;
    });

    expect(resolved).toBe(true);
  });

  it('reverts price tracking and returns false on a rejection', async () => {
    const cache = holdingList();
    const { result } = renderHookWithApollo(() => useShoppingListBudget(), {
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
                code: 'VALIDATION_FAILED',
                message: 'price tracking refused',
                issues: [{ path: 'priceTracking' }],
              },
            },
          },
        },
      ],
    });

    let resolved: boolean | undefined;
    resolved = await drained(() =>
      result.current.setPriceTracking('list-1', true),
    );

    expect(resolved).toBe(false);
    await drainTimers();
    expect(heldList('list-1')?.priceTracking).toBe(false);
  });
});
