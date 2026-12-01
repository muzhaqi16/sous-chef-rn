import {
  ApolloLink,
  type ApolloClient,
  type DocumentNode,
  type OperationVariables,
} from '@apollo/client';
import { addTypenameToDocument } from '@apollo/client/utilities';
import { readWholeScope } from '#apollo/feed/readWholeScope';
import type {
  FeedAdapter,
  FeedApplied,
  FeedPage,
  FeedScopeCursor,
} from '#apollo/feed/types';
import {
  heldReplica,
  heldReplicaWrites,
  writePosition,
  writeReach,
  type ReplicaScope,
} from '#replica/localReplica';
import type { RowStore } from '#replica/rowStore';
import type { RowWrites, ServerRow } from '#replica/rowWrites';
import { SyncPageStatus, SyncScopeKind } from '#graphql/generated/schemaTypes';
import { isRecord } from '#utils/isRecord';
import {
  LIST_ROW_TABLES,
  SHOPPING_LIST_COLLABORATOR_TABLE,
  SHOPPING_LIST_ITEM_TABLE,
  SHOPPING_LIST_TABLE,
} from './listRows.generated';
import { listFeedAdapter } from './listFeed';
import { LIST_ROW_MUTATORS } from './localWrites';
import {
  ListFeedChangesDocument,
  ListFeedSnapshotDocument,
} from './listFeed.generated';
import { LANDS_ITS_ROWS } from '#apollo/links/rowAnswerLink';
import { heldScopes } from '#apollo/feed/feedPositions';
import {
  scopeStorage,
  type CacheShards,
} from '#apollo/offline/ApolloCachePersistence';

const SNAPSHOT_PAGE_SIZE = 100;
// A position's kind is the feed's string.
const LIST_KIND: string = SyncScopeKind.ShoppingList;
const TABLE_OF = new Map<string, string>(
  LIST_ROW_TABLES.map(table => [table.typename, table.name]),
);
const STATUSES: ReadonlySet<string> = new Set(Object.values(SyncPageStatus));

const isStatus = (value: unknown): value is SyncPageStatus =>
  typeof value === 'string' && STATUSES.has(value);

const textOf = (value: unknown): string | null =>
  typeof value === 'string' ? value : null;

/**
 * A request through the client's link chain, unmasked and never cached: the
 * rows need every field the document selects, fragments' included, and land
 * in the row store, not in Apollo's cache.
 */
function rawQuery(
  client: ApolloClient,
  query: DocumentNode,
  variables: OperationVariables,
): Promise<{ data?: Record<string, unknown>; error?: unknown }> {
  return new Promise(resolve => {
    let data: Record<string, unknown> | undefined;
    // Named by `__typename` throughout, as the client's own reads are.
    ApolloLink.execute(
      client.link,
      {
        query: addTypenameToDocument(query),
        variables,
        context: { oneShot: true, [LANDS_ITS_ROWS]: true },
      },
      { client },
    ).subscribe({
      next: result => {
        if (result.errors?.length) resolve({ error: result.errors });
        else if (isRecord(result.data)) data = result.data;
      },
      error: (error: unknown) => resolve({ error }),
      complete: () =>
        resolve(data ? { data } : { error: new Error('No data') }),
    });
  });
}

/** The table rows in a page's entries, by their `__typename`. */
function serverRowsOf(entries: unknown): ServerRow[] {
  if (!Array.isArray(entries)) return [];
  return entries.flatMap((entry: unknown) => {
    if (!isRecord(entry)) return [];
    const table = TABLE_OF.get(String(entry.__typename));
    const id = textOf(entry.id);
    return table && id ? [{ table, row: { ...entry, id } }] : [];
  });
}

function removedOf(entries: unknown): { table: string; id: string }[] {
  if (!Array.isArray(entries)) return [];
  return entries.flatMap((entry: unknown) => {
    if (!isRecord(entry)) return [];
    const table = TABLE_OF.get(String(entry.entityType));
    const id = textOf(entry.id);
    return table && id ? [{ table, id }] : [];
  });
}

function appliedOf(entries: unknown): FeedApplied[] {
  if (!Array.isArray(entries)) return [];
  return entries.flatMap((entry: unknown) => {
    if (!isRecord(entry)) return [];
    const { operationId, entityType, entityId, version } = entry;
    return typeof operationId === 'string' &&
      typeof entityType === 'string' &&
      typeof entityId === 'string'
      ? [
          {
            operationId,
            entityType,
            entityId,
            version: typeof version === 'number' ? version : null,
          },
        ]
      : [];
  });
}

