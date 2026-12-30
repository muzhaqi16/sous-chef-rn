import {
  ExpiryKind,
  StorageState,
  type StorageType,
} from '#graphql/generated/schemaTypes';
import { addDaysToKey } from '#domain/dateKey';
import { EXPIRING_SOON_DAYS } from '#domain/expiry';
import type { FoodMatching } from './domain/foodStacks';
import { foodsOutIn, type FoodRow } from './domain/outOfStock';
import { isExpired, isExpiringSoon } from './domain/stackExpiry';
import { hasRunOut, isLowOnStock } from './domain/stockDisplay';

// A pantry's counts, derived on the device from the stacks it holds: the API
// serves them to no one but an admin. They follow the API's
// (`PantryItemAggregationRepository`, `pantryStatsBatch`) but as the rows read: a
// guess a day past its date is expiring, and an empty stack with no minimum is
// out of stock, not low.

/** What the counts read of a stack. */
export interface CountedStack extends FoodRow {
  quantity: number;
  minQuantity: number | null;
  expiresOn: string | null;
  expiryKind: ExpiryKind | null;
  storageState: StorageState;
  storageLocationId: string | null;
}

/** A guessed long shelf life raises no alarm: only a stated or perishable date does. */
const alerts = (stack: Pick<CountedStack, 'expiryKind'>) =>
  stack.expiryKind !== ExpiryKind.LongLifeEstimate;

/**
 * The `expiringSoon` filter's stacks: dated on or before the window's end,
 * with no lower bound, so the expired come too; you still have some.
 */
export const isDueBy = (
  stack: Pick<CountedStack, 'quantity' | 'expiresOn' | 'expiryKind'>,
  today: string,
  days: number = EXPIRING_SOON_DAYS,
): boolean =>
  stack.quantity > 0 &&
  stack.expiresOn !== null &&
  stack.expiresOn <= addDaysToKey(today, days) &&
  alerts(stack);

export interface LocationNaming {
  id: string;
  name: string;
  type: StorageType;
}

/**
 * A pantry's counts: every stack it lists, the foods it is out of, those
 * expiring and expired, those low on stock, and the stacks with something
 * left, in all, by storage state and by location.
 */
export function pantryCountsOf(
  stacks: readonly CountedStack[],
  today: string,
  locations: readonly LocationNaming[],
  matching: Pick<FoodMatching, 'byName'>,
) {
  const inStock = stacks.filter(stack => !hasRunOut(stack));
  const byState = { refrigerated: 0, frozen: 0, ambient: 0, none: 0 };
  const byLocation = new Map<string, number>();
  for (const stack of inStock) {
    switch (stack.storageState) {
      case StorageState.Refrigerated:
        byState.refrigerated += 1;
        break;
      case StorageState.Frozen:
        byState.frozen += 1;
        break;
      case StorageState.Ambient:
        byState.ambient += 1;
        break;
      case StorageState.None:
        byState.none += 1;
    }
    if (stack.storageLocationId) {
      byLocation.set(
        stack.storageLocationId,
        (byLocation.get(stack.storageLocationId) ?? 0) + 1,
      );
    }
  }
  return {
    totalItems: stacks.length,
    inStockCount: inStock.length,
    foodsOutCount: foodsOutIn(stacks, matching).length,
    expiringCount: stacks.filter(stack => isExpiringSoon(stack, today)).length,
    expiredCount: stacks.filter(stack => isExpired(stack, today)).length,
    lowStockCount: stacks.filter(isLowOnStock).length,
    storageStateCounts: byState,
    storageLocationCounts: locations
      .filter(({ id }) => byLocation.has(id))
      .map(({ id, name, type }) => ({
        storageLocationId: id,
        name,
        type,
        itemCount: byLocation.get(id) ?? 0,
      })),
  };
}
