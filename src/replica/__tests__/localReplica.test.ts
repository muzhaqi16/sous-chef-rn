import { InMemoryCache } from '@apollo/client';
import { createNodeRowDatabase } from '#/test-utils/nodeRowDatabase';
import { emitHistogram } from '#utils/emitHistogram';
import { resetLaunchStages } from '#utils/launchStage';
import { requirePlatform } from '#platform/install';
import { buildAllows } from '#config/buildFlags';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import { memoryRowDatabase } from '#/test-utils/memoryPlatform';
import {
  clearPositions,
  holdPosition,
  positionOf,
} from '#apollo/feed/feedPositions';
import { pendingWritesOf } from '#apollo/pendingWrites/pendingWrites';
import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';
import { ROW_MUTATORS } from '#apollo/pendingWrites/localWriteRegistry';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import {
  endReplicaProcess,
  openReplica,
  REPLICA_DATABASE,
  restoreReplica,
} from '../localReplica';
import { heldReplica, heldReplicaWrites } from '../heldReplica';

// Jest runs no dynamic `import()`, so the emit itself is what the store promises.
jest.mock('#utils/emitHistogram');

jest.mock('#config/buildFlags', () => ({
  buildAllows: jest.fn(() => true),
}));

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
  jest.mocked(buildAllows).mockReturnValue(true);
});

describe('the replica at the restore step', () => {
  it('stays shut where the build keeps the scopes in Apollo’s cache', () => {
    jest.mocked(buildAllows).mockReturnValue(false);
    const open = jest.spyOn(requirePlatform('rowDatabase'), 'open');

    expect(
      restoreReplica(new InMemoryCache(), REPLICA_SCOPES, ROW_MUTATORS),
    ).toBe(false);

    expect(open).not.toHaveBeenCalled();
    expect(heldReplica()).toBeNull();
  });

  it('opens, and shows the scopes’ writes through the cache’s pending writes', () => {
    const cache = new InMemoryCache();
    const attach = jest.spyOn(pendingWritesOf(cache), 'setReplica');

    expect(restoreReplica(cache, REPLICA_SCOPES, ROW_MUTATORS)).toBe(true);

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
      restoreReplica(new InMemoryCache(), REPLICA_SCOPES, ROW_MUTATORS),
    ).toBe(true);
    expect(heldReplica()?.opening).toBe('memory');
  });

  it('leaves the scopes in Apollo’s cache, reported, where the host fails to open', () => {
    jest
      .spyOn(requirePlatform('rowDatabase'), 'open')
      .mockImplementation(() => {
        throw new Error('disk I/O error');
      });

    expect(
      restoreReplica(new InMemoryCache(), REPLICA_SCOPES, ROW_MUTATORS),
    ).toBe(false);
    expect(heldReplica()).toBeNull();
    expect(emitHistogram).toHaveBeenCalledWith(
      'app_replica_open_ms',
      expect.any(Number),
      { outcome: 'failed' },
    );
  });
});

describe('a session end', () => {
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
  });
  holdPosition('list-kept', held(SyncScopeKind.ShoppingList));
  holdPosition('list-lost', held(SyncScopeKind.ShoppingList));
  holdPosition('pantry-1', held(SyncScopeKind.Pantry));

  openReplica(REPLICA_SCOPES, ROW_MUTATORS);

  expect(positionOf('list-kept')?.cursor).toBe('c-kept');
  expect(positionOf('list-lost')).toBeUndefined();
  expect(positionOf('pantry-1')).toBeUndefined();
});
