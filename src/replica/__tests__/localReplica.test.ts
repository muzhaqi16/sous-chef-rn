import { InMemoryCache } from '@apollo/client';
import { createNodeRowDatabase } from '#/test-utils/nodeRowDatabase';
import { emitHistogram } from '#utils/emitHistogram';
import { resetLaunchStages } from '#utils/launchStage';
import { requirePlatform } from '#platform/install';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import { memoryRowDatabase } from '#/test-utils/memoryPlatform';
import {
  clearPositions,
  holdPosition,
  positionOf,
} from '#replica/feedPositions';
import {
  pendingWritesOf,
  showReplicaIn,
} from '#apollo/pendingWrites/pendingWrites';
import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';
import { ROW_MUTATORS } from '#apollo/pendingWrites/localWriteRegistry';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { errorService } from '#services/errorService';
import {
  endReplicaProcess,
  keptAcrossSessions,
  openReplica,
  reopenReplica,
  REPLICA_DATABASE,
  resetReplica,
  restoreReplica,
} from '../localReplica';
import { heldReplica, heldReplicaWrites } from '../heldReplica';
import { replicaStatus, watchReplicaStatus } from '../replicaStatus';

// Jest runs no dynamic `import()`, so the emit itself is what the store promises.
jest.mock('#utils/emitHistogram');

beforeEach(() => {
  (globalThis as { __APP_START_TIMESTAMP?: number }).__APP_START_TIMESTAMP =
    Date.now();
  resetLaunchStages();
  jest.mocked(emitHistogram).mockClear();
});

afterEach(() => {
  resetSessionScopedStores();
  endReplicaProcess();
  clearPositions();
  jest.restoreAllMocks();
});

