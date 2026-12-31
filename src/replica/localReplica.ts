import { COLUMN_MOVES } from './columnMoves';
import { forgetPosition, heldScopes, holdPosition } from './feedPositions';
import { requirePlatform } from '#platform/install';
import type { RowDatabaseOpening } from '#platform/ports';
import { errorService } from '#services/errorService';
import { phoneOwnsRows, rowsOwnerUnknown } from '#store/deviceProfile';
import { registerSessionScopedStore } from '#store/sessionScopedStores';
import { emitHistogram } from '#services/telemetry/emitHistogram';
import { launchStage } from '#services/telemetry/launchStage';
import { markDuration } from '#utils/measureMarks';
import {
  REACH_TABLE,
  RowStore,
  type KeptAcrossSessions,
  type RowWriter,
} from './rowStore';
import { schemaOf, type RowTable } from './rowTables';
import { RowWrites, type RowMutatorTable } from './rowWrites';
import { heldReplica, heldReplicaWrites, holdReplica } from './heldReplica';
import { setReplicaStatus } from './replicaStatus';

/**
 * A scope the replica holds: the feed kind that fills it and its tables. The
 * writes that change its rows are every feature's (`ROW_MUTATORS`), as a
 * write can cross scopes.
 */
export interface ReplicaScope {
  readonly kind: string;
  /** The first is the scope's own: its row's id is the scope's, but for reference data. */
  readonly tables: readonly RowTable<unknown, unknown>[];
  /** No account's data: a session end keeps its rows and positions. */
  readonly keptAcrossSessions?: boolean;
}

/** The kinds of `scopes` a session end keeps, and their tables. */
export const keptAcrossSessions = (
  scopes: readonly ReplicaScope[],
): KeptAcrossSessions => {
  const kept = scopes.filter(scope => scope.keptAcrossSessions);
  return {
    kinds: kept.map(scope => scope.kind),
    tables: kept.flatMap(scope => scope.tables.map(table => table.name)),
  };
};

/** The one database every scope's rows are held in. */
export const REPLICA_DATABASE = 'local-replica';

let heldTables: readonly string[] = [];
/** Each kind's own table, whose rows are its scopes. */
let rootTables: ReadonlyMap<string, string> = new Map();
let keptScopes: KeptAcrossSessions = { kinds: [], tables: [] };
/** Where the open replica's writes are shown; told null when it closes. */
let shownThrough: ((writes: RowWrites | null) => void) | null = null;
/** Launch's restore step, kept so a failed open can be tried again. */
let restoring: Parameters<typeof restoreReplica> | null = null;

/**
 * Opens the replica over every scope's tables, its rows changed by
 * `mutators`, once per process, with the positions it keeps; null when even a
 * store in memory could not open.
 */
