import type { DocumentNode } from '@apollo/client';
import {
  SyncPageStatus,
  type SyncScopeKind,
} from '#graphql/generated/schemaTypes';
import { writePosition, writeReach } from '#replica/localReplica';
import { heldReplica, heldReplicaWrites } from '#replica/heldReplica';
import type { RowStore } from '#replica/rowStore';
import { serverStateOf } from '#replica/serverState';
import { useTableRead } from '#replica/useLiveRows';
import type { RowTable } from '#replica/rowTables';
import type { RowKey, RowWrites, ServerRow } from '#replica/rowWrites';
import { isRecord } from '#utils/isRecord';
import { readWholeScope } from './readWholeScope';
import { replicaNow } from '#replica/replicaClock';
import {
  feedAppliedOf,
  feedRemovalsOf,
  feedRowsOf,
  isStatus,
  rawQuery,
  textOf,
} from './rowFeedParts';
import type { FeedAdapter, FeedPage, FeedScopeCursor } from './types';

const SNAPSHOT_PAGE_SIZE = 100;

/** What a scope's feed over the replica needs beside the engine's own work. */
export interface RowFeedSpec {
  readonly kind: SyncScopeKind;
  readonly tables: readonly RowTable<unknown, unknown>[];
  /** The scope's pull and full read, in its rows' own selection. */
  readonly changes: DocumentNode;
  readonly snapshot: DocumentNode;
  /** Every row the device holds for a scope, the server's shadowed copies included. */
  rowsOf(store: RowStore, scopeId: string): RowKey[];
  isOnScreen(scopeId: string): boolean;
  /** After the scope's rows left the device. */
  evicted?(scopeId: string): void;
  /**
   * After a pull a poke asked for landed rows the device held none of: what
   * arrived while the app was connected. A full read reports nothing.
   */
  arrived?(store: RowStore, rows: readonly RowKey[]): void;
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

/**
 * The rows `table` holds whose `column` is one of `parents`, with the rows a
 * pending write took away whose server copy the shadow keeps there.
 */
export function heldUnder(
  store: RowStore,
  table: string,
  column: string,
  parents: readonly string[],
): RowKey[] {
  const ids = JSON.stringify(parents);
  const held = store
    .read(
      `SELECT id FROM ${table} WHERE ${column} IN (SELECT value FROM json_each(?))`,
      [ids],
    )
    .map(({ id }) => String(id));
  const shadowed = store
    .read(
      `SELECT id FROM row_shadow WHERE table_name = ? AND json_extract(row, '$.${column}') IN (SELECT value FROM json_each(?))`,
      [table, ids],
    )
    .map(({ id }) => String(id));
  return [...new Set([...held, ...shadowed])].map(id => ({ table, id }));
}

/**
 * Every row `tables` hold, with the rows a pending write took away whose
 * server copy the shadow keeps: a scope that is the whole of its tables.
 */
export function heldIn(
  store: RowStore,
  tables: readonly RowTable<unknown, unknown>[],
): RowKey[] {
  return tables.flatMap(({ name: table }) => {
    const held = store
      .read(`SELECT id FROM ${table}`)
      .map(({ id }) => String(id));
    const shadowed = store
      .read('SELECT id FROM row_shadow WHERE table_name = ?', [table])
      .map(({ id }) => String(id));
    return [...new Set([...held, ...shadowed])].map(id => ({ table, id }));
  });
}

/** Whether the device holds a copy of the row, a pending write's shadow included. */
function isHeld(store: RowStore, { table, id }: RowKey): boolean {
  return (
    store.read(`SELECT id FROM ${table} WHERE id = ?`, [id]).length > 0 ||
    store.read('SELECT id FROM row_shadow WHERE table_name = ? AND id = ?', [
      table,
      id,
    ]).length > 0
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
  const reportsArrivals = poked.has(scopeId) && spec.arrived !== undefined;
  return {
    scopeId,
    status,
    cursor,
    hasMore: entry.hasMore === true,
    applied: feedAppliedOf(entry.applied),
    // One transaction: the rows, the removals and the position land together.
    apply: () => {
      const fresh = reportsArrivals ? unheld(store, changed) : [];
      rows.applyServer({
        rows: changed,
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

/** A scope's feed over the replica. */
function rowFeedAdapter(
  spec: RowFeedSpec,
  rows: RowWrites,
  store: RowStore,
): FeedAdapter {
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

    async snapshot(client, id) {
      const readAt = replicaNow();
      const answer = await readWholeScope<unknown>(async after => {
        const { data, error } = await rawQuery(client, spec.snapshot, {
          input: { kind: spec.kind, id, first: SNAPSHOT_PAGE_SIZE, after },
        });
        const page = data?.syncSnapshot;
        if (error || !isRecord(page) || !isStatus(page.status)) {
          return { error: error ?? new Error('No snapshot page') };
        }
        return {
          data: {
            syncSnapshot: {
              status: page.status,
              cursor: textOf(page.cursor),
              endCursor: textOf(page.endCursor),
              hasMore: page.hasMore === true,
              rows: Array.isArray(page.rows) ? page.rows : [],
            },
          },
        };
      });
      if (answer.data === undefined) return answer;
      const { status, cursor, rows: entries } = answer.data;
      const landed = feedRowsOf(spec.tables, entries);
      const kept = new Set(
        landed.map(({ table, row }) => `${table}:${row.id}`),
      );
      return {
        data: {
          status,
          cursor,
          // The scope's server rows become exactly these; writes run again over them.
          replace: () => {
            rows.applyServer({
              rows: landed,
              removed: spec
                .rowsOf(store, id)
                .filter(
                  ({ table, id: rowId }) => !kept.has(`${table}:${rowId}`),
                ),
              readAt,
              also: tx => {
                if (cursor)
                  writePosition(tx, spec.kind, id, cursor, Date.now());
              },
            });
          },
        },
      };
    },

    evict(id) {
      rows.applyServer({
        removed: spec.rowsOf(store, id),
        also: tx => tx.read('DELETE FROM sync_cursor WHERE scope_id = ?', [id]),
      });
      spec.evicted?.(id);
    },

    isOnScreen: id => spec.isOnScreen(id),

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
  const unopened = { error: new Error('The local replica is not open') };
  return {
    kind: spec.kind,
    pull: async (client, scopes) =>
      (await current()?.pull(client, scopes)) ?? unopened,
    snapshot: async (client, id) =>
      (await current()?.snapshot(client, id)) ?? unopened,
    evict: id => current()?.evict(id),
    holds: id => current()?.holds(id) ?? false,
    isOnScreen: id => spec.isOnScreen(id),
    reached: ids => current()?.reached?.(ids),
    replica: { kind: spec.kind, tables: spec.tables },
  };
}
