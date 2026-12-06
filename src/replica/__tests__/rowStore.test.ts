import { queueStore } from '#apollo/offlineQueue/queueStore';
import { makeQueuedMutation } from '#/test-utils/queuedMutation';
import { RowStore, type RowChange, type RowSchema } from '../rowStore';

const LINE_COLUMNS = [
  { name: 'name', type: 'TEXT' },
  { name: 'done', type: 'INTEGER' },
];

const SCHEMA: RowSchema = {
  tables: [
    { name: 'line', columns: LINE_COLUMNS, indexes: [] },
    { name: 'list', columns: [{ name: 'name', type: 'TEXT' }], indexes: [] },
  ],
};

/** SCHEMA with the line table's columns replaced. */
const withLineColumns = (
  columns: { name: string; type: string }[],
): RowSchema => ({
  tables: [
    { name: 'line', columns, indexes: [] },
    { name: 'list', columns: [{ name: 'name', type: 'TEXT' }], indexes: [] },
  ],
});

let opened = 0;

/** A fresh database per test, through the platform's host. */
function openStore(): RowStore {
  opened += 1;
  const store = RowStore.open(`row-store-test-${opened}`, SCHEMA);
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

    expect(names(again)).toEqual(['Milk']);
  });

  /** A store written at SCHEMA, with a row, a shadow and a position. */
  const writtenEarlier = () => {
    const first = openStore();
    first.transaction(tx => {
      tx.put('line', { id: 'a', name: 'Milk', done: 0 });
      tx.read(
        "INSERT INTO row_shadow (table_name, id, row) VALUES ('line', 'a', NULL)",
      );
      tx.read(
        "INSERT INTO sync_cursor (scope_id, kind, cursor, snapshot_at) VALUES ('list-1', 'SHOPPING_LIST', 'c1', 0)",
      );
    });
    first.close();
  };

  it('adds a new column in place, keeping the rows, and reads every scope again', () => {
    writtenEarlier();
    queueStore.setCurrentUserId('user-1');
    queueStore.addMutation(makeQueuedMutation({ id: 'queued-1' }));

    const next = RowStore.open(
      `row-store-test-${opened}`,
      withLineColumns([...LINE_COLUMNS, { name: 'quantity', type: 'REAL' }]),
    );

    expect(next.read('SELECT id, name, quantity FROM line')).toEqual([
      { id: 'a', name: 'Milk', quantity: null },
    ]);
    expect(next.read('SELECT id FROM row_shadow')).toEqual([{ id: 'a' }]);
    expect(next.read('SELECT * FROM sync_cursor')).toEqual([]);
    expect(queueStore.getMutation('queued-1')).toBeDefined();
    queueStore.clearQueueForUser('user-1');
  });

  it('rebuilds a table whose column changed, each pending change back on the server copy', () => {
    const first = openStore();
    first.transaction(tx => {
      // A pending rename of the server's line, and a line minted on the device.
      tx.put('line', { id: 'a', name: 'Oat milk', done: 0 });
      tx.read('INSERT INTO row_shadow (table_name, id, row) VALUES (?, ?, ?)', [
        'line',
        'a',
        JSON.stringify({ id: 'a', name: 'Milk', done: 0 }),
      ]);
      tx.put('line', { id: 'b', name: 'Bread', done: 0 });
      tx.read(
        "INSERT INTO row_shadow (table_name, id, row) VALUES ('line', 'b', NULL)",
      );
    });
    first.close();

    const next = RowStore.open(
      `row-store-test-${opened}`,
      withLineColumns([
        { name: 'name', type: 'TEXT' },
        { name: 'done', type: 'TEXT' },
      ]),
    );

    // The queue's restore applies both writes again; a refusal then leaves the server's.
    expect(next.read('SELECT id, name, done FROM line')).toEqual([
      { id: 'a', name: 'Milk', done: null },
    ]);
    expect(next.read('SELECT * FROM row_shadow')).toEqual([]);
    expect(next.read('SELECT * FROM sync_cursor')).toEqual([]);
  });

  it('makes a table new to a held store, keeping the rows, and reads every scope again', () => {
    writtenEarlier();

    const next = RowStore.open(`row-store-test-${opened}`, {
      tables: [
        ...SCHEMA.tables,
        {
          name: 'store',
          columns: [{ name: 'name', type: 'TEXT' }],
          indexes: [],
        },
      ],
    });

    expect(names(next)).toEqual(['Milk']);
    expect(next.read('SELECT * FROM store')).toEqual([]);
    expect(next.read('SELECT * FROM sync_cursor')).toEqual([]);
    expect(next.migrated).toBe(true);
  });

  it('reports a store made new as made, not migrated', () => {
    const fresh = openStore();

    expect(fresh.created).toBe(true);
    expect(fresh.migrated).toBe(false);
  });

  it('keeps what the same schema wrote, positions included', () => {
    writtenEarlier();

    const again = RowStore.open(`row-store-test-${opened}`, SCHEMA);

    expect(names(again)).toEqual(['Milk']);
    expect(again.read('SELECT scope_id FROM sync_cursor')).toEqual([
      { scope_id: 'list-1' },
    ]);
  });
});
