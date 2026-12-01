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
import { logger } from '#utils/environment';
import { emitHistogram } from '#utils/emitHistogram';
import { launchStage } from '#utils/launchStage';
import { markDuration } from '#utils/measureMarks';
import { RowStore, type RowWriter } from './rowStore';
import { schemaOf, type RowTable } from './rowTables';
import { RowWrites, type RowMutatorTable } from './rowWrites';

/** A scope the replica holds: the feed kind that fills it, and its rows' engine. */
export interface ReplicaScope {
  readonly kind: string;
  readonly tables: readonly RowTable<unknown, unknown>[];
  readonly mutators: RowMutatorTable;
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
 * Opens the replica over every scope's tables, once per process, with the
 * positions it keeps; null when even a store in memory could not open.
 */
export function openReplica(scopes: readonly ReplicaScope[]): RowStore | null {
  if (opened) return opened;
  const started = performance.now();
  const tables = scopes.flatMap(scope => scope.tables);
  let store: RowStore | null = null;
  let engine: RowWrites;
  try {
    store = RowStore.open(REPLICA_DATABASE, schemaOf(tables));
    engine = new RowWrites(
      store,
      tables,
      scopes.reduce<RowMutatorTable>(
        (all, scope) => ({ ...all, ...scope.mutators }),
        {},
      ),
    );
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
): boolean {
  if (!buildAllows('localReplica') || !openReplica(scopes) || !writes) {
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
