import { queueStore } from '#apollo/offlineQueue/queueStore';
import { makeQueuedMutation } from '#/test-utils/queuedMutation';
import { RowStore, type RowChange, type RowSchema } from '../rowStore';

const SCHEMA: RowSchema = {
  version: 1,
  tables: ['line', 'list'],
  statements: [
    'CREATE TABLE IF NOT EXISTS line (id TEXT PRIMARY KEY, name TEXT, done INTEGER)',
    'CREATE TABLE IF NOT EXISTS list (id TEXT PRIMARY KEY, name TEXT)',
  ],
};

let opened = 0;

/** A fresh database per test, through the platform's host. */
function openStore(): RowStore {
  opened += 1;
  const store = RowStore.open(`row-store-test-${opened}`, SCHEMA);
  if (!store) throw new Error('the test host opens every database');
  return store;
}

const names = (store: RowStore) =>
  store.read('SELECT name FROM line ORDER BY id').map(row => row.name);

const asTouched = (changes: readonly RowChange[]) =>
  changes.map(({ table, ids }) => ({ table, ids: [...ids].sort() }));

describe('RowStore', () => {
  it('lands every write of a transaction', () => {
    const store = openStore();

    store.transaction(tx => {
      tx.put('line', { id: 'a', name: 'Milk', done: 0 });
      tx.put('line', { id: 'b', name: 'Eggs', done: 0 });
      tx.patch('line', 'a', { done: 1 });
      tx.remove('line', 'b');
    });

    expect(store.read('SELECT * FROM line')).toEqual([
      { id: 'a', name: 'Milk', done: 1 },
    ]);
  });

  it('writes nothing for a transaction that throws', () => {
    const store = openStore();
    store.transaction(tx => tx.put('line', { id: 'a', name: 'Milk', done: 0 }));
    const heard = jest.fn();
    store.watch(['line'], heard);

    expect(() =>
      store.transaction(tx => {
        tx.patch('line', 'a', { name: 'Oat milk' });
        tx.put('line', { id: 'b', name: 'Eggs', done: 0 });
        throw new Error('the write failed halfway');
      }),
    ).toThrow('the write failed halfway');

    expect(names(store)).toEqual(['Milk']);
    expect(heard).not.toHaveBeenCalled();
  });

  it('tells a watcher once, after commit, which rows a transaction touched', () => {
    const store = openStore();
    const heard: RowChange[][] = [];
    let seenInside: unknown[] = [];
    store.watch(['line', 'list'], changes => heard.push([...changes]));

    store.transaction(tx => {
      tx.put('line', { id: 'a', name: 'Milk', done: 0 });
      tx.put('line', { id: 'b', name: 'Eggs', done: 0 });
      tx.patch('line', 'a', { done: 1 });
      tx.put('list', { id: 'l', name: 'Groceries' });
      seenInside = [...heard];
    });

    expect(seenInside).toEqual([]);
    expect(heard).toHaveLength(1);
    expect(asTouched(heard[0]!)).toEqual([
      { table: 'line', ids: ['a', 'b'] },
      { table: 'list', ids: ['l'] },
    ]);
  });

  it('tells a watcher nothing of a table it does not watch', () => {
    const store = openStore();
    const heard = jest.fn();
    store.watch(['list'], heard);

    store.transaction(tx => tx.put('line', { id: 'a', name: 'Milk', done: 0 }));

    expect(heard).not.toHaveBeenCalled();
  });

  it('stops telling a watcher once it stops watching', () => {
    const store = openStore();
    const heard = jest.fn();
    const stop = store.watch(['line'], heard);
    stop();

    store.transaction(tx => tx.put('line', { id: 'a', name: 'Milk', done: 0 }));

    expect(heard).not.toHaveBeenCalled();
  });

  it('opens what an earlier connection wrote, as a restart does', () => {
    const first = openStore();
    first.transaction(tx => tx.put('line', { id: 'a', name: 'Milk', done: 0 }));
    first.close();

    const again = RowStore.open(`row-store-test-${opened}`, SCHEMA);

    expect(again && names(again)).toEqual(['Milk']);
  });

  it('drops the rows, shadows and positions of an older schema, and leaves the queue', () => {
    const first = openStore();
    first.transaction(tx => {
      tx.put('line', { id: 'a', name: 'Milk', done: 0 });
      tx.read(
        "INSERT INTO row_shadow (table_name, id, row) VALUES ('line', 'a', NULL)",
      );
      tx.read(
        "INSERT INTO sync_cursor (scope_id, cursor, snapshot_at) VALUES ('list-1', 'c1', 0)",
      );
    });
    first.close();
    queueStore.setCurrentUserId('user-1');
    queueStore.addMutation(makeQueuedMutation({ id: 'queued-1' }));

    const next = RowStore.open(`row-store-test-${opened}`, {
      ...SCHEMA,
      version: 2,
    });

    expect(next && names(next)).toEqual([]);
    expect(next?.read('SELECT * FROM row_shadow')).toEqual([]);
    expect(next?.read('SELECT * FROM sync_cursor')).toEqual([]);
    expect(queueStore.getMutation('queued-1')).toBeDefined();
    queueStore.clearQueueForUser('user-1');
  });

  it('keeps what the same schema wrote', () => {
    const first = openStore();
    first.transaction(tx => tx.put('line', { id: 'a', name: 'Milk', done: 0 }));
    first.close();

    const again = RowStore.open(`row-store-test-${opened}`, SCHEMA);

    expect(again && names(again)).toEqual(['Milk']);
  });
});
