import { readWholeScope } from '#apollo/feed/readWholeScope';
import {
  feedAppliedOf,
  feedRemovalsOf,
  feedRowsOf,
  isStatus,
  rawQuery,
  textOf,
} from '#apollo/feed/rowFeedParts';
import type {
  FeedAdapter,
  FeedPage,
  FeedScopeCursor,
} from '#apollo/feed/types';
import { dropHome } from '#domain/dropHome';
import { SyncPageStatus, SyncScopeKind } from '#graphql/generated/schemaTypes';
import {
  heldReplica,
  heldReplicaWrites,
  writePosition,
  writeReach,
  type ReplicaScope,
} from '#replica/localReplica';
import type { RowStore } from '#replica/rowStore';
import type { RowKey, RowWrites } from '#replica/rowWrites';
import { useStore } from '#store';
import { isRecord } from '#utils/isRecord';
import { listInHeldPantries } from '../cache/feedRows';
import { addToHomesCache } from '../hooks/homeCacheUpdaters';
import { homeFeedAdapter } from './homeFeed';
import {
  HomeReplicaChangesDocument,
  HomeReplicaSnapshotDocument,
} from './homeReplica.generated';
import {
  HOME_MEMBERSHIP_TABLE,
  HOME_ROW_TABLES,
  HOME_TABLE,
  STORAGE_LOCATION_TABLE,
} from '#entities/home/homeRows.generated';

const SNAPSHOT_PAGE_SIZE = 100;
// A position's kind is the feed's string.
const HOME_KIND: string = SyncScopeKind.Home;

/** Every row the device holds for a home: its own, its members' and places'. */
function rowsOfHome(store: RowStore, homeId: string): RowKey[] {
  const ofHome = (table: string) =>
    store
      .read(`SELECT id FROM ${table} WHERE homeId = ?`, [homeId])
      .map(({ id }) => ({ table, id: String(id) }));
  const own = store.read(`SELECT id FROM ${HOME_TABLE.name} WHERE id = ?`, [
    homeId,
  ]);
  return [
    ...own.map(({ id }) => ({ table: HOME_TABLE.name, id: String(id) })),
    ...ofHome(HOME_MEMBERSHIP_TABLE.name),
    ...ofHome(STORAGE_LOCATION_TABLE.name),
  ];
}

const locationIdsOf = (store: RowStore, homeId: string): Set<string> =>
  new Set(
    store
      .read(`SELECT id FROM ${STORAGE_LOCATION_TABLE.name} WHERE homeId = ?`, [
        homeId,
      ])
      .map(({ id }) => String(id)),
  );

function pageOf(
  rows: RowWrites,
  store: RowStore,
  entry: Record<string, unknown>,
  readAt: number,
): FeedPage {
  const scopeId = textOf(isRecord(entry.scope) ? entry.scope.id : null) ?? '';
  const cursor = textOf(entry.cursor);
  const status = isStatus(entry.status) ? entry.status : SyncPageStatus.Current;
  const changed = feedRowsOf(HOME_ROW_TABLES, entry.changed);
  const removed = feedRemovalsOf(HOME_ROW_TABLES, entry.removed);
  return {
    scopeId,
    status,
    cursor,
    hasMore: entry.hasMore === true,
    applied: feedAppliedOf(entry.applied),
    // One transaction: the rows, the removals and the position land together.
    apply: cache => {
      const held = locationIdsOf(store, scopeId);
      rows.applyServer({
        rows: changed,
        removed,
        readAt,
        also: tx => {
          if (cursor) writePosition(tx, HOME_KIND, scopeId, cursor);
        },
      });
      // A new location joins its home's held pantries, which read Apollo's
      // cache until the pantry moves.
      listInHeldPantries(
        cache,
        scopeId,
        changed
          .filter(({ table }) => table === STORAGE_LOCATION_TABLE.name)
          .map(({ row }) => row.id)
          .filter(id => !held.has(id)),
      );
    },
  };
}

