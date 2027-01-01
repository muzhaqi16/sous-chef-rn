import { rowMutatorsOf } from '#apollo/pendingWrites/defineRowWrite';
import type { DocumentNode } from 'graphql';
import { makeCache } from '#apollo/cache';
import type { PendingWrite } from '#replica/pendingWrite';
import { operationNameOf } from '#apollo/utils/documentOperation';
import {
  PANTRY_ITEM_BATCH_TABLE,
  PANTRY_ITEM_TABLE,
  PANTRY_ROW_TABLES,
  PANTRY_TABLE,
} from '#entities/pantryItem/pantryRows.generated';
import { WITH_THE_REST } from '#entities/pantryItem/domain/stockCount';
import type { CountedStock } from '#entities/pantryItem/packageRows';
import { STORAGE_LOCATION_TABLE } from '#entities/home/homeRows.generated';
import { RECIPE_ROW_TABLES } from '#entities/recipe/recipeRows.generated';
import { LIST_ROW_TABLES } from '#entities/shoppingList/listRows.generated';
import { referenceRowTables } from '#/test-utils/listRowSeed';
import { CreatePantryDocument } from '#entities/pantryItem/pantryWrites.generated';
import {
  AdjustPantryItemQuantityDocument,
  ConvertExpiredPantryItemToWasteDocument,
  CorrectPantryItemPackageSizeDocument,
  CreatePantryItemDocument,
  CreatePantryItemUsageDocument,
  DeletePantryDocument,
  DeletePantryItemDocument,
  MarkPantryAsDefaultDocument,
  RestockPantryItemDocument,
  UpdatePantryDocument,
  UpdatePantryItemDocument,
  UpdatePantryItemQuantityDocument,
  WastePantryItemBatchDocument,
} from '#features/pantry/graphql/pantry.generated';
import { OpenPantryItemBatchDocument } from '#entities/pantryItem/pantryItemWrites.generated';
import { ChangePantryItemItemDocument } from '#features/pantry/hooks/mutations/useMovePantryItem.generated';
import { RecordPantryStockCheckDocument } from '#features/pantry/hooks/useStockCheck.generated';
import {
  BatchStatus,
  ExpiryKind,
  ItemCondition,
  StorageState,
  StorageType,
  UnitType,
} from '#graphql/generated/schemaTypes';
import { localStorageLocation } from '#entities/storageLocation/localStorageLocation';
import { RowStore } from '#replica/rowStore';
import { decodeRow, schemaOf } from '#replica/rowTables';
import { RowWrites } from '#replica/rowWrites';
import { referenceRows } from '#/test-utils/builders/reference';
import { todayKey } from '#utils/dateUtils';
import { PANTRY_ROW_WRITES, type AddStockInputs } from '../localWrites';

/**
 * Each pantry write's change in the replica: it shows at once, holds across a
 * reopen, and its answer settles it, with what the answer leaves out (a
 * displaced default pantry) committed as the server's.
 */

const NOW = '2026-12-01T12:00:00.000Z';
// A stack reads its location from the home's rows and its units from the
// reference data, held beside it.
const TABLES = [
  ...PANTRY_ROW_TABLES,
  ...LIST_ROW_TABLES,
  ...RECIPE_ROW_TABLES,
  STORAGE_LOCATION_TABLE,
  ...referenceRowTables(),
];
let opened = 0;
let name = '';
let store: RowStore;
let rows: RowWrites;

