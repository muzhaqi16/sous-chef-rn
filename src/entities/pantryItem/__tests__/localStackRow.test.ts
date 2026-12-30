import { gql } from '@apollo/client';
import { makeCache } from '#apollo/cache';
import { categoryRows } from '#entities/category/categoryRows.generated';
import {
  ExpiryKind,
  StorageState,
  StorageType,
} from '#graphql/generated/schemaTypes';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import { decodeRow } from '#replica/rowTables';
import type { RowRead } from '#replica/rowWrites';
import { seedFragment } from '#/test-utils/apolloMockProvider';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import { aRecipe } from '#/test-utils/builders/recipe';
import { seedDevice } from '#/test-utils/builders/seed';
import { aListLine, aShoppingList } from '#/test-utils/builders/shoppingList';
import { landListSeed } from '#/test-utils/scopeRowSeed';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { completeLocalStacks } from '../localStackRow';
import type { LocalPantryItem } from '../writeLocalPantryItem';

/**
 * A local stack's row fills in what the create cannot know and never what the
 * device already holds. A catalog `Item` is usually cached by a narrower
 * query, so the judgement is per field.
 */

const NOW = '2026-10-30T10:00:00.000Z';

/** The rows the device holds, as a write reads them when it is made. */
const held: RowRead = {
  read: (table, id) => {
    const [row] =
      heldReplica()?.read(`SELECT * FROM ${table.name} WHERE id = ?`, [id]) ??
      [];
    return row ? decodeRow(table, row) : null;
  },
  select: (rows, where) => {
    const store = heldReplica();
    return store ? rowDb(store).select().from(rows).where(where).all() : [];
  },
};

/** A stack a write makes, over what the online tier caches in `cache`. */
const stackOf = (
  row: Omit<LocalPantryItem, 'pantryId'>,
  cache = makeCache(),
) => {
  const [stack] = completeLocalStacks(
    held,
    { cache, ownsRows: false },
    [{ id: 'row-1', row: { pantryId: 'pantry-1', ...row } }],
    NOW,
  );
  return stack!;
};

holdListsInReplica();

