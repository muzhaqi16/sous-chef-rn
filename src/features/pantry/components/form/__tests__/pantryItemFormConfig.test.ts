import { aUnit } from '#/test-utils/builders/pantry';
import type { PantryItemChanges } from '#entities/pantryItem/domain/pantryItem';
import { translateIn } from '#i18n';
import { fromDateKey } from '#domain/dateKey';
import {
  editItemSchema,
  pantryItemChanges,
  pantryItemFormValues,
  stockLevelChanges,
  type PantryItemFormDirty,
  type PantryItemFormValues,
} from '../pantryItemFormConfig';

const t = translateIn('pantry');

describe('editItemSchema quantityInput', () => {
  it('reports text no quantity parser can read on the field', async () => {
    await expect(
      editItemSchema.validateAt('quantityInput', { quantityInput: 'abc' }),
    ).rejects.toThrow(t('errors.invalidQuantity'));
  });

  it.each(['', '2', '0.5', '1 1/4', '1/3'])('accepts "%s"', async value => {
    await expect(
      editItemSchema.validateAt('quantityInput', { quantityInput: value }),
    ).resolves.toBe(value);
  });

  it('refuses none in the new unit', async () => {
    await expect(
      editItemSchema.validateAt('quantityInput', { quantityInput: '0' }),
    ).rejects.toThrow(t('errors.invalidQuantity'));
  });

  it.each([
    ['0', 'errors.invalidQuantity'],
    ['', 'errors.field.netWeight'],
  ] as const)(
    'refuses a package size of "%s" with its unit',
    async (netWeight, message) => {
      await expect(
        editItemSchema.validateAt('netWeight', { ...MILK, netWeight }),
      ).rejects.toThrow(t(message));
    },
  );
});

describe('editItemSchema', () => {
  it.each([
    ['itemName', ' ', 'errors.itemNameRequired'],
    ['minQuantity', 'abc', 'errors.invalidQuantity'],
    ['restockQuantity', '-1', 'errors.invalidQuantity'],
  ] as const)('refuses a %s of "%s"', async (field, typed, message) => {
    await expect(
      editItemSchema.validateAt(field, { ...MILK, [field]: typed }),
    ).rejects.toThrow(t(message));
  });

  it.each(['', '0', '1.5'])('takes "%s" as a low-stock level', async typed => {
    await expect(
      editItemSchema.validateAt('minQuantity', { ...MILK, minQuantity: typed }),
    ).resolves.toBe(typed);
  });
});

/** Milk as the form holds it, a 1.5 package size typed in a unit picked. */
const MILK: PantryItemFormValues = {
  itemName: 'Milk',
  brand: 'Organic Valley',
  unit: 'L',
  storageState: 'REFRIGERATED',
  condition: 'GOOD',
  location: 'Fridge',
  expirationDate: new Date(2026, 5, 1),
  notes: 'Whole milk',
  tags: ['organic'],
  minQuantity: '2',
  restockQuantity: '5',
  netWeight: '1.5',
  netWeightUnitId: 'nw-unit-1',
};

