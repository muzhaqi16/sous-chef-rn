import type { PendingWrite } from '#apollo/pendingWrites/types';
import { RowStore } from '../rowStore';
import {
  booleanOf,
  jsonOf,
  maybeTextOf,
  numberOf,
  schemaOf,
  textOf,
  type RowTable,
} from '../rowTables';
import { RowWrites, type RowMutatorTable } from '../rowWrites';

interface LineRow {
  id: string;
  version: number;
  name: string | null;
  done: boolean;
  bought: {
    id?: string;
    at: string | null;
    by: string | null;
  } | null;
  tags: string[] | null;
}

const LINE: RowTable<LineRow> = {
  name: 'line',
  typename: 'Line',
  columns: [
    { name: 'id', kind: 'text' },
    { name: 'version', kind: 'integer' },
    { name: 'name', kind: 'text' },
    { name: 'done', kind: 'boolean' },
    { name: 'bought', kind: 'json' },
    { name: 'tags', kind: 'json' },
  ],
  lifted: [],
  indexes: [],
  decode: row => ({
    id: textOf(row.id),
    version: numberOf(row.version),
    name: maybeTextOf(row.name),
    done: booleanOf(row.done),
    bought: row.bought == null ? null : jsonOf(row.bought),
    tags: row.tags == null ? null : jsonOf(row.tags),
  }),
};

const MUTATORS: RowMutatorTable = {
  Rename: {
    apply: (edit, { variables }) =>
      edit.patch(LINE, String(variables.id), { name: variables.name }),
  },
  Tick: {
    apply: (edit, { variables }) =>
      edit.patch(LINE, String(variables.id), { done: true }),
  },
  AddLine: {
    apply: (edit, { variables }) =>
      edit.put(LINE, {
        id: String(variables.id),
        version: 0,
        name: variables.name,
        done: false,
      }),
  },
};

let opened = 0;
let store: RowStore;
let rows: RowWrites;

const write = (
  operationName: string,
  variables: Record<string, unknown>,
): PendingWrite => ({
  id: `write-${operationName}-${String(variables.id)}-${Math.random()}`,
  operationName,
  document: { kind: 'Document', definitions: [] } as never,
  variables,
  inputs: {},
});

const server = (row: Partial<LineRow> & { id: string }) => ({
  table: 'line',
  row: { __typename: 'Line', ...row },
});

const shown = (id: string) => {
  const [row] = store.read('SELECT * FROM line WHERE id = ?', [id]);
  return row ? LINE.decode(row) : null;
};

const shadows = () =>
  store.read('SELECT id, row FROM row_shadow ORDER BY id').map(row => ({
    id: row.id,
    absent: row.row === null,
  }));

beforeEach(() => {
  opened += 1;
  const held = RowStore.open(`row-writes-test-${opened}`, schemaOf(1, [LINE]));
  if (!held) throw new Error('the test host opens every database');
  store = held;
  rows = new RowWrites(store, [LINE], MUTATORS);
  rows.applyServer({
    rows: [server({ id: 'a', version: 3, name: 'Milk', done: false })],
  });
});

describe('server rows', () => {
  it('keeps a newer copy over an older answer', () => {
    rows.applyServer({ rows: [server({ id: 'a', version: 2, name: 'Old' })] });

    expect(shown('a')).toMatchObject({ version: 3, name: 'Milk' });
  });

  it('lands an answer as new as the copy held, or newer', () => {
    rows.applyServer({ rows: [server({ id: 'a', version: 3, done: true })] });
    rows.applyServer({ rows: [server({ id: 'a', version: 4, name: 'Oat' })] });

    expect(shown('a')).toMatchObject({ version: 4, name: 'Oat', done: true });
  });

  it("lands under a pending write: the server's change shows with the write's", () => {
    rows.begin(write('Rename', { id: 'a', name: 'Oat milk' }));

    rows.applyServer({ rows: [server({ id: 'a', version: 4, done: true })] });

    expect(shown('a')).toMatchObject({ name: 'Oat milk', done: true });
  });

  it('keeps a newer shadowed copy over an older answer', () => {
    rows.begin(write('Rename', { id: 'a', name: 'Oat milk' }));
    rows.applyServer({ rows: [server({ id: 'a', version: 4, done: true })] });

    rows.applyServer({ rows: [server({ id: 'a', version: 3, done: false })] });

    expect(shown('a')).toMatchObject({ name: 'Oat milk', done: true });
  });
});

