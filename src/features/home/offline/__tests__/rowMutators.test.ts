import { rowMutatorsOf } from '#apollo/pendingWrites/defineRowWrite';
import type { DocumentNode } from 'graphql';
import { makeCache } from '#apollo/cache';
import type { PendingWrite } from '#replica/pendingWrite';
import { operationNameOf } from '#apollo/utils/documentOperation';
import {
  HOME_MEMBERSHIP_TABLE,
  HOME_ROW_TABLES,
  HOME_TABLE,
  STORAGE_LOCATION_TABLE,
} from '#entities/home/homeRows.generated';
import {
  PANTRY_ITEM_TABLE,
  PANTRY_ROW_TABLES,
} from '#entities/pantryItem/pantryRows.generated';
import {
  CreateStorageLocationDocument,
  DeleteStorageLocationDocument,
  MarkStorageLocationAsDefaultDocument,
  UpdateStorageLocationDocument,
} from '#features/catalog/graphql/storageLocation.generated';
import { LOCATION_ROW_WRITES } from '#features/catalog/offline/localWrites';
import { StorageType } from '#graphql/generated/schemaTypes';
import {
  CreateHomeDocument,
  UpdateHomeDocument,
} from '#operations/home/home.generated';
import { RowStore } from '#replica/rowStore';
import { decodeRow, schemaOf } from '#replica/rowTables';
import { RowWrites } from '#replica/rowWrites';
import { HOME_ROW_WRITES } from '../localWrites';

/**
 * Each home write's change in the replica: it shows at once, holds across a
 * reopen, and its answer settles it, with what the answer leaves out (a
 * displaced default location) committed as the server's.
 */

const NOW = '2026-12-01T12:00:00.000Z';
// A home's locations show on the stacks kept in them.
const TABLES = [...HOME_ROW_TABLES, ...PANTRY_ROW_TABLES];
const MUTATORS = rowMutatorsOf([...HOME_ROW_WRITES, ...LOCATION_ROW_WRITES]);
let opened = 0;
let name = '';
let store: RowStore;
let rows: RowWrites;

const writeOf = (
  document: DocumentNode,
  variables: Record<string, unknown>,
  given: Record<string, unknown>,
): PendingWrite => {
  const operationName = operationNameOf(document);
  return {
    id: `${operationName}-${Math.random()}`,
    operationName,
    document,
    variables,
    inputs: {
      ...given,
      ...rows.capture(operationName, variables, {
        given,
        cache: makeCache(),
      }),
    },
  };
};

const home = (id: string) => {
  const [row] = store.read('SELECT * FROM home WHERE id = ?', [id]);
  return row ? decodeRow(HOME_TABLE, row) : null;
};

const member = (id: string) => {
  const [row] = store.read('SELECT * FROM home_membership WHERE id = ?', [id]);
  return row ? decodeRow(HOME_MEMBERSHIP_TABLE, row) : null;
};

const location = (id: string) => {
  const [row] = store.read('SELECT * FROM storage_location WHERE id = ?', [id]);
  return row ? decodeRow(STORAGE_LOCATION_TABLE, row) : null;
};

const shadowCount = () =>
  store.read('SELECT COUNT(*) AS n FROM row_shadow')[0]?.n;

function reopen(pending: readonly PendingWrite[]) {
  store = RowStore.open(name, schemaOf(TABLES));
  rows = new RowWrites(store, TABLES, MUTATORS);
  rows.restore(pending);
}

const serverHome = (id: string, over: Record<string, unknown> = {}) => ({
  table: 'home',
  row: { __typename: 'Home', id, version: 1, name: 'Home', ...over },
});

const serverLocation = (id: string, over: Record<string, unknown> = {}) => ({
  table: 'storage_location',
  row: {
    __typename: 'StorageLocation',
    id,
    version: 1,
    homeId: 'home-1',
    name: 'Fridge',
    ...over,
  },
});

beforeEach(() => {
  opened += 1;
  name = `home-row-mutators-test-${opened}`;
  reopen([]);
  rows.applyServer({
    rows: [
      serverHome('home-1', { isDefault: true }),
      serverHome('home-2', { isDefault: false }),
      serverLocation('loc-1', { isDefault: true }),
      serverLocation('loc-2', { isDefault: false, name: 'Pantry' }),
    ],
  });
});