describe('the replica at the restore step', () => {
  it('opens, and shows the scopes’ writes through the cache’s pending writes', () => {
    const cache = new InMemoryCache();
    const attach = jest.spyOn(pendingWritesOf(cache), 'setReplica');

    expect(
      restoreReplica(REPLICA_SCOPES, ROW_MUTATORS, showReplicaIn(cache)),
    ).toBe(true);

    expect(heldReplica()).not.toBeNull();
    expect(attach).toHaveBeenCalledWith(heldReplicaWrites());
  });

  it('opens once for the process', () => {
    const open = jest.spyOn(requirePlatform('rowDatabase'), 'open');

    const first = openReplica(REPLICA_SCOPES, ROW_MUTATORS);

    expect(openReplica(REPLICA_SCOPES, ROW_MUTATORS)).toBe(first);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('reports how it opened, its size, and that held data is ready', () => {
    openReplica(REPLICA_SCOPES, ROW_MUTATORS);

    expect(emitHistogram).toHaveBeenCalledWith(
      'app_replica_open_ms',
      expect.any(Number),
      { outcome: 'opened' },
    );
    expect(emitHistogram).toHaveBeenCalledWith(
      'app_replica_size_kb',
      expect.any(Number),
    );
    expect(emitHistogram).toHaveBeenCalledWith(
      'app_launch_stage_ms',
      expect.any(Number),
      { stage: 'held_data_ready' },
    );
  });

  it('runs on a store in memory where the host has no file to give', () => {
    const open = jest.spyOn(requirePlatform('rowDatabase'), 'open');
    open.mockImplementation(name => ({
      ...createNodeRowDatabase().open(name),
      opening: 'memory',
    }));

    expect(
      restoreReplica(
        REPLICA_SCOPES,
        ROW_MUTATORS,
        showReplicaIn(new InMemoryCache()),
      ),
    ).toBe(true);
    expect(heldReplica()?.opening).toBe('memory');
  });

  it('holds nothing, reported, where the host fails to open', () => {
    jest
      .spyOn(requirePlatform('rowDatabase'), 'open')
      .mockImplementation(() => {
        throw new Error('disk I/O error');
      });

    expect(
      restoreReplica(
        REPLICA_SCOPES,
        ROW_MUTATORS,
        showReplicaIn(new InMemoryCache()),
      ),
    ).toBe(false);
    expect(heldReplica()).toBeNull();
    expect(emitHistogram).toHaveBeenCalledWith(
      'app_replica_open_ms',
      expect.any(Number),
      { outcome: 'failed' },
    );
  });
});

describe('an open that failed', () => {
  const failOnce = () =>
    jest
      .spyOn(requirePlatform('rowDatabase'), 'open')
      .mockImplementationOnce(() => {
        throw new Error('disk I/O error');
      });

  it('is reported once, and opens on a retry, its watchers told', () => {
    failOnce();
    const report = jest.spyOn(errorService, 'reportError');
    const heard = jest.fn();
    const stop = watchReplicaStatus(heard);
    const cache = new InMemoryCache();
    const attach = jest.spyOn(pendingWritesOf(cache), 'setReplica');

    expect(
      restoreReplica(REPLICA_SCOPES, ROW_MUTATORS, showReplicaIn(cache)),
    ).toBe(false);
    expect(replicaStatus()).toBe('failed');
    expect(report).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith(expect.any(Error), {
      operation: 'replicaOpen',
    });

    expect(reopenReplica()).toBe(true);

    expect(replicaStatus()).toBe('open');
    expect(heldReplica()).not.toBeNull();
    expect(attach).toHaveBeenCalledWith(heldReplicaWrites());
    expect(heard).toHaveBeenCalledTimes(2);
    expect(report).toHaveBeenCalledTimes(1);
    stop();
  });

  it('removes the file on a reset, then opens anew', () => {
    memoryRowDatabase()
      .open(REPLICA_DATABASE)
      .connection.run('CREATE TABLE IF NOT EXISTS left_behind (id TEXT)');
    failOnce();
    restoreReplica(
      REPLICA_SCOPES,
      ROW_MUTATORS,
      showReplicaIn(new InMemoryCache()),
    );

    expect(resetReplica()).toBe(true);

    expect(replicaStatus()).toBe('open');
    expect(
      heldReplica()?.read(
        "SELECT name FROM sqlite_master WHERE name = 'left_behind'",
      ),
    ).toEqual([]);
  });
});

/**
 * Replica scopes a session end keeps, each with the reason. The bar is
 * `sessionEndLeavesNoData.test.ts`'s: nothing that identifies the previous
 * person or shows their content to the next one.
 */
const SCOPES_KEPT_ON_PURPOSE: Record<string, string> = {
  REFERENCE:
    'units, categories, currencies and store chains, the same for every account',
};

describe('a session end', () => {
  it('keeps only the scopes no account owns', () => {
    expect(keptAcrossSessions(REPLICA_SCOPES).kinds).toEqual(
      Object.keys(SCOPES_KEPT_ON_PURPOSE),
    );
  });

  it('empties the open store in place, its watchers told', () => {
    const store = openReplica(REPLICA_SCOPES, ROW_MUTATORS);
    store?.transaction(tx =>
      tx.put('shopping_list', { id: 'list-1', name: 'Groceries' }),
    );
    const heard = jest.fn();
    store?.watch(['shopping_list'], heard);

    resetSessionScopedStores();

    expect(heldReplica()).toBe(store);
    expect(store?.read('SELECT * FROM shopping_list')).toEqual([]);
    expect(heard).toHaveBeenCalledWith([
      { table: 'shopping_list', ids: new Set(['list-1']) },
    ]);
  });

  it('keeps the reference data no account owns, with its position, and empties the rest', () => {
    const store = openReplica(REPLICA_SCOPES, ROW_MUTATORS);
    store?.transaction(tx => {
      tx.put('unit', { id: 'unit-lb', name: 'pound' });
      tx.put('shopping_list', { id: 'list-1', name: 'Groceries' });
      tx.read(
        "INSERT INTO sync_cursor (scope_id, kind, cursor, snapshot_at) VALUES ('reference', 'REFERENCE', 'r-1', 0), ('list-1', 'SHOPPING_LIST', 'c-1', 0)",
      );
    });

    resetSessionScopedStores();

    expect(store?.read('SELECT id FROM unit')).toEqual([{ id: 'unit-lb' }]);
    expect(store?.read('SELECT * FROM shopping_list')).toEqual([]);
    expect(store?.read('SELECT scope_id FROM sync_cursor')).toEqual([
      { scope_id: 'reference' },
    ]);
  });

  it('deletes a database this process never opened, and the retired one', () => {
    for (const name of [REPLICA_DATABASE, 'shopping-lists']) {
      memoryRowDatabase()
        .open(name)
        .connection.run('CREATE TABLE left_behind (id TEXT PRIMARY KEY)');
    }

    resetSessionScopedStores();

    expect(memoryRowDatabase().holds(REPLICA_DATABASE)).toBe(false);
    expect(memoryRowDatabase().holds('shopping-lists')).toBe(false);
  });
});

it('keeps only the positions it kept with their rows', () => {
  openReplica(REPLICA_SCOPES, ROW_MUTATORS)?.transaction(tx =>
    tx.read(
      "INSERT INTO sync_cursor (scope_id, kind, cursor, snapshot_at) VALUES ('list-kept', 'SHOPPING_LIST', 'c-kept', 0)",
    ),
  );
  endReplicaProcess();
  const held = (kind: SyncScopeKind) => ({
    kind,
    cursor: 'c0',
    snapshotAt: 0,
    language: 'en',
  });
  holdPosition('list-kept', held(SyncScopeKind.ShoppingList));
  holdPosition('list-lost', held(SyncScopeKind.ShoppingList));
  holdPosition('pantry-1', held(SyncScopeKind.Pantry));

  openReplica(REPLICA_SCOPES, ROW_MUTATORS);

  expect(positionOf('list-kept')?.cursor).toBe('c-kept');
  expect(positionOf('list-lost')).toBeUndefined();
  expect(positionOf('pantry-1')).toBeUndefined();
});
