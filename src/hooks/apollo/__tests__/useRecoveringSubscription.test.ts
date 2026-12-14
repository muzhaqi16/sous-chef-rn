import { ApolloLink } from '@apollo/client';
import { skipToken } from '@apollo/client/react';
import { Observable } from 'rxjs';
import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import { drainTimers } from '#/test-utils/drainTimers';
import { FeedPokesDocument } from '#apollo/feed/feed.generated';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { useRecoveringSubscription } from '../useRecoveringSubscription';

/** The first subscription ends the way a close graphql-ws will not re-dial does. */
function closedOnce(): { link: ApolloLink; subscribed: () => number } {
  let count = 0;
  const link = new ApolloLink(
    () =>
      new Observable(observer => {
        count += 1;
        if (count === 1) {
          observer.error(
            new Error('Socket closed with event 4500 Internal server error'),
          );
        }
      }),
  );
  return { link, subscribed: () => count };
}

const variables = { kinds: [SyncScopeKind.Home] };

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('a subscription the transport ended', () => {
  it('is subscribed again', async () => {
    const server = closedOnce();

    renderHookWithApollo(
      () =>
        useRecoveringSubscription(FeedPokesDocument, {
          variables,
          fetchPolicy: 'no-cache',
        }),
      { operationMocks: [], links: [server.link] },
    );
    await drainTimers();

    expect(server.subscribed()).toBe(2);
  });
});

describe('a skipped subscription', () => {
  it('subscribes to nothing', async () => {
    const server = closedOnce();

    renderHookWithApollo(
      () => useRecoveringSubscription(FeedPokesDocument, skipToken),
      { operationMocks: [], links: [server.link] },
    );
    await drainTimers();

    expect(server.subscribed()).toBe(0);
  });
});
