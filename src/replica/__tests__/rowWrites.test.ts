import type { PendingWrite } from '#apollo/pendingWrites/types';
import { errorService } from '#services/errorService';
import { RowStore } from '../rowStore';
import { decodeRow, schemaOf, type RowTable } from '../rowTables';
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
    { name: 'name', kind: 'text', nullable: true },
    { name: 'done', kind: 'boolean' },
    { name: 'bought', kind: 'json' },
    { name: 'tags', kind: 'json' },
  ],
  lifted: [],
  indexes: [],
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
        bought: null,
        tags: null,
      }),
  },
  RemoveLine: {
    apply: (edit, { variables }) => edit.remove(LINE, String(variables.id)),
    removes: ({ variables }) => [{ table: 'line', id: String(variables.id) }],
  },
  // Touches its row, then fails: a mutator with a bug.
  Broken: {
    apply: (edit, { variables }) => {
      edit.patch(LINE, String(variables.id), { name: 'half-written' });
      throw new Error('mutator bug');
    },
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
  return row ? decodeRow(LINE, row) : null;
};

const shadows = () =>
  store.read('SELECT id, row FROM row_shadow ORDER BY id').map(row => ({
    id: row.id,
    absent: row.row === null,
  }));

beforeEach(() => {
  opened += 1;
  const held = RowStore.open(`row-writes-test-${opened}`, schemaOf([LINE]));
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

describe('a write that cannot be applied', () => {
  it('shows the writes around it, is reported, and is still held', () => {
    const reported = jest
      .spyOn(errorService, 'reportError')
      .mockImplementation();
    const broken = write('Broken', { id: 'a' });

    rows.begin(write('Rename', { id: 'a', name: 'Oat milk' }));
    rows.begin(broken);
    rows.begin(write('Tick', { id: 'a' }));

    expect(shown('a')).toMatchObject({ name: 'Oat milk', done: true });
    expect(rows.holds(broken.id)).toBe(true);
    expect(reported).toHaveBeenCalledWith(expect.any(Error), {
      operation: 'Apply Broken',
    });
    reported.mockRestore();
  });

  it('lets the answers after it settle, on the server copy', () => {
    jest.spyOn(errorService, 'reportError').mockImplementation();
    const rename = write('Rename', { id: 'a', name: 'Oat milk' });
    const broken = write('Broken', { id: 'a' });
    rows.begin(broken);
    rows.begin(rename);

    rows.confirm(rename.id, {
      renamed: { __typename: 'Line', id: 'a', version: 4, name: 'Oat milk' },
    });
    rows.drop(broken.id);

    expect(shown('a')).toMatchObject({ version: 4, name: 'Oat milk' });
    expect(shadows()).toEqual([]);
    jest.restoreAllMocks();
  });
});

describe('a write restored before its rows', () => {
  it('shows once its rows land', () => {
    rows.restore([write('Rename', { id: 'b', name: 'Rye bread' })]);
    expect(shown('b')).toBeNull();

    rows.applyServer({
      rows: [server({ id: 'b', version: 1, name: 'Bread' })],
    });

    expect(shown('b')).toMatchObject({ name: 'Rye bread' });
  });
});

describe('a confirmed removal', () => {
  const removeA = () => {
    const remove = write('RemoveLine', { id: 'a' });
    rows.begin(remove);
    rows.confirm(remove.id);
  };

  it('is not undone by a page read before it', () => {
    const readBefore = Date.now() - 1000;
    removeA();

    rows.applyServer({
      rows: [server({ id: 'a', version: 3, name: 'Milk' })],
      readAt: readBefore,
    });

    expect(shown('a')).toBeNull();
  });

  it('shows the row again when a read after it carries it', () => {
    removeA();

    rows.applyServer({
      rows: [server({ id: 'a', version: 5, name: 'Milk again' })],
      readAt: Date.now() + 1,
    });

    expect(shown('a')).toMatchObject({ name: 'Milk again' });
  });

  it('holds across a restart', () => {
    const readBefore = Date.now() - 1000;
    removeA();
    store.close();
    store = RowStore.open(`row-writes-test-${opened}`, schemaOf([LINE]));
    rows = new RowWrites(store, [LINE], MUTATORS);

    rows.applyServer({
      rows: [server({ id: 'a', version: 3, name: 'Milk' })],
      readAt: readBefore,
    });

    expect(shown('a')).toBeNull();
  });
});

describe('a read sent before a write was answered', () => {
  it('does not take away the row the answer landed', () => {
    const readBefore = Date.now() - 1000;
    const add = write('AddLine', { id: 'b', name: 'Bread' });
    rows.begin(add);
    rows.confirm(add.id, {
      addLine: server({ id: 'b', version: 1, name: 'Bread', done: false }).row,
    });

    // A full read sent before the add: it holds 'a' only, so it names 'b' gone.
    rows.applyServer({
      rows: [server({ id: 'a', version: 3, name: 'Milk', done: false })],
      removed: [{ table: 'line', id: 'b' }],
      readAt: readBefore,
    });

    expect(shown('b')).toMatchObject({ name: 'Bread' });
  });

  it('still takes it away when a read sent after the answer says so', () => {
    const add = write('AddLine', { id: 'b', name: 'Bread' });
    rows.begin(add);
    rows.confirm(add.id, {
      addLine: server({ id: 'b', version: 1, name: 'Bread', done: false }).row,
    });

    rows.applyServer({
      removed: [{ table: 'line', id: 'b' }],
      readAt: Date.now() + 1,
    });

    expect(shown('b')).toBeNull();
  });
});