describe('pantryItemChanges', () => {
  it.each<{
    what: string;
    values?: Partial<PantryItemFormValues>;
    dirty: PantryItemFormDirty;
    changes: PantryItemChanges;
  }>([
    { what: 'nothing, with nothing changed', dirty: {}, changes: {} },
    // The amount and its unit go through writes of their own.
    {
      what: 'neither the amount nor its unit',
      dirty: { quantityInput: true, unit: true },
      changes: {},
    },
    { what: 'a name', dirty: { itemName: true }, changes: { name: 'Milk' } },
    {
      what: 'how it is kept',
      dirty: { storageState: true },
      changes: { storageState: 'REFRIGERATED' },
    },
    {
      what: 'a condition',
      values: { condition: 'FAIR' },
      dirty: { condition: true },
      changes: { condition: 'FAIR' },
    },
    {
      what: 'a picked location by its id',
      values: { locationId: 'loc-1' },
      dirty: { location: true },
      changes: { location: { id: 'loc-1', name: 'Fridge' } },
    },
    // The server finds or creates a location by a typed name.
    {
      what: 'a typed location by its name, trimmed',
      values: { location: ' Garage ' },
      dirty: { location: true },
      changes: { location: { id: null, name: 'Garage' } },
    },
    {
      what: 'no location for a field emptied',
      values: { location: '  ' },
      dirty: { location: true },
      changes: { location: null },
    },
    {
      what: 'an expiry as the local day, whatever its time',
      values: { expirationDate: new Date(2026, 11, 24, 18, 30) },
      dirty: { expirationDate: true },
      changes: { expiresOn: '2026-12-24' },
    },
    {
      what: 'no expiry for a date cleared',
      values: { expirationDate: undefined },
      dirty: { expirationDate: true },
      changes: { expiresOn: null },
    },
    {
      what: 'notes',
      dirty: { notes: true },
      changes: { storageNotes: 'Whole milk' },
    },
    // react-hook-form marks an edited list with a flag per entry.
    {
      what: 'tags',
      dirty: { tags: [true] },
      changes: { tags: ['organic'] },
    },
    {
      what: 'no tags for none',
      values: { tags: undefined },
      dirty: { tags: [true] },
      changes: { tags: [] },
    },
    // The field opens in the reading shown; a bare value would land in the
    // stack's own unit.
    {
      what: 'a size with the unit it was typed in',
      dirty: { netWeight: true },
      changes: { netWeight: 1.5, netWeightUnitId: 'nw-unit-1' },
    },
    {
      what: 'a size with no unit given as the value alone',
      values: { netWeightUnitId: '' },
      dirty: { netWeight: true },
      changes: { netWeight: 1.5 },
    },
    {
      what: 'no size for a field emptied',
      values: { netWeight: '' },
      dirty: { netWeight: true },
      changes: { netWeight: null },
    },
    // The API refuses a unit with no value.
    {
      what: 'a changed size unit with the value it states',
      dirty: { netWeightUnitId: true },
      changes: { netWeight: 1.5, netWeightUnitId: 'nw-unit-1' },
    },
    {
      what: 'nothing for a size unit with no value to state',
      values: { netWeight: '' },
      dirty: { netWeightUnitId: true },
      changes: {},
    },
    {
      what: 'no size, and no unit, for both emptied',
      values: { netWeight: '' },
      dirty: { netWeight: true, netWeightUnitId: true },
      changes: { netWeight: null },
    },
    {
      what: 'a size unit cleared alone',
      values: { netWeightUnitId: '' },
      dirty: { netWeightUnitId: true },
      changes: { netWeightUnitId: null },
    },
    {
      what: 'a picked brand by its id',
      values: { brandId: 'brand-1' },
      dirty: { brand: true },
      changes: { brand: { id: 'brand-1', name: 'Organic Valley' } },
    },
    {
      what: 'a typed brand by its name',
      dirty: { brand: true },
      changes: { brand: { id: null, name: 'Organic Valley' } },
    },
    {
      what: 'no brand for a field emptied',
      values: { brand: '' },
      dirty: { brand: true },
      changes: { brand: null },
    },
    {
      what: 'each field changed together',
      dirty: { itemName: true, notes: true, tags: [true] },
      changes: { name: 'Milk', storageNotes: 'Whole milk', tags: ['organic'] },
    },
  ])('reads $what', ({ values, dirty, changes }) => {
    expect(pantryItemChanges({ ...MILK, ...values }, dirty)).toEqual(changes);
  });
});

describe('stockLevelChanges', () => {
  it.each<{
    what: string;
    values?: Partial<PantryItemFormValues>;
    dirty: PantryItemFormDirty;
    changes: PantryItemChanges;
  }>([
    { what: 'nothing, with neither changed', dirty: {}, changes: {} },
    {
      what: 'a low-stock threshold',
      dirty: { minQuantity: true },
      changes: { levelUnitId: 'unit-doz', minQuantity: 2 },
    },
    {
      what: 'no threshold for a field emptied',
      values: { minQuantity: '' },
      dirty: { minQuantity: true },
      changes: { levelUnitId: 'unit-doz', minQuantity: null },
    },
    {
      what: 'a restock amount',
      dirty: { restockQuantity: true },
      changes: { levelUnitId: 'unit-doz', restockQuantity: 5 },
    },
    {
      what: 'no restock amount for a field emptied',
      values: { restockQuantity: '' },
      dirty: { restockQuantity: true },
      changes: { levelUnitId: 'unit-doz', restockQuantity: null },
    },
  ])('reads $what', ({ values, dirty, changes }) => {
    expect(
      stockLevelChanges({ ...MILK, ...values }, dirty, 'unit-doz'),
    ).toEqual(changes);
  });
});

