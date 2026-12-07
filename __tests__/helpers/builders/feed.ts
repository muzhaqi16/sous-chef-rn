/**
 * What the feed answers, in the shapes its documents take, for a fake server
 * to answer with: what the account reaches (`aFeedScopes`, or `answerReach`
 * on a server), one scope's page of changes (`aFeedPage`) and a scope read
 * whole (`aFeedSnapshot`).
 */
import { FeedScopesDocument } from '#apollo/feed/feed.generated';
import {
  SyncPageStatus,
  type SyncScopeKind,
} from '#graphql/generated/schemaTypes';
import { HELD_CURSOR } from '../listRowSeed';
import type { AnswerOf, EdgeServer } from './edgeServer';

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
