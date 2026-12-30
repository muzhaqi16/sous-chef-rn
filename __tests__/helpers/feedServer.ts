import {
  ApolloClient,
  ApolloLink,
  type OperationVariables,
  type TypedDocumentNode,
} from '@apollo/client';
import { MockLink } from '@apollo/client/testing';
import { GraphQLError } from 'graphql';
import { Observable, type Subscription } from 'rxjs';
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
  type SyncScopeInput,
  type SyncSnapshotsInput,
} from '#graphql/generated/schemaTypes';
import { todayKey } from '#utils/dateUtils';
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
  TodaysPlanDocument,
  type TodaysPlanQueryVariables,
} from '#features/mealPlan/offline/todaysPlan.generated';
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

/** One scope's share of a batched full read. */
type ScopeSnapshotInput = SyncScopeInput &
  Pick<SyncSnapshotsInput, 'first' | 'after'>;

/**
 * A scope's answer is stated alone, as one page of it (`wholeList`); a call
 * naming several gets each one's page in a single batched answer.
 */
export interface Server {
  scopes: (after: string | null) => Answer;
  pull: (input: SyncChangesInput) => Answer;
  snapshot: (input: ScopeSnapshotInput) => Answer;
  pantryPull: (input: SyncChangesInput) => Answer;
  pantrySnapshot: (input: ScopeSnapshotInput) => Answer;
  homePull: (input: SyncChangesInput) => Answer;
  homeSnapshot: (input: ScopeSnapshotInput) => Answer;
  planPull: (input: SyncChangesInput) => Answer;
  planSnapshot: (input: ScopeSnapshotInput) => Answer;
  /** The plan covering today, asked for ahead of the reach; none unless stated. */
  todaysPlan: (variables: TodaysPlanQueryVariables) => Answer;
  accountPull: (input: SyncChangesInput) => Answer;
  accountSnapshot: (input: ScopeSnapshotInput) => Answer;
  recipePull: (input: SyncChangesInput) => Answer;
  recipeSnapshot: (input: ScopeSnapshotInput) => Answer;
  referencePull: (input: SyncChangesInput) => Answer;
  referenceSnapshot: (input: ScopeSnapshotInput) => Answer;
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

/** A page of the plan covering today, its meals as given; `next` where more follow. */
export const aPlanToday = (
  id: string,
  meals: readonly Record<string, unknown>[] = [],
  next: string | null = null,
) => ({
  data: {
    currentMealPlan: {
      __typename: 'MealPlan',
      id,
      startsOn: todayKey(),
      endsOn: todayKey(),
      mealPlanItemsConnection: {
        edges: meals.map(meal => ({ node: { mealPlanId: id, ...meal } })),
        pageInfo: { hasNextPage: next !== null, endCursor: next },
      },
    },
  },
});

export const pulls: SyncChangesInput[] = [];
export const pantryPulls: SyncChangesInput[] = [];
export const homePulls: SyncChangesInput[] = [];
export const scopeReads: Pick<FeedScopesQueryVariables, 'kinds'>[] = [];
/** Each scope's page a full read asked for. */
export const snapshots: ScopeSnapshotInput[] = [];
/** Each full-read call, naming every scope it reads. */
export const snapshotCalls: SyncSnapshotsInput[] = [];

/** Each request the client sent, by operation name, oldest first. */
export const sent: string[] = [];
const sentWaiters: Array<{ count: number; resolve: () => void }> = [];
interface HeldRequest {
  name: string;
  /** Resolves once the answer has reached the client. */
  answer: () => Promise<void>;
}
let held: HeldRequest[] | null = null;

/** Forgets what was sent, and stops holding. */
export function resetSent(): void {
  sent.length = 0;
  sentWaiters.length = 0;
  held = null;
}

/** From now, each answer waits for `releaseAnswer`, so a test sees what is asked at once. */
export function holdAnswers(): void {
  held = [];
}

/** Answers the oldest held request whose operation name starts with `name`. */
export function releaseAnswer(name = ''): Promise<void> {
  const at = held?.findIndex(request => request.name.startsWith(name)) ?? -1;
  const [request] = at < 0 ? [] : held?.splice(at, 1) ?? [];
  if (!request) throw new Error(`No held request for ${name}`);
  return request.answer();
}

/** Stops holding, and answers every request held. */
export async function answerHeld(): Promise<void> {
  const waiting = held ?? [];
  held = null;
  await Promise.all(waiting.map(request => request.answer()));
}

/** Resolves once `count` requests have been sent in all. */
export const whenSent = (count: number): Promise<void> =>
  new Promise(resolve => {
    if (sent.length >= count) resolve();
    else sentWaiters.push({ count, resolve });
  });

/**
 * Resolves once the client has sent all it sends without another answer:
 * every promise it waits on has run.
 */
export const sendingSettles = (): Promise<void> =>
  new Promise(resolve => setImmediate(resolve));

/** Records each request, and holds its answer while `holdAnswers` is on. */
const gate = new ApolloLink((operation, forward) => {
  sent.push(operation.operationName ?? '');
  for (const waiter of [...sentWaiters]) {
    if (sent.length < waiter.count) continue;
    sentWaiters.splice(sentWaiters.indexOf(waiter), 1);
    waiter.resolve();
  }
  const queue = held;
  if (!queue) return forward(operation);
  return new Observable(observer => {
    let answering: Subscription | undefined;
    queue.push({
      name: operation.operationName ?? '',
      answer: () =>
        new Promise<void>(delivered => {
          answering = forward(operation).subscribe({
            next: value => observer.next(value),
            error: (error: unknown) => {
              observer.error(error);
              delivered();
            },
            complete: () => {
              observer.complete();
              delivered();
            },
          });
        }),
    });
    return () => answering?.unsubscribe();
  });
});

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
  (respond: (input: ScopeSnapshotInput) => Answer) =>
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

/** What a client gives once the test that made it has ended. */
const afterItsTest = fault('ANSWERED_AFTER_ITS_TEST');

// MockLink answers 20–50 ms after the request, so a read sent as a test ends is
// answered in the next one: only the test that made the client records it.
const mock = <TData, TVariables extends OperationVariables>(
  madeIn: string | undefined,
  query: TypedDocumentNode<TData, TVariables>,
  respond: (variables: TVariables) => Answer,
): MockLink.MockedResponse =>
  completeMockedResponse({
    request: { query, variables: () => true },
    maxUsageCount: Number.POSITIVE_INFINITY,
    result: (variables: TVariables) =>
      expect.getState().currentTestName === madeIn
        ? respond(variables)
        : afterItsTest,
  });

/** Answers from the schema, so a row is as complete as the server's. */
export function clientOver(server: Partial<Server>): ApolloClient {
  const madeIn = expect.getState().currentTestName;
  return new ApolloClient({
    cache: makeCache(),
    dataMasking: true,
    defaultOptions: APOLLO_DEFAULT_OPTIONS,
    link: ApolloLink.from([
      gate,
      new MockLink([
        mock(madeIn, FeedScopesDocument, ({ after, kinds }) => {
          scopeReads.push({ kinds });
          return (server.scopes ?? (() => listed([])))(after ?? null);
        }),
        mock(madeIn, ListFeedChangesDocument, ({ input }) => {
          pulls.push(input);
          return (server.pull ?? (() => pulled([])))(input);
        }),
        mock(
          madeIn,
          ListFeedSnapshotDocument,
          batched(server.snapshot ?? (() => wholeList([]))),
        ),
        mock(madeIn, PantryReplicaChangesDocument, ({ input }) => {
          pantryPulls.push(input);
          return (server.pantryPull ?? (() => pulled([])))(input);
        }),
        mock(
          madeIn,
          PantryReplicaSnapshotDocument,
          batched(server.pantrySnapshot ?? (() => wholeList([]))),
        ),
        mock(madeIn, HomeReplicaChangesDocument, ({ input }) => {
          homePulls.push(input);
          return (server.homePull ?? (() => pulled([])))(input);
        }),
        mock(
          madeIn,
          HomeReplicaSnapshotDocument,
          batched(server.homeSnapshot ?? (() => wholeList([]))),
        ),
        mock(madeIn, MealPlanFeedChangesDocument, ({ input }) =>
          (server.planPull ?? (() => pulled([])))(input),
        ),
        mock(
          madeIn,
          MealPlanFeedSnapshotDocument,
          batched(server.planSnapshot ?? (() => wholeList([]))),
        ),
        mock(
          madeIn,
          TodaysPlanDocument,
          server.todaysPlan ?? (() => ({ data: { currentMealPlan: null } })),
        ),
        mock(madeIn, UserFeedChangesDocument, ({ input }) =>
          (server.accountPull ?? (() => pulled([])))(input),
        ),
        mock(
          madeIn,
          UserFeedSnapshotDocument,
          batched(server.accountSnapshot ?? (() => wholeList([]))),
        ),
        mock(madeIn, RecipeFeedChangesDocument, ({ input }) =>
          (server.recipePull ?? (() => pulled([])))(input),
        ),
        mock(
          madeIn,
          RecipeFeedSnapshotDocument,
          batched(server.recipeSnapshot ?? (() => wholeList([]))),
        ),
        mock(madeIn, ReferenceFeedChangesDocument, ({ input }) =>
          (server.referencePull ?? (() => pulled([])))(input),
        ),
        mock(
          madeIn,
          ReferenceFeedSnapshotDocument,
          batched(server.referenceSnapshot ?? (() => wholeList([]))),
        ),
      ]),
    ]),
  });
}
