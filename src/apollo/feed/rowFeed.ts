import type { ApolloClient, DocumentNode } from '@apollo/client';
import {
  SyncPageStatus,
  type SyncScopeKind,
} from '#graphql/generated/schemaTypes';
import {
  deletePosition,
  holdsKind,
  holdsScope,
  lastCursorOf,
  markHeldWhole,
  writePosition,
  writeReach,
  type TableNames,
} from '#replica/localReplica';
import { isHeld } from '#replica/heldRows';
import { heldReplica, heldReplicaWrites } from '#replica/heldReplica';
import type { RowStore } from '#replica/rowStore';
import { serverStateOf } from '#replica/serverState';
import { useTableRead } from '#replica/useLiveRows';
import type { RowTable } from '#replica/rowTables';
import type {
  ReachedRow,
  RowKey,
  RowWrites,
  ServerRow,
} from '#replica/rowWrites';
import { isRecord } from '#utils/isRecord';
import {
  readWholeScopes,
  STOPPED_TO_WAIT,
  type SnapshotsPage,
} from './readWholeScopes';
import { replicaNow } from '#replica/replicaClock';
import {
  feedAppliedOf,
  feedReachedOf,
  feedRemovalsOf,
  feedRowsOf,
  isStatus,
  rawQuery,
  textOf,
} from './rowFeedParts';
import type {
  FeedAdapter,
  FeedAnswer,
  FeedPage,
  FeedScopeCursor,
} from './types';

/** A `syncSnapshots` page as the scope's document answers it, untyped. */
function snapshotsPageOf(page: unknown): SnapshotsPage<unknown> | null {
  if (!isRecord(page) || !Array.isArray(page.scopes)) return null;
  return {
    endCursor: textOf(page.endCursor),
    hasMore: page.hasMore === true,
    scopes: page.scopes.flatMap((part: unknown) => {
      if (!isRecord(part) || !isStatus(part.status)) return [];
      const id = textOf(part.id);
      return id
        ? [
            {
              id,
              status: part.status,
              cursor: textOf(part.cursor),
              hasMore: part.hasMore === true,
              rows: Array.isArray(part.rows) ? part.rows : [],
            },
          ]
        : [];
    }),
  };
}

/** A scope an answer holds whole, read ahead of the feed. */
export interface FirstScope {
  readonly id: string;
  readonly rows: readonly ServerRow[];
  /** Run as the rows land, for what they are shown with. */
  landing(): void;
}

/** What a scope's feed over the replica needs beside the engine's own work. */
export interface RowFeedSpec {
  readonly kind: SyncScopeKind;
  readonly tables: readonly RowTable<unknown, unknown>[];
  /** The scope's pull and its batched full read, in its rows' own selection. */
  readonly changes: DocumentNode;
  readonly snapshot: DocumentNode;
  /** Every row the device holds for a scope, the server's shadowed copies included. */
  rowsOf(store: RowStore, scopeId: string): RowKey[];
  isOnScreen(scopeId: string): boolean;
  /** A scope no first screen waits on (`FeedAdapter.fillsLater`). */
  fillsLater?(store: RowStore, scopeId: string): boolean;
  /** The scope a first screen shows (`FeedAdapter.readFirst`), every row of it in `tables`. */
  readonly first?: {
    readonly tables: TableNames;
    read(
      client: ApolloClient,
      store: RowStore,
      mayAsk: () => boolean,
    ): Promise<FirstScope | null>;
  };
  /** After the scope's rows left the device. */
  evicted?(scopeId: string): void;
  /**
   * After a pull a poke asked for landed rows the device held none of: what
   * arrived while the app was connected. A full read reports nothing.
   */
  arrived?(store: RowStore, rows: readonly RowKey[]): void;
  /** No account's data: a sign-out keeps its rows and position (`ReplicaScope`). */
  readonly keptAcrossSessions?: boolean;
}

/**
 * Moves when the server changes a scope: a feed page or a write's answer lands
 * one of its rows. A local edit leaves it as it was. Null while the server
 * holds none of the scope's rows on this device.
 */
export function useScopeServerState(
  spec: RowFeedSpec,
  scopeId: string | null,
): string | null {
  return useTableRead(
    heldReplica(),
    spec.tables.map(table => table.name),
    `${spec.kind}-server:${scopeId ?? ''}`,
    open => (scopeId ? serverStateOf(open, spec.rowsOf(open, scopeId)) : null),
    null,
  );
}

