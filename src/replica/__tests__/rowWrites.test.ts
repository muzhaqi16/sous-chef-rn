import { Kind } from 'graphql';
import type { PendingWrite } from '#replica/pendingWrite';
import { errorService } from '#services/errorService';
import { isRecord } from '#utils/isRecord';
import { replicaNow } from '../replicaClock';
import { RowStore } from '../rowStore';
import { decodeRow, schemaOf, type RowTable } from '../rowTables';
import { RowWrites, type RowMutator, type RowMutatorTable } from '../rowWrites';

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
  shape: 'line-1',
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
  defaults: {
    fields: {
      id: '',
      version: 1,
      name: null,
      done: false,
      bought: null,
      tags: null,
    },
    records: { bought: { at: null, by: null } },
  },
};

const idsIn = (value: unknown): string[] =>
  Array.isArray(value) ? value.map(String) : [];

// Both write a copy of what the row held as the write was made.
const PUT_BACK: RowMutator<{ line: LineRow }> = {
  captures: ['line'],
  apply: (edit, { inputs }) => edit.put(LINE, inputs.line),
};
const BUY: RowMutator<Pick<LineRow, 'bought'>> = {
  captures: ['bought'],
  apply: (edit, { variables, inputs: { bought } }) =>
    edit.patch(LINE, String(variables.id), { bought }),
};

