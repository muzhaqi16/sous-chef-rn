/**
 * Pins `socketCloseOf` to the message the INSTALLED `GraphQLWsLink` produces,
 * by driving the link rather than restating its wording.
 */
jest.unmock('graphql-ws');

import { ApolloClient, ApolloLink, InMemoryCache, gql } from '@apollo/client';
import { GraphQLWsLink } from '@apollo/client/link/subscriptions';
import type { Client } from 'graphql-ws';
import { APOLLO_DEFAULT_OPTIONS } from '#apollo/defaultOptions';
import { socketCloseOf } from '#utils/errors/libraryErrorMessages';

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
