import {
  ExpiryKind,
  StorageState,
  StorageType,
} from '#graphql/generated/schemaTypes';
import { pantryCountsOf, type CountedStack } from '../pantryCounts';

/**
 * A pantry's counts: expiring is a date from today to a week on, or a guess a
 * day past, expired any earlier one, both only for stock you still have and
 * never for a long-life guess; low stock is at or under the minimum set.
 */

const TODAY = '2026-12-01';

const MATCHING = { byName: false };

let made = 0;
/** A stack of a food of its own, unless said. */
const stack = (over: Partial<CountedStack> = {}): CountedStack => {
  made += 1;
  const itemId = `item-${made}`;
  return {
    itemId,
    foodId: itemId,
    coveredFoodIds: [],
    name: `Food ${made}`,
    quantity: 1,
    heldQuantity: 1,
    minQuantity: null,
    expiresOn: null,
    expiryKind: ExpiryKind.Label,
    storageState: StorageState.Refrigerated,
    storageLocationId: null,
    ...over,
  };
};

it('counts expiring from today to a week on, and expired before today', () => {
  const counts = pantryCountsOf(
    [
      stack({ expiresOn: '2026-12-01' }),
      stack({ expiresOn: '2026-12-08' }),
      stack({ expiresOn: '2026-12-09' }),
      stack({ expiresOn: '2026-11-30' }),
      stack({ expiresOn: '2026-11-30', quantity: 0, heldQuantity: 0 }),
      stack({
        expiresOn: '2026-12-02',
        expiryKind: ExpiryKind.LongLifeEstimate,
      }),
    ],
    TODAY,
    [],
    MATCHING,
  );

  expect(counts.totalItems).toBe(6);
  expect(counts.expiringCount).toBe(2);
  expect(counts.expiredCount).toBe(1);
});

it('counts a guess as expired from its second day past, as its row reads', () => {
  const guess = (expiresOn: string) =>
    stack({ expiresOn, expiryKind: ExpiryKind.PerishableEstimate });
  const counted = (expiresOn: string) => {
    const counts = pantryCountsOf([guess(expiresOn)], TODAY, [], MATCHING);
    return [counts.expiringCount, counts.expiredCount];
  };

  expect(counted('2026-11-30')).toEqual([1, 0]);
  expect(counted('2026-11-29')).toEqual([0, 1]);
});

it('counts low stock as at or under the minimum, an empty stack too only with one', () => {
  const counts = pantryCountsOf(
    [
      stack({ heldQuantity: 0 }),
      stack({ heldQuantity: 0, minQuantity: 2 }),
      stack({ heldQuantity: 2, minQuantity: 2 }),
      stack({ heldQuantity: 3, minQuantity: 2 }),
      stack({ heldQuantity: 1, minQuantity: null }),
    ],
    TODAY,
    [],
    MATCHING,
  );

  expect(counts.lowStockCount).toBe(2);
});

it('counts what is held by storage state and by its named location, and apart from it the foods that are out', () => {
  const none = { quantity: 0, heldQuantity: 0 };
  const counts = pantryCountsOf(
    [
      stack({ storageLocationId: 'loc-1' }),
      stack({
        storageLocationId: 'loc-1',
        storageState: StorageState.Frozen,
        foodId: 'food-milk',
        coveredFoodIds: ['food-milk'],
      }),
      stack({ storageState: StorageState.None }),
      // Another brand of the milk in the freezer, which is not out.
      stack({ ...none, storageLocationId: 'loc-1', foodId: 'food-milk' }),
      stack({ ...none, storageLocationId: 'loc-2', foodId: 'food-rice' }),
      stack({ ...none, storageState: StorageState.None }),
    ],
    TODAY,
    [
      { id: 'loc-1', name: 'Fridge', type: StorageType.Refrigerator },
      { id: 'loc-2', name: 'Shelf', type: StorageType.PantryShelf },
    ],
    MATCHING,
  );

  expect(counts).toMatchObject({
    totalItems: 6,
    inStockCount: 3,
    foodsOutCount: 2,
  });
  expect(counts.storageStateCounts).toEqual({
    refrigerated: 1,
    frozen: 1,
    ambient: 0,
    none: 1,
  });
  expect(counts.storageLocationCounts).toEqual([
    {
      storageLocationId: 'loc-1',
      name: 'Fridge',
      type: StorageType.Refrigerator,
      itemCount: 2,
    },
  ]);
});