const MUTATORS: RowMutatorTable = {
  PutBack: PUT_BACK,
  Buy: BUY,
  Rename: {
    apply: (edit, { variables }) =>
      edit.patch(LINE, String(variables.id), { name: variables.name }),
  },
  Tick: {
    apply: (edit, { variables }) =>
      edit.patch(LINE, String(variables.id), { done: true }),
  },
  // Relative to what the row holds: a second run over its own result shows.
  Tag: {
    apply: (edit, { variables }) => {
      const id = String(variables.id);
      const held = edit.read(LINE, id);
      if (!held) return;
      edit.patch(LINE, id, {
        tags: [...(held.tags ?? []), String(variables.tag)],
      });
    },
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
  // A batch: the answer names the rows it refused to take away.
  RemoveLines: {
    apply: (edit, { variables }) =>
      idsIn(variables.ids).forEach(id => edit.remove(LINE, id)),
    removes: ({ variables }) =>
      idsIn(variables.ids).map(id => ({ table: 'line', id })),
    keeps: (_write, data) =>
      idsIn(isRecord(data) ? data.refused : []).map(id => ({
        table: 'line',
        id,
      })),
  },
  // Takes the row from view, and leaves what becomes of it to the answer.
  HideLine: {
    apply: (edit, { variables }) => edit.remove(LINE, String(variables.id)),
  },
  // Answered with a whole list: what it leaves out is gone on the server.
  Tidy: {
    apply: () => undefined,
    leftOut: (_read, { variables }) =>
      (Array.isArray(variables.drop) ? variables.drop : []).map(id => ({
        table: 'line',
        id: String(id),
      })),
  },
  // Answered with no row: the name it gives lands as the server's.
  Bless: {
    apply: (edit, { variables }) =>
      edit.patch(LINE, String(variables.id), { name: 'Blessed' }),
    commit: ({ read }, { variables }) => {
      const held = read(LINE, String(variables.id));
      return held ? [{ table: 'line', row: { ...held, name: 'Blessed' } }] : [];
    },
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
  document: { kind: Kind.DOCUMENT, definitions: [] },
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

describe('a write kept on the phone', () => {
  it('becomes the row held, with no copy under it', () => {
    const rename = write('Rename', { id: 'a', name: 'Oat milk' });
    rows.begin(rename);

    rows.keep(rename.id);

    expect(shown('a')).toMatchObject({ name: 'Oat milk' });
    expect(shadows()).toEqual([]);
    expect(rows.pending()).toEqual([]);
  });

  it('leaves a later write able to go back to it', () => {
    const rename = write('Rename', { id: 'a', name: 'Oat milk' });
    const tick = write('Tick', { id: 'a' });
    rows.begin(rename);
    rows.begin(tick);

    rows.keep(rename.id);
    expect(shown('a')).toMatchObject({ name: 'Oat milk', done: true });

    rows.drop(tick.id);
    expect(shown('a')).toMatchObject({ name: 'Oat milk', done: false });
    expect(shadows()).toEqual([]);
  });

  it.each(['kept', 'dropped'] as const)(
    'stands over an earlier write that is %s after it',
    ended => {
      const first = write('Rename', { id: 'a', name: 'First' });
      const last = write('Rename', { id: 'a', name: 'Last' });
      rows.begin(first);
      rows.begin(last);

      rows.keep(last.id);
      if (ended === 'kept') rows.keep(first.id);
      else rows.drop(first.id);

      expect(shown('a')).toMatchObject({ name: 'Last' });
      expect(shadows()).toEqual([]);
      expect(rows.pending()).toEqual([]);
    },
  );

  it('is refused where the rows could not show it', () => {
    jest.spyOn(errorService, 'reportError').mockImplementation(() => {});
    const broken = write('Broken', { id: 'a' });
    rows.begin(broken);

    expect(rows.keep(broken.id)).toBe(false);

    rows.drop(broken.id);
    expect(shown('a')).toMatchObject({ name: 'Milk' });
  });

  it('takes a removed row away for good', () => {
    const remove = write('RemoveLine', { id: 'a' });
    rows.begin(remove);

    rows.keep(remove.id);

    expect(shown('a')).toBeNull();
    expect(shadows()).toEqual([]);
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

  it("lands a column's record over the held copy of the same one, in place of another", () => {
    const stated = (bought: Record<string, unknown>) =>
      rows.confirm('none', {
        line: { __typename: 'Line', id: 'a', version: 3, bought },
      });
    stated({ id: 'p1', at: 'Monday', by: 'Ana' });

    stated({ id: 'p1', by: 'Ben' });
    expect(shown('a')?.bought).toEqual({ id: 'p1', at: 'Monday', by: 'Ben' });

    rows.begin(write('Rename', { id: 'a', name: 'Oat milk' }));
    stated({ id: 'p1', at: 'Tuesday' });
    expect(shown('a')?.bought).toEqual({ id: 'p1', at: 'Tuesday', by: 'Ben' });

    stated({ id: 'p2', by: 'Ana' });
    expect(shown('a')?.bought).toEqual({ id: 'p2', by: 'Ana' });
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

describe('a server copy that holds a write still waiting', () => {
  const tagged = (version: number, tags: string[]) =>
    server({ id: 'a', version, tags });
  const reachedBy = (id: string) => [{ writeId: id, table: 'line', id: 'a' }];

  it('shows the write once, with the writes the copy lacks over it', () => {
    const first = write('Tag', { id: 'a', tag: 'dairy' });
    const second = write('Tag', { id: 'a', tag: 'cold' });
    rows.begin(first);
    rows.begin(second);

    rows.applyServer({
      rows: [tagged(4, ['dairy'])],
      reached: reachedBy(first.id),
    });
    expect(shown('a')?.tags).toEqual(['dairy', 'cold']);

    rows.applyServer({ rows: [tagged(5, ['dairy', 'sale'])] });
    expect(shown('a')?.tags).toEqual(['dairy', 'sale', 'cold']);
    expect(rows.holds(first.id)).toBe(true);
  });

  it('shows it once after a restart, and once its answer lands', () => {
    const tag = write('Tag', { id: 'a', tag: 'dairy' });
    rows.begin(tag);
    rows.applyServer({
      rows: [tagged(4, ['dairy'])],
      reached: reachedBy(tag.id),
    });

    const reopened = new RowWrites(store, [LINE], MUTATORS);
    reopened.restore([tag]);
    expect(shown('a')?.tags).toEqual(['dairy']);

    reopened.confirm(tag.id, { line: tagged(4, ['dairy']).row });
    expect(shown('a')?.tags).toEqual(['dairy']);
    expect(shadows()).toEqual([]);
    expect(store.read('SELECT * FROM row_reached')).toEqual([]);
  });

  it('still shows the write on the rows it has not reached', () => {
    rows.applyServer({ rows: [server({ id: 'b', version: 1, name: 'Tea' })] });
    const rename = write('Rename', { id: 'b', name: 'Green tea' });
    rows.begin(rename);

    rows.applyServer({ reached: reachedBy(rename.id) });

    expect(shown('b')).toMatchObject({ name: 'Green tea' });
  });

  it('shows the write over a copy from before the version it left', () => {
    const tag = write('Tag', { id: 'a', tag: 'dairy' });
    rows.begin(tag);

    rows.applyServer({
      rows: [tagged(4, [])],
      reached: [{ writeId: tag.id, table: 'line', id: 'a', version: 5 }],
    });

    expect(shown('a')?.tags).toEqual(['dairy']);
  });

  it('shows a row someone put back after the removal, before and after its answer', () => {
    const remove = write('RemoveLine', { id: 'a' });
    rows.begin(remove);

    rows.applyServer({
      rows: [server({ id: 'a', version: 5, name: 'Milk' })],
      reached: reachedBy(remove.id),
    });
    expect(shown('a')).toMatchObject({ version: 5 });

    rows.confirm(remove.id, { line: { __typename: 'Line', id: 'a' } });
    expect(shown('a')).toMatchObject({ version: 5 });
    expect(shadows()).toEqual([]);
  });

  it('keeps a removed row away when the copy no longer holds it', () => {
    const remove = write('RemoveLine', { id: 'a' });
    rows.begin(remove);

    rows.applyServer({
      removed: [{ table: 'line', id: 'a' }],
      reached: reachedBy(remove.id),
    });
    expect(shown('a')).toBeNull();

    rows.confirm(remove.id, { line: { __typename: 'Line', id: 'a' } });
    expect(shown('a')).toBeNull();
  });
});

describe("a write's commit", () => {
  it("lands over the server's copy, not a later write's edit", () => {
    const bless = write('Bless', { id: 'a' });
    const tick = write('Tick', { id: 'a' });
    rows.begin(bless);
    rows.begin(tick);

    rows.confirm(bless.id);
    rows.drop(tick.id);

    expect(shown('a')).toMatchObject({ name: 'Blessed', done: false });
    expect(shadows()).toEqual([]);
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

  it('starts what an earlier version did not hold at its default, in the copies its writes kept', () => {
    const kept: PendingWrite[] = [
      {
        ...write('PutBack', { id: 'b' }),
        inputs: JSON.parse(
          '{"line":{"id":"b","version":2,"name":"Bread","bought":{"at":"monday"}}}',
        ),
      },
      {
        ...write('Buy', { id: 'a' }),
        inputs: JSON.parse('{"bought":{"by":"Ana"}}'),
      },
    ];

    new RowWrites(store, [LINE], MUTATORS).restore(kept);

    expect(shown('b')).toEqual({
      id: 'b',
      version: 2,
      name: 'Bread',
      done: false,
      bought: { at: 'monday', by: null },
      tags: null,
    });
    expect(shown('a')).toMatchObject({
      name: 'Milk',
      bought: { at: null, by: 'Ana' },
    });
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

describe('a write that took a row away', () => {
  const answeredWhole = {
    line: { __typename: 'Line', id: 'a', version: 4, name: 'Oat milk' },
  };

  it('keeps it when the answer states it', () => {
    const hide = write('HideLine', { id: 'a' });
    rows.begin(hide);
    expect(shown('a')).toBeNull();

    rows.confirm(hide.id, answeredWhole);

    expect(shown('a')).toMatchObject({ version: 4, name: 'Oat milk' });
  });

  it('lets it go when the write names it gone, though the answer states it', () => {
    const remove = write('RemoveLine', { id: 'a' });
    rows.begin(remove);

    rows.confirm(remove.id, answeredWhole);

    expect(shown('a')).toBeNull();
  });

  it('shows again only the rows of a batch the answer refused to take', () => {
    rows.applyServer({ rows: [server({ id: 'b', name: 'Eggs' })] });
    const remove = write('RemoveLines', { ids: ['a', 'b'] });
    rows.begin(remove);
    expect([shown('a'), shown('b')]).toEqual([null, null]);

    rows.confirm(remove.id, { refused: ['b'] });

    expect(shown('a')).toBeNull();
    expect(shown('b')).toMatchObject({ name: 'Eggs' });
    expect(shadows()).toEqual([]);
  });

  it('lets it go when the answer names only its key', () => {
    const remove = write('RemoveLine', { id: 'a' });
    rows.begin(remove);

    rows.confirm(remove.id, { line: { __typename: 'Line', id: 'a' } });

    expect(shown('a')).toBeNull();
  });
});

describe("an answer's copy of a row, in another row's column", () => {
  const renameWithCopy = (bought: Record<string, unknown>) => {
    const rename = write('Rename', { id: 'a', name: 'Oat milk' });
    rows.begin(rename);
    rows.confirm(rename.id, {
      updateLine: {
        __typename: 'Line',
        id: 'a',
        version: 4,
        name: 'Oat milk',
        bought,
      },
    });
  };

  it('makes no row the device does not hold', () => {
    renameWithCopy({ __typename: 'Line', id: 'ghost', version: 1 });

    expect(shown('a')).toMatchObject({ version: 4, name: 'Oat milk' });
    expect(shown('ghost')).toBeNull();
  });

  it('lands over the row held', () => {
    rows.applyServer({
      rows: [server({ id: 'b', version: 1, name: 'Bread', done: false })],
    });

    renameWithCopy({ __typename: 'Line', id: 'b', version: 2, name: 'Rye' });

    expect(shown('b')).toMatchObject({ version: 2, name: 'Rye' });
  });
});

describe('an answer naming a row of a table held only where reached', () => {
  const REACHED: RowTable<LineRow> = {
    ...LINE,
    name: 'reached',
    typename: 'Reached',
    partial: true,
  };
  const reached = (id: string) => {
    const [row] = store.read('SELECT * FROM reached WHERE id = ?', [id]);
    return row ? decodeRow(REACHED, row) : null;
  };
  const answer = (id: string) => ({
    reached: { __typename: 'Reached', id, version: 2, name: 'Stated' },
  });

  beforeEach(() => {
    opened += 1;
    store = RowStore.open(
      `row-writes-test-${opened}`,
      schemaOf([LINE, REACHED]),
    );
    rows = new RowWrites(store, [LINE, REACHED], {
      ...MUTATORS,
      AddReached: {
        apply: (edit, { variables }) =>
          edit.put(REACHED, {
            id: String(variables.id),
            version: 0,
            name: null,
            done: false,
            bought: null,
            tags: null,
          }),
      },
    });
  });

  it('makes none the device does not hold from some of its columns', () => {
    const rename = write('Rename', { id: 'a', name: 'Oat milk' });
    rows.begin(rename);
    rows.confirm(rename.id, answer('unreached'));

    expect(reached('unreached')).toBeNull();
  });

  it('makes one the answer states whole', () => {
    const rename = write('Rename', { id: 'a', name: 'Oat milk' });
    rows.begin(rename);
    rows.confirm(rename.id, {
      reached: {
        ...answer('copied').reached,
        done: false,
        bought: null,
        tags: null,
      },
    });

    expect(reached('copied')).toMatchObject({ version: 2, name: 'Stated' });
  });

  it('lands the row a write made', () => {
    const add = write('AddReached', { id: 'new' });
    rows.begin(add);
    rows.confirm(add.id, answer('new'));

    expect(reached('new')).toMatchObject({ version: 2, name: 'Stated' });
  });

  it('lands over a row held', () => {
    rows.applyServer({
      rows: [
        {
          table: 'reached',
          row: {
            __typename: 'Reached',
            id: 'held',
            version: 1,
            name: 'Old',
            done: true,
          },
        },
      ],
    });
    const rename = write('Rename', { id: 'a', name: 'Oat milk' });
    rows.begin(rename);
    rows.confirm(rename.id, answer('held'));

    expect(reached('held')).toMatchObject({
      version: 2,
      name: 'Stated',
      done: true,
    });
  });
});

describe('an answer naming a row by its key and version', () => {
  it('moves a held row and makes none', () => {
    const rename = write('Rename', { id: 'a', name: 'Oat milk' });
    rows.begin(rename);
    rows.confirm(rename.id, {
      line: { __typename: 'Line', id: 'a', version: 4 },
      other: { __typename: 'Line', id: 'b', version: 1 },
    });

    expect(shown('a')).toMatchObject({ version: 4 });
    expect(shown('b')).toBeNull();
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
      readAt: replicaNow(),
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

// A computed id is made again after it was removed: dismiss, undo, dismiss.
describe('a write that adds a removed row again', () => {
  const removeA = () => {
    const remove = write('RemoveLine', { id: 'a' });
    rows.begin(remove);
    rows.confirm(remove.id, undefined, replicaNow());
  };
  const answer = {
    addLine: { __typename: 'Line', id: 'a', version: 5, name: 'Milk' },
  };

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('lands when it was sent after the removal', () => {
    removeA();
    const add = write('AddLine', { id: 'a', name: 'Milk' });
    rows.begin(add);

    rows.confirm(add.id, answer, replicaNow());

    expect(shown('a')).toMatchObject({ version: 5, name: 'Milk' });
  });

  // A replay sends the add as soon as the removal is answered.
  it('lands when it was sent in the millisecond the removal was answered', () => {
    jest.spyOn(Date, 'now').mockReturnValue(Date.now());
    removeA();
    const add = write('AddLine', { id: 'a', name: 'Milk' });
    rows.begin(add);

    rows.confirm(add.id, answer, replicaNow());

    expect(shown('a')).toMatchObject({ version: 5, name: 'Milk' });
  });

  it('stays gone when it was sent before the removal', () => {
    const sentBefore = Date.now() - 1000;
    const add = write('AddLine', { id: 'a', name: 'Milk' });
    rows.begin(add);
    removeA();

    rows.confirm(add.id, answer, sentBefore);

    expect(shown('a')).toBeNull();
  });
});

describe('an answer that leaves rows out', () => {
  const tidy = (drop: string[], data?: unknown) => {
    const answered = write('Tidy', { id: 'list', drop });
    rows.begin(answered);
    rows.confirm(answered.id, data);
  };

  it('takes them away, and an older read does not bring them back', () => {
    const readBefore = Date.now() - 1000;

    tidy(['a']);
    rows.applyServer({
      rows: [server({ id: 'a', version: 3, name: 'Milk' })],
      readAt: readBefore,
    });

    expect(shown('a')).toBeNull();
  });

  it('keeps a row a write still waiting has put there', () => {
    rows.begin(write('AddLine', { id: 'b', name: 'Bread' }));

    tidy(['b']);

    expect(shown('b')).toMatchObject({ name: 'Bread' });
  });

  it('keeps a row the answer states', () => {
    tidy(['a'], {
      tidy: server({ id: 'a', version: 4, name: 'Milk', done: false }).row,
    });

    expect(shown('a')).toMatchObject({ version: 4 });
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
      readAt: replicaNow(),
    });

    expect(shown('b')).toBeNull();
  });
});
