import { InMemoryCache } from '@apollo/client';
import { createNodeRowDatabase } from '#/test-utils/nodeRowDatabase';
import { emitHistogram } from '#services/telemetry/emitHistogram';
import { resetLaunchStages } from '#services/telemetry/launchStage';
import { requirePlatform } from '#platform/install';
import type { SqlConnection } from '#platform/ports';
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
import { forgetDeviceProfile, storeDeviceProfile } from '#store/deviceProfile';
import {
  endReplicaProcess,
  holdsKind,
  holdsScope,
  keptAcrossSessions,
  openReplica,
  reachOf,
  reopenReplica,
  REPLICA_DATABASE,
  resetReplica,
  restoreReplica,
  scopesHeldOf,
  writePosition,
  writeReach,
} from '../localReplica';
import { heldReplica, heldReplicaWrites } from '../heldReplica';
import { replicaStatus, watchReplicaStatus } from '../replicaStatus';
import { REACH_TABLE, type RowStore, type RowWriter } from '../rowStore';

// Jest runs no dynamic `import()`, so the emit itself is what the store promises.
jest.mock('#services/telemetry/emitHistogram');

/** A page of SQLite's, and of SQLCipher's: 4 KB unless set. */
const PAGE_BYTES = 4096;

/** What the replica's file takes, in KB: its pages, counted by SQLite. */
const sizeKbOf = (store: RowStore | null) => {
  const [counted] = store?.read('PRAGMA page_count') ?? [];
  return (Number(counted?.page_count) * PAGE_BYTES) / 1024;
};

/**
 * The host as the device's SQLCipher build answers: `PRAGMA page_size` comes
 * back as text, named `cipher_page_size`.
 */
function answerAsSqlcipher(): void {
  const host = requirePlatform('rowDatabase');
  const open = host.open.bind(host);
  jest.spyOn(host, 'open').mockImplementation(name => {
    const opened = open(name);
    const { connection } = opened;
    return {
      ...opened,
      connection: {
        ...connection,
        run: (sql, params) =>
          sql === 'PRAGMA page_size'
            ? [{ cipher_page_size: String(PAGE_BYTES) }]
            : connection.run(sql, params),
      },
    };
  });
}

/**
 * The replica's file as the host opens it, each statement `fails` matches
 * failing as a disk does partway through; the connection the store gets.
 */