describe('completeLocalStacks', () => {
  it('keeps the catalog fields a narrower query cached', () => {
    const cache = makeCache();
    seedFragment(cache, {
      fragment: gql`
        fragment ScannedItem on Item {
          id
          name
          imageUrl
          shelfLifeDays
          shelfLifeOpenedDays
        }
      `,
      data: {
        __typename: 'Item',
        id: 'item-1',
        name: 'Organic Whole Milk',
        imageUrl: 'https://cdn.example.com/milk.jpg',
        shelfLifeDays: 14,
        shelfLifeOpenedDays: 5,
      },
    });

    expect(
      stackOf({ itemName: 'Milk', itemId: 'item-1' }, cache).item,
    ).toMatchObject({
      // The catalog's own name, not the typed one.
      name: 'Organic Whole Milk',
      imageUrl: 'https://cdn.example.com/milk.jpg',
      shelfLifeDays: 14,
      shelfLifeOpenedDays: 5,
    });
  });

  it('adds to what the cache holds of its item what the device’s rows do, the newer copy winning', () => {
    const cache = makeCache();
    seedFragment(cache, {
      fragment: gql`
        fragment SearchedItem on Item {
          id
          version
          name
          shelfLifeDays
        }
      `,
      data: {
        __typename: 'Item',
        id: 'peas',
        version: 2,
        name: 'Garden Peas',
        shelfLifeDays: 30,
      },
    });
    const searched = { version: 2, name: 'Garden Peas', shelfLifeDays: 30 };
    const pictured = (photo: string) => `https://cdn.example.com/${photo}.jpg`;
    const item = () =>
      stackOf({ itemName: 'my peas', itemId: 'peas' }, cache).item;

    seedDevice(
      aRecipe({
        id: 'risotto',
        lines: [
          {
            id: 'ingredient-1',
            name: 'Peas',
            item: { id: 'peas', photo: pictured('recipe') },
          },
        ],
      }),
    );
    expect(item()).toMatchObject({ ...searched, imageUrl: pictured('recipe') });

    seedDevice(
      aShoppingList({
        id: 'list-1',
        lines: [
          aListLine({
            id: 'line-1',
            itemId: 'peas',
            catalogItem: { photo: pictured('line'), suggestable: true },
          }),
        ],
      }),
    );
    expect(item()).toMatchObject({
      ...searched,
      imageUrl: pictured('line'),
      canSuggest: true,
    });

    seedDevice(
      aPantry({
        id: 'cellar',
        items: [
          aPantryItem({ id: 'stack-1', item: { id: 'peas' }, photos: ['p1'] }),
        ],
      }),
    );
    expect(item()).toMatchObject({ ...searched, photos: [{ id: 'p1' }] });

    landListSeed([
      {
        __typename: 'PantryItem',
        id: 'stack-1',
        item: {
          __typename: 'Item',
          id: 'peas',
          version: 3,
          name: 'Petits Pois',
          shelfLifeDays: 10,
        },
      },
    ]);
    expect(item()).toMatchObject({
      version: 3,
      name: 'Petits Pois',
      shelfLifeDays: 10,
    });
  });

  it('completes a nested value the cache holds only in part', () => {
    const cache = makeCache();
    seedFragment(cache, {
      fragment: gql`
        fragment CreatedItem on Item {
          id
          name
          shelfLifeDays
          categories {
            category {
              id
              name
            }
          }
        }
      `,
      data: {
        __typename: 'Item',
        id: 'item-2',
        name: 'Milk',
        shelfLifeDays: 14,
        categories: [
          {
            __typename: 'ItemCategory',
            category: { __typename: 'Category', id: 'cat-1', name: 'Dairy' },
          },
        ],
      },
    });

    // Kept as held, the partial list would leave the row incomplete; its
    // complete sibling survives.
    expect(
      stackOf({ itemName: 'Milk', itemId: 'item-2' }, cache).item,
    ).toMatchObject({
      shelfLifeDays: 14,
      categories: [],
    });
  });

  it('keeps a null the server supplied', () => {
    const cache = makeCache();
    seedFragment(cache, {
      fragment: gql`
        fragment NullShelfLife on Item {
          id
          shelfLifeDays
          shelfLifeOpenedDays
        }
      `,
      data: {
        __typename: 'Item',
        id: 'item-3',
        shelfLifeDays: null,
        shelfLifeOpenedDays: 9,
      },
    });

    expect(
      stackOf({ itemName: 'Salt', itemId: 'item-3' }, cache).item,
    ).toMatchObject({
      shelfLifeDays: null,
      shelfLifeOpenedDays: 9,
    });
  });

  it('is kept where it was said to be, else where its item is', () => {
    const cache = makeCache();
    seedFragment(cache, {
      fragment: gql`
        fragment KeptItem on Item {
          id
          storageState
        }
      `,
      data: {
        __typename: 'Item',
        id: 'item-4',
        storageState: StorageState.Frozen,
      },
    });
    const peas = { itemName: 'Peas', itemId: 'item-4' };

    expect(
      stackOf({ ...peas, storageState: StorageState.Refrigerated }, cache)
        .storageState,
    ).toBe(StorageState.Refrigerated);
    expect(stackOf(peas, cache).storageState).toBe(StorageState.Frozen);
    // An item the device knows nothing of.
    expect(stackOf({ itemName: 'Loose tea' }).storageState).toBe(
      StorageState.Ambient,
    );
  });

  it('names a free-text row with what was typed', () => {
    expect(stackOf({ itemName: 'Loose tea' }).item.name).toBe('Loose tea');
  });

  it('prices the row from the per-unit cost and the quantity', () => {
    const priced = stackOf({
      itemName: 'Green onions',
      costPerUnit: { amount: 0.59, currencyCode: 'EUR' },
      quantity: 5,
    });

    // Unrounded, as the server stores it, in the currency it was typed in.
    expect(priced.totalCost?.amount).toBe('2.95');
    expect(priced.totalCost?.currencyCode).toBe('EUR');
    expect(stackOf({ itemName: 'Green onions', quantity: 5 })).toMatchObject({
      unitCost: null,
      totalCost: null,
    });
  });

  // IN-06 before the answer: a date typed on a new row is stated, and a row
  // with none has no date and no kind until the server estimates one.
  it.each([
    ['2026-11-20', ExpiryKind.Label],
    [null, null],
  ])('reads a typed date %s as kind %s', (expiresOn, expiryKind) => {
    expect(stackOf({ itemName: 'Spinach', expiresOn })).toMatchObject({
      expiresOn,
      expiryKind,
    });
  });

  it('counts in the stated unit and guesses none', () => {
    expect(
      stackOf({ itemName: 'Flour', unitId: 'unit-g' }).trackingUnit.id,
    ).toBe('unit-g');
    // No stated unit: the neutral stand-in, never the catalog's display unit,
    // which a replay would send as a choice the server did not make.
    expect(stackOf({ itemName: 'Flour' }).trackingUnit.id).toBe('');
  });

  // IN-05: an acquisition keeps the size it was bought in.
  it('holds what two jars of a stated size contain, in that size', () => {
    // 2 x 24 = 48 oz, in the jar's own size.
    expect(
      stackOf({
        itemName: 'Salsa',
        quantity: 2,
        unitId: 'unit-jar',
        packageSize: { netWeight: 24, netWeightUnitId: 'unit-oz' },
      }),
    ).toMatchObject({
      packageSize: { value: 24, unitId: 'unit-oz', unit: { id: 'unit-oz' } },
      remaining: { value: 48, unitId: 'unit-oz' },
    });
  });

  it('counts packs of the stack’s own unit as what they hold, at what they cost', () => {
    const bought = {
      itemName: 'Muffins',
      quantity: 2,
      unitId: 'unit-pc',
      costPerUnit: { amount: 5, currencyCode: 'EUR' },
    };
    const inPacksOf = (netWeightUnitId: string) =>
      stackOf({ ...bought, packageSize: { netWeight: 4, netWeightUnitId } });

    expect(inPacksOf('unit-pc')).toMatchObject({
      quantity: { value: 8 },
      packageSize: null,
      remaining: null,
      unitCost: { money: { amount: '1.25' } },
      totalCost: { amount: '10' },
    });
    // A pack of anything else is one of the stack's own, sized by it.
    expect(inPacksOf('unit-oz')).toMatchObject({
      quantity: { value: 2 },
      packageSize: { value: 4, unitId: 'unit-oz' },
      totalCost: { amount: '10' },
    });
  });

  // Offline, the row is all there is until the queue drains: a picked
  // location must place it, as a typed one does.
  it('shows a picked location as the device holds it', () => {
    landListSeed([
      {
        __typename: 'StorageLocation',
        id: 'loc-1',
        version: 4,
        homeId: 'h1',
        name: 'Chest freezer',
        type: StorageType.Freezer,
      },
    ]);

    expect(
      stackOf({ itemName: 'Peas', storageLocationId: 'loc-1' }).storageLocation,
    ).toEqual({
      __typename: 'StorageLocation',
      id: 'loc-1',
      name: 'Chest freezer',
      type: StorageType.Freezer,
      version: 4,
    });
  });

  it('keeps the held category an add names, reading none for an add that names none', () => {
    landListSeed([
      { __typename: 'Category', id: 'cat-dairy', version: 3, name: 'Dairy' },
    ]);
    const select = jest.spyOn(held, 'select');

    expect(
      stackOf({ itemName: 'Milk', category: 'dairy' }).item.categories,
    ).toMatchObject([
      { isPrimary: true, category: { id: 'cat-dairy', version: 3 } },
    ]);
    expect(select).toHaveBeenCalledWith(categoryRows);

    select.mockClear();
    expect(
      stackOf({ itemName: 'Milk', category: ' ' }).item.categories,
    ).toEqual([]);
    expect(stackOf({ itemName: 'Milk' }).item.categories).toEqual([]);
    expect(select).not.toHaveBeenCalledWith(categoryRows);
    select.mockRestore();
  });

  it('names a typed location as a custom one', () => {
    expect(
      stackOf({ itemName: 'Peas', location: 'Garage' }).storageLocation,
    ).toMatchObject({ name: 'Garage', type: StorageType.Custom });
  });
});