const writeOf = (
  document: DocumentNode,
  variables: Record<string, unknown>,
  given: Record<string, unknown> = {},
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

const stack = (id: string) => {
  const [row] = store.read('SELECT * FROM pantry_item WHERE id = ?', [id]);
  return row ? decodeRow(PANTRY_ITEM_TABLE, row) : null;
};

const batch = (id: string) => {
  const [row] = store.read('SELECT * FROM pantry_item_batch WHERE id = ?', [
    id,
  ]);
  return row ? decodeRow(PANTRY_ITEM_BATCH_TABLE, row) : null;
};

const pantry = (id: string) => {
  const [row] = store.read('SELECT * FROM pantry WHERE id = ?', [id]);
  return row ? decodeRow(PANTRY_TABLE, row) : null;
};

const shadowCount = () =>
  store.read('SELECT COUNT(*) AS n FROM row_shadow')[0]?.n;

function reopen(pending: readonly PendingWrite[]) {
  store = RowStore.open(name, schemaOf(TABLES));
  rows = new RowWrites(store, TABLES, rowMutatorsOf(PANTRY_ROW_WRITES));
  rows.restore(pending);
}

const PIECE = { id: 'unit-pc', symbol: 'pc', type: UnitType.Count };
/** The units a package is counted or weighed in, each named by its symbol. */
const PACKAGE_UNITS = [
  { id: 'case', symbol: 'case', type: UnitType.Count },
  { id: 'can', symbol: 'can', type: UnitType.Count },
  { id: 'bag', symbol: 'bag', type: UnitType.Count, commonFractions: null },
  { id: 'jar', symbol: 'jar', type: UnitType.Count },
  { id: 'oz', symbol: 'oz', type: UnitType.Weight, conversionFactor: 1 },
  {
    id: 'lb',
    symbol: 'lb',
    type: UnitType.Weight,
    baseUnitId: 'oz',
    conversionFactor: 16,
  },
];
/** A unit as a row names it. */
const unit = (id: string) => ({ __typename: 'Unit', id });
/** An amount as a row states it. */
const amount = (value: number) => ({ __typename: 'Quantity', value });
/** A net weight as a row states it, in `unitId`. */
const weight = (value: number, unitId: string) => ({
  __typename: 'Quantity',
  value,
  unitId,
});

const serverStack = (id: string, over: Record<string, unknown> = {}) => ({
  __typename: 'PantryItem',
  id,
  version: 1,
  pantryId: 'pantry-1',
  itemId: 'item-milk',
  itemName: 'Milk',
  item: {
    __typename: 'Item',
    id: 'item-milk',
    version: 1,
    storageState: StorageState.Ambient,
  },
  quantity: amount(4),
  heldQuantity: amount(4),
  activeBatchCount: 1,
  condition: ItemCondition.Good,
  trackingUnit: unit(PIECE.id),
  displayUnit: null,
  consumeUnit: null,
  packageSize: null,
  portionUnit: null,
  remaining: null,
  remainingPortions: null,
  portionsPerTrackingUnit: null,
  expiresOn: '2026-12-05',
  expiryKind: ExpiryKind.Label,
  earliestBatchExpiresOn: '2026-12-05',
  stockBreakdown: { __typename: 'StockBreakdown', fullPackages: 4 },
  displayAmount: {
    __typename: 'DisplayAmount',
    value: 4,
    fraction: null,
    localizedSymbol: 'pcs',
    unit: unit(PIECE.id),
  },
  storageLocation: { __typename: 'StorageLocation', id: 'loc-1', version: 1 },
  ...over,
});

const serverBatch = (id: string, over: Record<string, unknown> = {}) => ({
  __typename: 'PantryItemBatch',
  id,
  version: 1,
  pantryItemId: 's-1',
  quantity: amount(4),
  status: BatchStatus.Active,
  isOpened: false,
  openedAt: null,
  depletedAt: null,
  expiresOn: '2026-12-05',
  isExpiryManual: true,
  expiryKind: ExpiryKind.Label,
  ...over,
});

const serverPantry = (id: string, over: Record<string, unknown> = {}) => ({
  __typename: 'Pantry',
  id,
  version: 1,
  homeId: 'home-1',
  name: 'Kitchen',
  description: null,
  isDefault: false,
  ...over,
});

beforeEach(() => {
  opened += 1;
  name = `pantry-row-mutators-test-${opened}`;
  reopen([]);
  rows.applyServer({
    rows: [
      ...referenceRows({ units: [PIECE, ...PACKAGE_UNITS] }),
      { table: 'pantry', row: serverPantry('pantry-1', { isDefault: true }) },
      { table: 'pantry', row: serverPantry('pantry-2', { name: 'Garage' }) },
      { table: 'pantry_item', row: serverStack('s-1') },
      { table: 'pantry_item_batch', row: serverBatch('b-1') },
    ],
  });
});

/** Shown at once and held across a reopen: `check` holds both times. */
function showsAndHolds(write: PendingWrite, check: () => void) {
  rows.begin(write);
  check();
  reopen([write]);
  check();
}

describe('CreatePantryItem', () => {
  const create = () =>
    writeOf(
      CreatePantryItemDocument,
      { input: { id: 's-2', pantryId: 'pantry-1' } },
      {
        row: {
          pantryId: 'pantry-1',
          itemName: 'Eggs',
          quantity: 6,
          unitId: 'unit-pc',
          storageLocationId: 'loc-1',
        },
        now: NOW,
      },
    );

  it('shows the stack in its pantry at once, and after a reopen', () => {
    showsAndHolds(create(), () => {
      expect(stack('s-2')).toMatchObject({
        pantryId: 'pantry-1',
        itemName: 'Eggs',
        quantity: { value: 6 },
        heldQuantity: amount(6),
      });
      expect(
        store.read('SELECT storageLocationId FROM pantry_item WHERE id = ?', [
          's-2',
        ])[0]?.storageLocationId,
      ).toBe('loc-1');
    });
  });

  it("settles on the server's stack", () => {
    const write = create();
    rows.begin(write);

    rows.confirm(write.id, {
      createPantryItem: {
        pantryItem: serverStack('s-2', {
          itemName: 'Eggs',
          quantity: amount(6),
        }),
      },
    });

    expect(stack('s-2')).toMatchObject({ itemName: 'Eggs', version: 1 });
    expect(shadowCount()).toBe(0);
  });
});

describe('UpdatePantryItem', () => {
  const redate = () =>
    writeOf(
      UpdatePantryItemDocument,
      {
        input: {
          id: 's-1',
          expiresOn: '2026-12-20',
          storageNotes: 'Door',
          minQuantity: 5,
        },
      },
      {
        entity: { __typename: 'PantryItem', id: 's-1' },
        fields: {
          expiresOn: '2026-12-20',
          storageNotes: 'Door',
          minQuantity: amount(5),
        },
      },
    );

  it('moves the stack and its active batches to the date, and after a reopen', () => {
    showsAndHolds(redate(), () => {
      expect(stack('s-1')).toMatchObject({
        expiresOn: '2026-12-20',
        storageNotes: 'Door',
        minQuantity: amount(5),
        earliestBatchExpiresOn: '2026-12-20',
      });
      expect(batch('b-1')).toMatchObject({
        expiresOn: '2026-12-20',
        isExpiryManual: true,
      });
    });
  });

  const land = (
    stackOver: Record<string, unknown>,
    batches: Record<string, Record<string, unknown>>,
  ) =>
    rows.applyServer({
      rows: [
        {
          table: 'pantry_item',
          row: serverStack('s-1', { version: 2, ...stackOver }),
        },
        ...Object.entries(batches).map(([id, over]) => ({
          table: 'pantry_item_batch',
          row: serverBatch(id, { version: 2, ...over }),
        })),
      ],
    });

  const moveTo = (
    storageState: StorageState,
    given: Record<string, unknown> = {},
  ) => {
    const write = writeOf(
      UpdatePantryItemDocument,
      { input: { id: 's-1', storage: { storageState } } },
      {
        entity: { __typename: 'PantryItem', id: 's-1' },
        fields: { storageState },
        ...given,
      },
    );
    return { ...write, inputs: { ...write.inputs, today: '2026-12-10' } };
  };

  /** A move to a location of the home's, which is kept as cold as its kind. */
  const putIn = (type: StorageType) => {
    const location = { id: `loc-${type}`, name: type, type };
    rows.applyServer({
      rows: [
        {
          table: 'storage_location',
          row: {
            __typename: 'StorageLocation',
            version: 3,
            homeId: 'home-1',
            ...location,
          },
        },
      ],
    });
    const write = writeOf(
      UpdatePantryItemDocument,
      { input: { id: 's-1', storageLocationId: location.id } },
      {
        entity: { __typename: 'PantryItem', id: 's-1' },
        fields: { storageLocation: localStorageLocation(location, '') },
      },
    );
    return { ...write, inputs: { ...write.inputs, today: '2026-12-10' } };
  };

  it.each([
    {
      how: 'where it is',
      from: {},
      other: { expiresOn: '2026-12-12' },
      storage: null,
    },
    {
      how: 'taken out of the freezer, which dates the rest',
      from: { storageState: StorageState.Frozen },
      other: {
        expiresOn: '2027-03-01',
        ifThawedDaysLeft: 2,
        ifThawedExpiryKind: ExpiryKind.PerishableEstimate,
        willLoseDateIfThawed: false,
      },
      storage: { storageState: StorageState.Refrigerated },
    },
  ])(
    'dates only the batches a date edit names, and the stack by the soonest: $how',
    ({ from, other, storage }) => {
      land({ activeBatchCount: 2, ...from }, { 'b-1': {}, 'b-2': other });
      const write = writeOf(
        UpdatePantryItemDocument,
        {
          input: {
            id: 's-1',
            expiresOn: '2026-12-20',
            expiresOnBatchIds: ['b-1'],
            ...(storage && { storage }),
          },
        },
        {
          entity: { __typename: 'PantryItem', id: 's-1' },
          fields: { expiresOn: '2026-12-20', ...storage },
        },
      );
      showsAndHolds(
        { ...write, inputs: { ...write.inputs, today: '2026-12-10' } },
        () => {
          expect(batch('b-1')).toMatchObject({ expiresOn: '2026-12-20' });
          expect(batch('b-2')).toMatchObject({ expiresOn: '2026-12-12' });
          expect(stack('s-1')).toMatchObject({
            expiresOn: '2026-12-12',
            earliestBatchExpiresOn: '2026-12-12',
          });
        },
      );
    },
  );

  it.each([
    {
      how: 'taken out of the frozen state',
      from: { storageState: StorageState.Frozen },
      move: () => moveTo(StorageState.Refrigerated),
    },
    {
      how: 'moved from a freezer to a fridge',
      from: {
        storageState: StorageState.Ambient,
        storageLocation: {
          __typename: 'StorageLocation',
          id: 'loc-1',
          name: 'Freezer',
          type: StorageType.Freezer,
        },
      },
      move: () => putIn(StorageType.Refrigerator),
    },
  ])(
    'dates thawed food from the day it leaves the freezer, by what each batch had left: $how',
    ({ from, move }) => {
      const frozen = {
        expiresOn: '2027-03-01',
        expiryKind: ExpiryKind.LongLifeEstimate,
      };
      land(
        {
          ...frozen,
          ...from,
          ifThawedDaysLeft: null,
          willLoseDateIfThawed: false,
          stillGoodStepDays: 40,
          stillGoodKind: ExpiryKind.LongLifeEstimate,
        },
        {
          'b-1': {
            ...frozen,
            ifThawedDaysLeft: 2,
            ifThawedExpiryKind: ExpiryKind.PerishableEstimate,
            willLoseDateIfThawed: false,
          },
          'b-2': {
            ...frozen,
            ifThawedDaysLeft: null,
            willLoseDateIfThawed: true,
          },
          // Past its date when frozen: it keeps that date.
          'b-3': {
            expiresOn: '2026-12-11',
            ifThawedDaysLeft: null,
            willLoseDateIfThawed: false,
          },
        },
      );
      showsAndHolds(move(), () => {
        expect(batch('b-1')).toMatchObject({
          expiresOn: '2026-12-12',
          expiryKind: ExpiryKind.PerishableEstimate,
        });
        expect(batch('b-2')).toMatchObject({
          expiresOn: null,
          expiryKind: null,
        });
        expect(batch('b-3')).toMatchObject({ expiresOn: '2026-12-11' });
        expect(stack('s-1')).toMatchObject({
          expiresOn: '2026-12-11',
          expiryKind: ExpiryKind.Label,
          // The freezer's step is not this food's: none until the API answers.
          stillGoodStepDays: null,
          stillGoodKind: null,
        });
      });
    },
  );

  it.each([
    { how: 'as its state', move: () => moveTo(StorageState.Frozen) },
    { how: 'in a freezer', move: () => putIn(StorageType.Freezer) },
  ])(
    'marks food frozen past its date, and gives back what food frozen in time had left: $how',
    ({ move }) => {
      const freezes = {
        ifFrozenExpiresOn: '2027-03-01',
        ifFrozenExpiryKind: ExpiryKind.LongLifeEstimate,
        willLoseDateIfFrozen: false,
      };
      land(
        { storageState: StorageState.Ambient },
        { 'b-1': freezes, 'b-2': { ...freezes, expiresOn: '2026-12-13' } },
      );
      rows.begin(move());

      expect(batch('b-1')).toMatchObject({
        expiresOn: '2026-12-05',
        wasPastDateWhenFrozen: true,
      });
      expect(batch('b-2')).toMatchObject({
        expiresOn: '2027-03-01',
        ifThawedDaysLeft: 3,
        ifThawedExpiryKind: ExpiryKind.PerishableEstimate,
      });
      expect(stack('s-1')).toMatchObject({ wasPastDateWhenFrozen: true });
    },
  );

  it.each([
    { bought: 'later', date: '2026-12-15', left: 5, soonest: '2026-12-12' },
    { bought: 'sooner', date: '2026-12-11', left: 1, soonest: '2026-12-11' },
  ])(
    'puts back what a freeze moved, and gives a package bought with it, dated $bought, what it had left',
    ({ date, left, soonest }) => {
      const frozen = {
        expiresOn: '2027-03-01',
        expiryKind: ExpiryKind.LongLifeEstimate,
        ifThawedExpiryKind: ExpiryKind.PerishableEstimate,
      };
      const before = {
        expiresOn: '2026-12-12',
        expiryKind: ExpiryKind.Label,
        ifThawedDaysLeft: null,
        ifThawedExpiryKind: null,
      };
      land(
        {
          ...frozen,
          storageState: StorageState.Frozen,
          activeBatchCount: 2,
          ifThawedDaysLeft: left,
          stillGoodStepDays: 40,
        },
        {
          'b-1': { ...frozen, ifThawedDaysLeft: 2 },
          'b-2': { ...frozen, ifThawedDaysLeft: left },
        },
      );
      const write = moveTo(StorageState.Refrigerated, {
        datesBefore: {
          stack: { ...before, earliestBatchExpiresOn: before.expiresOn },
          batches: [{ id: 'b-1', ...before, isExpiryManual: true }],
        },
      });

      showsAndHolds(write, () => {
        expect(batch('b-1')).toMatchObject(before);
        expect(batch('b-2')).toMatchObject({
          expiresOn: date,
          expiryKind: ExpiryKind.PerishableEstimate,
          ifThawedDaysLeft: null,
        });
        expect(stack('s-1')).toMatchObject({
          expiresOn: soonest,
          earliestBatchExpiresOn: soonest,
          // Back as it was read: the freeze never moved this.
          stillGoodStepDays: 40,
        });
      });
    },
  );

  it.each([
    {
      dated: 'before the freezer would',
      expiresOn: '2026-12-20',
      storage: null,
      ifFrozenExpiresOn: '2027-03-01',
    },
    {
      dated: 'as late as the freezer would',
      expiresOn: '2027-03-01',
      storage: null,
      ifFrozenExpiresOn: null,
    },
    {
      dated: 'not at all',
      expiresOn: null,
      storage: null,
      ifFrozenExpiresOn: null,
    },
    {
      dated: 'as it goes in the freezer',
      expiresOn: '2026-12-20',
      storage: { storageState: StorageState.Frozen },
      ifFrozenExpiresOn: null,
    },
  ])(
    'says what freezing would still do to food the edit dates $dated: $ifFrozenExpiresOn',
    ({ expiresOn, storage, ifFrozenExpiresOn }) => {
      const freezes = {
        ifFrozenExpiresOn: '2027-03-01',
        ifFrozenExpiryKind: ExpiryKind.LongLifeEstimate,
        willLoseDateIfFrozen: false,
      };
      land(
        { storageState: StorageState.Refrigerated, ...freezes },
        { 'b-1': freezes },
      );
      const write = writeOf(
        UpdatePantryItemDocument,
        { input: { id: 's-1', expiresOn, ...(storage && { storage }) } },
        {
          entity: { __typename: 'PantryItem', id: 's-1' },
          fields: { expiresOn, ...storage },
        },
      );

      showsAndHolds(write, () => {
        expect(stack('s-1')).toMatchObject({ expiresOn, ifFrozenExpiresOn });
        expect(batch('b-1')).toMatchObject({ expiresOn, ifFrozenExpiresOn });
      });
    },
  );

  it('shows a picked location as its row holds it', () => {
    rows.applyServer({
      rows: [
        {
          table: 'storage_location',
          row: {
            __typename: 'StorageLocation',
            id: 'loc-2',
            version: 3,
            homeId: 'home-1',
            name: 'Freezer',
            type: StorageType.Freezer,
          },
        },
      ],
    });
    const move = writeOf(
      UpdatePantryItemDocument,
      { input: { id: 's-1', storageLocationId: 'loc-2' } },
      {
        entity: { __typename: 'PantryItem', id: 's-1' },
        fields: {
          storageLocation: localStorageLocation(
            { id: 'loc-2', name: 'Freezer', type: StorageType.Freezer },
            '',
          ),
        },
      },
    );

    showsAndHolds(move, () => {
      expect(stack('s-1')?.storageLocation).toMatchObject({
        id: 'loc-2',
        name: 'Freezer',
        version: 3,
      });
    });
  });

  it.each([
    { edit: 'clears its date', expiresOn: null },
    { edit: 'dates it today', expiresOn: todayKey() },
  ])(
    'reads an expired stack as good once the edit $edit, and after a reopen',
    ({ expiresOn }) => {
      rows.applyServer({
        rows: [
          {
            table: 'pantry_item',
            row: serverStack('s-1', {
              version: 2,
              condition: ItemCondition.Expired,
              expiresOn: '2026-11-20',
              earliestBatchExpiresOn: '2026-11-20',
            }),
          },
        ],
      });
      const write = writeOf(
        UpdatePantryItemDocument,
        { input: { id: 's-1', expiresOn } },
        {
          entity: { __typename: 'PantryItem', id: 's-1' },
          fields: { expiresOn },
        },
      );

      showsAndHolds(write, () => {
        expect(stack('s-1')).toMatchObject({
          expiresOn,
          condition: ItemCondition.Good,
        });
      });
    },
  );

  it("settles on the server's stack, and keeps what the person saw", () => {
    const write = redate();
    expect(write.inputs.baseline).toMatchObject({ expiresOn: '2026-12-05' });
    rows.begin(write);

    rows.confirm(write.id, {
      updatePantryItem: {
        pantryItem: serverStack('s-1', {
          expiresOn: '2026-12-20',
          storageNotes: 'Door',
          version: 2,
        }),
      },
    });

    expect(stack('s-1')).toMatchObject({ storageNotes: 'Door', version: 2 });
  });
});

describe.each([
  ['UpdatePantryItemQuantity', UpdatePantryItemQuantityDocument],
  ['AdjustPantryItemQuantity', AdjustPantryItemQuantityDocument],
])('%s', (field, document) => {
  const set = () =>
    writeOf(document, { input: { id: 's-1' } }, { held: 3, now: NOW });

  it('sets what the stack holds and how it shows at once, and after a reopen', () => {
    showsAndHolds(set(), () => {
      expect(stack('s-1')).toMatchObject({
        quantity: { value: 3 },
        heldQuantity: amount(3),
        displayAmount: { value: 3 },
        stockBreakdown: { fullPackages: 3 },
      });
    });
  });

  it("settles on the server's stack", () => {
    const write = set();
    rows.begin(write);

    rows.confirm(write.id, {
      [field.charAt(0).toLowerCase() + field.slice(1)]: {
        pantryItem: serverStack('s-1', {
          quantity: amount(3),
          heldQuantity: amount(3),
          version: 2,
        }),
      },
    });

    expect(stack('s-1')).toMatchObject({ quantity: { value: 3 }, version: 2 });
    expect(shadowCount()).toBe(0);
  });
});

describe('RecordPantryStockCheck', () => {
  const check = () =>
    writeOf(
      RecordPantryStockCheckDocument,
      { input: { pantryId: 'pantry-1' } },
      {
        pantryId: 'pantry-1',
        rows: [
          {
            pantryItemId: 's-1',
            itemName: 'Milk',
            held: 2,
            stillGood: {
              today: '2026-12-06',
              expiresOn: '2026-12-09',
              expiryKind: ExpiryKind.PerishableEstimate,
            },
          },
        ],
        now: NOW,
      },
    );

  it('sets each stack as found and moves its due batches at once, and after a reopen', () => {
    showsAndHolds(check(), () => {
      expect(stack('s-1')).toMatchObject({
        heldQuantity: amount(2),
        expiresOn: '2026-12-09',
        expiryKind: ExpiryKind.PerishableEstimate,
      });
      expect(batch('b-1')).toMatchObject({
        expiresOn: '2026-12-09',
        isExpiryManual: false,
      });
    });
  });

  it("settles on the server's stack", () => {
    const write = check();
    rows.begin(write);

    rows.confirm(write.id, {
      recordPantryStockCheck: {
        pantryItems: [
          serverStack('s-1', { heldQuantity: amount(2), version: 2 }),
        ],
      },
    });

    expect(stack('s-1')).toMatchObject({ heldQuantity: amount(2), version: 2 });
  });
});

describe('DeletePantryItem', () => {
  const remove = () =>
    writeOf(
      DeletePantryItemDocument,
      { input: { id: 's-1' } },
      { pantryId: 'pantry-1' },
    );

  it('takes the stack and its batches away at once, and after a reopen', () => {
    showsAndHolds(remove(), () => {
      expect(stack('s-1')).toBeNull();
      expect(batch('b-1')).toBeNull();
    });
  });

  it('settles once the server answers the removal', () => {
    const write = remove();
    rows.begin(write);

    rows.confirm(write.id);

    expect(stack('s-1')).toBeNull();
    expect(batch('b-1')).toBeNull();
    expect(shadowCount()).toBe(0);
  });
});

describe('CreatePantryItemUsage', () => {
  const use = (delta = -1) =>
    writeOf(
      CreatePantryItemUsageDocument,
      { input: { pantryItemId: 's-1' } },
      { delta, batchId: 'b-1', usedUnitId: 'unit-pc', now: NOW },
    );

  it.each([
    ['whole ones', -1, 3, { isOpened: false, openedAt: null }],
    ['part of one', -0.5, 3.5, { isOpened: true, openedAt: NOW }],
  ])(
    'draws %s from the stack and its batch at once, and after a reopen',
    (_, delta, left, opening) => {
      showsAndHolds(use(delta), () => {
        expect(stack('s-1')).toMatchObject({
          heldQuantity: amount(left),
          // Only an amount in dozens reads as a fraction.
          displayAmount: { value: left, fraction: null },
          lastUsedAt: NOW,
          consumeUnit: { id: 'unit-pc' },
        });
        expect(batch('b-1')).toMatchObject({
          quantity: { value: left },
          ...opening,
        });
      });
    },
  );

  it('leaves whole packages, none part-used, once a third is used three times', () => {
    [1, 2, 3].forEach(() => rows.begin(use(-0.333333)));

    expect(stack('s-1')).toMatchObject({
      quantity: { value: 3 },
      heldQuantity: amount(3),
      stockBreakdown: { fullPackages: 3 },
    });
    expect(batch('b-1')).toMatchObject({ quantity: { value: 3 } });
  });

  it("settles on the server's stack", () => {
    const write = use();
    rows.begin(write);

    rows.confirm(write.id, {
      createPantryItemUsage: {
        pantryItem: serverStack('s-1', {
          quantity: amount(3),
          heldQuantity: amount(3),
          version: 2,
        }),
      },
    });

    expect(stack('s-1')).toMatchObject({ heldQuantity: amount(3), version: 2 });
  });
});

describe("a stack's last change", () => {
  const CAME = '2026-11-28T09:00:00.000Z';
  const draw = (delta: number) =>
    writeOf(
      CreatePantryItemUsageDocument,
      { input: { pantryItemId: 's-1' } },
      { delta, batchId: 'b-1', usedUnitId: PIECE.id, now: NOW },
    );
  const count = (held: number) =>
    writeOf(
      UpdatePantryItemQuantityDocument,
      { input: { id: 's-1' } },
      { held, now: NOW },
    );
  const stockCheck = (found: Record<string, unknown>) =>
    writeOf(
      RecordPantryStockCheckDocument,
      { input: { pantryId: 'pantry-1' } },
      {
        pantryId: 'pantry-1',
        rows: [{ pantryItemId: 's-1', itemName: 'Milk', ...found }],
        now: NOW,
      },
    );
  const stillGood = {
    today: '2026-12-06',
    expiresOn: '2026-12-09',
    expiryKind: ExpiryKind.PerishableEstimate,
  };

  // Until the server makes its package, this is the day a restock came.
  it.each([
    { after: 'using some', held: 4, write: () => draw(-1), changed: CAME },
    { after: 'counting fewer', held: 4, write: () => count(3), changed: CAME },
    {
      after: 'a check that finds it still good',
      held: 4,
      write: () => stockCheck({ stillGood }),
      changed: CAME,
    },
    {
      after: 'a check that finds fewer',
      held: 4,
      write: () => stockCheck({ held: 2 }),
      changed: CAME,
    },
    { after: 'using it up', held: 4, write: () => draw(-4), changed: NOW },
    { after: 'counting none', held: 4, write: () => count(0), changed: NOW },
    {
      after: 'a check that finds none',
      held: 4,
      write: () => stockCheck({ held: 0 }),
      changed: NOW,
    },
    {
      after: 'a restock once it is out',
      held: 0,
      write: () =>
        writeOf(
          RestockPantryItemDocument,
          { input: { id: 's-1' } },
          { delta: 2, now: NOW },
        ),
      changed: NOW,
    },
  ])('is $changed after $after', ({ held, write, changed }) => {
    rows.applyServer({
      rows: [
        {
          table: 'pantry_item',
          row: serverStack('s-1', {
            version: 2,
            quantity: amount(held),
            heldQuantity: amount(held),
            updatedAt: CAME,
          }),
        },
      ],
    });

    showsAndHolds(write(), () => {
      expect(stack('s-1')).toMatchObject({ updatedAt: changed });
    });
  });
});

describe('ChangePantryItemItem', () => {
  it.each([
    { was: "the old item's name", itemName: 'Milk', shown: 'Oat drink' },
    { was: "the household's own", itemName: 'For coffee', shown: 'For coffee' },
  ])(
    'names the stack by the item alone, where it had $was',
    ({ itemName, shown }) => {
      const item = {
        __typename: 'Item',
        id: 'item-oat',
        version: 1,
        name: 'Oat drink',
        storageState: StorageState.Ambient,
      };
      rows.applyServer({
        rows: [
          {
            table: 'pantry_item',
            row: serverStack('s-1', {
              version: 2,
              itemName,
              item: { ...item, id: 'item-milk', name: 'Milk' },
            }),
          },
        ],
      });
      const move = {
        ...writeOf(ChangePantryItemItemDocument, {
          input: { id: 's-1', itemId: item.id },
        }),
        inputs: { itemName: item.name, item },
      };

      showsAndHolds(move, () => {
        expect(stack('s-1')).toMatchObject({
          itemId: item.id,
          itemName: shown,
        });
      });
    },
  );
});

describe('RestockPantryItem', () => {
  const restock = () =>
    writeOf(
      RestockPantryItemDocument,
      { input: { id: 's-1' } },
      { delta: 2, now: NOW },
    );

  it('adds the stock as a batch of its own at once, no use of it, and after a reopen', () => {
    showsAndHolds(restock(), () => {
      expect(stack('s-1')).toMatchObject({
        quantity: { value: 6 },
        heldQuantity: amount(6),
        activeBatchCount: 2,
      });
      expect(stack('s-1')?.lastUsedAt).not.toBe(NOW);
    });
  });

  it("settles on the server's stack and the batch it made", () => {
    const write = restock();
    rows.begin(write);

    rows.confirm(write.id, {
      restockPantryItem: {
        pantryItem: serverStack('s-1', {
          quantity: amount(6),
          heldQuantity: amount(6),
          activeBatchCount: 2,
          version: 2,
        }),
        batch: serverBatch('b-2', { quantity: amount(2) }),
      },
    });

    expect(stack('s-1')).toMatchObject({ activeBatchCount: 2, version: 2 });
    expect(batch('b-2')).toMatchObject({ quantity: { value: 2 } });
  });
});

describe('what packages hold, as a write moves the stack', () => {
  /**
   * `s-pk`, holding `count` packages counted as the server counts whole ones,
   * and the purchases they came in, where they are held.
   */
  const packed = (
    count: number,
    over: Record<string, unknown>,
    purchases: readonly Record<string, unknown>[] = [],
  ) =>
    rows.applyServer({
      rows: [
        {
          table: 'pantry_item',
          row: serverStack('s-pk', {
            quantity: amount(Math.ceil(count)),
            heldQuantity: amount(count),
            stockBreakdown: {
              __typename: 'StockBreakdown',
              fullPackages: Math.floor(count),
            },
            ...(purchases.length > 0 && { activeBatchCount: purchases.length }),
            ...over,
          }),
        },
        ...purchases.map((purchase, index) => ({
          table: 'pantry_item_batch',
          row: serverBatch(`b-pk-${index}`, {
            pantryItemId: 's-pk',
            quantity: amount(1),
            ...purchase,
          }),
        })),
      ],
    });
  const CASE = {
    trackingUnit: unit('case'),
    portionUnit: unit('can'),
    portionUnitId: 'can',
    portionsPerTrackingUnit: 10,
  };
  const BAG = {
    trackingUnit: unit('bag'),
    packageSize: { ...weight(5, 'lb'), unit: unit('lb') },
  };
  const JAR = {
    trackingUnit: unit('jar'),
    packageSize: { ...weight(16, 'oz'), unit: unit('oz') },
  };
  const restock = (contents?: AddStockInputs['contents'], delta = 1) =>
    rows.begin(
      writeOf(
        RestockPantryItemDocument,
        { input: { id: 's-pk' } },
        { delta, now: NOW, contents },
      ),
    );

  it('reads 19 cans after a case joins 9', () => {
    packed(0.9, { ...CASE, remainingPortions: weight(9, 'can') });

    restock();

    expect(stack('s-pk')?.amountLeft).toMatchObject({
      value: 19,
      unitId: 'can',
    });
  });

  it('keeps a restocked bag whole beside a whole one', () => {
    packed(1, { ...BAG, remaining: weight(5, 'lb') });

    restock();

    expect(stack('s-pk')).toMatchObject({
      stockBreakdown: { fullPackages: 2 },
      amountLeft: { value: 2, unitId: 'bag' },
    });
  });

  it('counts part of a weighed bag that came in as one', () => {
    packed(1, { ...BAG, remaining: weight(5, 'lb') });

    restock(undefined, 0.5);

    expect(stack('s-pk')).toMatchObject({
      quantity: { value: 2 },
      heldQuantity: amount(1.5),
    });
  });

  // IN-05: each batch keeps its own size; the stack's default restates none.
  it('adds a jar of another size beside the held jar, which keeps its size', () => {
    packed(1, { ...JAR, remaining: weight(16, 'oz') });

    restock({ size: { netWeight: 24, netWeightUnitId: 'oz' } });

    // 16 + 24 = 40 oz, never 2 x 16; the default stays the held jar's 16.
    expect(stack('s-pk')).toMatchObject({
      packageSize: { value: 16, unitId: 'oz' },
      remaining: { value: 40, unitId: 'oz' },
      heldQuantity: amount(2),
      stockBreakdown: { fullPackages: 2 },
    });
  });

  it.each([
    ['its own weight', { stated: { amount: 2, unitId: 'lb' }, delta: null }],
    ['another weight', { stated: { amount: 32, unitId: 'oz' }, delta: null }],
    ['bags', { delta: -0.4 }],
  ])('takes a use stated in %s from inside the bags', (_case, use) => {
    packed(2, { ...BAG, remaining: weight(10, 'lb') });

    rows.begin(
      writeOf(
        CreatePantryItemUsageDocument,
        { input: { pantryItemId: 's-pk' } },
        { ...use, now: NOW },
      ),
    );

    // Two bags still, the opened one counted whole.
    expect(stack('s-pk')).toMatchObject({
      quantity: { value: 2 },
      heldQuantity: amount(1.6),
      stockBreakdown: { fullPackages: 1 },
      remaining: { value: 8, unitId: 'lb' },
      amountLeft: { value: 8, unitId: 'lb' },
    });
  });

  it.each<
    [
      string,
      Record<string, unknown> & { count: number },
      { amount: number; unitId: string },
      Record<string, unknown>,
    ]
  >([
    [
      'cans, of cases alike',
      { count: 2.5, ...CASE, remainingPortions: weight(25, 'can') },
      { amount: 4, unitId: 'can' },
      {
        heldQuantity: amount(2.1),
        stockBreakdown: { fullPackages: 2 },
        amountLeft: { value: 21, unitId: 'can' },
      },
    ],
    [
      'weight, of bags alike',
      { count: 2, ...BAG, remaining: weight(10, 'lb') },
      { amount: 2, unitId: 'lb' },
      {
        quantity: { value: 2 },
        heldQuantity: amount(1.6),
        stockBreakdown: { fullPackages: 1 },
        amountLeft: { value: 8, unitId: 'lb' },
      },
    ],
    [
      'weight, of jars that differ, whose count only the server knows',
      { count: 2, ...JAR, remaining: weight(40, 'oz') },
      { amount: 16, unitId: 'oz' },
      {
        heldQuantity: amount(2),
        remaining: { value: 24, unitId: 'oz' },
        amountLeft: { value: 24, unitId: 'oz' },
      },
    ],
  ])(
    'takes a use from what several purchases hold: in %s',
    (_case, { count, ...held }, stated, holds) => {
      packed(count, { ...held, activeBatchCount: 2 });

      rows.begin(
        writeOf(
          CreatePantryItemUsageDocument,
          { input: { pantryItemId: 's-pk' } },
          { stated, delta: null, now: NOW },
        ),
      );

      expect(stack('s-pk')).toMatchObject(holds);
    },
  );

  it('leaves the contents unknown for a size in a unit the stack does not hold', () => {
    packed(1, { ...JAR, remaining: weight(16, 'oz') });

    restock({ size: { netWeight: 700, netWeightUnitId: 'g' } });

    expect(stack('s-pk')).toMatchObject({
      remaining: null,
      heldQuantity: amount(2),
    });
  });

  it.each([
    [
      'a stock check',
      RecordPantryStockCheckDocument,
      { pantryId: 'pantry-1', entries: [] },
      {
        pantryId: 'pantry-1',
        rows: [{ pantryItemId: 's-pk', itemName: 'Flour', held: 1.5 }],
      },
    ],
    [
      'a recount',
      AdjustPantryItemQuantityDocument,
      { id: 's-pk' },
      { held: 1.5 },
    ],
    [
      'an amount set',
      UpdatePantryItemQuantityDocument,
      { id: 's-pk' },
      { held: 1.5 },
    ],
  ])('moves what the packages hold with %s', (_case, document, input, set) => {
    packed(2, { ...BAG, remaining: weight(10, 'lb') });

    rows.begin(writeOf(document, { input }, { ...set, now: NOW }));

    // 1.5 of two 5 lb bags: 7.5 lb, never the 10 lb held before.
    expect(stack('s-pk')).toMatchObject({
      quantity: { value: 1.5 },
      heldQuantity: amount(1.5),
      remaining: expect.objectContaining({ value: 7.5, unitId: 'lb' }),
      amountLeft: expect.objectContaining({ value: 7.5, unitId: 'lb' }),
    });
  });

  const WEIGHED_CASE = {
    ...CASE,
    packageSize: { ...weight(120, 'oz'), unit: unit('oz') },
  };
  it.each<
    [
      string,
      Record<string, unknown> & {
        count: number;
        purchases?: readonly Record<string, unknown>[];
      },
      CountedStock,
      Record<string, unknown>,
    ]
  >([
    [
      'two 5 lb bags with 6 lb in them: one whole, and a fifth of the other',
      { count: 2, ...BAG, remaining: weight(10, 'lb') },
      { held: 2, remainingNetWeight: 6 },
      {
        heldQuantity: amount(1.2),
        stockBreakdown: { fullPackages: 1 },
        remaining: { value: 6, unitId: 'lb' },
        amountLeft: { value: 6, unitId: 'lb' },
      },
    ],
    [
      'a bag a quarter full found full: one whole bag',
      { count: 0.25, ...BAG, remaining: weight(1.25, 'lb') },
      { held: 1, remainingNetWeight: 5 },
      {
        heldQuantity: amount(1),
        stockBreakdown: { fullPackages: 1 },
        amountLeft: { value: 1, unitId: 'bag' },
      },
    ],
    [
      'a case of ten cans found half as heavy: five cans',
      {
        count: 1,
        ...WEIGHED_CASE,
        remaining: weight(120, 'oz'),
        remainingPortions: weight(10, 'can'),
      },
      { held: 1, remainingNetWeight: 60 },
      {
        heldQuantity: amount(0.5),
        remainingPortions: { value: 5, unitId: 'can' },
        amountLeft: { value: 5, unitId: 'can' },
      },
    ],
    [
      'two bags of two purchases with 9 lb in them: the open one fuller',
      {
        count: 1.5,
        ...BAG,
        remaining: weight(7.5, 'lb'),
        purchases: [
          { ...BAG, isOpened: true, remaining: weight(2.5, 'lb') },
          { ...BAG, remaining: weight(5, 'lb') },
        ],
      },
      { held: 2, remainingNetWeight: 9 },
      {
        heldQuantity: amount(1.8),
        stockBreakdown: { fullPackages: 1 },
        remaining: { value: 9, unitId: 'lb' },
      },
    ],
    [
      'a jar and a half of two part-used ones: the first filled, half in the next',
      {
        count: 0.75,
        trackingUnit: unit('jar'),
        purchases: [{ quantity: amount(0.25) }, { quantity: amount(0.5) }],
      },
      { held: 1.5 },
      { heldQuantity: amount(1.5), stockBreakdown: { fullPackages: 1 } },
    ],
    [
      'three bags counted where two were, the open one a fifth full',
      { count: 2, ...BAG, remaining: weight(10, 'lb') },
      { packages: { full: 2, part: 0.2 }, found: WITH_THE_REST },
      {
        quantity: { value: 3 },
        heldQuantity: amount(2.2),
        stockBreakdown: { fullPackages: 2 },
        remaining: { value: 11, unitId: 'lb' },
      },
    ],
    [
      'a bag bought and opened since, beside two full ones',
      { count: 2, ...BAG, remaining: weight(10, 'lb') },
      {
        packages: { full: 2, part: 0.2 },
        found: { from: 'bought', paid: null },
      },
      {
        quantity: { value: 3 },
        heldQuantity: amount(2.2),
        stockBreakdown: { fullPackages: 2 },
        remaining: { value: 11, unitId: 'lb' },
        activeBatchCount: 2,
      },
    ],
  ])(
    'holds what a recount says is left in them: %s',
    (_case, { count, purchases, ...held }, recount, holds) => {
      packed(count, held, purchases);

      rows.begin(
        writeOf(
          AdjustPantryItemQuantityDocument,
          { input: { id: 's-pk' } },
          { ...recount, now: NOW },
        ),
      );

      expect(stack('s-pk')).toMatchObject(holds);
    },
  );

  /** An edit of `s-pk` stating `fields`. */
  const editStack = (fields: Record<string, unknown>) =>
    rows.begin(
      writeOf(
        UpdatePantryItemDocument,
        { input: { id: 's-pk' } },
        { entity: { __typename: 'PantryItem', id: 's-pk' }, fields },
      ),
    );
  const sizeOf = (value: number, unitId: string) => ({
    ...weight(value, unitId),
    unit: unit(unitId),
  });

  it.each([
    ['restates what they hold in its unit', sizeOf(96, 'oz'), 120, 'oz'],
    ['keeps what they hold in the same unit', sizeOf(4, 'lb'), 7.5, 'lb'],
  ])('a new package size %s', (_case, size, left, unitId) => {
    packed(1.5, { ...BAG, remaining: weight(7.5, 'lb') });

    editStack({ packageSize: size });

    expect(stack('s-pk')).toMatchObject({
      packageSize: size,
      heldQuantity: amount(1.5),
      remaining: { value: left, unitId },
      amountLeft: { value: left, unitId },
    });
  });

  it('a first package size weighs what they hold', () => {
    packed(1.5, { trackingUnit: unit('jar') });

    editStack({ packageSize: sizeOf(16, 'oz') });

    expect(stack('s-pk')).toMatchObject({
      packageSize: { value: 16, unitId: 'oz' },
      remaining: { value: 24, unitId: 'oz' },
      amountLeft: { value: 24, unitId: 'oz' },
    });
  });

  it('a cleared package size leaves them unweighed', () => {
    packed(1.5, { ...BAG, remaining: weight(7.5, 'lb') });

    editStack({ packageSize: null });

    expect(stack('s-pk')).toMatchObject({
      packageSize: null,
      remaining: null,
      amountLeft: { value: 1.5, unitId: 'bag' },
    });
  });

  it('a package size nothing converts to waits for the server', () => {
    packed(1.5, { ...BAG, remaining: weight(7.5, 'lb') });

    editStack({ packageSize: sizeOf(2, 'can') });

    expect(stack('s-pk')).toMatchObject({
      packageSize: { value: 5, unitId: 'lb' },
      remaining: { value: 7.5, unitId: 'lb' },
    });
  });

  it('a portion count reads what they hold in portions', () => {
    packed(1.5, { trackingUnit: unit('case') });

    editStack({ portionUnitId: 'can', portionsPerTrackingUnit: 12 });

    expect(stack('s-pk')).toMatchObject({
      portionUnit: { id: 'can' },
      portionsPerTrackingUnit: 12,
      remainingPortions: { value: 18, unitId: 'can' },
      amountLeft: { value: 18, unitId: 'can' },
    });
  });

  /** One of `s-pk`'s batches, corrected. */
  const correctBatch = (
    held: Record<string, unknown>,
    correction: Record<string, unknown>,
  ) => {
    rows.applyServer({
      rows: [
        {
          table: 'pantry_item_batch',
          row: serverBatch('b-pk', { pantryItemId: 's-pk', ...held }),
        },
      ],
    });
    return writeOf(
      CorrectPantryItemPackageSizeDocument,
      { input: { batchId: 'b-pk' } },
      correction,
    );
  };

  // Half of the misread jar is left, so half of what it truly holds is.
  it('correct a misread size in its batch and its stack, and after a reopen', () => {
    packed(1.5, { ...JAR, remaining: weight(24, 'oz') });
    const correction = correctBatch(
      {
        quantity: amount(1),
        packageSize: weight(16, 'oz'),
        remaining: weight(8, 'oz'),
      },
      { size: { value: 1.5, unitId: 'lb' } },
    );

    showsAndHolds(correction, () => {
      expect(batch('b-pk')).toMatchObject({
        packageSize: { value: 24, unitId: 'oz' },
        remaining: { value: 12, unitId: 'oz' },
      });
      expect(stack('s-pk')).toMatchObject({
        packageSize: { value: 16, unitId: 'oz' },
        remaining: { value: 28, unitId: 'oz' },
        amountLeft: { value: 28, unitId: 'oz' },
      });
    });
  });

  it('correct a misread portion count in its batch and its stack', () => {
    packed(1.5, { ...CASE, remainingPortions: weight(15, 'can') });

    rows.begin(correctBatch({ quantity: amount(0.5) }, { portions: 12 }));

    expect(batch('b-pk')).toMatchObject({ portionsPerTrackingUnit: 12 });
    expect(stack('s-pk')).toMatchObject({
      portionsPerTrackingUnit: 10,
      remainingPortions: { value: 16, unitId: 'can' },
      amountLeft: { value: 16, unitId: 'can' },
    });
  });

  it("a correction settles on the server's batch", () => {
    packed(1.5, { ...JAR, remaining: weight(24, 'oz') });
    const correction = correctBatch(
      { packageSize: weight(16, 'oz'), remaining: weight(8, 'oz') },
      { size: { value: 24, unitId: 'oz' } },
    );
    rows.begin(correction);

    rows.confirm(correction.id, {
      correctPantryItemPackageSize: {
        pantryItemBatch: serverBatch('b-pk', {
          pantryItemId: 's-pk',
          packageSize: weight(24, 'oz'),
          remaining: weight(12, 'oz'),
          version: 2,
        }),
        pantryItem: serverStack('s-pk', {
          ...JAR,
          remaining: weight(28, 'oz'),
          version: 2,
        }),
      },
    });

    expect(batch('b-pk')).toMatchObject({ version: 2 });
    expect(stack('s-pk')).toMatchObject({
      version: 2,
      remaining: { value: 28, unitId: 'oz' },
    });
    expect(shadowCount()).toBe(0);
  });
});

describe('ConvertExpiredToWaste', () => {
  const discard = (id = 's-1') =>
    writeOf(
      ConvertExpiredPantryItemToWasteDocument,
      { input: { id } },
      { today: '2026-12-01', now: NOW },
    );

  it('throws out the package past its date at once, and after a reopen', () => {
    rows.applyServer({
      rows: [
        {
          table: 'pantry_item_batch',
          row: serverBatch('b-1', {
            quantity: amount(3),
            expiresOn: '2026-11-30',
          }),
        },
        {
          table: 'pantry_item_batch',
          row: serverBatch('b-2', { quantity: amount(1) }),
        },
        {
          table: 'pantry_item',
          row: serverStack('s-1', {
            activeBatchCount: 2,
            expiresOn: '2026-11-30',
            earliestBatchExpiresOn: '2026-11-30',
          }),
        },
      ],
    });

    showsAndHolds(discard(), () => {
      expect(batch('b-1')).toMatchObject({
        status: BatchStatus.Wasted,
        quantity: amount(0),
        depletedAt: NOW,
      });
      expect(stack('s-1')).toMatchObject({
        heldQuantity: amount(1),
        activeBatchCount: 1,
        expiresOn: '2026-12-05',
        earliestBatchExpiresOn: '2026-12-05',
      });
    });
  });

  it.each([
    { packages: 'several packages', activeBatchCount: 2, left: 4 },
    { packages: 'one package past its date', activeBatchCount: 1, left: 0 },
  ])(
    'leaves $left of a stack of $packages the phone holds no row of',
    ({ activeBatchCount, left }) => {
      rows.applyServer({
        rows: [
          {
            table: 'pantry_item',
            row: serverStack('s-9', {
              activeBatchCount,
              expiresOn: '2026-11-30',
            }),
          },
        ],
      });

      showsAndHolds(discard('s-9'), () => {
        expect(stack('s-9')).toMatchObject({ heldQuantity: amount(left) });
      });
    },
  );

  it("settles on the server's stack and its restated batches", () => {
    const write = discard();
    rows.begin(write);

    rows.confirm(write.id, {
      convertExpiredPantryItemToWaste: {
        pantryItem: serverStack('s-1', {
          quantity: amount(0),
          heldQuantity: amount(0),
          version: 2,
          batchesConnection: {
            edges: [
              {
                node: serverBatch('b-1', {
                  status: BatchStatus.Wasted,
                  quantity: amount(0),
                }),
              },
            ],
          },
        }),
      },
    });

    expect(batch('b-1')).toMatchObject({ status: BatchStatus.Wasted });
    expect(shadowCount()).toBe(0);
  });
});

describe.each([
  [
    'OpenPantryItemBatch',
    OpenPantryItemBatchDocument,
    'batchId',
    { isOpened: true, openedAt: NOW },
  ],
])('%s', (field, document, idKey, fields) => {
  const edit = () =>
    writeOf(
      document,
      { input: { [idKey]: 'b-1' } },
      {
        entity: { __typename: 'PantryItemBatch', id: 'b-1' },
        pantryItemId: 's-1',
        fields,
      },
    );

  it('changes the batch at once, and after a reopen', () => {
    showsAndHolds(edit(), () => {
      expect(batch('b-1')).toMatchObject(fields);
    });
  });

  it("settles on the server's batch", () => {
    const write = edit();
    rows.begin(write);

    rows.confirm(write.id, {
      [field.charAt(0).toLowerCase() + field.slice(1)]: {
        batch: serverBatch('b-1', { ...fields, version: 2 }),
      },
    });

    expect(batch('b-1')).toMatchObject({ ...fields, version: 2 });
    expect(shadowCount()).toBe(0);
  });
});

describe('WastePantryItemBatch', () => {
  const waste = () =>
    writeOf(
      WastePantryItemBatchDocument,
      { input: { batchId: 'b-1' } },
      { pantryItemId: 's-1', held: 4, now: NOW },
    );

  it('wastes the batch and takes it from its stack at once, and after a reopen', () => {
    showsAndHolds(waste(), () => {
      expect(batch('b-1')).toMatchObject({
        status: BatchStatus.Wasted,
        quantity: { value: 0 },
      });
      expect(stack('s-1')).toMatchObject({
        heldQuantity: amount(0),
        activeBatchCount: 0,
      });
    });
  });

  it("settles on the server's stack", () => {
    const write = waste();
    rows.begin(write);

    rows.confirm(write.id, {
      wastePantryItemBatch: {
        pantryItem: serverStack('s-1', {
          heldQuantity: amount(0),
          activeBatchCount: 0,
          version: 2,
        }),
      },
    });

    expect(stack('s-1')).toMatchObject({ activeBatchCount: 0, version: 2 });
  });
});

describe('CreatePantry', () => {
  const create = () =>
    writeOf(
      CreatePantryDocument,
      { input: { id: 'pantry-3', homeId: 'home-1', name: 'Cellar' } },
      {
        pantry: { id: 'pantry-3', homeId: 'home-1', name: 'Cellar' },
        today: '2026-12-01',
      },
    );

  it('shows the pantry in its home at once, and after a reopen', () => {
    showsAndHolds(create(), () => {
      expect(pantry('pantry-3')).toMatchObject({
        homeId: 'home-1',
        name: 'Cellar',
        isDefault: false,
      });
    });
  });

  it('makes a home’s first pantry its default', () => {
    rows.begin(
      writeOf(
        CreatePantryDocument,
        { input: { id: 'pantry-4', homeId: 'home-2', name: 'Cabin' } },
        {
          pantry: { id: 'pantry-4', homeId: 'home-2', name: 'Cabin' },
          today: '2026-12-01',
        },
      ),
    );

    expect(pantry('pantry-4')).toMatchObject({ isDefault: true });
    expect(pantry('pantry-1')).toMatchObject({ isDefault: true });
  });

  it("settles on the server's pantry", () => {
    const write = create();
    rows.begin(write);

    rows.confirm(write.id, {
      createPantry: { pantry: serverPantry('pantry-3', { name: 'Cellar' }) },
    });

    expect(pantry('pantry-3')).toMatchObject({ name: 'Cellar', version: 1 });
    expect(shadowCount()).toBe(0);
  });
});

describe('UpdatePantry', () => {
  const rename = () =>
    writeOf(
      UpdatePantryDocument,
      { input: { id: 'pantry-2', name: 'Shed' } },
      {
        entity: { __typename: 'Pantry', id: 'pantry-2' },
        fields: { name: 'Shed' },
      },
    );

  it('shows the edit at once, and after a reopen', () => {
    showsAndHolds(rename(), () => {
      expect(pantry('pantry-2')).toMatchObject({ name: 'Shed' });
    });
  });

  it("settles on the server's pantry", () => {
    const write = rename();
    rows.begin(write);

    rows.confirm(write.id, {
      updatePantry: {
        pantry: serverPantry('pantry-2', { name: 'Shed', version: 2 }),
      },
    });

    expect(pantry('pantry-2')).toMatchObject({ name: 'Shed', version: 2 });
  });
});

describe('DeletePantry', () => {
  const remove = () =>
    writeOf(
      DeletePantryDocument,
      { input: { id: 'pantry-1' } },
      {
        homeId: 'home-1',
      },
    );

  it('takes the pantry, its stacks and their batches away at once, and after a reopen', () => {
    showsAndHolds(remove(), () => {
      expect(pantry('pantry-1')).toBeNull();
      expect(stack('s-1')).toBeNull();
      expect(batch('b-1')).toBeNull();
    });
  });

  it.each([
    ['passes the default to the first left by name on this phone alone', true],
    ['leaves the next default to the server that holds them', false],
  ])('%s', (_case, ownsRows) => {
    rows.applyServer({
      rows: [
        { table: 'pantry', row: serverPantry('pantry-3', { name: 'Attic' }) },
      ],
    });
    store.setOwnsRows(ownsRows);

    rows.begin(remove());

    expect(pantry('pantry-3')).toMatchObject({ isDefault: ownsRows });
    expect(pantry('pantry-2')).toMatchObject({ isDefault: false });
  });

  it('settles once the server answers the removal', () => {
    const write = remove();
    rows.begin(write);

    rows.confirm(write.id);

    expect(pantry('pantry-1')).toBeNull();
    expect(stack('s-1')).toBeNull();
    expect(shadowCount()).toBe(0);
  });
});

describe.each([
  [
    'a pantry marked',
    'pantry-2',
    MarkPantryAsDefaultDocument,
    {
      entity: { __typename: 'Pantry', id: 'pantry-2' },
      fields: { isDefault: true },
    },
  ],
  [
    'a pantry made as it',
    'pantry-3',
    CreatePantryDocument,
    {
      pantry: {
        id: 'pantry-3',
        homeId: 'home-1',
        name: 'Cellar',
        isDefault: true,
      },
      today: '2026-12-01',
    },
  ],
])('a home’s default moves to %s', (_case, id, document, given) => {
  const take = () => writeOf(document, { input: { id } }, given);

  it('at once, and after a reopen', () => {
    showsAndHolds(take(), () => {
      expect(pantry(id)).toMatchObject({ isDefault: true });
      expect(pantry('pantry-1')).toMatchObject({ isDefault: false });
    });
  });

  it('and stays there once answered, which names no displaced one', () => {
    const write = take();
    rows.begin(write);

    rows.confirm(write.id, {
      answer: { pantry: serverPantry(id, { isDefault: true, version: 2 }) },
    });

    expect(pantry(id)).toMatchObject({ isDefault: true });
    expect(pantry('pantry-1')).toMatchObject({ isDefault: false });
    expect(shadowCount()).toBe(0);
  });
});
