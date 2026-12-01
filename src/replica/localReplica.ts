import type { ApolloCache } from '@apollo/client';
import {
  forgetPosition,
  heldScopes,
  holdPosition,
} from '#apollo/feed/feedPositions';
import { pendingWritesOf } from '#apollo/pendingWrites/pendingWrites';
import { buildAllows } from '#config/buildFlags';
import { requirePlatform } from '#platform/install';
import type { RowDatabaseOpening } from '#platform/ports';
import { registerSessionScopedStore } from '#store/sessionScopedStores';
import { errorService } from '#services/errorService';
import { logger } from '#utils/environment';
import { emitHistogram } from '#utils/emitHistogram';
import { launchStage } from '#utils/launchStage';
import { markDuration } from '#utils/measureMarks';
import { RowStore, type RowWriter } from './rowStore';
import { schemaOf, type RowTable } from './rowTables';
import { RowWrites, type RowMutatorTable } from './rowWrites';

/**
 * A scope the replica holds: the feed kind that fills it and its tables. The
 * writes that change its rows are every feature's (`ROW_MUTATORS`), as a
 * write can cross scopes.
 */
export interface ReplicaScope {
  readonly kind: string;
  readonly tables: readonly RowTable<unknown, unknown>[];
  /** The upgrade: what the build before held of the scope, landed as rows once. */
  importHeld?(rows: RowWrites): void;
}

/** The one database every scope's rows are held in. */
export const REPLICA_DATABASE = 'local-replica';

/** Databases earlier builds held rows in, removed when the replica is made. */
const RETIRED_DATABASES = ['shopping-lists'];

let opened: RowStore | null = null;
let writes: RowWrites | null = null;
let heldTables: readonly string[] = [];
let shownThrough: ApolloCache | null = null;

/**
 * Opens the replica over every scope's tables, its rows changed by
 * `mutators`, once per process, with the positions it keeps; null when even a
 * store in memory could not open.
 */
