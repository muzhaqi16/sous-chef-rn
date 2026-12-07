import { ApolloLink } from '@apollo/client';
import { act } from '@testing-library/react-native';
import { GraphQLError } from 'graphql';
import { Observable } from 'rxjs';
import { makeCache } from '#apollo/cache';
import {
  recordMock,
  renderHookWithApollo,
  type MockFor,
} from '#/test-utils/apolloMockProvider';
import { operationLog } from '#/test-utils/operationLog';
import { RecommendedRecipeDocument } from '../recommendedRecipe.generated';
import { useRecommendedRecipeReading } from '../recommendedRecipeData';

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

// `recipe` is nullable, so a resolver that throws answers null beside its error.
const nullBesideError: MockFor<typeof RecommendedRecipeDocument> = {
  request: { query: RecommendedRecipeDocument, variables: { id: 'r-1' } },
  result: {
    data: { recipe: null },
    errors: [new GraphQLError('Internal error', { path: ['recipe'] })],
  },
};

const offline = recordMock(RecommendedRecipeDocument, {
  error: new Error('Network request failed'),
}).mock;

describe('useRecommendedRecipeReading', () => {
  it('takes a null answered beside an error for a failed read, which a later read offline never finds', async () => {
    const cache = makeCache();
    const answer = answerDelivered();
    const failed = renderHookWithApollo(
      () => useRecommendedRecipeReading('r-1'),
      { operationMocks: [nullBesideError], cache, links: [answer.link] },
    );
    await act(async () => {
      await answer.reached;
    });
    expect(failed.result.current).toEqual({ recipe: undefined, gone: false });
    failed.unmount();

    const log = operationLog();
    const later = renderHookWithApollo(
      () => useRecommendedRecipeReading('r-1'),
      { operationMocks: [offline], cache, links: [log.link] },
    );

    // Kept in the cache, the null would read at once as a recipe that is gone.
    expect(later.result.current.gone).toBe(false);
    await log.landed(RecommendedRecipeDocument);
    expect(later.result.current).toEqual({ recipe: undefined, gone: false });
  });
});
