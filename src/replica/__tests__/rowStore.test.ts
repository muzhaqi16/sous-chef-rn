import { queueStore } from '#apollo/offlineQueue/queueStore';
import { makeQueuedMutation } from '#/test-utils/queuedMutation';
import type { ColumnMove } from '../columnMoves';
import { schemaOf, type RowTable } from '../rowTables';
import {
  RowStore,
  type RowChange,
  type RowSchema,
  type TableSchema,
} from '../rowStore';

const LINE_COLUMNS = [
  { name: 'name', type: 'TEXT' },
  { name: 'done', type: 'INTEGER' },
];

const carry: TableSchema['carry'] = ({ id, ...row }) => ({
  ...row,
  id: String(id),
});

const LIST_TABLE = {
  name: 'list',
  columns: [{ name: 'name', type: 'TEXT' }],
  shape: 'list-1',
  indexes: [],
  carry,
};

const SCHEMA: RowSchema = {
  tables: [
    {
      name: 'line',
      columns: LINE_COLUMNS,
      shape: 'line-1',
      indexes: [],
      carry,
    },
    LIST_TABLE,
  ],
};

/** SCHEMA with the line table holding rows of another shape. */
const withLineShape = (
  shape: string,
  columns: { name: string; type: string }[] = LINE_COLUMNS,
): RowSchema => ({
  tables: [{ name: 'line', columns, shape, indexes: [], carry }, LIST_TABLE],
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

  it('starts a table whose rows changed shape empty, and reads every scope again', () => {
    writtenEarlier();
    queueStore.setCurrentUserId('user-1');
    queueStore.addMutation(makeQueuedMutation({ id: 'queued-1' }));

    const next = RowStore.open(
      `row-store-test-${opened}`,
      withLineShape('line-2', [
        ...LINE_COLUMNS,
        { name: 'quantity', type: 'REAL' },
      ]),
    );

    expect(next.read('SELECT id, name, quantity FROM line')).toEqual([]);
    // The queue's restore applies its writes again, over the server's rows.
    expect(next.read('SELECT id FROM row_shadow')).toEqual([]);
    expect(next.read('SELECT * FROM sync_cursor')).toEqual([]);
    // Where it had been read to still tells which waiting writes landed since.
    expect(next.read('SELECT scope_id, cursor FROM lapsed_cursor')).toEqual([
      { scope_id: 'list-1', cursor: 'c1' },
    ]);
    expect(next.migrated).toBe(true);
    expect(queueStore.getMutation('queued-1')).toBeDefined();
    queueStore.clearQueueForUser('user-1');
  });

  // A JSON column keeps its name and SQL type when what it nests changes.
  it('starts a table empty when only what a column nests changed', () => {
    writtenEarlier();

    const next = RowStore.open(
      `row-store-test-${opened}`,
      withLineShape('line-2'),
    );

    expect(names(next)).toEqual([]);
    expect(next.read('SELECT * FROM sync_cursor')).toEqual([]);
  });

  it('starts each table of a store that recorded no shapes empty, once', () => {
    writtenEarlier();
    const before = RowStore.open(`row-store-test-${opened}`, SCHEMA);
    before.transaction(tx => tx.read('DELETE FROM row_table_shape'));
    before.close();

    const next = RowStore.open(`row-store-test-${opened}`, SCHEMA);
    next.transaction(tx => tx.put('line', { id: 'b', name: 'Bread', done: 0 }));
    next.close();
    const again = RowStore.open(`row-store-test-${opened}`, SCHEMA);

    expect(names(again)).toEqual(['Bread']);
  });

  it('makes a table new to a held store, keeping the rows, and reads every scope again', () => {
    writtenEarlier();

    const next = RowStore.open(`row-store-test-${opened}`, {
      tables: [
        ...SCHEMA.tables,
        {
          name: 'store',
          columns: [{ name: 'name', type: 'TEXT' }],
          shape: 'store-1',
          indexes: [],
          carry,
        },
      ],
    });

    expect(names(next)).toEqual(['Milk']);
    expect(next.read('SELECT * FROM store')).toEqual([]);
    expect(next.read('SELECT * FROM sync_cursor')).toEqual([]);
    expect(next.migrated).toBe(true);
  });

  it('reports a store made new as not migrated', () => {
    const fresh = openStore();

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

describe('rows that are the only copy, when an update changes their table', () => {
  /** The stock table as an earlier version made it. */
  const EARLIER: RowTable<unknown> = {
    name: 'stock',
    typename: 'Stock',
    shape: 'stock-1',
    columns: [
      { name: 'id', kind: 'text' },
      { name: 'isOpen', kind: 'boolean' },
      { name: 'item', kind: 'json', nullable: true },
      { name: 'owners', kind: 'json' },
      { name: 'quantity', kind: 'real' },
      { name: 'remark', kind: 'text', nullable: true },
      { name: 'shelf', kind: 'text' },
      { name: 'state', kind: 'text' },
    ],
    lifted: [],
    indexes: [],
  };

  /**
   * As the update makes it: `remark` is renamed, `state` holds another kind,
   * `unit` is new, as are `item.brand`, `item.pack.size`, an owner's `role`, and
   * the `city` of the item's maker and of each shop.
   */
  const LATER: RowTable<unknown> = {
    name: 'stock',
    typename: 'Stock',
    shape: 'stock-2',
    columns: [
      { name: 'id', kind: 'text' },
      { name: 'isOpen', kind: 'boolean' },
      { name: 'item', kind: 'json', nullable: true },
      { name: 'note', kind: 'text', nullable: true },
      { name: 'owners', kind: 'json' },
      { name: 'quantity', kind: 'real' },
      { name: 'state', kind: 'json' },
      { name: 'unit', kind: 'text' },
    ],
    lifted: [{ name: 'brand', kind: 'text', path: ['item', 'brand'] }],
    indexes: [['brand']],
    defaults: {
      fields: {
        id: '',
        isOpen: false,
        item: null,
        note: null,
        owners: [],
        quantity: 0,
        state: { isSealed: false },
        unit: 'pc',
      },
      records: {
        item: {
          id: '',
          brand: 'none',
          pack: { size: 1, count: 0 },
          maker: null,
          shops: [],
        },
        owners: { id: '', role: 'MEMBER' },
      },
      nested: {
        'item.maker': { name: '', city: 'unknown' },
        'item.shops': { name: '', city: 'unknown' },
      },
    },
  };

  const MOVES: readonly ColumnMove[] = [
    { table: 'stock', from: 'remark', to: 'comment' },
    { table: 'stock', from: 'comment', to: 'note' },
    { table: 'other', from: 'shelf', to: 'note' },
  ];

  const MILK = {
    id: 'milk',
    isOpen: 1,
    item: JSON.stringify({
      id: 'item-1',
      pack: { count: 6 },
      maker: { name: 'Ana' },
      shops: [{ name: 'Corner' }],
    }),
    owners: JSON.stringify([{ id: 'user-1' }]),
    quantity: 2.5,
    remark: 'for the cake',
    shelf: 'top',
    state: 'sealed',
  };
  const EGGS = { ...MILK, id: 'eggs', isOpen: 0, item: null, remark: null };

  /** The store as the update opens it, over rows the earlier version wrote. */
  const updated = ({ ownsRows }: { ownsRows: boolean }) => {
    opened += 1;
    const name = `row-store-test-${opened}`;
    const first = RowStore.open(name, schemaOf([EARLIER]), { ownsRows });
    first.transaction(tx => {
      tx.put('stock', MILK);
      tx.put('stock', EGGS);
    });
    first.close();
    return RowStore.open(name, schemaOf([LATER], MOVES), { ownsRows });
  };

  it('keeps every row and value, what is new at its default', () => {
    const store = updated({ ownsRows: true });

    expect(store.migrated).toBe(true);
    expect(store.read('SELECT * FROM stock ORDER BY id')).toEqual([
      {
        id: 'eggs',
        isOpen: 0,
        item: null,
        note: null,
        owners: expect.any(String),
        quantity: 2.5,
        state: '{"isSealed":false}',
        unit: 'pc',
        brand: null,
      },
      {
        id: 'milk',
        isOpen: 1,
        item: expect.any(String),
        note: 'for the cake',
        owners: expect.any(String),
        quantity: 2.5,
        state: '{"isSealed":false}',
        unit: 'pc',
        brand: 'none',
      },
    ]);
    const [, milk] = store.read('SELECT item, owners FROM stock ORDER BY id');
    expect(JSON.parse(String(milk?.item))).toEqual({
      id: 'item-1',
      brand: 'none',
      pack: { size: 1, count: 6 },
      maker: { name: 'Ana', city: 'unknown' },
      shops: [{ name: 'Corner', city: 'unknown' }],
    });
    expect(JSON.parse(String(milk?.owners))).toEqual([
      { id: 'user-1', role: 'MEMBER' },
    ]);
  });

  it('starts the table empty where the server has the rows', () => {
    const store = updated({ ownsRows: false });

    expect(store.read('SELECT * FROM stock')).toEqual([]);
  });
});
