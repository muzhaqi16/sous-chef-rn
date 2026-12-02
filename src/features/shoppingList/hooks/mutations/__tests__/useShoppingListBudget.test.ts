import {
  renderHookWithApollo,
  seedCache,
} from '#/test-utils/apolloMockProvider';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import { UpdateShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { UseShoppingListBudget_ListFragmentDoc } from '../useShoppingListBudget.generated';
import { useShoppingListBudget } from '../useShoppingListBudget';

const LIST = {
  __typename: 'ShoppingList',
  id: 'list-1',
  budgetAmount: null,
  currency: 'USD',
  priceTracking: false,
  version: 1,
  updatedAt: '2026-01-01T00:00:00Z',
};

const readBudget = (cache: ReturnType<typeof seedCache>) =>
  cache.readFragment<{ priceTracking: boolean }>({
    id: cache.identify({ __typename: 'ShoppingList', id: 'list-1' }),
    fragment: UseShoppingListBudget_ListFragmentDoc,
    fragmentName: 'useShoppingListBudget_list',
    optimistic: true,
  });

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
    const cache = seedCache([LIST]);
    const { result } = renderHookWithApollo(() => useShoppingListBudget(), {
      cache,
      operationMocks: [okMock()],
    });

    let resolved: boolean | undefined;
    await drained(async () => {
      const promise = result.current.setPriceTracking('list-1', true);
      expect(readBudget(cache)?.priceTracking).toBe(true);
      resolved = await promise;
    });

    expect(resolved).toBe(true);
  });

  it('reverts price tracking and returns false on a rejection', async () => {
    const cache = seedCache([LIST]);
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
    expect(readBudget(cache)?.priceTracking).toBe(false);
  });
});
