import type { ApolloClient } from '@apollo/client';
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
  FeedAnswer,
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
import type { RowKey, RowWrites, ServerRow } from '#replica/rowWrites';
import { useStore } from '#store';
import { logger } from '#utils/environment';
import { isRecord } from '#utils/isRecord';
import { listInHeldPantries } from '../cache/feedRows';
import { addToHomesCache } from '../hooks/homeCacheUpdaters';
import { homeFeedAdapter } from './homeFeed';
import {
  HomeFeedChangesDocument,
  HomeFeedSnapshotDocument,
  HomeFeedSummaryDocument,
} from './homeFeed.generated';
import {
  HOME_INVITE_TABLE,
  HOME_MEMBERSHIP_TABLE,
  HOME_ROW_TABLES,
  HOME_TABLE,
  STORAGE_LOCATION_TABLE,
} from './homeRows.generated';

const SNAPSHOT_PAGE_SIZE = 100;
// The server's largest page, sent as a variable: the server's cost rule
// multiplies a literal `first` into the selection beneath it.
const WHOLE_PAGE = 100;
// A position's kind is the feed's string.
const HOME_KIND: string = SyncScopeKind.Home;

/** The nodes of a connection the summary reads. */
const nodesOf = (connection: unknown): Record<string, unknown>[] =>
  isRecord(connection) && Array.isArray(connection.edges)
    ? connection.edges.flatMap((edge: unknown) =>
        isRecord(edge) && isRecord(edge.node) ? [edge.node] : [],
      )
    : [];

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
    ...ofHome(HOME_INVITE_TABLE.name),
    ...ofHome(STORAGE_LOCATION_TABLE.name),
  ];
}

/** The join switch and code a held home shows, which a pull can move. */
function joinOf(store: RowStore, homeId: string): string | null {
  const [home] = store.read(
    `SELECT allowJoinCode, joinCode FROM ${HOME_TABLE.name} WHERE id = ?`,
    [homeId],
  );
  return home ? `${String(home.allowJoinCode)}:${String(home.joinCode)}` : null;
}

const locationIdsOf = (store: RowStore, homeId: string): Set<string> =>
  new Set(
    store
      .read(`SELECT id FROM ${STORAGE_LOCATION_TABLE.name} WHERE homeId = ?`, [
        homeId,
      ])
      .map(({ id }) => String(id)),
  );

/**
 * The values and people a pull leaves out, as the home's rows: its own
 * computed columns, its members and invites, and its storage locations. A
 * node the summary lists under the home is that home's, whatever it says.
 */
async function readSummary(
  client: ApolloClient,
  homeId: string,
): Promise<FeedAnswer<ServerRow[]>> {
  const { data, error } = await rawQuery(client, HomeFeedSummaryDocument, {
    id: homeId,
    wholePage: WHOLE_PAGE,
  });
  const home = data && isRecord(data.home) ? data.home : null;
  if (error || !data || !home) {
    logger.warn('Home feed: the summary was not read', error);
    return {
      error: error ?? new Error('Home feed: the home was not answered'),
    };
  }
  const ofHome = { __typename: 'Home', id: homeId };
  return {
    data: feedRowsOf(HOME_ROW_TABLES, [
      home,
      ...nodesOf(home.membersConnection).map(node => ({ ...node, homeId })),
      ...nodesOf(home.invitesConnection).map(node => ({
        ...node,
        home: ofHome,
      })),
      ...nodesOf(data.storageLocations).map(node => ({ ...node, homeId })),
    ]),
  };
}

/**
 * A home's rows after a page that added or took a member, an invite or a
 * location, or moved its join link: the summary, read and landed. A location
 * new to the home is placed in its held pantries, which read Apollo's cache
 * until the pantry moves.
 */
async function completeAfterPull(
  client: ApolloClient,
  rows: RowWrites,
  homeId: string,
  newLocations: readonly string[],
): Promise<FeedAnswer<true>> {
  const readAt = Date.now();
  const summary = await readSummary(client, homeId);
  if (summary.data === undefined) return summary;
  rows.applyServer({ rows: summary.data, readAt });
  const listed = new Set(
    summary.data
      .filter(({ table }) => table === STORAGE_LOCATION_TABLE.name)
      .map(({ row }) => row.id),
  );
  listInHeldPantries(
    client.cache,
    homeId,
    newLocations.filter(id => listed.has(id)),
  );
  return { data: true };
}

function pageOf(
  client: ApolloClient,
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
  let newLocations: string[] | null = null;
  return {
    scopeId,
    status,
    cursor,
    hasMore: entry.hasMore === true,
    applied: feedAppliedOf(entry.applied),
    // One transaction: the rows, the removals and the position land together.
    apply: () => {
      const joinBefore = joinOf(store, scopeId);
      const heldLocations = locationIdsOf(store, scopeId);
      rows.applyServer({
        rows: changed,
        removed,
        readAt,
        also: tx => {
          if (cursor) writePosition(tx, HOME_KIND, scopeId, cursor);
        },
      });
      const touched = [...changed, ...removed].some(
        ({ table }) => table !== HOME_TABLE.name,
      );
      const joinMoved =
        joinBefore !== null &&
        changed.some(({ table }) => table === HOME_TABLE.name) &&
        joinOf(store, scopeId) !== joinBefore;
      newLocations =
        touched || joinMoved
          ? changed
              .filter(({ table }) => table === STORAGE_LOCATION_TABLE.name)
              .map(({ row }) => row.id)
              .filter(id => !heldLocations.has(id))
          : null;
    },
    afterApply: () =>
      newLocations
        ? completeAfterPull(client, rows, scopeId, newLocations)
        : Promise.resolve({ data: true }),
  };
}

/** The home feed over the replica: Apollo's cache is never written its rows. */
function rowFeedAdapter(rows: RowWrites, store: RowStore): FeedAdapter {
  return {
    kind: SyncScopeKind.Home,

    async pull(client, scopes: readonly FeedScopeCursor[]) {
      const readAt = Date.now();
      const { data, error } = await rawQuery(client, HomeFeedChangesDocument, {
        input: {
          scopes: scopes.map(({ id, cursor }) => ({
            kind: SyncScopeKind.Home,
            id,
            cursor,
          })),
        },
      });
      const pages = data?.syncChanges;
      if (error || !Array.isArray(pages)) return { error };
      return {
        data: pages.flatMap((page: unknown) =>
          isRecord(page) ? [pageOf(client, rows, store, page, readAt)] : [],
        ),
      };
    },

    async snapshot(client, id) {
      const readAt = Date.now();
      const answer = await readWholeScope<unknown>(async after => {
        const { data, error } = await rawQuery(
          client,
          HomeFeedSnapshotDocument,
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
      let summary: ServerRow[] = [];
      if (status === SyncPageStatus.Current) {
        const read = await readSummary(client, id);
        if (read.data === undefined) return read;
        summary = read.data;
      }
      const landed = [...feedRowsOf(HOME_ROW_TABLES, entries), ...summary];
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
  mutators: {},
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
