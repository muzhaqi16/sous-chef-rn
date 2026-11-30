import type { ApolloCache } from '@apollo/client';
import {
  forgetPosition,
  heldScopes,
  holdPosition,
} from '#apollo/feed/feedPositions';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { pendingWritesOf } from '#apollo/pendingWrites/pendingWrites';
import { RowStore } from '#apollo/rowStore/rowStore';
import { schemaOf } from '#apollo/rowStore/rowTables';
import { RowWrites } from '#apollo/rowStore/rowWrites';
import { buildAllows } from '#config/featureFlags';
import { requirePlatform } from '#platform/install';
import { registerSessionScopedStore } from '#store/sessionScopedStores';
import { logger } from '#utils/environment';
import { markDuration, markSinceStart } from '#utils/measureMarks';
import { LIST_ROWS_VERSION, LIST_ROW_TABLES } from './listRows.generated';
import { LIST_ROW_MUTATORS } from './localWrites';

/** The database the lists are held in. */
export const LIST_ROWS_DATABASE = 'shopping-lists';

let opened: RowStore | null = null;
let writes: RowWrites | null = null;
let shownThrough: ApolloCache | null = null;

/**
 * Opens the list store, once per process, with the positions it keeps; null
 * where the host cannot open it encrypted.
 */
export function openListRowStore(): RowStore | null {
  if (opened) return opened;
  markSinceStart('rowStoreOpenStarts');
  const started = performance.now();
  let store: RowStore | null = null;
  try {
    store = RowStore.open(
      LIST_ROWS_DATABASE,
      schemaOf(LIST_ROWS_VERSION, LIST_ROW_TABLES),
    );
  } catch (error) {
    // The lists stay in Apollo's cache: a store that cannot open never stops a launch.
    logger.warn('The list row store did not open', error);
  }
  if (!store) return null;
  opened = store;
  writes = new RowWrites(store, LIST_ROW_TABLES, LIST_ROW_MUTATORS);
  holdKeptPositions(store);
  markDuration('rowStoreOpen', performance.now() - started);
  markSinceStart('heldListsReady:rows');
  return store;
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
  pendingWritesOf(cache).attachRows(writes);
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
// own. A database this process never opened is deleted, rows and all.
registerSessionScopedStore('listRowStore', () => {
  if (!opened) {
    requirePlatform('rowDatabase').remove(LIST_ROWS_DATABASE);
    return;
  }
  opened.empty(LIST_ROW_TABLES.map(table => table.name));
});

/**
 * @internal Test seam: the process ends, and its client with it. The
 * connection closes; the database file stays, as it does on the device, so
 * the next open finds the rows as the process left them.
 */
export function endListRowStoreProcess(): void {
  if (shownThrough) pendingWritesOf(shownThrough).attachRows(null);
  shownThrough = null;
  opened?.close();
  opened = null;
  writes = null;
}
