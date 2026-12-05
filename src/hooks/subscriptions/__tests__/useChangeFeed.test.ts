import { ApolloLink } from '@apollo/client';
import { Observable } from 'rxjs';
import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import { drainTimers } from '#/test-utils/drainTimers';
import { errorService } from '#services/errorService';
import { FeedPokesDocument } from '#apollo/feed/feed.generated';
import { feedEngine } from '#apollo/feed/feedEngine';
import { clearPositions } from '#replica/feedPositions';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { useChangeFeed } from '../useChangeFeed';

jest.mock('#apollo/feed/feedEngine', () => ({
  feedEngine: { start: jest.fn(), stop: jest.fn(), receivePoke: jest.fn() },
}));

/** The `kinds` each poke subscription asked for; it never answers. */
function recordPokes(): { link: ApolloLink; kinds: unknown[] } {
  const kinds: unknown[] = [];
  const link = new ApolloLink(operation => {
    if (operation.operationName === operationNameOf(FeedPokesDocument)) {
      kinds.push(operation.variables.kinds);
    }
    return new Observable(() => undefined);
  });
  return { link, kinds };
}

beforeEach(() => {
  clearPositions();
  jest.clearAllMocks();
});

describe('the kinds the feed asks for', () => {
  it('asks for lists, pantries, homes, plans, templates and the account', () => {
    const pokes = recordPokes();

    renderHookWithApollo(() => useChangeFeed('user-1'), {
      operationMocks: [],
      links: [pokes.link],
    });

    const all = [
      SyncScopeKind.ShoppingList,
      SyncScopeKind.Pantry,
      SyncScopeKind.Home,
      SyncScopeKind.MealPlan,
      SyncScopeKind.MealTemplate,
      SyncScopeKind.User,
    ];
    expect(feedEngine.start).toHaveBeenCalledWith(all);
    expect(pokes.kinds).toContainEqual(all);
  });
});

describe('a failure of the live channel', () => {
  // The device's only subscription: refused, it gets no live updates at all.
  it('is reported when the transport did not cause it', async () => {
    jest.useFakeTimers();
    const report = jest.spyOn(errorService, 'reportError').mockImplementation();
    const refusing = new ApolloLink(
      () =>
        new Observable(observer => {
          observer.next({
            errors: [
              {
                message: 'Too many subscriptions',
                extensions: { code: 'SUBSCRIPTION_LIMIT_EXCEEDED' },
              },
            ],
          });
          observer.complete();
        }),
    );

    renderHookWithApollo(() => useChangeFeed('user-1'), {
      operationMocks: [],
      links: [refusing],
    });
    await drainTimers();

    expect(report).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        operation: 'subscriptionError',
        subscription: operationNameOf(FeedPokesDocument),
      }),
    );
    report.mockRestore();
    jest.useRealTimers();
  });
});