export function openReplica(
  scopes: readonly ReplicaScope[],
  mutators: RowMutatorTable,
): RowStore | null {
  if (opened) return opened;
  const started = performance.now();
  const tables = scopes.flatMap(scope => scope.tables);
  let store: RowStore | null = null;
  let engine: RowWrites;
  try {
    store = RowStore.open(REPLICA_DATABASE, schemaOf(tables));
    engine = new RowWrites(store, tables, mutators);
    importOnce(store, engine, scopes);
    holdKeptPositions(store, scopes);
  } catch (error) {
    // The scopes stay in Apollo's cache: a store that cannot open never stops a launch.
    store?.close();
    logger.warn('The local replica did not open', error);
    reportOpen('failed', performance.now() - started);
    return null;
  }
  opened = store;
  writes = engine;
  heldTables = tables.map(table => table.name);
  reportOpen(
    store.migrated ? 'migrated' : store.opening,
    performance.now() - started,
  );
  emitHistogram('app_replica_size_kb', Math.round(store.bytes() / 1024));
  if (store.created) removeRetired();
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

const IMPORTED = 'apollo-import';

/**
 * The first open after the upgrade imports what each scope's earlier store
 * held, once. A scope whose import fails reads in full instead: it never
 * stops the open.
 */
function importOnce(
  store: RowStore,
  rows: RowWrites,
  scopes: readonly ReplicaScope[],
): void {
  if (
    store.read('SELECT 1 FROM replica_once WHERE id = ?', [IMPORTED]).length
  ) {
    return;
  }
  for (const scope of scopes) {
    try {
      scope.importHeld?.(rows);
    } catch (error) {
      errorService.reportError(error, { operation: `Import ${scope.kind}` });
    }
  }
  store.transaction(tx =>
    tx.put('replica_once', { id: IMPORTED, at: Date.now() }),
  );
}

function removeRetired(): void {
  for (const name of RETIRED_DATABASES) {
    requirePlatform('rowDatabase').remove(name);
  }
}

/**
 * Launch's restore step, ahead of Apollo's shards and the pending writes:
 * where the build holds scopes as rows, the replica opens and shows their
 * writes from then on. The queue still reaches them through the cache's
 * pending writes, which hand them over. False where they stay in Apollo's cache.
 */
export function restoreReplica(
  cache: ApolloCache,
  scopes: readonly ReplicaScope[],
  mutators: RowMutatorTable,
): boolean {
  if (
    !buildAllows('localReplica') ||
    !openReplica(scopes, mutators) ||
    !writes
  ) {
    return false;
  }
  pendingWritesOf(cache).setReplica(writes);
  shownThrough = cache;
  return true;
}

/**
 * A scope's position is kept with its rows, so the replica's replace those
 * read back from device storage for every kind it holds: a scope it keeps
 * none for reads in full.
 */
function holdKeptPositions(
  store: RowStore,
  scopes: readonly ReplicaScope[],
): void {
  const kinds = new Set(scopes.map(scope => scope.kind));
  const kept = store.read(
    'SELECT scope_id, kind, cursor, snapshot_at FROM sync_cursor',
  );
  const keptIds = new Set(kept.map(({ scope_id: scopeId }) => String(scopeId)));
  const unkept = [...heldScopes()].filter(
    ([scopeId, { kind }]) => kinds.has(kind) && !keptIds.has(scopeId),
  );
  unkept.forEach(([scopeId]) => {
    forgetPosition(scopeId);
  });
  for (const { scope_id: scopeId, kind, cursor, snapshot_at: at } of kept) {
    if (typeof cursor !== 'string' || typeof kind !== 'string') continue;
    holdPosition(String(scopeId), {
      kind,
      cursor,
      snapshotAt: typeof at === 'number' ? at : 0,
    });
  }
}

/**
 * Where a scope's read reached, written in the transaction that lands its
 * rows; a read in full also dates it.
 */
export function writePosition(
  tx: RowWriter,
  kind: string,
  scopeId: string,
  cursor: string,
  snapshotAt?: number,
): void {
  tx.read(
    'INSERT INTO sync_cursor (scope_id, kind, cursor, snapshot_at) VALUES (?, ?, ?, ?) ' +
      'ON CONFLICT(scope_id) DO UPDATE SET cursor = excluded.cursor, ' +
      'snapshot_at = COALESCE(?, sync_cursor.snapshot_at)',
    [scopeId, kind, cursor, snapshotAt ?? 0, snapshotAt ?? null],
  );
}

/** The table a read of the reach watches: each reach read writes it. */
export const REACH_TABLE = 'reach_read';

/**
 * The scopes of `kind` the server says the person reaches, from a read of the
 * whole reach, and when it said so; written as the feed engine reads it.
 */
export function writeReach(
  tx: RowWriter,
  kind: string,
  scopeIds: readonly string[],
): void {
  const reached = new Set(scopeIds);
  for (const { id } of tx.read('SELECT id FROM scope_reach WHERE kind = ?', [
    kind,
  ])) {
    if (!reached.has(String(id))) tx.remove('scope_reach', String(id));
  }
  for (const id of reached) tx.put('scope_reach', { id, kind });
  tx.put(REACH_TABLE, { id: kind, read_at: Date.now() });
}

/** The scopes of `kind` the person reaches; null before the reach was read. */
export function reachOf(
  store: RowStore,
  kind: string,
): ReadonlySet<string> | null {
  if (
    store.read(`SELECT 1 FROM ${REACH_TABLE} WHERE id = ?`, [kind]).length === 0
  ) {
    return null;
  }
  return new Set(
    store
      .read('SELECT id FROM scope_reach WHERE kind = ?', [kind])
      .map(({ id }) => String(id)),
  );
}

/**
 * Whether the replica holds every scope of `kind` the person reaches: the
 * reach read, and each scope in it read in full. Short of that, what it holds
 * of the kind is not the whole of it, and reads as not held, never as none.
 */
export function holdsKind(store: RowStore, kind: string): boolean {
  if (reachOf(store, kind) === null) return false;
  const [unread] = store.read(
    'SELECT COUNT(*) AS n FROM scope_reach r LEFT JOIN sync_cursor c ON c.scope_id = r.id WHERE r.kind = ? AND c.scope_id IS NULL',
    [kind],
  );
  return unread?.n === 0;
}

/** The engine showing the scopes' writes, once the replica has opened. */
export const heldReplicaWrites = (): RowWrites | null => writes;

/**
 * The replica, opened at launch where the build holds scopes as rows; null
 * where they live in Apollo's cache. It holds for the whole process.
 */
export const heldReplica = (): RowStore | null => opened;

// A session end empties the replica in place: the connection stays for the
// process, and the pending writes clear and come back through the client's
// own. A file this process did not open, or held in memory instead, may hold
// an earlier session's rows, so it is deleted, rows and all, with the ones
// earlier builds held rows in.
registerSessionScopedStore('localReplica', () => {
  opened?.empty(heldTables);
  if (!opened || opened.opening === 'memory') {
    requirePlatform('rowDatabase').remove(REPLICA_DATABASE);
    removeRetired();
  }
});

/**
 * @internal Test seam: the process ends, and its client with it. The
 * connection closes; the database file stays, as it does on the device, so
 * the next open finds the rows as the process left them.
 */
export function endReplicaProcess(): void {
  if (shownThrough) pendingWritesOf(shownThrough).setReplica(null);
  shownThrough = null;
  opened?.close();
  opened = null;
  writes = null;
  heldTables = [];
}