/** The home feed over the replica: Apollo's cache is never written its rows. */
function rowFeedAdapter(rows: RowWrites, store: RowStore): FeedAdapter {
  return {
    kind: SyncScopeKind.Home,

    async pull(client, scopes: readonly FeedScopeCursor[]) {
      const readAt = Date.now();
      const { data, error } = await rawQuery(
        client,
        HomeReplicaChangesDocument,
        {
          input: {
            scopes: scopes.map(({ id, cursor }) => ({
              kind: SyncScopeKind.Home,
              id,
              cursor,
            })),
          },
        },
      );
      const pages = data?.syncChanges;
      if (error || !Array.isArray(pages)) return { error };
      return {
        data: pages.flatMap((page: unknown) =>
          isRecord(page) ? [pageOf(rows, store, page, readAt)] : [],
        ),
      };
    },

    async snapshot(client, id) {
      const readAt = Date.now();
      const answer = await readWholeScope<unknown>(async after => {
        const { data, error } = await rawQuery(
          client,
          HomeReplicaSnapshotDocument,
          {
            input: {
              kind: SyncScopeKind.Home,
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
      const landed = feedRowsOf(HOME_ROW_TABLES, entries);
      const kept = new Set(
        landed.map(({ table, row }) => `${table}:${row.id}`),
      );
      return {
        data: {
          status,
          cursor,
          // The home's rows become exactly these; writes run again over them.
          replace: cache => {
            rows.applyServer({
              rows: landed,
              removed: rowsOfHome(store, id).filter(
                ({ table, id: rowId }) => !kept.has(`${table}:${rowId}`),
              ),
              readAt,
              also: tx => {
                if (cursor)
                  writePosition(tx, HOME_KIND, id, cursor, Date.now());
              },
            });
            // A home read in full is the person's: the homes list, still
            // read from Apollo's cache, names it.
            addToHomesCache(
              cache,
              { __typename: 'Home', id },
              { position: 'end' },
            );
          },
        },
      };
    },

    evict(cache, id) {
      rows.applyServer({
        removed: rowsOfHome(store, id),
        also: tx => tx.read('DELETE FROM sync_cursor WHERE scope_id = ?', [id]),
      });
      dropHome(cache, id);
    },

    isOnScreen: id => useStore.getState().selectedHomeId === id,

    holdsStoredRows: (_cache, id) =>
      store.read('SELECT 1 AS held FROM sync_cursor WHERE scope_id = ?', [id])
        .length > 0,

    reached: ids => {
      store.transaction(tx => writeReach(tx, HOME_KIND, ids));
    },
  };
}

let adapter: { rows: RowWrites; feed: FeedAdapter } | null = null;

/** The row adapter while the replica is open; null with it closed. */
function rowFeed(): FeedAdapter | null {
  const rows = heldReplicaWrites();
  const store = heldReplica();
  if (!rows || !store) return null;
  if (adapter?.rows !== rows)
    adapter = { rows, feed: rowFeedAdapter(rows, store) };
  return adapter.feed;
}

const current = (): FeedAdapter => rowFeed() ?? homeFeedAdapter;

/** The homes' tables, which the replica holds where the build allows. */
const HOME_REPLICA_SCOPE: ReplicaScope = {
  kind: HOME_KIND,
  tables: HOME_ROW_TABLES,
};

/** The home feed: the replica's while it is open, Apollo's cache's otherwise. */
export const homeFeedOnStore: FeedAdapter = {
  kind: SyncScopeKind.Home,
  pull: (client, scopes) => current().pull(client, scopes),
  snapshot: (client, id) => current().snapshot(client, id),
  evict: (cache, id) => current().evict(cache, id),
  isOnScreen: id => current().isOnScreen(id),
  holdsStoredRows: (cache, id) => current().holdsStoredRows(cache, id),
  reached: ids => current().reached?.(ids),
  replica: HOME_REPLICA_SCOPE,
};
