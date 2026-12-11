import { ApolloLink } from '@apollo/client';
import { Observable } from 'rxjs';
import { act } from '@testing-library/react-native';
import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import { drainTimers } from '#/test-utils/drainTimers';
import { errorService } from '#services/errorService';
import { FeedPokesDocument } from '#apollo/feed/feed.generated';
import { feedEngine } from '#apollo/feed/feedEngine';
import { clearPositions } from '#replica/feedPositions';
import { operationNameOf } from '#apollo/utils/documentOperation';
import {
  SettledWorkType,
  SyncPokeKind,
  SyncScopeKind,
} from '#graphql/generated/schemaTypes';
import {
  onWorkSettled,
  type SettledWork,
} from '#services/subscriptions/settledWork';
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
  it('asks for homes, pantries, lists, plans, the account, templates, the reference data and recipes, in that order', () => {
    const pokes = recordPokes();

    renderHookWithApollo(() => useChangeFeed('user-1'), {
      operationMocks: [],
      links: [pokes.link],
    });

    const all = [
      SyncScopeKind.Home,
      SyncScopeKind.Pantry,
      SyncScopeKind.ShoppingList,
      SyncScopeKind.MealPlan,
      SyncScopeKind.User,
      SyncScopeKind.MealTemplate,
      SyncScopeKind.Reference,
      SyncScopeKind.Recipe,
    ];
    expect(feedEngine.start).toHaveBeenCalledWith(all);
    expect(pokes.kinds).toContainEqual(all);
  });
});

/** A poke subscription that answers once with `poke`; `sent` resolves after. */
function pokesOnce(poke: Record<string, unknown>): {
  link: ApolloLink;
  sent: Promise<void>;
} {
  let delivered = () => {};
  const sent = new Promise<void>(resolve => {
    delivered = resolve;
  });
  const link = new ApolloLink(
    () =>
      new Observable(observer => {
        observer.next({
          data: {
            mySyncPokes: {
              __typename: 'SyncPoke',
              kind: SyncPokeKind.ScopeChanged,
              scope: null,
              originDeviceId: null,
              originOperationId: null,
              work: null,
              ...poke,
            },
          },
        });
        delivered();
      }),
  );
  return { link, sent };
}

describe('what a poke reaches', () => {
  it('announces work the server finished, and asks the feed for nothing', async () => {
    const settled: SettledWork[] = [];
    const stop = onWorkSettled(work => settled.push(work));
    const pokes = pokesOnce({
      kind: SyncPokeKind.WorkSettled,
      work: {
        __typename: 'SettledWork',
        type: SettledWorkType.ReceiptParse,
        id: 'parse-1',
      },
    });

    renderHookWithApollo(() => useChangeFeed('user-1'), {
      operationMocks: [],
      links: [pokes.link],
    });
    await act(() => pokes.sent);
    stop();

    expect(settled).toEqual([{ kind: 'receiptParse', id: 'parse-1' }]);
    expect(feedEngine.receivePoke).not.toHaveBeenCalled();
  });

  it('hands a change to a scope to the feed', async () => {
    const pokes = pokesOnce({
      scope: {
        __typename: 'SyncScope',
        kind: SyncScopeKind.ShoppingList,
        id: 'list-1',
        cursor: 'c2',
      },
    });

    renderHookWithApollo(() => useChangeFeed('user-1'), {
      operationMocks: [],
      links: [pokes.link],
    });
    await act(() => pokes.sent);

    expect(feedEngine.receivePoke).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: SyncPokeKind.ScopeChanged,
        scope: expect.objectContaining({ id: 'list-1' }),
      }),
    );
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
