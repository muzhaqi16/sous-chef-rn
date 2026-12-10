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
  type SyncSnapshotsInput,
} from '#graphql/generated/schemaTypes';
import { isRecord } from '#utils/isRecord';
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
import {
  ReferenceFeedChangesDocument,
  ReferenceFeedSnapshotDocument,
} from '#features/catalog/offline/referenceFeed.generated';
import { completeMockedResponse } from './apolloMockProvider';
import { aFeedPage, aFeedScopes, aFeedSnapshot } from './builders/feed';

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

/** One scope's page of changes, as `aFeedPage` builds it. */
export const page = aFeedPage;

export const fault = (code = 'INTERNAL_SERVER_ERROR', extensions = {}) => ({
  errors: [
    new GraphQLError('Refused', {
      extensions: { code, disposition: 'RETRY', ...extensions },
    }),
  ],
});

type Answer = ApolloLink.Result;

/**
 * A scope's answer is stated alone, as one page of it (`wholeList`); a call
 * naming several gets each one's page in a single batched answer.
 */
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
  referencePull: (input: SyncChangesInput) => Answer;
  referenceSnapshot: (input: SyncSnapshotInput) => Answer;
}

export const listed = (scopes: readonly Scope[], hasNextPage = false) => ({
  data: aFeedScopes(
    scopes.map(scope => ({ kind: KIND, ...scope })),
    { hasNextPage },
  ),
});

export const pulled = (pages: unknown[]) => ({ data: { syncChanges: pages } });

export const wholeList = (
  rows: unknown[],
  overrides: Record<string, unknown> = {},
) => ({ data: aFeedSnapshot(rows, overrides) });

export const pulls: SyncChangesInput[] = [];
export const pantryPulls: SyncChangesInput[] = [];
export const homePulls: SyncChangesInput[] = [];
export const scopeReads: Pick<FeedScopesQueryVariables, 'kinds'>[] = [];
/** Each scope's page a full read asked for. */
export const snapshots: SyncSnapshotInput[] = [];
/** Each full-read call, naming every scope it reads. */
export const snapshotCalls: SyncSnapshotsInput[] = [];

/** Where a batch stopped: each unfinished scope's next page, and its cursor. */
type Resume = Map<string, { after: string; cursor: unknown }>;

const resumeOf = (after: string | null | undefined): Resume | null => {
  if (!after) return null;
  const parsed: unknown = JSON.parse(after);
  return new Map(
    (Array.isArray(parsed) ? parsed : []).flatMap((entry: unknown) =>
      isRecord(entry) &&
      typeof entry.id === 'string' &&
      typeof entry.after === 'string'
        ? [[entry.id, { after: entry.after, cursor: entry.cursor }] as const]
        : [],
    ),
  );
};

/**
 * Answers a batched full read from each scope's own page, as the server
 * does: a scope's cursor on the slot that completes it, an unfinished one
 * resumed on the next call, a refused scope failing the whole call.
 */
const batched =
  (respond: (input: SyncSnapshotInput) => Answer) =>
  ({ input }: { input: SyncSnapshotsInput }): Answer => {
    snapshotCalls.push(input);
    const resume = resumeOf(input.after);
    const parts: Record<string, unknown>[] = [];
    const next: Array<{ id: string; after: string; cursor: unknown }> = [];
    for (const { kind, id } of input.scopes) {
      const resumed = resume?.get(id);
      if (resume && !resumed) continue;
      const scopeInput = {
        kind,
        id,
        first: input.first,
        after: resumed?.after ?? null,
      };
      snapshots.push(scopeInput);
      const answer = respond(scopeInput);
      if (answer.errors || !isRecord(answer.data)) return answer;
      const { status, cursor, endCursor, hasMore, rows } = answer.data;
      const current = status === SyncPageStatus.Current;
      const more = current && hasMore === true;
      const first = resumed ? resumed.cursor : cursor;
      if (more) next.push({ id, after: String(endCursor), cursor: first });
      parts.push({
        __typename: 'SyncScopeSnapshot',
        id,
        status,
        cursor: current && !more ? first : null,
        hasMore: more,
        rows: current && Array.isArray(rows) ? rows : [],
      });
    }
    const hasMore = next.length > 0;
    return {
      data: {
        syncSnapshots: {
          endCursor: hasMore ? JSON.stringify(next) : null,
          hasMore,
          scopes: parts,
        },
      },
    };
  };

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
      mock(
        ListFeedSnapshotDocument,
        batched(server.snapshot ?? (() => wholeList([]))),
      ),
      mock(PantryReplicaChangesDocument, ({ input }) => {
        pantryPulls.push(input);
        return (server.pantryPull ?? (() => pulled([])))(input);
      }),
      mock(
        PantryReplicaSnapshotDocument,
        batched(server.pantrySnapshot ?? (() => wholeList([]))),
      ),
      mock(HomeReplicaChangesDocument, ({ input }) => {
        homePulls.push(input);
        return (server.homePull ?? (() => pulled([])))(input);
      }),
      mock(
        HomeReplicaSnapshotDocument,
        batched(server.homeSnapshot ?? (() => wholeList([]))),
      ),
      mock(MealPlanFeedChangesDocument, ({ input }) =>
        (server.planPull ?? (() => pulled([])))(input),
      ),
      mock(
        MealPlanFeedSnapshotDocument,
        batched(server.planSnapshot ?? (() => wholeList([]))),
      ),
      mock(UserFeedChangesDocument, ({ input }) =>
        (server.accountPull ?? (() => pulled([])))(input),
      ),
      mock(
        UserFeedSnapshotDocument,
        batched(server.accountSnapshot ?? (() => wholeList([]))),
      ),
      mock(RecipeFeedChangesDocument, ({ input }) =>
        (server.recipePull ?? (() => pulled([])))(input),
      ),
      mock(
        RecipeFeedSnapshotDocument,
        batched(server.recipeSnapshot ?? (() => wholeList([]))),
      ),
      mock(ReferenceFeedChangesDocument, ({ input }) =>
        (server.referencePull ?? (() => pulled([])))(input),
      ),
      mock(
        ReferenceFeedSnapshotDocument,
        batched(server.referenceSnapshot ?? (() => wholeList([]))),
      ),
    ]),
  });
}
