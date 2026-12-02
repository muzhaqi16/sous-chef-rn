import { ApolloLink } from '@apollo/client';
import { Observable } from 'rxjs';
import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import { FeedPokesDocument } from '#apollo/feed/feed.generated';
import { feedEngine } from '#apollo/feed/feedEngine';
import { clearPositions, holdPosition } from '#apollo/feed/feedPositions';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { feedKeeps, useChangeFeed } from '../useChangeFeed';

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
  it('asks for lists, pantries and homes', () => {
    const pokes = recordPokes();

    renderHookWithApollo(() => useChangeFeed('user-1'), {
      operationMocks: [],
      links: [pokes.link],
    });

    const all = [
      SyncScopeKind.ShoppingList,
      SyncScopeKind.Pantry,
      SyncScopeKind.Home,
    ];
    expect(feedEngine.start).toHaveBeenCalledWith(all);
    expect(pokes.kinds).toContainEqual(all);
  });
});

describe('whether the feed keeps a home', () => {
  const HOME = 'home-1';
  const hold = () =>
    holdPosition(HOME, {
      kind: SyncScopeKind.Home,
      cursor: 'c',
      snapshotAt: Date.now(),
    });

  it('keeps a home it holds a position for', () => {
    hold();

    expect(feedKeeps(HOME)).toBe(true);
  });

  it('keeps no home it holds no position for', () => {
    expect(feedKeeps(HOME)).toBe(false);
  });
});
