import {
  ApolloClient,
  type ApolloLink,
  type OperationVariables,
  type TypedDocumentNode,
} from '@apollo/client';
import { MockLink } from '@apollo/client/testing';
import { GraphQLError } from 'graphql';
import { makeCache } from '#apollo/cache';
import {
  FeedScopesDocument,
  type FeedScopesQueryVariables,
} from '#apollo/feed/feed.generated';
import { APOLLO_DEFAULT_OPTIONS } from '#apollo/defaultOptions';
import {
  SyncPageStatus,
  SyncScopeKind,
  type SyncChangesInput,
  type SyncSnapshotInput,
} from '#graphql/generated/schemaTypes';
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

type Answer = ApolloLink.Result;

export interface Server {
  scopes: (after: string | null) => Answer;
  pull: (input: SyncChangesInput) => Answer;
  snapshot: (input: SyncSnapshotInput) => Answer;
  pantryPull: (input: SyncChangesInput) => Answer;
  pantrySnapshot: (input: SyncSnapshotInput) => Answer;
  homePull: (input: SyncChangesInput) => Answer;
  homeSnapshot: (input: SyncSnapshotInput) => Answer;
  planPull: (input: SyncChangesInput) => Answer;
  planSnapshot: (input: SyncSnapshotInput) => Answer;
  accountPull: (input: SyncChangesInput) => Answer;
  accountSnapshot: (input: SyncSnapshotInput) => Answer;
  recipePull: (input: SyncChangesInput) => Answer;
  recipeSnapshot: (input: SyncSnapshotInput) => Answer;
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

export const pulls: SyncChangesInput[] = [];
export const pantryPulls: SyncChangesInput[] = [];
export const homePulls: SyncChangesInput[] = [];
export const scopeReads: Pick<FeedScopesQueryVariables, 'kinds'>[] = [];
export const snapshots: SyncSnapshotInput[] = [];

const mock = <TData, TVariables extends OperationVariables>(
  query: TypedDocumentNode<TData, TVariables>,
  respond: (variables: TVariables) => Answer,
): MockLink.MockedResponse =>
  completeMockedResponse({
    request: { query, variables: () => true },
    maxUsageCount: Number.POSITIVE_INFINITY,
    result: respond,
  });

/** Answers from the schema, so a row is as complete as the server's. */
export function clientOver(server: Partial<Server>): ApolloClient {
  return new ApolloClient({
    cache: makeCache(),
    dataMasking: true,
    defaultOptions: APOLLO_DEFAULT_OPTIONS,
    link: new MockLink([
      mock(FeedScopesDocument, ({ after, kinds }) => {
        scopeReads.push({ kinds });
        return (server.scopes ?? (() => listed([])))(after ?? null);
      }),
      mock(ListFeedChangesDocument, ({ input }) => {
        pulls.push(input);
        return (server.pull ?? (() => pulled([])))(input);
      }),
      mock(ListFeedSnapshotDocument, ({ input }) => {
        snapshots.push(input);
        return (server.snapshot ?? (() => wholeList([])))(input);
      }),
      mock(PantryReplicaChangesDocument, ({ input }) => {
        pantryPulls.push(input);
        return (server.pantryPull ?? (() => pulled([])))(input);
      }),
      mock(PantryReplicaSnapshotDocument, ({ input }) => {
        snapshots.push(input);
        return (server.pantrySnapshot ?? (() => wholeList([])))(input);
      }),
      mock(HomeReplicaChangesDocument, ({ input }) => {
        homePulls.push(input);
        return (server.homePull ?? (() => pulled([])))(input);
      }),
      mock(HomeReplicaSnapshotDocument, ({ input }) => {
        snapshots.push(input);
        return (server.homeSnapshot ?? (() => wholeList([])))(input);
      }),
      mock(MealPlanFeedChangesDocument, ({ input }) =>
        (server.planPull ?? (() => pulled([])))(input),
      ),
      mock(MealPlanFeedSnapshotDocument, ({ input }) => {
        snapshots.push(input);
        return (server.planSnapshot ?? (() => wholeList([])))(input);
      }),
      mock(UserFeedChangesDocument, ({ input }) =>
        (server.accountPull ?? (() => pulled([])))(input),
      ),
      mock(UserFeedSnapshotDocument, ({ input }) => {
        snapshots.push(input);
        return (server.accountSnapshot ?? (() => wholeList([])))(input);
      }),
      mock(RecipeFeedChangesDocument, ({ input }) =>
        (server.recipePull ?? (() => pulled([])))(input),
      ),
      mock(RecipeFeedSnapshotDocument, ({ input }) => {
        snapshots.push(input);
        return (server.recipeSnapshot ?? (() => wholeList([])))(input);
      }),
    ]),
  });
}
