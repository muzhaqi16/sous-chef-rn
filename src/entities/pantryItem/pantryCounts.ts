import {
  ExpiryKind,
  StorageState,
  type StorageType,
} from '#graphql/generated/schemaTypes';
import { addDaysToKey } from '#domain/dateKey';
import { isExpired, isExpiringSoon } from './domain/stackExpiry';
import { isLowOnStock } from './domain/stockDisplay';

// A pantry's counts, derived on the device from the stacks it holds: the API
// serves them to no one but an admin. They follow the API's
// (`PantryItemAggregationRepository`, `pantryStatsBatch`) but for a guess a day
// past its date, which counts as expiring, as its row reads.

/** How far ahead an expiring stack's date may sit: the API's one window. */
export const EXPIRING_SOON_DAYS = 7;

/** What the counts read of a stack. */
export interface CountedStack {
  quantity: number;
  heldQuantity: number;
  minQuantity: number | null;
  expiresOn: string | null;
  expiryKind: ExpiryKind | null;
  storageState: StorageState;
  storageLocationId: string | null;
}

/** A guessed long shelf life raises no alarm: only a stated or perishable date does. */
const alerts = (stack: CountedStack) =>
  stack.expiryKind !== ExpiryKind.LongLifeEstimate;

/**
 * The `expiringSoon` filter's stacks: dated on or before the window's end,
 * with no lower bound, so the expired come too; you still have some.
 */
export const isDueBy = (
  stack: CountedStack,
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
 * A pantry's counts: every stack it holds, those expiring and expired, those
 * low on stock, and every stack by storage state and by location.
 */
export function pantryCountsOf(
  stacks: readonly CountedStack[],
  today: string,
  locations: readonly LocationNaming[],
) {
  const byState = { refrigerated: 0, frozen: 0, ambient: 0, none: 0 };
  const byLocation = new Map<string, number>();
  for (const stack of stacks) {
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
