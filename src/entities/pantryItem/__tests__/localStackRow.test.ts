import { gql } from '@apollo/client';
import { makeCache } from '#apollo/cache';
import { referenceReaderOf } from '#apollo/pendingWrites/pendingWrites';
import { ExpiryKind, StorageType } from '#graphql/generated/schemaTypes';
import { heldReplica } from '#replica/heldReplica';
import { decodeRow } from '#replica/rowTables';
import type { RowRead } from '#replica/rowWrites';
import { landListSeed, seedFragment } from '#/test-utils/apolloMockProvider';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { completeLocalStack } from '../localStackRow';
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
  select: (table, where, params = []) =>
    (
      heldReplica()?.read(
        `SELECT * FROM ${table.name} WHERE ${where}`,
        params,
      ) ?? []
    ).map(row => decodeRow(table, row)),
};

/** A stack a write makes, over what the online tier caches in `cache`. */
const stackOf = (row: Omit<LocalPantryItem, 'pantryId'>, cache = makeCache()) =>
  completeLocalStack(
    held,
    referenceReaderOf(cache),
    'row-1',
    { pantryId: 'pantry-1', ...row },
    NOW,
  );

holdListsInReplica();

describe('completeLocalStack', () => {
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
            __typename: 'ItemCategoryLink',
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
    expect(priced.totalCost?.amount).toBeCloseTo(2.95, 10);
    expect(priced.totalCost?.currencyCode).toBe('EUR');
    expect(stackOf({ itemName: 'Green onions', quantity: 5 })).toMatchObject({
      costPerUnit: null,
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
    expect(stackOf({ itemName: 'Flour', unitId: 'unit-g' }).unit.id).toBe(
      'unit-g',
    );
    // No stated unit: the neutral stand-in, never the catalog's display unit,
    // which a replay would send as a choice the server did not make.
    expect(stackOf({ itemName: 'Flour' }).unit.id).toBe('');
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
      netWeight: 24,
      remainingNetWeight: 48,
      netWeightUnit: { id: 'unit-oz' },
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

  it('names a typed location as a custom one', () => {
    expect(
      stackOf({ itemName: 'Peas', location: 'Garage' }).storageLocation,
    ).toMatchObject({ name: 'Garage', type: StorageType.Custom });
  });
});
