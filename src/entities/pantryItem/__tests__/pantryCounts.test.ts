import {
  ExpiryKind,
  StorageState,
  StorageType,
} from '#graphql/generated/schemaTypes';
import { pantryCountsOf, type CountedStack } from '../pantryCounts';

/**
 * A pantry's counts: expiring is a date from today to a week on, or a guess a
 * day past, expired any earlier one, both only for stock you still have and
 * never for a long-life guess; low stock is empty or at or under the minimum.
 */

const TODAY = '2026-12-01';

const stack = (over: Partial<CountedStack> = {}): CountedStack => ({
  quantity: 1,
  heldQuantity: 1,
  minQuantity: null,
  expiresOn: null,
  expiryKind: ExpiryKind.Label,
  storageState: StorageState.Refrigerated,
  storageLocationId: null,
  ...over,
});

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
  );

  expect(counts.totalItems).toBe(6);
  expect(counts.expiringCount).toBe(2);
  expect(counts.expiredCount).toBe(1);
});

it('counts a guess as expired from its second day past, as its row reads', () => {
  const guess = (expiresOn: string) =>
    stack({ expiresOn, expiryKind: ExpiryKind.PerishableEstimate });
  const counted = (expiresOn: string) => {
    const counts = pantryCountsOf([guess(expiresOn)], TODAY, []);
    return [counts.expiringCount, counts.expiredCount];
  };

  expect(counted('2026-11-30')).toEqual([1, 0]);
  expect(counted('2026-11-29')).toEqual([0, 1]);
});

it('counts low stock as empty or at or under the minimum', () => {
  const counts = pantryCountsOf(
    [
      stack({ heldQuantity: 0 }),
      stack({ heldQuantity: 2, minQuantity: 2 }),
      stack({ heldQuantity: 3, minQuantity: 2 }),
      stack({ heldQuantity: 1, minQuantity: null }),
    ],
    TODAY,
    [],
  );

  expect(counts.lowStockCount).toBe(2);
});

it('counts every stack by storage state and by its named location', () => {
  const counts = pantryCountsOf(
    [
      stack({ storageLocationId: 'loc-1' }),
      stack({ storageLocationId: 'loc-1', storageState: StorageState.Frozen }),
      stack({ storageState: StorageState.None }),
    ],
    TODAY,
    [
      { id: 'loc-1', name: 'Fridge', type: StorageType.Refrigerator },
      { id: 'loc-2', name: 'Shelf', type: StorageType.PantryShelf },
    ],
  );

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