export function openReplica(
  scopes: readonly ReplicaScope[],
  mutators: RowMutatorTable,
): RowStore | null {
  const opened = heldReplica();
  if (opened) return opened;
  const started = performance.now();
  const tables = scopes.flatMap(scope => scope.tables);
  const roots = new Map(
    scopes.flatMap(({ kind, tables: [root] }) =>
      root ? [[kind, root.name]] : [],
    ),
  );
  let store: RowStore | null = null;
  let engine: RowWrites;
  try {
    store = RowStore.open(
      REPLICA_DATABASE,
      {
        ...schemaOf(tables, COLUMN_MOVES),
        scopes: scopes.map(scope => ({
          kind: scope.kind,
          tables: scope.tables.map(table => table.name),
        })),
      },
      { ownsRows: phoneOwnsRows() },
    );
    engine = new RowWrites(store, tables, mutators);
    holdKeptPositions(store, scopes);
  } catch (error) {
    // A store that cannot open never stops a launch: its scopes' screens say so.
    store?.close();
    errorService.reportError(error, { operation: 'replicaOpen' });
    reportOpen('failed', performance.now() - started);
    return null;
  }
  holdReplica({ store, writes: engine });
  heldTables = tables.map(table => table.name);
  rootTables = roots;
  keptScopes = keptAcrossSessions(scopes);
  reportOpen(
    store.migrated ? 'migrated' : store.opening,
    performance.now() - started,
  );
  emitHistogram('app_replica_size_kb', Math.round(store.bytes() / 1024));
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
 * Launch's restore step, ahead of the pending writes: the replica opens and
 * shows the scopes' writes from then on, handed to `show`, through which the
 * queue reaches them. False where it did not open.
 */
export function restoreReplica(
  scopes: readonly ReplicaScope[],
  mutators: RowMutatorTable,
  show: (writes: RowWrites | null) => void,
): boolean {
  restoring = [scopes, mutators, show];
  const writes = openReplica(scopes, mutators) ? heldReplicaWrites() : null;
  if (!writes) {
    setReplicaStatus('failed');
    return false;
  }
  show(writes);
  shownThrough = show;
  // Told last, so a screen it renders again finds the pending writes on the rows.
  setReplicaStatus('open');
  return true;
}

/** Launch's restore step again, after its open failed; true where it opened. */
export function reopenReplica(): boolean {
  return restoring ? restoreReplica(...restoring) : false;
}

/**
 * Removes the replica's file, then opens it again. What the file held is the
 * server's to send again, and the person's changes wait in the queue; where the
 * phone owns its rows they are gone, so the person is asked first.
 */
export function resetReplica(): boolean {
  try {
    requirePlatform('rowDatabase').remove(REPLICA_DATABASE);
  } catch (error) {
    errorService.reportError(error, { operation: 'replicaReset' });
  }
  return reopenReplica();
}

/**
 * A scope's position is kept with its rows, so the replica's replace those
 * read back from device storage for every kind it holds: a scope it keeps
 * none for reads in full. Launch runs it as the replica opens; a seeded test
 * device runs it again once its seeds have written their positions.
 * @internal
 */
export function holdKeptPositions(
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
  readInFullAt?: number,
): void {
  tx.read(
    'INSERT INTO sync_cursor (scope_id, kind, cursor, snapshot_at) VALUES (?, ?, ?, ?) ' +
      'ON CONFLICT(scope_id) DO UPDATE SET cursor = excluded.cursor, ' +
      'snapshot_at = COALESCE(?, sync_cursor.snapshot_at)',
    [scopeId, kind, cursor, readInFullAt ?? 0, readInFullAt ?? null],
  );
  forgetLapsed(tx, scopeId);
}

function forgetLapsed(tx: RowWriter, scopeId: string): void {
  tx.read('DELETE FROM lapsed_cursor WHERE scope_id = ?', [scopeId]);
  tx.read('DELETE FROM kept_table WHERE scope_id = ?', [scopeId]);
}

/**
 * Marks a scope held whole in `tables` by an answer that gives it no position,
 * in the transaction that lands its rows. The feed still reads it in full.
 */
export function markHeldWhole(
  tx: RowWriter,
  kind: string,
  scopeId: string,
  tables: TableNames,
): void {
  for (const table of tables) {
    tx.read(
      'INSERT OR REPLACE INTO kept_table (scope_id, kind, table_name) VALUES (?, ?, ?)',
      [scopeId, kind, table],
    );
  }
}

/** The scopes held with no position, by id, and each one's kind. */
export const scopesWithoutPosition = (
  store: RowStore,
): ReadonlyMap<string, { readonly kind: string }> =>
  new Map(
    store
      .read('SELECT DISTINCT scope_id, kind FROM kept_table')
      .map(({ scope_id: scopeId, kind }) => [
        String(scopeId),
        { kind: String(kind) },
      ]),
  );

/** Where a scope's read reached, one an update made lapse included. */
export function lastCursorOf(store: RowStore, scopeId: string): string | null {
  const [last] = store.read(
    'SELECT cursor FROM sync_cursor WHERE scope_id = ? UNION ALL SELECT cursor FROM lapsed_cursor WHERE scope_id = ? LIMIT 1',
    [scopeId, scopeId],
  );
  return typeof last?.cursor === 'string' ? last.cursor : null;
}

/** Forgets where a scope's read reached, in the transaction that drops its rows. */
export function deletePosition(tx: RowWriter, scopeId: string): void {
  tx.read('DELETE FROM sync_cursor WHERE scope_id = ?', [scopeId]);
  forgetLapsed(tx, scopeId);
}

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

/** The last answer of `ownScopesOf`, so a write that adds no scope renders nothing. */
const lastOwnScopes = new WeakMap<RowStore, Map<string, ReadonlySet<string>>>();

/** The scopes of `kind` made on a phone that owns its rows: the ones it holds. */
function ownScopesOf(store: RowStore, kind: string): ReadonlySet<string> {
  const root = rootTables.get(kind);
  const ids = root
    ? store.read(`SELECT id FROM ${root}`).map(({ id }) => String(id))
    : [];
  const byKind =
    lastOwnScopes.get(store) ?? new Map<string, ReadonlySet<string>>();
  lastOwnScopes.set(store, byKind);
  const last = byKind.get(kind);
  if (last?.size === ids.length && ids.every(id => last.has(id))) return last;
  const scopes = new Set(ids);
  byKind.set(kind, scopes);
  return scopes;
}

/** The scopes of `kind` the person reaches; null before the reach was read. */
export function reachOf(
  store: RowStore,
  kind: string,
): ReadonlySet<string> | null {
  if (store.ownsRows) return ownScopesOf(store, kind);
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

/** The tables a reader needs whole, by name: every one whose rows it reads. */
export type TableNames = readonly [string, ...string[]];

/**
 * The scopes held whole in the tables bound to it (`heldBy`): those the feed
 * has read in full, those an update made lapse that kept all these tables, and
 * those read ahead of the feed (`markHeldWhole`).
 */
const HELD_SCOPES =
  'SELECT scope_id, kind FROM sync_cursor UNION ALL SELECT scope_id, kind FROM kept_table ' +
  'WHERE table_name IN (SELECT value FROM json_each(?)) GROUP BY scope_id HAVING COUNT(*) = ?';

const heldBy = (tables: TableNames): readonly [string, number] => [
  JSON.stringify(tables),
  tables.length,
];

/**
 * Whether the device holds every row of scope `scopeId` in `tables`. What a
 * phone owns is whole as it stands.
 */
export function holdsScope(
  store: RowStore,
  scopeId: string,
  tables: TableNames,
): boolean {
  if (store.ownsRows) return true;
  return (
    store.read(`SELECT 1 AS held FROM (${HELD_SCOPES}) WHERE scope_id = ?`, [
      ...heldBy(tables),
      scopeId,
    ]).length > 0
  );
}

/** The scopes of `kind` the device holds every row of in `tables`. */
export function scopesHeldOf(
  store: RowStore,
  kind: string,
  tables: TableNames,
): ReadonlySet<string> {
  if (store.ownsRows) return ownScopesOf(store, kind);
  return new Set(
    store
      .read(`SELECT scope_id FROM (${HELD_SCOPES}) WHERE kind = ?`, [
        ...heldBy(tables),
        kind,
      ])
      .map(({ scope_id: scopeId }) => String(scopeId)),
  );
}

/**
 * Whether the replica holds, in `tables`, every scope of `kind` the person
 * reaches: the reach read, and each scope in it whole. Short of that, what it
 * holds of the kind is not all of it, and reads as not held, never as none.
 */
export function holdsKind(
  store: RowStore,
  kind: string,
  tables: TableNames,
): boolean {
  if (store.ownsRows) return true;
  const reach = reachOf(store, kind);
  if (reach === null) return false;
  const held = scopesHeldOf(store, kind, tables);
  return [...reach].every(id => held.has(id));
}

// A session end empties the replica in place, but for the scopes no account
// owns: the connection stays for the process, and the pending writes clear and
// come back through the client's own. A file this process did not open, or held
// in memory instead, may hold an earlier session's rows, so it is deleted, rows
// and all. No session's end touches rows the phone owns; in storage's recovery
// state nothing tells whose the file is, so it waits for a launch that can.
registerSessionScopedStore('localReplica', () => {
  if (phoneOwnsRows()) return;
  const opened = heldReplica();
  opened?.empty(heldTables, keptScopes);
  if (rowsOwnerUnknown()) return;
  if (!opened || opened.opening === 'memory') {
    requirePlatform('rowDatabase').remove(REPLICA_DATABASE);
  }
});

/**
 * @internal Test seam: the process ends, and its client with it. The
 * connection closes; the database file stays, as it does on the device, so
 * the next open finds the rows as the process left them.
 */
export function endReplicaProcess(): void {
  shownThrough?.(null);
  shownThrough = null;
  heldReplica()?.close();
  holdReplica(null);
  heldTables = [];
  rootTables = new Map();
  keptScopes = { kinds: [], tables: [] };
  restoring = null;
  setReplicaStatus('unopened');
}
