/**
 * What the INSTALLED Apollo Client's `clearStore` does to work in flight, by
 * driving the client: a query fails with the error `isStoreResetCancellation`
 * knows, and a mutation lands.
 */
import {
  ApolloClient,
  ApolloLink,
  InMemoryCache,
  Observable,
  gql,
} from '@apollo/client';
import { loadErrorMessages, setErrorMessageHandler } from '@apollo/client/dev';
import { InvariantError } from '@apollo/client/utilities/invariant';
import { APOLLO_DEFAULT_OPTIONS } from '#apollo/defaultOptions';
import { isStoreResetCancellation } from '#utils/errors/libraryErrorMessages';

/** The error a query still in flight when the store clears fails with. */
const storeResetError = async (): Promise<unknown> => {
  const client = new ApolloClient({
    cache: new InMemoryCache(),
    // Never answers, so the query is still in flight when the store clears.
    link: new ApolloLink(() => new Observable(() => {})),
    defaultOptions: APOLLO_DEFAULT_OPTIONS,
  });
  const pending = client
    .query({
      query: gql`
        query Probe {
          probe
        }
      `,
      fetchPolicy: 'network-only',
    })
    .then(
      () => undefined,
      (rejection: unknown) => rejection,
    );
  await client.clearStore();
  return pending;
};

describe('clearStore under an in-flight mutation', () => {
  it('lets it land, in the cleared cache too', async () => {
    let answer = () => {};
    const client = new ApolloClient({
      cache: new InMemoryCache(),
      link: new ApolloLink(
        () =>
          new Observable(observer => {
            answer = () => {
              observer.next({
                data: { rename: { __typename: 'Probe', id: '1', name: 'new' } },
              });
              observer.complete();
            };
          }),
      ),
      defaultOptions: APOLLO_DEFAULT_OPTIONS,
    });
    const sent = client.mutate({
      mutation: gql`
        mutation Rename {
          rename {
            id
            name
          }
        }
      `,
    });

    await client.clearStore();
    answer();

    expect(await sent).toMatchObject({ data: { rename: { name: 'new' } } });
    expect(client.cache.extract()).toMatchObject({
      'Probe:1': { name: 'new' },
    });
  });
});

describe('clearStore under an in-flight query', () => {
  afterEach(() => {
    loadErrorMessages();
  });

  it('is a store-reset cancellation in a development build', async () => {
    const error = await storeResetError();

    expect(error).toBeInstanceOf(InvariantError);
    expect(
      isStoreResetCancellation(error instanceof Error ? error : undefined),
    ).toBe(true);
  });

  // A release build ships no message text: with no handler answering, Apollo
  // throws a go.apollo.dev URL carrying the message NUMBER this predicate pins.
  it('is a store-reset cancellation in a release build', async () => {
    setErrorMessageHandler(() => undefined);
    const error = await storeResetError();

    expect(error instanceof Error ? error.message : '').toContain(
      'go.apollo.dev/c/err#',
    );
    expect(
      isStoreResetCancellation(error instanceof Error ? error : undefined),
    ).toBe(true);
  });

  it('is not any other Apollo invariant', () => {
    expect(
      isStoreResetCancellation(
        new InvariantError(
          `https://go.apollo.dev/c/err#${encodeURIComponent(
            JSON.stringify({ message: 93, args: [] }),
          )}`,
        ),
      ),
    ).toBe(false);
  });
});