function openFailing(fails: RegExp): SqlConnection {
  const host = requirePlatform('rowDatabase');
  const { connection, opening } = host.open(REPLICA_DATABASE);
  const handed: SqlConnection = {
    ...connection,
    run: (sql, params) => {
      if (fails.test(sql)) throw new Error('disk I/O error');
      return connection.run(sql, params);
    },
  };
  jest.spyOn(host, 'open').mockReturnValueOnce({ connection: handed, opening });
  return handed;
}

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
    const store = openReplica(REPLICA_SCOPES, ROW_MUTATORS);

    expect(emitHistogram).toHaveBeenCalledWith(
      'app_replica_open_ms',
      expect.any(Number),
      { outcome: 'opened' },
    );
    expect(emitHistogram).toHaveBeenCalledWith(
      'app_replica_size_kb',
      sizeKbOf(store),
    );
    expect(emitHistogram).toHaveBeenCalledWith(
      'app_launch_stage_ms',
      expect.any(Number),
      { stage: 'held_data_ready' },
    );
  });

  it('reports its size from an encrypted database, which states its page size as text', () => {
    answerAsSqlcipher();

    const store = openReplica(REPLICA_SCOPES, ROW_MUTATORS);

    expect(sizeKbOf(store)).toBeGreaterThan(0);
    expect(emitHistogram).toHaveBeenCalledWith(
      'app_replica_size_kb',
      sizeKbOf(store),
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

  it('closes the database when its tables fail partway through being made', () => {
    const close = jest.spyOn(openFailing(/^CREATE TABLE/), 'close');

    expect(
      restoreReplica(
        REPLICA_SCOPES,
        ROW_MUTATORS,
        showReplicaIn(new InMemoryCache()),
      ),
    ).toBe(false);

    expect(heldReplica()).toBeNull();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('closes a store whose first transaction fails, and the launch goes on without it', () => {
    const close = jest.spyOn(openFailing(/^BEGIN/), 'close');

    expect(
      restoreReplica(
        REPLICA_SCOPES,
        ROW_MUTATORS,
        showReplicaIn(new InMemoryCache()),
      ),
    ).toBe(false);

    expect(replicaStatus()).toBe('failed');
    expect(heldReplica()).toBeNull();
    expect(close).toHaveBeenCalledTimes(1);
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

describe('an app update that changes a table', () => {
  const ACCOUNT = SyncScopeKind.User;
  const reopened = () => openReplica(REPLICA_SCOPES, ROW_MUTATORS)!;

  /** A phone that holds an account, one restriction on it, and a home. */
  const heldBefore = () => {
    const store = reopened();
    store.transaction(tx => {
      tx.put('account', { id: 'user-1' });
      tx.put('dietary_restriction', { id: 'peanut' });
      tx.put('home', { id: 'home-1', name: 'Home' });
      writeReach(tx, ACCOUNT, ['user-1']);
      writeReach(tx, SyncScopeKind.Home, ['home-1']);
      writePosition(tx, ACCOUNT, 'user-1', 'c-account', 1);
      writePosition(tx, SyncScopeKind.Home, 'home-1', 'c-home', 1);
    });
    endReplicaProcess();
  };

  /** The file as a version whose `table` held other rows, or none, left it. */
  const beforeTheUpdateOf = (table: string) => {
    const { connection } = memoryRowDatabase().open(REPLICA_DATABASE);
    connection.run(`DROP TABLE ${table}`);
    connection.run('DELETE FROM row_table_shape WHERE table_name = ?', [table]);
    connection.close();
  };

  const accountHeldIn = (...tables: [string, ...string[]]) =>
    holdsKind(heldReplica()!, ACCOUNT, tables);

  it('still holds what the update kept, and what it emptied only once read again', () => {
    heldBefore();
    beforeTheUpdateOf('disliked_food');

    const store = reopened();

    expect(accountHeldIn('dietary_restriction')).toBe(true);
    expect(holdsScope(store, 'user-1', ['dietary_restriction'])).toBe(true);
    expect(scopesHeldOf(store, ACCOUNT, ['dietary_restriction'])).toEqual(
      new Set(['user-1']),
    );
    expect(accountHeldIn('disliked_food')).toBe(false);
    expect(accountHeldIn('dietary_restriction', 'disliked_food')).toBe(false);
    // The account alone is read in full again; the home reads on from where it was.
    expect(positionOf('user-1')).toBeUndefined();
    expect(positionOf('home-1')?.cursor).toBe('c-home');

    // Offline through a second update, which empties another table.
    endReplicaProcess();
    beforeTheUpdateOf('dietary_restriction');
    const later = reopened();

    expect(accountHeldIn('dietary_restriction')).toBe(false);
    expect(accountHeldIn('notification')).toBe(true);

    later.transaction(tx =>
      writePosition(tx, ACCOUNT, 'user-1', 'c-account-2', 2),
    );
    expect(accountHeldIn('dietary_restriction', 'disliked_food')).toBe(true);
  });

  it('reads the account again where the update’s first open was cut short', () => {
    heldBefore();
    beforeTheUpdateOf('disliked_food');
    openFailing(/^DELETE FROM sync_cursor/);

    expect(openReplica(REPLICA_SCOPES, ROW_MUTATORS)).toBeNull();
    reopened();

    expect(accountHeldIn('disliked_food')).toBe(false);
    expect(accountHeldIn('dietary_restriction')).toBe(true);
  });
});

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

  it('deletes a database this process never opened', () => {
    memoryRowDatabase()
      .open(REPLICA_DATABASE)
      .connection.run('CREATE TABLE left_behind (id TEXT PRIMARY KEY)');

    resetSessionScopedStores();

    expect(memoryRowDatabase().holds(REPLICA_DATABASE)).toBe(false);
  });

  it('deletes the file an earlier session left when the store ran in memory', () => {
    memoryRowDatabase()
      .open(REPLICA_DATABASE)
      .connection.run('CREATE TABLE left_behind (id TEXT PRIMARY KEY)');
    jest
      .spyOn(requirePlatform('rowDatabase'), 'open')
      .mockImplementation(name => ({
        ...createNodeRowDatabase().open(name),
        opening: 'memory',
      }));
    openReplica(REPLICA_SCOPES, ROW_MUTATORS);

    resetSessionScopedStores();

    expect(memoryRowDatabase().holds(REPLICA_DATABASE)).toBe(false);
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

describe('on a phone that owns its rows', () => {
  const profile = {
    id: 'device-1',
    email: null,
    isEmailVerified: null,
    isOnboarded: true,
  };
  const KINDS = Object.values(SyncScopeKind);

  beforeEach(() => storeDeviceProfile(profile));
  afterEach(() => forgetDeviceProfile());

  it('holds every kind whole, an empty one as empty, with nothing read from the feed', () => {
    const store = openReplica(REPLICA_SCOPES, ROW_MUTATORS)!;

    for (const kind of KINDS) {
      expect(holdsKind(store, kind, ['home'])).toBe(true);
      expect(reachOf(store, kind)).toEqual(new Set());
    }
    expect(holdsScope(store, 'any-scope', ['home'])).toBe(true);
  });

  it.each([
    [SyncScopeKind.Home, 'home'],
    [SyncScopeKind.Pantry, 'pantry'],
    [SyncScopeKind.ShoppingList, 'shopping_list'],
    [SyncScopeKind.MealPlan, 'meal_plan'],
    [SyncScopeKind.MealTemplate, 'meal_template'],
    [SyncScopeKind.Recipe, 'recipe'],
  ])('reaches a %s made on it, until it is removed', (kind, table) => {
    const store = openReplica(REPLICA_SCOPES, ROW_MUTATORS)!;
    const heard = jest.fn();
    store.watch([REACH_TABLE], heard);

    store.transaction(tx => tx.put(table, { id: 'made-here' }));

    expect(reachOf(store, kind)).toEqual(new Set(['made-here']));
    expect(scopesHeldOf(store, kind, [table])).toEqual(new Set(['made-here']));
    expect(heard).toHaveBeenCalledTimes(1);

    store.transaction(tx => tx.remove(table, 'made-here'));
    expect(reachOf(store, kind)).toEqual(new Set());
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it.each<[string, (tx: RowWriter) => void]>([
    ['an edit of one', tx => tx.patch('home', 'home-1', { name: 'Cabin' })],
    [
      'one written again',
      tx => tx.put('home', { id: 'home-1', name: 'Cabin' }),
    ],
    ['a row that is none', tx => tx.put('pantry_item', { id: 'eggs' })],
    ['a removal of one not held', tx => tx.remove('home', 'home-2')],
  ])('keeps the reach, and wakes no read of it, for %s', (_change, write) => {
    const store = openReplica(REPLICA_SCOPES, ROW_MUTATORS)!;
    store.transaction(tx => tx.put('home', { id: 'home-1', name: 'Home' }));
    const before = reachOf(store, SyncScopeKind.Home);
    const heard = jest.fn();
    store.watch([REACH_TABLE], heard);

    store.transaction(write);

    expect(reachOf(store, SyncScopeKind.Home)).toBe(before);
    expect(heard).not.toHaveBeenCalled();
  });

  it('opens nothing in its place when it cannot be read, and shows the rows on a retry', () => {
    openReplica(REPLICA_SCOPES, ROW_MUTATORS)!.transaction(tx =>
      tx.put('home', { id: 'home-1', name: 'Home' }),
    );
    endReplicaProcess();
    const host = requirePlatform('rowDatabase');
    const open = jest.spyOn(host, 'open').mockImplementationOnce(() => {
      throw new Error('The file could not be read');
    });

    expect(
      restoreReplica(
        REPLICA_SCOPES,
        ROW_MUTATORS,
        showReplicaIn(new InMemoryCache()),
      ),
    ).toBe(false);
    expect(open).toHaveBeenCalledWith(REPLICA_DATABASE, { onlyCopy: true });
    expect(heldReplica()).toBeNull();

    expect(reopenReplica()).toBe(true);
    expect(heldReplica()?.read('SELECT id FROM home')).toEqual([
      { id: 'home-1' },
    ]);
  });

  it('keeps its rows when a session ends, open or not', () => {
    const rows = () =>
      openReplica(REPLICA_SCOPES, ROW_MUTATORS)!.read('SELECT id FROM home');
    openReplica(REPLICA_SCOPES, ROW_MUTATORS)!.transaction(tx =>
      tx.put('home', { id: 'home-1', name: 'Home' }),
    );

    resetSessionScopedStores();
    expect(rows()).toEqual([{ id: 'home-1' }]);

    endReplicaProcess();
    resetSessionScopedStores();
    expect(rows()).toEqual([{ id: 'home-1' }]);
  });

  // The profile is in the storage that did not open, so nothing names the owner.
  it('keeps its file when a session ends while storage is in recovery', () => {
    openReplica(REPLICA_SCOPES, ROW_MUTATORS);
    endReplicaProcess();
    forgetDeviceProfile();
    jest
      .spyOn(requirePlatform('keyValueStore'), 'isRecovery')
      .mockReturnValue(true);

    resetSessionScopedStores();

    expect(memoryRowDatabase().holds(REPLICA_DATABASE)).toBe(true);
  });

  it('reads from the feed’s positions once an account owns the rows', () => {
    const store = openReplica(REPLICA_SCOPES, ROW_MUTATORS)!;
    const heard = jest.fn();
    store.watch(['shopping_list'], heard);

    store.setOwnsRows(false);

    expect(
      holdsKind(store, SyncScopeKind.ShoppingList, ['shopping_list']),
    ).toBe(false);
    expect(reachOf(store, SyncScopeKind.ShoppingList)).toBeNull();
    expect(heard).toHaveBeenCalledTimes(1);
  });
});