describe('CreateHome', () => {
  const create = () =>
    writeOf(
      CreateHomeDocument,
      { input: { name: 'Cabin' } },
      {
        home: { id: 'home-3', name: 'Cabin' },
        creator: {
          id: 'user-1',
          email: 'test@souschef.dev',
          displayName: null,
        },
        now: NOW,
      },
    );

  it('shows the home and its owner at once, and after a reopen', () => {
    const write = create();
    rows.begin(write);

    expect(home('home-3')).toMatchObject({ name: 'Cabin' });
    expect(member('home-3:owner')).toMatchObject({
      homeId: 'home-3',
      userId: 'user-1',
      role: 'OWNER',
    });

    reopen([write]);
    expect(home('home-3')).toMatchObject({ name: 'Cabin' });
  });

  it("settles on the server's home", () => {
    const write = create();
    rows.begin(write);

    rows.confirm(write.id, {
      createHome: serverHome('home-3', { name: 'Cabin', version: 2 }).row,
    });

    expect(home('home-3')).toMatchObject({ name: 'Cabin', version: 2 });
    expect(shadowCount()).toBe(0);
  });
});

describe('UpdateHome', () => {
  const rename = () =>
    writeOf(
      UpdateHomeDocument,
      { id: 'home-1', input: { name: 'Flat' } },
      {
        entity: { __typename: 'Home', id: 'home-1' },
        fields: { name: 'Flat' },
      },
    );

  it('shows the edit at once, and after a reopen', () => {
    const write = rename();
    rows.begin(write);

    expect(home('home-1')).toMatchObject({ name: 'Flat' });

    reopen([write]);
    expect(home('home-1')).toMatchObject({ name: 'Flat' });
  });

  it("settles on the server's home", () => {
    const write = rename();
    rows.begin(write);

    rows.confirm(write.id, {
      updateHome: serverHome('home-1', { name: 'Flat', version: 2 }).row,
    });

    expect(home('home-1')).toMatchObject({ name: 'Flat', version: 2 });
    expect(shadowCount()).toBe(0);
  });
});

describe('CreateStorageLocation', () => {
  const create = () =>
    writeOf(
      CreateStorageLocationDocument,
      { input: { homeId: 'home-1', name: 'Garage' } },
      {
        location: { id: 'loc-3', name: 'Garage', type: StorageType.Basement },
        homeId: 'home-1',
      },
    );

  it('shows the location in its home at once, and after a reopen', () => {
    const write = create();
    rows.begin(write);

    expect(location('loc-3')).toMatchObject({
      name: 'Garage',
      homeId: 'home-1',
    });

    reopen([write]);
    expect(location('loc-3')).toMatchObject({ name: 'Garage' });
  });

  it("settles on the server's location", () => {
    const write = create();
    rows.begin(write);

    rows.confirm(write.id, {
      createStorageLocation: serverLocation('loc-3', { name: 'Garage' }).row,
    });

    expect(location('loc-3')).toMatchObject({ name: 'Garage', version: 1 });
    expect(shadowCount()).toBe(0);
  });
});