describe("a read's answer", () => {
  const answer = (line: Record<string, unknown>) => ({
    item: { __typename: 'Line', ...line },
  });

  it('refreshes a held row', () => {
    rows.refresh(answer({ id: 'a', version: 4, name: 'Oat milk' }));

    expect(shown('a')).toMatchObject({ version: 4, name: 'Oat milk' });
  });

  it('adds no row the store does not hold', () => {
    rows.refresh(answer({ id: 'b', version: 1, name: 'Eggs' }));

    expect(shown('b')).toBeNull();
  });

  it('keeps the nested fields it does not select', () => {
    rows.applyServer({
      rows: [server({ id: 'a', version: 4, bought: { at: 'Mon', by: 'Ana' } })],
    });

    rows.refresh(answer({ id: 'a', version: 5, bought: { at: 'Tue' } }));

    expect(shown('a')?.bought).toEqual({ at: 'Tue', by: 'Ana' });
  });

  it('takes a nested object for another entity whole', () => {
    rows.applyServer({
      rows: [
        server({
          id: 'a',
          version: 4,
          bought: { id: 'p1', at: 'Mon', by: 'Ana' },
        }),
      ],
    });

    rows.refresh(
      answer({ id: 'a', version: 5, bought: { id: 'p2', at: 'Tue' } }),
    );

    expect(shown('a')?.bought).toEqual({ id: 'p2', at: 'Tue' });
  });

  it('takes a list whole', () => {
    rows.applyServer({
      rows: [server({ id: 'a', version: 4, tags: ['dairy', 'cold'] })],
    });

    rows.refresh(answer({ id: 'a', version: 5, tags: ['dairy'] }));

    expect(shown('a')?.tags).toEqual(['dairy']);
  });

  it('keeps a newer copy over an older answer', () => {
    rows.refresh(answer({ id: 'a', version: 2, name: 'Old milk' }));

    expect(shown('a')).toMatchObject({ version: 3, name: 'Milk' });
  });

  it("lands under a pending write: the read's change shows with the write's", () => {
    rows.begin(write('Tick', { id: 'a' }));

    rows.refresh(answer({ id: 'a', version: 4, name: 'Oat milk' }));

    expect(shown('a')).toMatchObject({ name: 'Oat milk', done: true });
  });
});

describe('a pending write', () => {
  it('shows at once and shadows the server copy on first touch', () => {
    rows.begin(write('Rename', { id: 'a', name: 'Oat milk' }));

    expect(shown('a')).toMatchObject({ name: 'Oat milk' });
    expect(shadows()).toEqual([{ id: 'a', absent: false }]);
  });

  it('shadows a row it mints as absent', () => {
    rows.begin(write('AddLine', { id: 'm', name: 'Eggs' }));

    expect(shown('m')).toMatchObject({ name: 'Eggs' });
    expect(shadows()).toEqual([{ id: 'm', absent: true }]);
  });

  it('drops its shadow once confirmed, the answer shown', () => {
    const rename = write('Rename', { id: 'a', name: 'Oat milk' });
    rows.begin(rename);

    rows.confirm(rename.id, {
      updateLine: { __typename: 'Line', id: 'a', version: 4, name: 'Oat milk' },
    });

    expect(shown('a')).toMatchObject({ version: 4, name: 'Oat milk' });
    expect(shadows()).toEqual([]);
  });

  it('takes a minted row away when the answer names another row', () => {
    const add = write('AddLine', { id: 'm', name: 'Milk' });
    rows.begin(add);

    rows.confirm(add.id, {
      addLine: { __typename: 'Line', id: 'a', version: 4, name: 'Milk' },
    });

    expect(shown('m')).toBeNull();
    expect(shown('a')).toMatchObject({ version: 4 });
    expect(shadows()).toEqual([]);
  });

  it("goes back to the server's copy when refused", () => {
    const rename = write('Rename', { id: 'a', name: 'Oat milk' });
    rows.begin(rename);

    rows.drop(rename.id);

    expect(shown('a')).toMatchObject({ name: 'Milk' });
    expect(shadows()).toEqual([]);
  });

  it('keeps the writes behind a confirmed one', () => {
    const rename = write('Rename', { id: 'a', name: 'Oat milk' });
    const tick = write('Tick', { id: 'a' });
    rows.begin(rename);
    rows.begin(tick);

    rows.confirm(rename.id, {
      updateLine: { __typename: 'Line', id: 'a', version: 4, name: 'Oat milk' },
    });

    expect(shown('a')).toMatchObject({ name: 'Oat milk', done: true });
    expect(shadows()).toEqual([{ id: 'a', absent: false }]);
  });
});

describe('opening again', () => {
  it('applies a journaled write its transaction never reached', () => {
    const rename = write('Rename', { id: 'a', name: 'Oat milk' });

    new RowWrites(store, [LINE], MUTATORS).restore([rename]);

    expect(shown('a')).toMatchObject({ name: 'Oat milk' });
    expect(shadows()).toEqual([{ id: 'a', absent: false }]);
  });

  it('undoes a write whose journal entry never landed', () => {
    rows.begin(write('Rename', { id: 'a', name: 'Oat milk' }));

    new RowWrites(store, [LINE], MUTATORS).restore([]);

    expect(shown('a')).toMatchObject({ name: 'Milk' });
    expect(shadows()).toEqual([]);
  });

  it('shows 100 pending writes over a server change, each once', () => {
    const adds = Array.from({ length: 100 }, (_, index) =>
      write('AddLine', { id: `m${index}`, name: `Line ${index}` }),
    );
    adds.forEach(add => rows.begin(add));
    rows.begin(write('Rename', { id: 'a', name: 'Oat milk' }));

    rows.applyServer({ rows: [server({ id: 'a', version: 4, done: true })] });

    expect(store.read('SELECT COUNT(*) AS n FROM line')).toEqual([{ n: 101 }]);
    expect(shown('a')).toMatchObject({ name: 'Oat milk', done: true });
  });
});
