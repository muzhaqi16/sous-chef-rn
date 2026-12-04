import type { ApolloCache, DocumentNode } from '@apollo/client';
import {
  SyncPageStatus,
  type SyncScopeKind,
} from '#graphql/generated/schemaTypes';
import {
  writePosition,
  writeReach,
  type ReplicaScope,
} from '#replica/localReplica';
import { heldReplica, heldReplicaWrites } from '#replica/heldReplica';
import type { RowStore } from '#replica/rowStore';
import type { RowTable } from '#replica/rowTables';
import type { RowKey, RowWrites, ServerRow } from '#replica/rowWrites';
import { isRecord } from '#utils/isRecord';
import { readWholeScope } from './readWholeScope';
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
  /**
   * Around a page's landing (`land`), for what Apollo's cache still reads of
   * the scope until its readers move; `land` alone by default.
   */
  applyPage?(
    page: {
      cache: ApolloCache;
      store: RowStore;
      scopeId: string;
      changed: readonly ServerRow[];
    },
    land: () => void,
  ): void;
  /** After a full read replaced the scope's rows, for Apollo's cache likewise. */
  replaced?(cache: ApolloCache, scopeId: string): void;
  /** After the scope left, for Apollo's cache likewise. */
  evicted?(cache: ApolloCache, scopeId: string): void;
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

function pageOf(
  spec: RowFeedSpec,
  rows: RowWrites,
  store: RowStore,
  entry: Record<string, unknown>,
  readAt: number,
): FeedPage {
  const scopeId = textOf(isRecord(entry.scope) ? entry.scope.id : null) ?? '';
  const cursor = textOf(entry.cursor);
  const status = isStatus(entry.status) ? entry.status : SyncPageStatus.Current;
  const changed = feedRowsOf(spec.tables, entry.changed);
  const removed = feedRemovalsOf(spec.tables, entry.removed);
  // One transaction: the rows, the removals and the position land together.
  const land = () =>
    rows.applyServer({
      rows: changed,
      removed,
      readAt,
      also: tx => {
        if (cursor) writePosition(tx, spec.kind, scopeId, cursor);
      },
    });
  return {
    scopeId,
    status,
    cursor,
    hasMore: entry.hasMore === true,
    applied: feedAppliedOf(entry.applied),
    apply: cache =>
      spec.applyPage
        ? spec.applyPage({ cache, store, scopeId, changed }, land)
        : land(),
  };
}

/** A scope's feed over the replica: Apollo's cache is never written its rows. */
function rowFeedAdapter(
  spec: RowFeedSpec,
  rows: RowWrites,
  store: RowStore,
): FeedAdapter {
  return {
    kind: spec.kind,

    async pull(client, scopes: readonly FeedScopeCursor[]) {
      const readAt = Date.now();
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
      return {
        data: pages.flatMap((page: unknown) =>
          isRecord(page) ? [pageOf(spec, rows, store, page, readAt)] : [],
        ),
      };
    },

    async snapshot(client, id) {
      const readAt = Date.now();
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
          replace: cache => {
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
            spec.replaced?.(cache, id);
          },
        },
      };
    },

    evict(cache, id) {
      rows.applyServer({
        removed: spec.rowsOf(store, id),
        also: tx => tx.read('DELETE FROM sync_cursor WHERE scope_id = ?', [id]),
      });
      spec.evicted?.(cache, id);
    },

    isOnScreen: id => spec.isOnScreen(id),

    holdsStoredRows: (_cache, id) =>
      store.read('SELECT 1 AS held FROM sync_cursor WHERE scope_id = ?', [id])
        .length > 0,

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
    evict: (cache, id) => current()?.evict(cache, id),
    isOnScreen: id => spec.isOnScreen(id),
    holdsStoredRows: (cache, id) =>
      current()?.holdsStoredRows(cache, id) ?? false,
    reached: ids => current()?.reached?.(ids),
    replica: { kind: spec.kind, tables: spec.tables },
  };
}

/**
 * A scope's feed: the replica's while it is open, `apollo`'s otherwise, with
 * the scope's tables declared for the replica.
 */
export function feedOnReplica(
  spec: RowFeedSpec,
  apollo: FeedAdapter,
): FeedAdapter {
  let built: { rows: RowWrites; feed: FeedAdapter } | null = null;
  const current = (): FeedAdapter => {
    const rows = heldReplicaWrites();
    const store = heldReplica();
    if (!rows || !store) return apollo;
    if (built?.rows !== rows) {
      built = { rows, feed: rowFeedAdapter(spec, rows, store) };
    }
    return built.feed;
  };
  const replica: ReplicaScope = {
    kind: spec.kind,
    tables: spec.tables,
  };
  return {
    kind: spec.kind,
    pull: (client, scopes) => current().pull(client, scopes),
    snapshot: (client, id) => current().snapshot(client, id),
    evict: (cache, id) => current().evict(cache, id),
    isOnScreen: id => current().isOnScreen(id),
    holdsStoredRows: (cache, id) => current().holdsStoredRows(cache, id),
    reached: ids => current().reached?.(ids),
    replica,
  };
}
