import { InMemoryCache } from '@apollo/client';
import { requirePlatform } from '#platform/install';
import { buildAllows } from '#config/featureFlags';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import { memoryRowDatabase } from '#/test-utils/memoryPlatform';
import {
  clearPositions,
  holdPosition,
  positionOf,
} from '#apollo/feed/feedPositions';
import { pendingWritesOf } from '#apollo/pendingWrites/pendingWrites';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import {
  endListRowStoreProcess,
  heldListRowStore,
  heldListRowWrites,
  LIST_ROWS_DATABASE,
  openListRowStore,
  restoreListRows,
} from '../listRowStore';

jest.mock('#config/featureFlags', () => ({
  ...jest.requireActual<typeof import('#config/featureFlags')>(
    '#config/featureFlags',
  ),
  buildAllows: jest.fn(() => true),
}));

afterEach(() => {
  resetSessionScopedStores();
  endListRowStoreProcess();
  clearPositions();
  jest.restoreAllMocks();
  jest.mocked(buildAllows).mockReturnValue(true);
});

describe('the list store at the restore step', () => {
  it('stays shut where the build keeps lists in Apollo’s cache', () => {
    jest.mocked(buildAllows).mockReturnValue(false);
    const open = jest.spyOn(requirePlatform('rowDatabase'), 'open');

    expect(restoreListRows(new InMemoryCache())).toBe(false);

    expect(open).not.toHaveBeenCalled();
    expect(heldListRowStore()).toBeNull();
  });

  it('opens, and shows the list writes through the cache’s pending writes', () => {
    const cache = new InMemoryCache();
    const attach = jest.spyOn(pendingWritesOf(cache), 'attachRows');

    expect(restoreListRows(cache)).toBe(true);

    expect(heldListRowStore()).not.toBeNull();
    expect(attach).toHaveBeenCalledWith(heldListRowWrites());
  });

  it('opens once for the process', () => {
    const open = jest.spyOn(requirePlatform('rowDatabase'), 'open');

    const first = openListRowStore();

    expect(openListRowStore()).toBe(first);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['cannot encrypt it', () => null],
    [
      'fails to open it',
      () => {
        throw new Error('disk I/O error');
      },
    ],
  ])('leaves the lists in Apollo’s cache where the host %s', (_, open) => {
    jest.spyOn(requirePlatform('rowDatabase'), 'open').mockImplementation(open);

    expect(restoreListRows(new InMemoryCache())).toBe(false);
    expect(heldListRowStore()).toBeNull();
  });
});

describe('a session end', () => {
  it('empties the open store in place, its watchers told', () => {
    const store = openListRowStore();
    store?.transaction(tx =>
      tx.put('shopping_list', { id: 'list-1', name: 'Groceries' }),
    );
    const heard = jest.fn();
    store?.watch(['shopping_list'], heard);

    resetSessionScopedStores();

    expect(heldListRowStore()).toBe(store);
    expect(store?.read('SELECT * FROM shopping_list')).toEqual([]);
    expect(heard).toHaveBeenCalledWith([
      { table: 'shopping_list', ids: new Set(['list-1']) },
    ]);
  });

  it('deletes a database this process never opened', () => {
    memoryRowDatabase()
      .open(LIST_ROWS_DATABASE)
      ?.run('CREATE TABLE left_behind (id TEXT PRIMARY KEY)');

    resetSessionScopedStores();

    expect(memoryRowDatabase().holds(LIST_ROWS_DATABASE)).toBe(false);
  });
});

it('keeps only the list positions it kept with its rows', () => {
  openListRowStore()?.transaction(tx =>
    tx.read(
      "INSERT INTO sync_cursor (scope_id, cursor, snapshot_at) VALUES ('list-kept', 'c-kept', 0)",
    ),
  );
  endListRowStoreProcess();
  const held = (kind: SyncScopeKind) => ({
    kind,
    cursor: 'c0',
    snapshotAt: 0,
  });
  holdPosition('list-kept', held(SyncScopeKind.ShoppingList));
  holdPosition('list-lost', held(SyncScopeKind.ShoppingList));
  holdPosition('pantry-1', held(SyncScopeKind.Pantry));

  openListRowStore();

  expect(positionOf('list-kept')?.cursor).toBe('c-kept');
  expect(positionOf('list-lost')).toBeUndefined();
  expect(positionOf('pantry-1')).toBeDefined();
});
