import { ApolloClient } from '@apollo/client';
import { MockLink } from '@apollo/client/testing';
import { GraphQLError } from 'graphql';
import { makeCache } from '#apollo/cache';
import { FeedScopesDocument } from '#apollo/feed/feed.generated';
import { APOLLO_DEFAULT_OPTIONS } from '#apollo/defaultOptions';
import { SyncPageStatus, SyncScopeKind } from '#graphql/generated/schemaTypes';
import {
  ListFeedChangesDocument,
  ListFeedSnapshotDocument,
} from '#features/shoppingList/offline/listFeed.generated';
import {
  PantryReplicaChangesDocument,
  PantryReplicaSnapshotDocument,
} from '#features/pantry/offline/pantryReplica.generated';
import {
  HomeReplicaChangesDocument,
  HomeReplicaSnapshotDocument,
} from '#features/home/offline/homeReplica.generated';
import {
  MealPlanFeedChangesDocument,
  MealPlanFeedSnapshotDocument,
} from '#features/mealPlan/offline/mealPlanFeed.generated';
import {
  UserFeedChangesDocument,
  UserFeedSnapshotDocument,
} from '#features/profile/offline/userFeed.generated';
import {
  RecipeFeedChangesDocument,
  RecipeFeedSnapshotDocument,
} from '#features/recipes/offline/recipeFeed.generated';
import { completeMockedResponse } from './apolloMockProvider';

/**
 * A change feed answered from the schema, for a real client with masking on:
 * a row is as complete as the server's, and a test states only what it asserts.
 */
export const LIST = 'list-1';
export const KIND = SyncScopeKind.ShoppingList;

export interface Scope {
  id: string;
  cursor: string;
  /** The list's, unless stated. */
  kind?: SyncScopeKind;
}
interface PullInput {
  input: { scopes: { id: string; cursor: string | null }[] };
}
interface SnapshotInput {
  input: { id: string; after?: string | null };
}

export const line = (id: string, isPurchased = false, listId = LIST) => ({
  __typename: 'ShoppingListItem',
  id,
  version: 1,
  purchaseInfo: { isPurchased },
  shoppingList: { id: listId },
});

export const page = (id: string, overrides: Record<string, unknown> = {}) => ({
  scope: { id },
  status: SyncPageStatus.Current,
  cursor: `${id}-next`,
  hasMore: false,
  changed: [],
  removed: [],
  applied: [],
  ...overrides,
});

export const fault = (code = 'INTERNAL_SERVER_ERROR', extensions = {}) => ({
  errors: [
    new GraphQLError('Refused', {
      extensions: { code, disposition: 'RETRY', ...extensions },
    }),
  ],
});

export interface Server {
  scopes: (after: string | null) => unknown;
  pull: (input: PullInput['input']) => unknown;
  snapshot: (input: SnapshotInput['input']) => unknown;
  pantryPull: (input: PullInput['input']) => unknown;
  pantrySnapshot: (input: SnapshotInput['input']) => unknown;
  homePull: (input: PullInput['input']) => unknown;
  homeSnapshot: (input: SnapshotInput['input']) => unknown;
  planPull: (input: PullInput['input']) => unknown;
  planSnapshot: (input: SnapshotInput['input']) => unknown;
  accountPull: (input: PullInput['input']) => unknown;
  accountSnapshot: (input: SnapshotInput['input']) => unknown;
  recipePull: (input: PullInput['input']) => unknown;
  recipeSnapshot: (input: SnapshotInput['input']) => unknown;
}

export const listed = (scopes: readonly Scope[], hasNextPage = false) => ({
  data: {
    syncScopes: {
      edges: scopes.map(scope => ({ node: { kind: KIND, ...scope } })),
      pageInfo: { hasNextPage, endCursor: hasNextPage ? 'more' : null },
    },
  },
});

export const pulled = (pages: unknown[]) => ({ data: { syncChanges: pages } });

export const wholeList = (
  rows: unknown[],
  overrides: Record<string, unknown> = {},
) => ({
  data: {
    syncSnapshot: {
      status: SyncPageStatus.Current,
      cursor: 'snapshot-cursor',
      endCursor: null,
      hasMore: false,
      rows,
      ...overrides,
    },
  },
});

export const pulls: PullInput['input'][] = [];
export const pantryPulls: PullInput['input'][] = [];
export const homePulls: PullInput['input'][] = [];
export const scopeReads: { kinds?: string[] | null }[] = [];
export const snapshots: SnapshotInput['input'][] = [];

/** Answers from the schema, so a row is as complete as the server's. */
export function clientOver(server: Partial<Server>): ApolloClient {
  const mock = (query: never, respond: (variables: never) => unknown) =>
    completeMockedResponse({
      request: { query, variables: () => true },
      maxUsageCount: Number.POSITIVE_INFINITY,
      result: respond as never,
    });
  return new ApolloClient({
    cache: makeCache(),
    dataMasking: true,
    defaultOptions: APOLLO_DEFAULT_OPTIONS,
    link: new MockLink([
      mock(
        FeedScopesDocument as never,
        ({
          after,
          kinds,
        }: {
          after: string | null;
          kinds?: string[] | null;
        }) => {
          scopeReads.push({ kinds });
          return (server.scopes ?? (() => listed([])))(after ?? null);
        },
      ),
      mock(ListFeedChangesDocument as never, ({ input }: PullInput) => {
        pulls.push(input);
        return (server.pull ?? (() => pulled([])))(input);
      }),
      mock(ListFeedSnapshotDocument as never, ({ input }: SnapshotInput) => {
        snapshots.push(input);
        return (server.snapshot ?? (() => wholeList([])))(input);
      }),
      mock(PantryReplicaChangesDocument as never, ({ input }: PullInput) => {
        pantryPulls.push(input);
        return (server.pantryPull ?? (() => pulled([])))(input);
      }),
      mock(
        PantryReplicaSnapshotDocument as never,
        ({ input }: SnapshotInput) => {
          snapshots.push(input);
          return (server.pantrySnapshot ?? (() => wholeList([])))(input);
        },
      ),
      mock(HomeReplicaChangesDocument as never, ({ input }: PullInput) => {
        homePulls.push(input);
        return (server.homePull ?? (() => pulled([])))(input);
      }),
      mock(HomeReplicaSnapshotDocument as never, ({ input }: SnapshotInput) => {
        snapshots.push(input);
        return (server.homeSnapshot ?? (() => wholeList([])))(input);
      }),
      mock(MealPlanFeedChangesDocument as never, ({ input }: PullInput) =>
        (server.planPull ?? (() => pulled([])))(input),
      ),
      mock(
        MealPlanFeedSnapshotDocument as never,
        ({ input }: SnapshotInput) => {
          snapshots.push(input);
          return (server.planSnapshot ?? (() => wholeList([])))(input);
        },
      ),
      mock(UserFeedChangesDocument as never, ({ input }: PullInput) =>
        (server.accountPull ?? (() => pulled([])))(input),
      ),
      mock(UserFeedSnapshotDocument as never, ({ input }: SnapshotInput) => {
        snapshots.push(input);
        return (server.accountSnapshot ?? (() => wholeList([])))(input);
      }),
      mock(RecipeFeedChangesDocument as never, ({ input }: PullInput) =>
        (server.recipePull ?? (() => pulled([])))(input),
      ),
      mock(RecipeFeedSnapshotDocument as never, ({ input }: SnapshotInput) => {
        snapshots.push(input);
        return (server.recipeSnapshot ?? (() => wholeList([])))(input);
      }),
    ]),
  });
}
