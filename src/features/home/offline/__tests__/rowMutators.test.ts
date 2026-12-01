import type { DocumentNode } from 'graphql';
import { makeCache } from '#apollo/cache';
import { referenceReaderOf } from '#apollo/pendingWrites/pendingWrites';
import type { PendingWrite } from '#apollo/pendingWrites/types';
import { operationNameOf } from '#apollo/utils/documentOperation';
import {
  HOME_MEMBERSHIP_TABLE,
  HOME_ROW_TABLES,
  HOME_TABLE,
  STORAGE_LOCATION_TABLE,
} from '#entities/home/homeRows.generated';
import {
  CreateStorageLocationDocument,
  DeleteStorageLocationDocument,
  MarkStorageLocationAsDefaultDocument,
  UpdateStorageLocationDocument,
} from '#features/catalog/graphql/storageLocation.generated';
import { LOCATION_ROW_MUTATORS } from '#features/catalog/offline/localWrites';
import { StorageType } from '#graphql/generated/schemaTypes';
import {
  CreateHomeDocument,
  UpdateHomeDocument,
} from '#operations/home/home.generated';
import { MarkHomeAsDefaultDocument } from '#operations/home/userSettings.generated';
import { RowStore } from '#replica/rowStore';
import { decodeRow, schemaOf } from '#replica/rowTables';
import { RowWrites } from '#replica/rowWrites';
import { HOME_ROW_MUTATORS } from '../localWrites';

/**
 * Each home write's change in the replica: it shows at once, holds across a
 * reopen, and its answer settles it, with what the answer leaves out (a
 * default flag) committed as the server's.
 */

const NOW = '2026-12-01T12:00:00.000Z';
const MUTATORS = { ...HOME_ROW_MUTATORS, ...LOCATION_ROW_MUTATORS };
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
        reference: referenceReaderOf(makeCache()),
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
  store = RowStore.open(name, schemaOf(HOME_ROW_TABLES));
  rows = new RowWrites(store, HOME_ROW_TABLES, MUTATORS);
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

describe('MarkHomeAsDefault', () => {
  const mark = () =>
    writeOf(
      MarkHomeAsDefaultDocument,
      { homeId: 'home-2' },
      {
        homeId: 'home-2',
      },
    );

  it('moves the default at once, and after a reopen', () => {
    const write = mark();
    rows.begin(write);

    expect(home('home-2')).toMatchObject({ isDefault: true });
    expect(home('home-1')).toMatchObject({ isDefault: false });

    reopen([write]);
    expect(home('home-2')).toMatchObject({ isDefault: true });
  });

  it('keeps the default its answer does not state', () => {
    const write = mark();
    rows.begin(write);

    rows.confirm(write.id, {
      markHomeAsDefault: { __typename: 'UserSettings' },
    });

    expect(home('home-2')).toMatchObject({ isDefault: true });
    expect(home('home-1')).toMatchObject({ isDefault: false });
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
  const rename = () =>
    writeOf(
      UpdateStorageLocationDocument,
      { input: { id: 'loc-1' } },
      {
        id: 'loc-1',
        fields: { name: 'Cold room' },
      },
    );

  it('shows the edit at once, and after a reopen', () => {
    const write = rename();
    rows.begin(write);

    expect(location('loc-1')).toMatchObject({ name: 'Cold room' });

    reopen([write]);
    expect(location('loc-1')).toMatchObject({ name: 'Cold room' });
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

describe('MarkStorageLocationAsDefault', () => {
  const mark = () =>
    writeOf(
      MarkStorageLocationAsDefaultDocument,
      { input: { id: 'loc-2' } },
      {
        id: 'loc-2',
        fields: { isDefault: true },
        displacedId: 'loc-1',
      },
    );

  it('moves the default at once, and after a reopen', () => {
    const write = mark();
    rows.begin(write);

    expect(location('loc-2')).toMatchObject({ isDefault: true });
    expect(location('loc-1')).toMatchObject({ isDefault: false });

    reopen([write]);
    expect(location('loc-1')).toMatchObject({ isDefault: false });
  });

  it('clears the displaced default its answer does not state', () => {
    const write = mark();
    rows.begin(write);

    rows.confirm(write.id, {
      markStorageLocationAsDefault: serverLocation('loc-2', {
        isDefault: true,
        version: 2,
      }).row,
    });

    expect(location('loc-2')).toMatchObject({ isDefault: true });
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
