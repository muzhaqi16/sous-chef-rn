/**
 * Pins that the INSTALLED Apollo delivers a cache write its type policies refuse
 * as a watched query's `InvariantError`, by driving a real client:
 * `useApolloErrorLogger` reports it as an invariant.
 */
import { ApolloClient, ApolloLink, InMemoryCache, gql } from '@apollo/client';
import { InvariantError } from '@apollo/client/utilities/invariant';
import { Observable } from 'rxjs';
import { APOLLO_DEFAULT_OPTIONS } from '#apollo/defaultOptions';

const THING = gql`
  query Thing {
    thing {
      name
    }
  }
`;

// A result can arrive synchronously inside `subscribe`, so the subscription is
// released once the promise settles rather than from the callback.
async function firstError(client: ApolloClient): Promise<unknown> {
  let resolveError: (error: unknown) => void = () => {};
  const error = new Promise<unknown>(resolve => {
    resolveError = resolve;
  });
  const subscription = client
    .watchQuery({ query: THING, fetchPolicy: 'network-only' })
    .subscribe(result => {
      if (result.error) resolveError(result.error);
    });
  const delivered = await error;
  subscription.unsubscribe();
  return delivered;
}

describe('a write the key fields refuse', () => {
  it('reaches the watched query as an InvariantError', async () => {
    const client = new ApolloClient({
      cache: new InMemoryCache({
        typePolicies: { Thing: { keyFields: ['code'] } },
      }),
      link: new ApolloLink(
        () =>
          new Observable(observer => {
            observer.next({
              data: { thing: { __typename: 'Thing', name: 'no code' } },
            });
            observer.complete();
          }),
      ),
      defaultOptions: APOLLO_DEFAULT_OPTIONS,
    });

    await expect(firstError(client)).resolves.toBeInstanceOf(InvariantError);
  });
});