/** The rows of `landing` the device holds no copy of. */
const unheld = (store: RowStore, landing: readonly ServerRow[]): RowKey[] =>
  landing.flatMap(({ table, row: { id } }) =>
    isHeld(store, { table, id }) ? [] : [{ table, id }],
  );

function pageOf(
  spec: RowFeedSpec,
  rows: RowWrites,
  store: RowStore,
  entry: Record<string, unknown>,
  readAt: number,
  poked: ReadonlySet<string>,
): FeedPage {
  const scopeId = textOf(isRecord(entry.scope) ? entry.scope.id : null) ?? '';
  const cursor = textOf(entry.cursor);
  const status = isStatus(entry.status) ? entry.status : SyncPageStatus.Current;
  const changed = feedRowsOf(spec.tables, entry.changed);
  const removed = feedRemovalsOf(spec.tables, entry.removed);
  const applied = feedAppliedOf(entry.applied);
  const reportsArrivals = poked.has(scopeId) && spec.arrived !== undefined;
  return {
    scopeId,
    status,
    cursor,
    hasMore: entry.hasMore === true,
    applied,
    // One transaction: the rows, the removals and the position land together.
    apply: () => {
      const fresh = reportsArrivals ? unheld(store, changed) : [];
      rows.applyServer({
        rows: changed,
        reached: feedReachedOf(spec.tables, applied),
        removed,
        readAt,
        also: tx => {
          if (cursor) writePosition(tx, spec.kind, scopeId, cursor);
        },
      });
      if (fresh.length > 0) spec.arrived?.(store, fresh);
    },
  };
}

/**
 * The rows the waiting writes have reached since each scope was last read. A
 * full read shows those writes and names none, so it asks here once it has its
 * rows; a scope never read has no place to ask from.
 */
async function reachedSince(
  client: ApolloClient,
  spec: RowFeedSpec,
  store: RowStore,
  ids: readonly string[],
  mayAsk: () => boolean,
): Promise<FeedAnswer<ReadonlyMap<string, readonly ReachedRow[]>>> {
  const reached = new Map<string, ReachedRow[]>();
  let from = ids.flatMap(id => {
    const cursor = lastCursorOf(store, id);
    return cursor ? [{ kind: spec.kind, id, cursor }] : [];
  });
  while (from.length > 0) {
    if (!mayAsk()) return { error: STOPPED_TO_WAIT };
    const { data, error } = await rawQuery(client, spec.changes, {
      input: { scopes: from },
    });
    const pages = data?.syncChanges;
    if (error || !Array.isArray(pages)) {
      return { error: error ?? new Error('No changes page') };
    }
    from = pages.flatMap((page: unknown) => {
      if (!isRecord(page)) return [];
      const id = textOf(isRecord(page.scope) ? page.scope.id : null);
      if (!id) return [];
      reached.set(id, [
        ...(reached.get(id) ?? []),
        ...feedReachedOf(spec.tables, feedAppliedOf(page.applied)),
      ]);
      const cursor = textOf(page.cursor);
      return page.hasMore === true && cursor
        ? [{ kind: spec.kind, id, cursor }]
        : [];
    });
  }
  return { data: reached };
}

