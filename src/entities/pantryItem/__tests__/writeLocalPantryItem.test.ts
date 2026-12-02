import { gql } from '@apollo/client';
import { makeCache } from '#apollo/cache';
import { GetPantryItemDocument } from '#features/pantry/screens/usePantryItemDetailData.generated';
import { writeLocalPantryItem } from '#entities/pantryItem/writeLocalPantryItem';
import type { Money } from '#domain/money';
import { seedFragment } from '#/test-utils/apolloMockProvider';
import { ExpiryKind, StorageType } from '#graphql/generated/schemaTypes';
import { LocalStorageLocation_StorageLocationFragmentDoc } from '#entities/storageLocation/localStorageLocation.generated';
import { UseUpdatePantryItem_PantryItemFragmentDoc } from '#features/pantry/hooks/mutations/useUpdatePantryItem.generated';

const NOW = '2026-10-30T10:00:00.000Z';

const EXPIRY = gql`
  fragment _WriteLocalExpiryProbe on PantryItem {
    expiresOn
    expiryKind
  }
`;

/**
 * A local row fills in what the create cannot know and never what the device
 * already holds. A catalog `Item` is usually cached by a narrower query, so the
 * judgement is per field: a whole-entity read is null for a partial entity
 * exactly as for a missing one.
 */

type Cache = ReturnType<typeof makeCache>;

/** What `ItemByLookup` leaves after a scan: no images, no nutrition. */
const SCANNED_ITEM = gql`
  fragment ScannedItem on Item {
    id
    name
    imageUrl
    shelfLifeDays
    shelfLifeOpenedDays
  }
`;

/** What `CreateItem` leaves: `categories` without `isPrimary`. */
const CREATED_ITEM = gql`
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
`;

const detail = (cache: Cache, id: string) =>
  cache.diff<{
    pantryItem: {
      costPerUnit: Money | null;
      totalCost: Money | null;
      unit: { id: string };
      item: {
        name: string;
        imageUrl: string | null;
        shelfLifeDays: number | null;
        shelfLifeOpenedDays: number | null;
        categories: unknown[];
      };
    } | null;
  }>({
    query: GetPantryItemDocument,
    variables: { id },
    optimistic: false,
    returnPartialData: true,
  });