describe('UpdateStorageLocation', () => {
  const rename = (id = 'loc-1', newName = 'Cold room') =>
    writeOf(
      UpdateStorageLocationDocument,
      { input: { id } },
      { id, fields: { name: newName } },
    );

  it('shows the edit at once, and after a reopen', () => {
    const write = rename();
    rows.begin(write);

    expect(location('loc-1')).toMatchObject({ name: 'Cold room' });

    reopen([write]);
    expect(location('loc-1')).toMatchObject({ name: 'Cold room' });
  });

  describe('on the stacks kept there', () => {
    const FRIDGE = { name: 'Fridge', type: StorageType.Refrigerator };
    const stackIn = (id: string, locationId: string) => ({
      table: 'pantry_item',
      row: {
        __typename: 'PantryItem',
        id,
        version: 1,
        pantryId: 'pantry-1',
        storageLocation: { id: locationId, ...FRIDGE },
      },
    });
    const nameOn = (id: string) => {
      const [row] = store.read('SELECT * FROM pantry_item WHERE id = ?', [id]);
      return row && decodeRow(PANTRY_ITEM_TABLE, row).storageLocation?.name;
    };
    /** The edit form's save: the name and type go with every field. */
    const saved = (fields: Record<string, unknown>) =>
      writeOf(
        UpdateStorageLocationDocument,
        { input: { id: 'loc-1' } },
        { id: 'loc-1', fields: { ...FRIDGE, ...fields } },
      );
    const answer = (id: string, over: Record<string, unknown>) =>
      rows.confirm(id, {
        updateStorageLocation: serverLocation('loc-1', {
          ...FRIDGE,
          version: 2,
          ...over,
        }).row,
      });

    beforeEach(() => {
      rows.applyServer({
        rows: [
          serverLocation('loc-1', FRIDGE),
          stackIn('s-1', 'loc-1'),
          stackIn('s-2', 'loc-2'),
        ],
      });
    });

    it('names it anew at once, after a reopen, and once answered', () => {
      const write = saved({ name: 'Cold room' });

      rows.begin(write);
      expect(nameOn('s-1')).toBe('Cold room');
      expect(nameOn('s-2')).toBe('Fridge');

      reopen([write]);
      expect(nameOn('s-1')).toBe('Cold room');

      answer(write.id, { name: 'Cold room' });
      expect(nameOn('s-1')).toBe('Cold room');
      expect(shadowCount()).toBe(0);
    });

    it('takes the name back when it is refused, under a later edit too', () => {
      const write = saved({ name: 'Cold room' });
      rows.begin(write);
      rows.begin(saved({ color: '#4caf50' }));

      rows.refuse(write.id);

      expect(nameOn('s-1')).toBe('Fridge');
    });

    it('writes none for a new colour, unless its answer names it anew', () => {
      const written = () => store.tableVersion('pantry_item');
      const before = written();
      const write = saved({ color: '#4caf50' });
      rows.begin(write);
      answer(write.id, { color: '#4caf50' });
      expect(location('loc-1')).toMatchObject({ color: '#4caf50' });
      expect(written()).toBe(before);

      const next = saved({ color: '#2196f3' });
      rows.begin(next);
      answer(next.id, { color: '#2196f3', name: 'Cellar', version: 3 });
      expect(nameOn('s-1')).toBe('Cellar');
    });
  });

  // A stale edit settles against the row as the person saw it.
  it('carries the location as it was before the edit', () => {
    const { inputs } = rename();

    expect(inputs).toMatchObject({
      baseline: { id: 'loc-1', name: 'Fridge', version: 1 },
    });
    expect(JSON.parse(JSON.stringify(inputs))).toEqual(inputs);
  });

  it('carries an earlier pending edit, which is what the person saw', () => {
    rows.begin(rename('loc-1', 'First edit'));

    expect(rename('loc-1', 'Second edit').inputs).toMatchObject({
      baseline: { name: 'First edit' },
    });
  });

  it('carries no baseline for a location the device does not hold', () => {
    expect(rename('loc-unknown').inputs.baseline).toBeUndefined();
  });

  it("settles on the server's location", () => {
    const write = rename();
    rows.begin(write);

    rows.confirm(write.id, {
      updateStorageLocation: serverLocation('loc-1', {
        name: 'Cold room',
        version: 2,
      }).row,
    });

    expect(location('loc-1')).toMatchObject({ name: 'Cold room', version: 2 });
    expect(shadowCount()).toBe(0);
  });
});

describe.each([
  [
    'a location marked',
    'loc-2',
    MarkStorageLocationAsDefaultDocument,
    { id: 'loc-2', fields: { isDefault: true } },
  ],
  [
    'a location edited to it',
    'loc-2',
    UpdateStorageLocationDocument,
    { id: 'loc-2', fields: { isDefault: true, name: 'Larder' } },
  ],
  [
    'a location made as it',
    'loc-3',
    CreateStorageLocationDocument,
    {
      location: {
        id: 'loc-3',
        name: 'Garage',
        type: StorageType.Basement,
        isDefault: true,
      },
      homeId: 'home-1',
    },
  ],
])('a home’s default moves to %s', (_case, id, document, given) => {
  const take = () => writeOf(document, { input: { id } }, given);

  it('at once, and after a reopen', () => {
    const write = take();
    rows.begin(write);

    expect(location(id)).toMatchObject({ isDefault: true });
    expect(location('loc-1')).toMatchObject({ isDefault: false });

    reopen([write]);
    expect(location('loc-1')).toMatchObject({ isDefault: false });
  });

  it('and stays there once answered, which names no displaced one', () => {
    const write = take();
    rows.begin(write);

    rows.confirm(write.id, {
      answer: serverLocation(id, { isDefault: true, version: 2 }).row,
    });

    expect(location(id)).toMatchObject({ isDefault: true });
    expect(location('loc-1')).toMatchObject({ isDefault: false });
    expect(shadowCount()).toBe(0);
  });
});

describe('DeleteStorageLocation', () => {
  const remove = () =>
    writeOf(DeleteStorageLocationDocument, { input: { id: 'loc-2' } }, {});

  it('takes the location away at once, and after a reopen', () => {
    const write = remove();
    rows.begin(write);

    expect(location('loc-2')).toBeNull();

    reopen([write]);
    expect(location('loc-2')).toBeNull();
  });

  it('settles once the server answers the removal', () => {
    const write = remove();
    rows.begin(write);

    rows.confirm(write.id);

    expect(location('loc-2')).toBeNull();
    expect(shadowCount()).toBe(0);
  });
});
