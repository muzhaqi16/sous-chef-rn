import { eq } from 'drizzle-orm';
import type {
  PantryItemChanges,
  PickedName,
} from '#entities/pantryItem/domain/pantryItem';
import {
  PANTRY_ITEM_TABLE,
  PANTRY_TABLE,
  pantryItemBatchRows,
} from '#entities/pantryItem/pantryRows.generated';
import { onlyFreezerOf } from '#entities/storageLocation/heldLocations';
import { isTypedLocation } from '#entities/storageLocation/localStorageLocation';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import { heldRow } from '#replica/useRow';
import type { DatesBeforeFreeze } from './localWrites';

/** A stack's move to the freezer, and the move back that undoes it. */
interface FreezeOfStack {
  readonly name: string;
  readonly into: PantryItemChanges;
  readonly back: PantryItemChanges;
  readonly datesBefore: DatesBeforeFreeze;
}

/**
 * Read before the move, off the rows held: the home's one freezer, else no
 * location, as the place it leaves is no freezer. Null for a stack not held.
 */
export function readFreeze(pantryItemId: string): FreezeOfStack | null {
  const store = heldReplica();
  const stack = heldRow(PANTRY_ITEM_TABLE, pantryItemId);
  if (!store || !stack) return null;
  const pantry = heldRow(PANTRY_TABLE, stack.pantryId);
  const from = stack.storageLocation;
  const left: PickedName | null = from && {
    id: isTypedLocation(from) ? null : from.id,
    name: from.name,
  };
  return {
    name: stack.itemName,
    into: {
      storageState: 'FROZEN',
      location: pantry && onlyFreezerOf(store, pantry.homeId),
    },
    back: { storageState: stack.storageState, location: left },
    datesBefore: {
      stack: {
        expiresOn: stack.expiresOn,
        expiryKind: stack.expiryKind,
        ifFrozenExpiresOn: stack.ifFrozenExpiresOn,
        ifFrozenExpiryKind: stack.ifFrozenExpiryKind,
        ifThawedDaysLeft: stack.ifThawedDaysLeft,
        ifThawedExpiryKind: stack.ifThawedExpiryKind,
        wasPastDateWhenFrozen: stack.wasPastDateWhenFrozen,
        willLoseDateIfFrozen: stack.willLoseDateIfFrozen,
        willLoseDateIfThawed: stack.willLoseDateIfThawed,
        earliestBatchExpiresOn: stack.earliestBatchExpiresOn,
      },
      batches: rowDb(store)
        .select({
          id: pantryItemBatchRows.id,
          expiresOn: pantryItemBatchRows.expiresOn,
          expiryKind: pantryItemBatchRows.expiryKind,
          ifFrozenExpiresOn: pantryItemBatchRows.ifFrozenExpiresOn,
          ifFrozenExpiryKind: pantryItemBatchRows.ifFrozenExpiryKind,
          ifThawedDaysLeft: pantryItemBatchRows.ifThawedDaysLeft,
          ifThawedExpiryKind: pantryItemBatchRows.ifThawedExpiryKind,
          wasPastDateWhenFrozen: pantryItemBatchRows.wasPastDateWhenFrozen,
          willLoseDateIfFrozen: pantryItemBatchRows.willLoseDateIfFrozen,
          willLoseDateIfThawed: pantryItemBatchRows.willLoseDateIfThawed,
          isExpiryManual: pantryItemBatchRows.isExpiryManual,
        })
        .from(pantryItemBatchRows)
        .where(eq(pantryItemBatchRows.pantryItemId, pantryItemId))
        .all(),
    },
  };
}