describe('writeLocalPantryItem', () => {
  it('keeps the catalog fields a narrower query cached', () => {
    const cache = makeCache();
    seedFragment(cache, {
      fragment: SCANNED_ITEM,
      data: {
        __typename: 'Item',
        id: 'item-1',
        name: 'Organic Whole Milk',
        imageUrl: 'https://cdn.example.com/milk.jpg',
        shelfLifeDays: 14,
        shelfLifeOpenedDays: 5,
      },
    });

    writeLocalPantryItem(
      cache,
      'row-1',
      {
        pantryId: 'pantry-1',
        itemName: 'Milk',
        itemId: 'item-1',
      },
      NOW,
    );

    const read = detail(cache, 'row-1');
    expect(read.complete).toBe(true);
    expect(read.result?.pantryItem?.item).toMatchObject({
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
      fragment: CREATED_ITEM,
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

    writeLocalPantryItem(
      cache,
      'row-2',
      {
        pantryId: 'pantry-1',
        itemName: 'Milk',
        itemId: 'item-2',
      },
      NOW,
    );

    // Written back as held, the partial list would leave every read of the
    // entity incomplete; its complete sibling survives.
    const read = detail(cache, 'row-2');
    expect(read.complete).toBe(true);
    expect(read.result?.pantryItem?.item?.shelfLifeDays).toBe(14);
    expect(read.result?.pantryItem?.item?.categories).toEqual([]);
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

    writeLocalPantryItem(
      cache,
      'row-3',
      {
        pantryId: 'pantry-1',
        itemName: 'Salt',
        itemId: 'item-3',
      },
      NOW,
    );

    expect(detail(cache, 'row-3').result?.pantryItem?.item).toMatchObject({
      shelfLifeDays: null,
      shelfLifeOpenedDays: 9,
    });
  });

  it('names a free-text row with what was typed', () => {
    const cache = makeCache();

    writeLocalPantryItem(
      cache,
      'row-4',
      {
        pantryId: 'pantry-1',
        itemName: 'Loose tea',
      },
      NOW,
    );

    const read = detail(cache, 'row-4');
    expect(read.complete).toBe(true);
    expect(read.result?.pantryItem?.item?.name).toBe('Loose tea');
    // Retained until a removal releases it, so a gc cannot take a queued
    // create that no list links yet.
    cache.gc();
    expect(cache.extract()['PantryItem:row-4']).toBeDefined();
  });

  it('prices the row from the per-unit cost and the quantity', () => {
    const cache = makeCache();

    writeLocalPantryItem(
      cache,
      'row-5',
      {
        pantryId: 'pantry-1',
        itemName: 'Green onions',
        costPerUnit: { amount: 0.59, currencyCode: 'EUR' },
        quantity: 5,
      },
      NOW,
    );
    writeLocalPantryItem(
      cache,
      'row-6',
      {
        pantryId: 'pantry-1',
        itemName: 'Green onions',
        quantity: 5,
      },
      NOW,
    );

    // Unrounded, as the server stores it, in the currency it was typed in.
    const total = detail(cache, 'row-5').result?.pantryItem?.totalCost;
    expect(total?.amount).toBeCloseTo(2.95, 10);
    expect(total?.currencyCode).toBe('EUR');
    expect(detail(cache, 'row-6').result?.pantryItem).toMatchObject({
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
    const cache = makeCache();

    writeLocalPantryItem(
      cache,
      'row-date',
      { pantryId: 'pantry-1', itemName: 'Spinach', expiresOn },
      NOW,
    );

    expect(
      cache.readFragment({
        id: 'PantryItem:row-date',
        fragment: EXPIRY,
      }),
    ).toEqual({ __typename: 'PantryItem', expiresOn, expiryKind });
  });

  it('counts in the stated unit and guesses none', () => {
    const cache = makeCache();

    writeLocalPantryItem(
      cache,
      'row-7',
      {
        pantryId: 'pantry-1',
        itemName: 'Flour',
        unitId: 'unit-g',
      },
      NOW,
    );
    writeLocalPantryItem(
      cache,
      'row-8',
      {
        pantryId: 'pantry-1',
        itemName: 'Flour',
      },
      NOW,
    );

    expect(detail(cache, 'row-7').result?.pantryItem?.unit?.id).toBe('unit-g');
    // No stated unit: the neutral stand-in, never the catalog's display unit,
    // which a replay would send as a choice the server did not make.
    expect(detail(cache, 'row-8').result?.pantryItem?.unit?.id).toBe('');
  });

  // IN-05: an acquisition keeps the size it was bought in.
  it('holds what two jars of a stated size contain, in that size', () => {
    const cache = makeCache();

    writeLocalPantryItem(
      cache,
      'row-9',
      {
        pantryId: 'pantry-1',
        itemName: 'Salsa',
        quantity: 2,
        unitId: 'unit-jar',
        packageSize: { netWeight: 24, netWeightUnitId: 'unit-oz' },
      },
      NOW,
    );

    // 2 x 24 = 48 oz, in the jar's own size.
    expect(detail(cache, 'row-9').result?.pantryItem).toMatchObject({
      netWeight: 24,
      remainingNetWeight: 48,
      netWeightUnit: { id: 'unit-oz' },
    });
  });

  // Offline, the row is all there is until the queue drains: a picked
  // location must place it, as a typed one does.
  it('shows a picked location as the pantry holds it', () => {
    const cache = makeCache();
    seedFragment(cache, {
      fragment: LocalStorageLocation_StorageLocationFragmentDoc,
      fragmentName: 'localStorageLocation_storageLocation',
      data: {
        __typename: 'StorageLocation',
        id: 'loc-1',
        name: 'Chest freezer',
        type: StorageType.Freezer,
        version: 4,
      },
    });

    writeLocalPantryItem(
      cache,
      'row-9',
      { pantryId: 'pantry-1', itemName: 'Peas', storageLocationId: 'loc-1' },
      NOW,
    );

    expect(
      cache.readFragment({
        fragment: UseUpdatePantryItem_PantryItemFragmentDoc,
        fragmentName: 'useUpdatePantryItem_pantryItem',
        id: 'PantryItem:row-9',
      })?.storageLocation,
    ).toEqual({
      __typename: 'StorageLocation',
      id: 'loc-1',
      name: 'Chest freezer',
      type: StorageType.Freezer,
      version: 4,
    });
  });
});