/** Every row the device holds for a list, the server's copies included. */
function rowsOfList(store: RowStore, listId: string) {
  const held = [SHOPPING_LIST_ITEM_TABLE, SHOPPING_LIST_COLLABORATOR_TABLE]
    .flatMap(table =>
      store
        .read(`SELECT id FROM ${table.name} WHERE listId = ?`, [listId])
        .map(row => ({ table: table.name, id: String(row.id) })),
    )
    .concat({ table: SHOPPING_LIST_TABLE.name, id: listId });
  const shadowed = store
    .read(
      "SELECT table_name, id FROM row_shadow WHERE json_extract(row, '$.listId') = ?",
      [listId],
    )
    .map(row => ({ table: String(row.table_name), id: String(row.id) }));
  const seen = new Set<string>();
  return [...held, ...shadowed].filter(({ table, id }) => {
    const key = `${table}:${id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const pageOf = (
  rows: RowWrites,
  entry: Record<string, unknown>,
  readAt: number,
): FeedPage => {
  const scopeId = textOf(isRecord(entry.scope) ? entry.scope.id : null) ?? '';
  const cursor = textOf(entry.cursor);
  const status = isStatus(entry.status) ? entry.status : SyncPageStatus.Current;
  return {
    scopeId,
    status,
    cursor,
    hasMore: entry.hasMore === true,
    applied: appliedOf(entry.applied),
    // One transaction: the rows, the removals and the position land together.
    apply: () =>
      rows.applyServer({
        rows: serverRowsOf(entry.changed),
        removed: removedOf(entry.removed),
        readAt,
        also: tx => {
          if (cursor) writePosition(tx, LIST_KIND, scopeId, cursor);
        },
      }),
  };
};

/** The list feed over the row store: Apollo's cache is never written. */
function rowFeedAdapter(rows: RowWrites, store: RowStore): FeedAdapter {
  return {
    kind: SyncScopeKind.ShoppingList,

    async pull(client, scopes: readonly FeedScopeCursor[]) {
      const readAt = Date.now();
      const { data, error } = await rawQuery(client, ListFeedChangesDocument, {
        input: {
          scopes: scopes.map(({ id, cursor }) => ({
            kind: SyncScopeKind.ShoppingList,
            id,
            cursor,
          })),
        },
      });
      const pages = data?.syncChanges;
      if (error || !Array.isArray(pages)) return { error };
      return {
        data: pages.flatMap((page: unknown) =>
          isRecord(page) ? [pageOf(rows, page, readAt)] : [],
        ),
      };
    },

    async snapshot(client, id) {
      const readAt = Date.now();
      const answer = await readWholeScope<unknown>(async after => {
        const { data, error } = await rawQuery(
          client,
          ListFeedSnapshotDocument,
          {
            input: {
              kind: SyncScopeKind.ShoppingList,
              id,
              first: SNAPSHOT_PAGE_SIZE,
              after,
            },
          },
        );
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
      const landed = serverRowsOf(entries);
      const kept = new Set(
        landed.map(({ table, row }) => `${table}:${row.id}`),
      );
      return {
        data: {
          status,
          cursor,
          // The scope's server rows become exactly these; writes run again over them.
          replace: () =>
            rows.applyServer({
              rows: landed,
              removed: rowsOfList(store, id).filter(
                ({ table, id: rowId }) => !kept.has(`${table}:${rowId}`),
              ),
              readAt,
              also: tx => {
                if (cursor)
                  writePosition(tx, LIST_KIND, id, cursor, Date.now());
              },
            }),
        },
      };
    },

    evict(_cache, id) {
      rows.applyServer({
        removed: rowsOfList(store, id),
        also: tx => tx.read('DELETE FROM sync_cursor WHERE scope_id = ?', [id]),
      });
    },

    isOnScreen: id => listFeedAdapter.isOnScreen(id),

    holdsStoredRows: (_cache, id) =>
      store.read('SELECT 1 AS held FROM sync_cursor WHERE scope_id = ?', [id])
        .length > 0,

    reached: ids => {
      store.transaction(tx => writeReach(tx, LIST_KIND, ids));
    },
  };
}

let adapter: { rows: RowWrites; feed: FeedAdapter } | null = null;

/** The row adapter while the row store is open; null with it closed. */
function rowFeed(): FeedAdapter | null {
  const rows = heldReplicaWrites();
  const store = heldReplica();
  if (!rows || !store) return null;
  if (adapter?.rows !== rows)
    adapter = { rows, feed: rowFeedAdapter(rows, store) };
  return adapter.feed;
}

const current = (): FeedAdapter => rowFeed() ?? listFeedAdapter;

/**
 * Where the list kind keeps its rows: the row store, where the build holds
 * lists as rows, else Apollo's shards. A save drops each held list's shard
 * while the store holds the lists: its position is the store's, so no Apollo
 * copy may vouch for it, and back on Apollo's path the list reads in full.
 */
function listStorage(shards: CacheShards): CacheShards {
  return {
    ...shards,
    restore(cache) {
      if (!heldReplica()) shards.restore(cache);
    },
    save(cache, stored, previous) {
      const eager = shards.save(cache, stored, previous);
      if (rowFeed()) {
        for (const [id, { kind }] of heldScopes()) {
          if (kind === LIST_KIND) scopeStorage.remove(id);
        }
      }
      return eager;
    },
  };
}

/** The lists' tables and mutators, which the replica holds where the build allows. */
const LIST_REPLICA_SCOPE: ReplicaScope = {
  kind: LIST_KIND,
  tables: LIST_ROW_TABLES,
  mutators: LIST_ROW_MUTATORS,
};

/**
 * The list feed: the row store's while it is open, Apollo's cache's otherwise.
 * Shards and the scopes a layer names stay Apollo's, which only its path reads.
 */
export const listFeedOnStore: FeedAdapter = {
  kind: SyncScopeKind.ShoppingList,
  pull: (client, scopes) => current().pull(client, scopes),
  snapshot: (client, id) => current().snapshot(client, id),
  evict: (cache, id) => current().evict(cache, id),
  isOnScreen: id => current().isOnScreen(id),
  holdsStoredRows: (cache, id) => current().holdsStoredRows(cache, id),
  reached: ids => current().reached?.(ids),
  storage: listFeedAdapter.storage && listStorage(listFeedAdapter.storage),
  replica: LIST_REPLICA_SCOPE,
  scopesNamedBy: (cache, ids) =>
    listFeedAdapter.scopesNamedBy?.(cache, ids) ?? null,
};
