/**
 * What the feed answers, in the shapes its documents take, for a fake server
 * to answer with: what the account reaches (`aFeedScopes`, or `answerReach`
 * on a server), one scope's page of changes (`aFeedPage`) and one scope's
 * part of a full read (`aFeedSnapshot`, or `answerScope` from a seed); a poke from another
 * device (`reachChangedElsewhere`) or for work the server finished
 * (`workSettled`); and the wait for a read of the reach (`reachRead`).
 */
import type { ApolloClient, OperationVariables } from '@apollo/client';
import {
  FeedPokesDocument,
  FeedScopesDocument,
} from '#apollo/feed/feed.generated';
import type { SettledWorkType } from '#graphql/generated/schemaTypes';
import {
  SyncPageStatus,
  SyncPokeKind,
  SyncScopeKind,
} from '#graphql/generated/schemaTypes';
import type { RowTable } from '#replica/rowTables';
import { useStore } from '#store';
import { isRecord } from '#utils/isRecord';
import { withDeadline } from '../cacheWaits';
import { HELD_CURSOR, keptPositions, type KeptPosition } from '../listRowSeed';
import type { AnswerOf, EdgeServer, Received } from './edgeServer';
import type { Seed } from './seed';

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
  syncScopesConnection: {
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

/**
 * The server refuses each read of what the account reaches, for a reason
 * asking again does not change (a query over its cost limit), until
 * `answerReachAgain`.
 */
export const refuseReach = (server: EdgeServer): void => {
  server.fails(FeedScopesDocument, {
    message: 'Query cost exceeds the maximum',
    extensions: { code: 'GRAPHQL_VALIDATION_FAILED' },
  });
};

/** The server stops refusing the reach (`refuseReach`): it is answered again. */
export const answerReachAgain = (server: EdgeServer): void => {
  server.recovers(FeedScopesDocument);
};

/**
 * A session start's read of the reach of the kinds no first screen waits on
 * (`fillsLater`), which its pass makes after the rest: part of the read before it.
 */
const readsLaterKindsOnly = ({ kinds }: Record<string, unknown>): boolean => {
  if (!Array.isArray(kinds) || kinds.length === 0) return false;
  const named: readonly unknown[] = kinds;
  const later: readonly unknown[] = jest
    .requireActual<typeof import('#apollo/feed/feedRegistry')>(
      '#apollo/feed/feedRegistry',
    )
    .FEED_ADAPTERS.flatMap(({ kind, fillsLater }) =>
      fillsLater ? [kind] : [],
    );
  return named.every(kind => later.includes(kind));
};

/**
 * The variables of each read of what the account reaches, oldest first; a
 * session start's is one read, though the recipes' reach comes in a second.
 */
export const reachReads = (server: EdgeServer): Record<string, unknown>[] =>
  server
    .requestsFor(FeedScopesDocument)
    .filter(read => !readsLaterKindsOnly(read));

/** Each full-read call the server received, oldest first; one can name many scopes. */
export const snapshotReads = (server: EdgeServer): Received[] =>
  server.received.filter(({ operation }) => operation.endsWith('Snapshot'));

const SCOPE_KINDS: readonly SyncScopeKind[] = Object.values(SyncScopeKind);

/** The scopes each server holds that the device may not (`answerScope`). */
const heldByServer = new WeakMap<
  EdgeServer,
  Array<KeptPosition & { rows: unknown[] }>
>();

/**
 * Until a test states the reach, the server answers each read of it with the
 * scopes of the kinds asked that the device holds as it asks, each at the
 * position it holds (none left, nothing moved), and those it answers in full.
 */
export const answerHeldReach = (server: EdgeServer): void => {
  server.answersUnstated(FeedScopesDocument, variables => {
    const asked: unknown = variables.kinds;
    const held = keptPositions();
    const elsewhere = (heldByServer.get(server) ?? []).filter(
      scope => !held.some(({ id }) => id === scope.id),
    );
    return aFeedScopes(
      [...held, ...elsewhere].flatMap(({ id, kind, cursor }) => {
        const known = SCOPE_KINDS.find(scopeKind => scopeKind === kind);
        return known && Array.isArray(asked) && asked.includes(known)
          ? [{ kind: known, id, cursor }]
          : [];
      }),
    );
  });
};

/**
 * What the change feed's hook subscribes to, for a test that renders nothing;
 * returns the unsubscribe.
 */
export function subscribeToPokes(client: ApolloClient): () => void {
  const subscription = client
    .subscribe({
      query: FeedPokesDocument,
      variables: { kinds: [...SCOPE_KINDS] },
    })
    .subscribe({ next: () => undefined });
  return () => {
    subscription.unsubscribe();
  };
}

/**
 * Waits until the device listens for the server's pokes over its socket, the
 * `nth` time it has: each dial subscribes again.
 */
export const listensForPokes = (server: EdgeServer, nth = 1): Promise<void> =>
  server.receives(FeedPokesDocument, nth);

/**
 * Another device changed what the account reaches: once the device listens,
 * the server pokes it over its socket, as the API does.
 */
export async function reachChangedElsewhere(server: EdgeServer): Promise<void> {
  await listensForPokes(server);
  await server.pushes(FeedPokesDocument, {
    mySyncPokes: {
      kind: SyncPokeKind.ReachChanged,
      scope: null,
      originDeviceId: null,
      originOperationId: null,
      work: null,
    },
  });
}

/**
 * The server finished work in the background (a receipt's parse, a recipe's
 * capture): once the device listens, it says so over its socket, as the API does.
 */
export async function workSettled(
  server: EdgeServer,
  work: { type: SettledWorkType; id: string },
): Promise<void> {
  await listensForPokes(server);
  await server.pushes(FeedPokesDocument, {
    mySyncPokes: {
      kind: SyncPokeKind.WorkSettled,
      scope: null,
      originDeviceId: null,
      originOperationId: null,
      work,
    },
  });
}

// Loaded at first use, past any mock a suite makes of them.
const replicaModules = () => ({
  ...jest.requireActual<typeof import('#replica/rowStore')>(
    '#replica/rowStore',
  ),
  ...jest.requireActual<typeof import('#replica/rowWrites')>(
    '#replica/rowWrites',
  ),
  ...jest.requireActual<typeof import('#replica/rowTables')>(
    '#replica/rowTables',
  ),
  ...jest.requireActual<typeof import('#replica/heldReplica')>(
    '#replica/heldReplica',
  ),
  ...jest.requireActual<typeof import('#platform/install')>(
    '#platform/install',
  ),
  ...jest.requireActual<typeof import('#apollo/feed/feedRegistry')>(
    '#apollo/feed/feedRegistry',
  ),
  ...jest.requireActual<
    typeof import('#apollo/pendingWrites/localWriteRegistry')
  >('#apollo/pendingWrites/localWriteRegistry'),
});

/** `row` as an answer states it: its columns, each lifted one back in place. */
function answerRowOf(
  table: RowTable<unknown, unknown>,
  row: Record<string, unknown>,
): Record<string, unknown> {
  const answer: Record<string, unknown> = { __typename: table.typename };
  for (const { name } of table.columns) answer[name] = row[name];
  for (const { name, path } of table.lifted) {
    const [root, ...rest] = path;
    if (root === undefined || answer[root] !== undefined) continue;
    let nested: unknown = row[name];
    for (const key of [...rest].reverse()) nested = { [key]: nested };
    answer[root] = row[name] === null && rest.length > 0 ? null : nested;
  }
  return answer;
}

let scratchStores = 0;

/** The scopes `seed` holds, each with its rows as the feed answers them. */
function scopesOf(seed: Seed): Array<KeptPosition & { rows: unknown[] }> {
  const modules = replicaModules();
  const { RowStore, RowWrites, schemaOf, decodeRow, holdReplica } = modules;
  const tables = modules.REPLICA_SCOPES.flatMap(scope => scope.tables);
  scratchStores += 1;
  const name = `server-scopes-${scratchStores}`;
  const store = RowStore.open(name, schemaOf(tables));
  const device = modules.heldReplica();
  const deviceWrites = modules.heldReplicaWrites();
  const state = useStore.getState();
  holdReplica({
    store,
    writes: new RowWrites(store, tables, modules.ROW_MUTATORS),
  });
  try {
    seed.land();
    return store
      .read('SELECT scope_id, kind, cursor, snapshot_at FROM sync_cursor')
      .flatMap(({ scope_id: id, kind, cursor }) => {
        const scope = modules.REPLICA_SCOPES.find(held => held.kind === kind);
        if (!scope || typeof cursor !== 'string') return [];
        const rows = scope.tables.flatMap(table =>
          store.read(`SELECT * FROM ${table.name}`).flatMap(row => {
            const decoded = decodeRow(table, row);
            return isRecord(decoded) ? [answerRowOf(table, decoded)] : [];
          }),
        );
        return [
          { id: String(id), kind: scope.kind, cursor, snapshotAt: 0, rows },
        ];
      });
  } finally {
    holdReplica(
      device && deviceWrites ? { store: device, writes: deviceWrites } : null,
    );
    useStore.setState(state, true);
    store.close();
    modules.requirePlatform('rowDatabase').remove(name);
  }
}

const inputOf = (variables: OperationVariables): Record<string, unknown> =>
  isRecord(variables.input) ? variables.input : {};

/** The scopes a full read asks for. */
const readScopeIds = (variables: OperationVariables): string[] => {
  const { scopes } = inputOf(variables);
  return Array.isArray(scopes)
    ? scopes.flatMap((scope: unknown) =>
        isRecord(scope) && typeof scope.id === 'string' ? [scope.id] : [],
      )
    : [];
};

/** The scopes a pull asks for, each at the cursor it holds. */
const pulledScopes = (
  variables: OperationVariables,
): Array<{ id: string; cursor: string | null }> => {
  const { scopes } = inputOf(variables);
  return Array.isArray(scopes)
    ? scopes.flatMap((scope: unknown) =>
        isRecord(scope) && typeof scope.id === 'string'
          ? [
              {
                id: scope.id,
                cursor: typeof scope.cursor === 'string' ? scope.cursor : null,
              },
            ]
          : [],
      )
    : [];
};

/**
 * The server answers a pull or a read in full of the scopes it holds: a pull
 * from another position than the scope's is told to read it whole, a scope
 * asked beside them has nothing new, and a read in full is each scope's rows,
 * none for one asked beside them.
 */
function answerHeldScopes(server: EdgeServer): void {
  const scope = (id: unknown) =>
    heldByServer.get(server)?.find(held => held.id === id);
  server.answersMatching(
    ({ operation, variables }) =>
      operation.endsWith('Changes') &&
      pulledScopes(variables).some(({ id }) => scope(id)),
    variables => ({
      syncChanges: pulledScopes(variables).map(({ id, cursor }) => {
        const held = scope(id);
        return held && held.cursor !== cursor
          ? aFeedPage(id, { status: SyncPageStatus.ResyncRequired })
          : aFeedPage(id, { cursor });
      }),
    }),
  );
  server.answersMatching(
    ({ operation, variables }) =>
      operation.endsWith('Snapshot') &&
      readScopeIds(variables).some(id => scope(id)),
    variables => ({
      syncSnapshots: {
        endCursor: null,
        hasMore: false,
        scopes: readScopeIds(variables).map(id => {
          const held = scope(id);
          return {
            id,
            status: SyncPageStatus.Current,
            cursor: held?.cursor ?? 'snapshot-cursor',
            hasMore: false,
            rows: held?.rows ?? [],
          };
        }),
      },
    }),
  );
}

/**
 * The server holds each scope `seed` holds, as a device the seed landed on
 * would: what the account reaches includes them until a test states it, a
 * pull of one the device does not hold is told to read it whole, and that
 * read is answered with its rows. A seed holding two scopes of a kind answers
 * each with the rows of both. Called before the device renders: the seed
 * lands in a replica of its own, held in the device's place while it lands.
 */
export function answerScope(server: EdgeServer, seed: Seed): void {
  const held = heldByServer.get(server);
  if (!held) answerHeldScopes(server);
  heldByServer.set(server, [...(held ?? []), ...scopesOf(seed)]);
}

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
  server.answered(
    FeedScopesDocument,
    // A start's second read comes in the pass `passEnded` waits on.
    nth +
      server.requestsFor(FeedScopesDocument).filter(readsLaterKindsOnly).length,
    passEnded,
  );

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

/**
 * One scope's part of a full read, whole unless `hasMore` says it goes on
 * from `endCursor`; a `*FeedSnapshot` answers it beside the scopes asked with it.
 */
export const aFeedSnapshot = (
  rows: unknown[],
  overrides: Record<string, unknown> = {},
) => ({
  status: SyncPageStatus.Current,
  cursor: 'snapshot-cursor',
  endCursor: null,
  hasMore: false,
  rows,
  ...overrides,
});
