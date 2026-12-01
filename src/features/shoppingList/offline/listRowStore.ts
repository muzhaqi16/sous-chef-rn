import type { ApolloCache } from '@apollo/client';
import {
  forgetPosition,
  heldScopes,
  holdPosition,
} from '#apollo/feed/feedPositions';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { pendingWritesOf } from '#apollo/pendingWrites/pendingWrites';
import { RowStore } from '#replica/rowStore';
import { schemaOf } from '#replica/rowTables';
import { RowWrites } from '#replica/rowWrites';
import { buildAllows } from '#config/buildFlags';
import { requirePlatform } from '#platform/install';
import { registerSessionScopedStore } from '#store/sessionScopedStores';
import { logger } from '#utils/environment';
import { emitHistogram } from '#utils/emitHistogram';
import { launchStage } from '#utils/launchStage';
import { markDuration } from '#utils/measureMarks';
import type { RowDatabaseOpening } from '#platform/ports';
import { LIST_ROW_TABLES } from './listRows.generated';
import { LIST_ROW_MUTATORS } from './localWrites';

/** The database the lists are held in. */
export const LIST_ROWS_DATABASE = 'shopping-lists';

let opened: RowStore | null = null;
let writes: RowWrites | null = null;
let shownThrough: ApolloCache | null = null;

/**
 * Opens the list store, once per process, with the positions it keeps; null
 * when even a store in memory could not open.
 */
export function openListRowStore(): RowStore | null {
  if (opened) return opened;
  const started = performance.now();
  let store: RowStore | null = null;
  let engine: RowWrites;
  try {
    store = RowStore.open(LIST_ROWS_DATABASE, schemaOf(LIST_ROW_TABLES));
    engine = new RowWrites(store, LIST_ROW_TABLES, LIST_ROW_MUTATORS);
    holdKeptPositions(store);
  } catch (error) {
    // The lists stay in Apollo's cache: a store that cannot open never stops a launch.
    store?.close();
    logger.warn('The list row store did not open', error);
    reportOpen('failed', performance.now() - started);
    return null;
  }
  opened = store;
  writes = engine;
  reportOpen(
    store.migrated ? 'migrated' : store.opening,
    performance.now() - started,
  );
  launchStage('held_data_ready');
  return store;
}

/**
 * How long the store took to open, and how it opened. Only a file holding rows
 * can be migrated: a remade or in-memory store starts empty.
 */
function reportOpen(
  outcome: RowDatabaseOpening | 'migrated' | 'failed',
  ms: number,
): void {
  emitHistogram('app_replica_open_ms', ms, { outcome });
  markDuration(`replicaOpen:${outcome}`, ms);
}

/**
 * Launch's restore step, ahead of the pending writes: where the build holds
 * lists as rows, the store opens and shows the list writes from then on. The
 * queue still reaches them through the cache's pending writes, which hand them
 * over. False where the lists stay in Apollo's cache.
 */
export function restoreListRows(cache: ApolloCache): boolean {
  if (!buildAllows('listRowStore') || !openListRowStore() || !writes) {
    return false;
  }
  pendingWritesOf(cache).setReplica(writes);
  shownThrough = cache;
  return true;
}

/**
 * A list's position is kept with its rows, so the store's replace those read
 * back from device storage: a list it keeps none for reads in full.
 */
function holdKeptPositions(store: RowStore): void {
  const kept = store.read(
    'SELECT scope_id, cursor, snapshot_at FROM sync_cursor',
  );
  const keptIds = new Set(kept.map(({ scope_id: scopeId }) => String(scopeId)));
  // A position's kind is the feed's string.
  const listKind: string = SyncScopeKind.ShoppingList;
  const unkept = [...heldScopes()].filter(
    ([scopeId, { kind }]) => kind === listKind && !keptIds.has(scopeId),
  );
  unkept.forEach(([scopeId]) => {
    forgetPosition(scopeId);
  });
  for (const { scope_id: scopeId, cursor, snapshot_at: snapshotAt } of kept) {
    if (typeof cursor !== 'string') continue;
    holdPosition(String(scopeId), {
      kind: SyncScopeKind.ShoppingList,
      cursor,
      snapshotAt: typeof snapshotAt === 'number' ? snapshotAt : 0,
    });
  }
}

/** The engine showing the list writes, once the store has opened. */
export const heldListRowWrites = (): RowWrites | null => writes;

/**
 * The list store, opened at launch where the build holds lists as rows; null
 * where the lists live in Apollo's cache. It holds for the whole process.
 */
export const heldListRowStore = (): RowStore | null => opened;

// A session end empties the store in place: the connection stays for the
// process, and the pending writes clear and come back through the client's
// own. A file this process did not open, or held in memory instead, may hold
// an earlier session's rows, so it is deleted, rows and all.
registerSessionScopedStore('listRowStore', () => {
  opened?.empty(LIST_ROW_TABLES.map(table => table.name));
  if (!opened || opened.opening === 'memory') {
    requirePlatform('rowDatabase').remove(LIST_ROWS_DATABASE);
  }
});

/**
 * @internal Test seam: the process ends, and its client with it. The
 * connection closes; the database file stays, as it does on the device, so
 * the next open finds the rows as the process left them.
 */
export function endListRowStoreProcess(): void {
  if (shownThrough) pendingWritesOf(shownThrough).setReplica(null);
  shownThrough = null;
  opened?.close();
  opened = null;
  writes = null;
}