type OpenedOn = Parameters<typeof pantryItemFormValues>[0];

const KG = {
  ...aUnit({ symbol: 'kg', type: 'WEIGHT' }),
  commonFractions: null,
};
const PIECE = { ...aUnit({ symbol: 'pc' }), commonFractions: null };
const DOZEN = {
  ...aUnit({ symbol: 'doz' }),
  baseUnitId: 'unit-pc',
  conversionFactor: 12,
  hasStandardCountFactor: true,
  commonFractions: null,
};

/** 5 kg of flour, and nothing more said of it. */
const FLOUR: OpenedOn = {
  name: 'Flour',
  quantity: 5,
  unit: KG,
  displayAmount: { quantity: 5, unitId: 'unit-kg' },
  displayUnit: null,
  minQuantity: null,
  restockQuantity: null,
  brandName: null,
  netWeight: null,
  netWeightUnit: null,
  storageState: 'AMBIENT',
  condition: 'GOOD',
  storageLocationName: null,
  expiresOn: null,
  storageNotes: null,
  tags: [],
};

describe('pantryItemFormValues', () => {
  it.each<{
    what: string;
    stack?: Partial<OpenedOn>;
    opens: Partial<PantryItemFormValues>;
  }>([
    {
      what: 'its name and unit, every other field blank',
      opens: {
        itemName: 'Flour',
        quantityInput: '',
        unit: 'kg',
        minQuantity: '',
        restockQuantity: '',
        brand: '',
        netWeight: '',
        netWeightUnit: '',
        netWeightUnitId: '',
        location: '',
        notes: '',
        tags: [],
      },
    },
    {
      what: 'its brand',
      stack: { brandName: 'Acme' },
      opens: { brand: 'Acme' },
    },
    // The decimal-pad fields have no `/`.
    {
      what: 'its low-stock amounts as decimals',
      stack: {
        minQuantity: 0.33333334,
        restockQuantity: 177.4412,
      },
      opens: {
        minQuantity: '0.333',
        restockQuantity: '177.441',
      },
    },
    {
      what: 'the low-stock amounts of pieces shown in dozens, in dozens',
      stack: {
        unit: PIECE,
        displayUnit: DOZEN,
        minQuantity: 6,
        restockQuantity: 24,
      },
      opens: { minQuantity: '0.5', restockQuantity: '2' },
    },
    {
      what: 'both in pieces where one of them is no part of a dozen',
      stack: {
        unit: PIECE,
        displayUnit: DOZEN,
        minQuantity: 5,
        restockQuantity: 24,
      },
      opens: { minQuantity: '5', restockQuantity: '24' },
    },
    {
      what: 'where and how it is kept, and when it expires',
      stack: {
        storageState: 'FROZEN',
        condition: 'FAIR',
        storageLocationName: 'Chest freezer',
        expiresOn: '2026-12-01',
        storageNotes: 'Double-bagged',
        tags: ['baking'],
      },
      opens: {
        storageState: 'FROZEN',
        condition: 'FAIR',
        location: 'Chest freezer',
        expirationDate: fromDateKey('2026-12-01'),
        notes: 'Double-bagged',
        tags: ['baking'],
      },
    },
    {
      what: 'its size as stored, never as a reading rounds it',
      stack: {
        netWeight: 1360.78,
        netWeightUnit: aUnit({ symbol: 'g', type: 'WEIGHT' }),
      },
      opens: {
        netWeight: '1360.78',
        netWeightUnit: 'g',
        netWeightUnitId: 'unit-g',
      },
    },
    // 12 pc reads "1 doz", so the form shows dozens.
    {
      what: 'pieces shown in dozens, in dozens',
      stack: {
        quantity: 12,
        unit: PIECE,
        displayUnit: DOZEN,
        displayAmount: { quantity: 1, unitId: 'unit-doz' },
      },
      opens: { unit: 'doz' },
    },
    // 11 pc reads "11 pc": the dozen it may be shown in is not what it shows.
    {
      what: 'pieces shown in pieces, in pieces',
      stack: {
        quantity: 11,
        unit: PIECE,
        displayUnit: DOZEN,
        displayAmount: { quantity: 11, unitId: 'unit-pc' },
      },
      opens: { unit: 'pc' },
    },
  ])('opens on $what', ({ stack, opens }) => {
    expect(pantryItemFormValues({ ...FLOUR, ...stack })).toMatchObject(opens);
  });
});
