/**
 * What the feed answers, in the shapes its documents take, for a fake server
 * to answer with: what the account reaches (`aFeedScopes`, or `answerReach`
 * on a server), one scope's page of changes (`aFeedPage`) and a scope read
 * whole (`aFeedSnapshot`); and the wait for a read of the reach (`reachRead`).
 */
import { FeedScopesDocument } from '#apollo/feed/feed.generated';
import { SyncPageStatus, SyncScopeKind } from '#graphql/generated/schemaTypes';
import { withDeadline } from '../cacheWaits';
import { HELD_CURSOR, keptPositions } from '../listRowSeed';
import type { AnswerOf, EdgeServer, Received } from './edgeServer';

/** A scope the account reaches. */
export interface ReachedScopeSeed {
  kind: SyncScopeKind;
  id: string;
  /** Its latest position; unstated, the one a seed holds it at: nothing moved. */
  cursor?: string;
}

/**
 * What the account reaches, as `FeedScopes` answers it. A scope the device
 * holds and this leaves out is one the account has left; one at another
 * cursor than the device holds has changes to pull.
 */
export const aFeedScopes = (
  scopes: readonly ReachedScopeSeed[],
  { hasNextPage = false }: { hasNextPage?: boolean } = {},
): AnswerOf<typeof FeedScopesDocument> => ({
  syncScopes: {
    edges: scopes.map(({ kind, id, cursor = HELD_CURSOR }) => ({
      node: { kind, id, cursor },
    })),
    pageInfo: { hasNextPage, endCursor: hasNextPage ? 'more' : null },
  },
});

/**
 * The server answers each read of what the account reaches with `scopes`, so a
 * test outside the data layer states it without naming the feed's document.
 */
export const answerReach = (
  server: EdgeServer,
  ...reach: Parameters<typeof aFeedScopes>
): void => {
  server.answers(FeedScopesDocument, aFeedScopes(...reach));
};

/** The variables of each read of what the account reaches, oldest first. */
export const reachReads = (server: EdgeServer): Record<string, unknown>[] =>
  server.requestsFor(FeedScopesDocument);

/** Each read of a scope in full the server received, oldest first. */
export const snapshotReads = (server: EdgeServer): Received[] =>
  server.received.filter(({ operation }) => operation.endsWith('Snapshot'));

const SCOPE_KINDS: readonly SyncScopeKind[] = Object.values(SyncScopeKind);

/**
 * Until a test states the reach, the server answers each read of it with the
 * scopes of the kinds asked that the device holds as it asks, each at the
 * position it holds: none left, nothing moved.
 */
export const answerHeldReach = (server: EdgeServer): void => {
  server.answersUnstated(FeedScopesDocument, variables => {
    const asked: unknown = variables.kinds;
    return aFeedScopes(
      keptPositions().flatMap(({ id, kind, cursor }) => {
        const known = SCOPE_KINDS.find(scopeKind => scopeKind === kind);
        return known && Array.isArray(asked) && asked.includes(known)
          ? [{ kind: known, id, cursor }]
          : [];
      }),
    );
  });
};

// Loaded at first use, so a suite that never waits on the feed never loads it.
const feed = () =>
  jest.requireActual<typeof import('#apollo/feed/feedEngine')>(
    '#apollo/feed/feedEngine',
  ).feedEngine;

/** Resolves once the feed's pass running now has ended. */
const passEnded = () =>
  withDeadline(
    done => {
      void feed().whenSettled().then(done);
      return () => {};
    },
    () => "the feed's pass did not end: a pull or read it owes is unanswered",
  );

/**
 * Waits for the `nth` read of what the account reaches to be answered and
 * for the feed to act on it: a scope the answer left out is gone, what moved
 * is pulled, a change of reach is announced.
 */
export const reachRead = (server: EdgeServer, nth = 1): Promise<void> =>
  server.answered(FeedScopesDocument, nth, passEnded);

/** One scope's page of changes, as a `*FeedChanges` answer lists it. */
export const aFeedPage = (
  id: string,
  overrides: Record<string, unknown> = {},
) => ({
  scope: { id },
  status: SyncPageStatus.Current,
  cursor: `${id}-next`,
  hasMore: false,
  changed: [],
  removed: [],
  applied: [],
  ...overrides,
});

/** A scope read whole, as a `*FeedSnapshot` answers it. */
export const aFeedSnapshot = (
  rows: unknown[],
  overrides: Record<string, unknown> = {},
) => ({
  syncSnapshot: {
    status: SyncPageStatus.Current,
    cursor: 'snapshot-cursor',
    endCursor: null,
    hasMore: false,
    rows,
    ...overrides,
  },
});