/** A scope's feed over the replica. */
function rowFeedAdapter(
  spec: RowFeedSpec,
  rows: RowWrites,
  store: RowStore,
): FeedAdapter {
  const { fillsLater, first } = spec;
  /** The scope's held rows that `landed`, all of them the server has, leaves out. */
  const leftOut = (id: string, landed: readonly ServerRow[]): RowKey[] => {
    const kept = new Set(landed.map(({ table, row }) => `${table}:${row.id}`));
    return spec
      .rowsOf(store, id)
      .filter(({ table, id: rowId }) => !kept.has(`${table}:${rowId}`));
  };
  return {
    kind: spec.kind,

    async pull(client, scopes: readonly FeedScopeCursor[]) {
      const readAt = replicaNow();
      const { data, error } = await rawQuery(client, spec.changes, {
        input: {
          scopes: scopes.map(({ id, cursor }) => ({
            kind: spec.kind,
            id,
            cursor,
          })),
        },
      });
      const pages = data?.syncChanges;
      if (error || !Array.isArray(pages)) return { error };
      const poked = new Set(
        scopes.flatMap(scope => (scope.poked ? [scope.id] : [])),
      );
      return {
        data: pages.flatMap((page: unknown) =>
          isRecord(page)
            ? [pageOf(spec, rows, store, page, readAt, poked)]
            : [],
        ),
      };
    },

    async snapshots(client, ids, mayAsk = () => true) {
      const readAt = replicaNow();
      const scopes = ids.map(id => ({ kind: spec.kind, id }));
      const answer = await readWholeScopes<unknown>(async after => {
        const { data, error } = await rawQuery(client, spec.snapshot, {
          // No `first`: the server fills its page budget.
          input: { scopes, after },
        });
        const page = snapshotsPageOf(data?.syncSnapshots);
        return error || !page
          ? { error: error ?? new Error('No snapshot page') }
          : { data: page };
      }, mayAsk);
      const current = answer.data.flatMap(({ id, status }) =>
        status === SyncPageStatus.Current ? [id] : [],
      );
      const reached: FeedAnswer<ReadonlyMap<string, readonly ReachedRow[]>> =
        rows.pending().length > 0
          ? await reachedSince(client, spec, store, current, mayAsk)
          : { data: new Map() };
      if (!reached.data) {
        // Landed without it, a write already in these rows would count twice.
        return { data: [], error: reached.error };
      }
      const reachedIn = reached.data;
      return {
        error: answer.error,
        data: answer.data.map(({ id, status, cursor, rows: entries }) => {
          const landed = feedRowsOf(spec.tables, entries);
          return {
            scopeId: id,
            status,
            cursor,
            // The scope's server rows become exactly these; writes run again over them.
            replace: () => {
              rows.applyServer({
                rows: landed,
                reached: reachedIn.get(id),
                removed: leftOut(id, landed),
                readAt,
                also: tx => {
                  if (cursor) {
                    writePosition(tx, spec.kind, id, cursor, Date.now());
                  }
                },
              });
            },
          };
        }),
      };
    },

    ...(first && {
      async readFirst(client, mayAsk) {
        // The answer names no write its rows hold, so one waiting would land twice.
        const writesWait = () => rows.pending().length > 0;
        if (writesWait() || holdsKind(store, spec.kind, first.tables)) {
          return null;
        }
        const readAt = replicaNow();
        const scope = await first.read(client, store, mayAsk);
        if (!scope) return null;
        return () => {
          if (writesWait() || holdsScope(store, scope.id, first.tables)) return;
          scope.landing();
          rows.applyServer({
            rows: scope.rows,
            removed: leftOut(scope.id, scope.rows),
            readAt,
            also: tx => markHeldWhole(tx, spec.kind, scope.id, first.tables),
          });
        };
      },
    }),

    evict(id) {
      rows.applyServer({
        removed: spec.rowsOf(store, id),
        also: tx => deletePosition(tx, id),
      });
      spec.evicted?.(id);
    },

    isOnScreen: id => spec.isOnScreen(id),

    ...(fillsLater && { fillsLater: id => fillsLater(store, id) }),

    holds: id => spec.rowsOf(store, id).some(key => isHeld(store, key)),

    reached: ids => {
      store.transaction(tx => writeReach(tx, spec.kind, ids));
    },
  };
}

/**
 * A scope's feed that only the replica holds. Where it did not open, its
 * screens say the store is unavailable, and a read fails until it opens.
 */
export function feedOnReplicaOnly(spec: RowFeedSpec): FeedAdapter {
  let built: { rows: RowWrites; feed: FeedAdapter } | null = null;
  const current = (): FeedAdapter | null => {
    const rows = heldReplicaWrites();
    const store = heldReplica();
    if (!rows || !store) return null;
    if (built?.rows !== rows) {
      built = { rows, feed: rowFeedAdapter(spec, rows, store) };
    }
    return built.feed;
  };
  const unopened = new Error('The local replica is not open');
  return {
    kind: spec.kind,
    pull: async (client, scopes) =>
      (await current()?.pull(client, scopes)) ?? { error: unopened },
    snapshots: async (client, ids, mayAsk) =>
      (await current()?.snapshots(client, ids, mayAsk)) ?? {
        data: [],
        error: unopened,
      },
    ...(spec.first && {
      readFirst: async (client, mayAsk) =>
        (await current()?.readFirst?.(client, mayAsk)) ?? null,
    }),
    evict: id => current()?.evict(id),
    holds: id => current()?.holds(id) ?? false,
    isOnScreen: id => spec.isOnScreen(id),
    ...(spec.fillsLater && {
      fillsLater: id => current()?.fillsLater?.(id) ?? false,
    }),
    reached: ids => current()?.reached?.(ids),
    replica: {
      kind: spec.kind,
      tables: spec.tables,
      keptAcrossSessions: spec.keptAcrossSessions ?? false,
    },
  };
}
