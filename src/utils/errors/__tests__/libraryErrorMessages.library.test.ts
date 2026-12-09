/**
 * Pins each message contract to what the INSTALLED library produces, by driving
 * the library rather than restating its wording.
 */
jest.unmock('graphql-ws');

import {
  ApolloClient,
  ApolloLink,
  InMemoryCache,
  Observable,
  gql,
} from '@apollo/client';
import { GraphQLWsLink } from '@apollo/client/link/subscriptions';
import type { Client } from 'graphql-ws';
import { buildSchema, parse, subscribe } from 'graphql';
import { APOLLO_DEFAULT_OPTIONS } from '#apollo/defaultOptions';
import { InvariantError } from '@apollo/client/utilities/invariant';
import { loadErrorMessages, setErrorMessageHandler } from '@apollo/client/dev';
import {
  isNonIterableSubscriptionResolver,
  isStoreResetCancellation,
  socketCloseOf,
} from '../libraryErrorMessages';

/** The error `GraphQLWsLink` emits when its client's sink receives `event`. */
const linkErrorFor = (event: unknown) =>
  new Promise<Error>(resolve => {
    const client: Client = {
      on: () => () => {},
      subscribe: (_payload, sink) => {
        sink.error(event);
        return () => {};
      },
      iterate: () => {
        throw new Error('iterate is not used by GraphQLWsLink');
      },
      terminate: () => {},
      dispose: () => {},
    };
    const apolloClient = new ApolloClient({
      cache: new InMemoryCache(),
      link: ApolloLink.empty(),
      defaultOptions: APOLLO_DEFAULT_OPTIONS,
    });
    ApolloLink.execute(
      new GraphQLWsLink(client),
      {
        query: gql`
          subscription Probe {
            probe
          }
        `,
      },
      { client: apolloClient },
    ).subscribe({ error: resolve });
  });

describe('GraphQLWsLink socket-close message', () => {
  it('carries the close code', async () => {
    const error = await linkErrorFor({
      code: 4403,
      reason: 'Forbidden',
      type: 'close',
    });

    expect(socketCloseOf(error)).toEqual({ code: 4403 });
  });

  it('is bare when the failure had no CloseEvent', async () => {
    // An ErrorEvent: the socket reports CLOSED with no close frame.
    const error = await linkErrorFor({
      target: { readyState: WebSocket.CLOSED },
    });

    expect(socketCloseOf(error)).toEqual({});
  });
});

describe('graphql-js subscribe with a non-iterable resolver', () => {
  it('is recognised', async () => {
    const schema = buildSchema(
      'type Query { ok: Boolean } type Subscription { probe: Boolean }',
    );
    const error = await Promise.resolve()
      .then(() =>
        subscribe({
          schema,
          document: parse('subscription { probe }'),
          rootValue: { probe: () => true },
        }),
      )
      .then(
        () => undefined,
        (rejection: unknown) => rejection,
      );

    expect(error).toBeInstanceOf(Error);
    expect(
      isNonIterableSubscriptionResolver(
        error instanceof Error ? error : undefined,
      ),
    ).toBe(true);
  });
});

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
