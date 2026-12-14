import { GraphQLError } from 'graphql';
import { makeCache } from '#apollo/cache';
import {
  renderHookWithApollo,
  type MockFor,
} from '#/test-utils/apolloMockProvider';
import { drainTimers } from '#/test-utils/drainTimers';
import { GetItemPurchaseHistoryDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { useItemPurchaseHistory } from '#features/shoppingList/hooks/useItemPurchaseHistory';

// Every hop from `Purchase.purchaseDate` up through `purchasesConnection!` is
// non-null, so one field error nulls `shoppingListItem`.
const failingMock: MockFor<typeof GetItemPurchaseHistoryDocument> = {
  request: { query: GetItemPurchaseHistoryDocument, variables: () => true },
  result: {
    data: { shoppingListItem: null },
    errors: [
      new GraphQLError(
        'Cannot return null for non-nullable field Purchase.purchaseDate.',
      ),
    ],
  },
};

// `shoppingListItem` is the root field the move-to-pantry sheet reads too, and
// the cache persists: written, the null would say the line does not exist.
it('writes no failed history over the line other reads take', async () => {
  jest.useFakeTimers();
  const cache = makeCache();
  const { result } = renderHookWithApollo(() => useItemPurchaseHistory('1'), {
    operationMocks: [failingMock],
    cache,
  });

  await drainTimers();
  jest.useRealTimers();

  expect(result.current.state).toBe('error');
  const rootQuery = cache.extract().ROOT_QUERY ?? {};
  expect(
    Object.keys(rootQuery).filter(field =>
      field.startsWith('shoppingListItem'),
    ),
  ).toEqual([]);
});
