import { ApolloLink } from '@apollo/client';
import { act } from '@testing-library/react-native';
import { GraphQLError } from 'graphql';
import { Observable } from 'rxjs';
import { makeCache } from '#apollo/cache';
import {
  renderHookWithApollo,
  type MockFor,
} from '#/test-utils/apolloMockProvider';
import { GetItemPurchaseHistoryDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { useItemPurchaseHistory } from '#features/shoppingList/hooks/useItemPurchaseHistory';

// Every hop from `Purchase.purchasedAt` up through `purchasesConnection!` is
// non-null, so one field error nulls `shoppingListItem`.
const failingMock: MockFor<typeof GetItemPurchaseHistoryDocument> = {
  request: { query: GetItemPurchaseHistoryDocument, variables: () => true },
  result: {
    data: { shoppingListItem: null },
    errors: [
      new GraphQLError(
        'Cannot return null for non-nullable field Purchase.purchasedAt.',
      ),
    ],
  },
};

/**
 * Resolves once an answer reaches the client. An answer naming an error ends
 * the read under `errorPolicy: 'none'` before its stream completes, so the
 * operation log never counts it.
 */
function answerDelivered() {
  let delivered: (() => void) | undefined;
  const reached = new Promise<void>(resolve => {
    delivered = resolve;
  });
  const link = new ApolloLink(
    (operation, forward) =>
      new Observable(observer => {
        const subscription = forward(operation).subscribe({
          next: value => {
            observer.next(value);
            delivered?.();
          },
          error: (error: unknown) => {
            observer.error(error);
          },
          complete: () => {
            observer.complete();
          },
        });
        return () => {
          subscription.unsubscribe();
        };
      }),
  );
  return { link, reached };
}

// `shoppingListItem` is the root field the move-to-pantry sheet reads too, and
// the cache persists: written, the null would say the line does not exist.
it('writes no failed history over the line other reads take', async () => {
  const cache = makeCache();
  const answer = answerDelivered();
  const { result } = renderHookWithApollo(() => useItemPurchaseHistory('1'), {
    operationMocks: [failingMock],
    cache,
    links: [answer.link],
  });

  await act(async () => {
    await answer.reached;
  });

  expect(result.current.state).toBe('error');
  const rootQuery = cache.extract().ROOT_QUERY ?? {};
  expect(
    Object.keys(rootQuery).filter(field =>
      field.startsWith('shoppingListItem'),
    ),
  ).toEqual([]);
});
